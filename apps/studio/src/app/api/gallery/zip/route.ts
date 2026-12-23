import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { cardSlotsOf, type GalleryItem } from "@ys/core";
import { msg } from "@ys/core/messages";
import { CharacterRepository, readGalleryItems } from "@ys/pipeline/light";
import { textResponse } from "../../../../lib/api";
import { repo, store } from "../../../../lib/server";
import { safePart, ZIP_MAX_ENTRIES, ZIP_MAX_PICKS, zipStream, zipTooLarge, type ZipEntry } from "../../../../lib/zip";

export const dynamic = "force-dynamic";

const ID = /^[a-z0-9][a-z0-9-]{0,120}$/i;

/** Galeri kaydının dosyası: depodan okunur (her geçişte yeniden, bellekte biriktirilmez). */
function itemFile(item: GalleryItem, name: string): ZipEntry {
  return {
    name: `${safePart(name, item.source.kind)}.${item.key.split(".").pop()}`,
    size: item.bytes,
    date: new Date(item.createdAt),
    async *read() {
      const bytes = await store().get(item.key);
      if (bytes) yield bytes;
    },
  };
}

async function videoFile(id: string): Promise<ZipEntry | undefined> {
  const state = await repo().load(id).catch(() => null);
  const path = state?.render?.path;
  const info = path ? await stat(path).catch(() => undefined) : undefined;
  if (!state || !info) return undefined;
  return {
    name: `${safePart(state.story?.title || state.input.topic, id)}.mp4`,
    size: info.size,
    date: info.mtime,
    read: () => createReadStream(path!) as AsyncIterable<Uint8Array>,
  };
}

/** Karakterin kart resimleri ya da örnek fotoğrafları ve çizgi çizimi, karakterin adıyla bir klasörde. */
async function characterFiles(id: string): Promise<{ name: string; files: ZipEntry[] } | undefined> {
  const repository = new CharacterRepository(store());
  const character = await repository.get(id).catch(() => null);
  if (!character) return undefined;
  // Kimlik `get`ten geçti; kart okunamazsa `getIdentityCard` null verir.
  const card = await repository.getIdentityCard(id);
  const slots = card ? cardSlotsOf(card) : [];
  const items = await readGalleryItems(store(), [...slots.map((slot) => slot.itemId), ...(slots.length ? [] : character.referenceItemIds)]);
  const folder = safePart(character.name, id);
  const files = items.map((item) => {
    const slot = slots.find((entry) => entry.itemId === item.id)?.slotId;
    const file = itemFile(item, item.title ?? slot ?? item.id);
    return { ...file, name: `${folder}/${file.name}` };
  });
  // Çizgi çizimi (banka karakteri ya da bağlı çizim): yalnız çizimi olan karakter de boş inmesin.
  const vectorKey = character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);
  const drawing = vectorKey ? await store().get(vectorKey) : null;
  if (drawing) {
    files.push({ name: `${folder}/${folder}.svg`, size: drawing.byteLength, date: new Date(character.updatedAt ?? 0), async *read() { yield drawing; } });
  }
  return { name: character.name, files };
}

/**
 * Kütüphanede seçilenleri tek ZIP olarak indirir: `?ids=<kimlik>,<kimlik>`. Kimlik galeri kaydı, `video~<bölüm>` ya da
 * `character~<karakter>`tır (Kütüphane kartının `uid`'i), en çok 200 seçim. Toplam 2 GB'ı geçerse hiçbir şey yazılmadan düz cümle döner.
 */
export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) return textResponse(req, msg("api.zip.empty"), 400);
  if (ids.length > ZIP_MAX_PICKS) return textResponse(req, msg("api.zip.tooMany", { max: ZIP_MAX_PICKS }), 400);
  const entries: ZipEntry[] = [];
  const items = new Map((await readGalleryItems(store(), ids.filter((id) => !id.includes("~")))).map((item) => [item.id, item]));
  for (const id of ids) {
    const [type, value] = id.includes("~") ? id.split("~", 2) as [string, string] : ["item", id];
    const found = !ID.test(value) ? undefined
      : type === "item" ? (items.has(value) ? [itemFile(items.get(value)!, items.get(value)!.title ?? items.get(value)!.prompt ?? value)] : undefined)
        : type === "video" ? await videoFile(value).then((file) => file && [file])
          : type === "character" ? await characterFiles(value).then((result) => result && (result.files.length ? result.files : result.name))
            : undefined;
    if (!found) return textResponse(req, msg("api.zip.missing", { id }), 404);
    if (typeof found === "string") return textResponse(req, msg("api.zip.noFiles", { name: found }), 404);
    entries.push(...found);
  }
  if (entries.length > ZIP_MAX_ENTRIES) return textResponse(req, msg("api.zip.tooMany", { max: ZIP_MAX_ENTRIES }), 400);
  if (zipTooLarge(entries)) return textResponse(req, msg("api.zip.tooLarge"), 413);
  // `?check=1`: dosyalar ve boy denetlenir, ZIP yazılmaz (Kütüphane indirmeden önce sorar; hata düz cümleyle görünür).
  if (new URL(req.url).searchParams.get("check") === "1") return Response.json({ ok: true, files: entries.length, bytes: entries.reduce((sum, entry) => sum + entry.size, 0) });
  const name = `kutuphane-${new Date().toISOString().slice(0, 10)}.zip`;
  return new Response(zipStream(entries), {
    headers: { "content-type": "application/zip", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
