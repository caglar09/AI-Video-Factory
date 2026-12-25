import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { msg } from "@ys/core/messages";
import { exportIdentity } from "@ys/pipeline/light";
import { listVersions } from "@ys/pipeline/service";
import { errorResponse, isMissingEpisode, textResponse } from "../../../../../../lib/api";
import { ROOT, repo, store, workDirOf } from "../../../../../../lib/server";

const inside = (parent: string, child: string) => {
  const path = relative(parent, child);
  return Boolean(path && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path));
};

function stream(path: string, range?: { start: number; end: number }): ReadableStream<Uint8Array> {
  const file = createReadStream(path, range);
  const chunks = file[Symbol.asyncIterator]();
  return new ReadableStream({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(new Uint8Array(value));
    },
    cancel() { file.destroy(); },
  });
}

/** Kimlik yalnız bölümün kayıtlı çıktılarında aranır; istemci dosya yolu seçemez. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; renderId: string }> }) {
  const { id, renderId } = await ctx.params;
  if (!/^[a-z0-9][a-z0-9-]{0,120}$/.test(id)) return textResponse(req, msg("api.badEpisode"), 400);
  try {
    const state = await repo().load(id);
    const matches = (await listVersions(store(), state)).renders.filter((entry) => exportIdentity(entry) === renderId);
    if (matches.length !== 1) return textResponse(req, msg("api.noVideoFile"), 404);
    const output = matches[0]!;
    // Hem kayıtlı hem gerçek yol aynı sınırda kalmalı; render'dan bölüm köküne sembolik bağ da geçemez.
    const requested = resolve(ROOT, output.path);
    const [episodes, episode, path] = await Promise.all([
      realpath(join(ROOT, ".data", "episodes")), realpath(workDirOf(id)), realpath(requested),
    ]).catch(() => []);
    if (!episodes || !episode || !path || relative(episodes, episode) !== id) {
      return textResponse(req, msg("api.noVideoFile"), 404);
    }
    const legacy = [resolve(workDirOf(id)), episode].includes(dirname(requested)) && dirname(path) === episode
      && extname(requested).toLowerCase() === ".mp4" && extname(path).toLowerCase() === ".mp4";
    if (!legacy) {
      const folder = await realpath(join(workDirOf(id), "renders")).catch(() => undefined);
      if (!folder || folder !== join(episode, "renders") || !inside(folder, path)
        || ![join(workDirOf(id), "renders"), join(episode, "renders")].some((parent) => inside(parent, requested))) {
        return textResponse(req, msg("api.noVideoFile"), 404);
      }
    }
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile()) return textResponse(req, msg("api.noVideoFile"), 404);
    const size = info.size;
    const headers: Record<string, string> = {
      "content-type": "video/mp4", "accept-ranges": "bytes", "cache-control": "no-store",
      ...(new URL(req.url).searchParams.has("download") ? { "content-disposition": `attachment; filename="${id}${output.kind === "short" ? ".short" : ""}.mp4"` } : {}),
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
    if (!range) return new Response(stream(path), { headers: { ...headers, "content-length": String(size) } });
    const suffix = !range[1] && range[2];
    const start = suffix ? Math.max(0, size - Number(range[2])) : range[1] ? Number(range[1]) : 0;
    const end = suffix ? size - 1 : range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if ((!range[1] && !range[2]) || start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    return new Response(stream(path, { start, end }), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
  } catch (e) {
    return errorResponse(req, e, isMissingEpisode(e) ? 404 : 500);
  }
}
