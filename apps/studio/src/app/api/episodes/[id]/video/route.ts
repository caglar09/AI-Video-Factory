import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { msg } from "@ys/core/messages";
import { errorText } from "@ys/core/messages";
import { isMissingEpisode, textResponse } from "../../../../../lib/api";
import { repo } from "../../../../../lib/server";
import { exportIdentity } from "@ys/pipeline/light";

/**
 * Dosyayı çekme (pull) tabanlı web akışına çevirir. `Readable.toWeb` istemci bağlantıyı kesince (oynatıcıda ileri sarma)
 * kapanmış akışa yazmaya çalışıp yakalanmamış istisna atıyordu; burada iptal dosya akışını kapatır, sonrası yazılmaz.
 */
function fileStream(path: string, range?: { start: number; end: number }): ReadableStream<Uint8Array> {
  const file = createReadStream(path, range);
  const chunks = file[Symbol.asyncIterator]() as AsyncIterator<Buffer>;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value));
    },
    cancel() {
      file.destroy();
    },
  });
}

/** Render edilmiş videoyu Range desteğiyle sunar (oynatıcıda ileri sarma için). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(id)) return textResponse(req, msg("api.badEpisode"), 400);
  let state;
  try {
    state = await repo().load(id);
  } catch (e) {
    // Olmayan bölüm işlenmemiş istisnayla 500 veriyordu.
    return textResponse(req, errorText(e), isMissingEpisode(e) ? 404 : 500);
  }
  if (!state.render) return textResponse(req, msg("api.noVideo"), 404);
  const requestedExport = new URL(req.url).searchParams.get("export");
  // "?srt": videonun yanına yazılan altyazı dosyası (indirme).
  if (new URL(req.url).searchParams.has("srt")) {
    const srt = await readFile(state.render.path.replace(/\.mp4$/, ".srt"), "utf8").catch(() => undefined);
    if (srt === undefined) return textResponse(req, msg("api.noSubtitles"), 404);
    return new Response(srt, {
      headers: { "content-type": "application/x-subrip; charset=utf-8", "content-disposition": `attachment; filename="${id}.srt"` },
    });
  }
  // "?thumb": küçük resim (render'ın yanındaki JPEG); "&download" ile indirme.
  if (new URL(req.url).searchParams.has("thumb")) {
    const jpg = state.render.thumbnail ? await readFile(state.render.thumbnail).catch(() => undefined) : undefined;
    if (!jpg) return textResponse(req, msg("api.noThumbnail"), 404);
    return new Response(new Uint8Array(jpg), {
      headers: {
        "content-type": "image/jpeg",
        ...(new URL(req.url).searchParams.has("download") ? { "content-disposition": `attachment; filename="${id}.jpg"` } : {}),
      },
    });
  }
  // "?package": paylaşım metni (.youtube.txt); dosya silinmişse kayıttaki paketten yazılır.
  if (new URL(req.url).searchParams.has("package")) {
    const pkg = state.package;
    const text = await readFile(join(dirname(state.render.path), `${id}.youtube.txt`), "utf8").catch(() => (pkg ? [pkg.title, "", pkg.description, "", pkg.tags.join(", ")].join("\n") : undefined));
    if (text === undefined) return textResponse(req, msg("api.noPackage"), 404);
    return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${id}.youtube.txt"` } });
  }
  // "?short": dikey Short (videonun yanındaki .short.mp4).
  const short = new URL(req.url).searchParams.has("short");
  if (short && !state.short) return textResponse(req, msg("api.noShort"), 404);
  const output = short ? state.short! : state.render, identity = exportIdentity(output);
  if (requestedExport && requestedExport !== identity) return textResponse(req, msg("api.videoChanged"), 409);
  const path = short ? state.short!.path : state.render.path;
  const info = await stat(path).catch(() => undefined);
  if (!info) return textResponse(req, msg("api.noVideoFile"), 404);
  if (requestedExport && output.audit?.source && (info.size !== output.audit.source.bytes || info.mtime.toISOString() !== output.audit.source.modifiedAt)) return textResponse(req, msg("api.videoChanged"), 409);
  const { size } = info;
  const download = new URL(req.url).searchParams.has("download");
  const headers: Record<string, string> = {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    ...(requestedExport ? { "cache-control": "no-store", "x-ys-export-id": identity } : {}),
    ...(download ? { "content-disposition": `attachment; filename="${id}${short ? ".short" : ""}.mp4"` } : {}),
  };

  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  if (!range) {
    return new Response(fileStream(path), { headers: { ...headers, "content-length": String(size) } });
  }
  // "bytes=-500" son 500 bayt demektir; boyut dışı aralık 416.
  const suffix = !range[1] && range[2];
  const start = suffix ? Math.max(0, size - Number(range[2])) : range[1] ? Number(range[1]) : 0;
  const end = suffix ? size - 1 : range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  return new Response(fileStream(path, { start, end }), {
    status: 206,
    headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) },
  });
}
