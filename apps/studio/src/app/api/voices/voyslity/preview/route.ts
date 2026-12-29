import { store } from "../../../../../lib/server";
import { voicePreview } from "../../../../../lib/voyslity-voices";

/*
 * Sesin hazır örneği (ücretsiz). Tarayıcı üçüncü tarafa bağlanmaz ve adres gönderemez: yalnız ses kimliği. Tarayıcının
 * ses oynatıcısı parça (Range) isteyebilir; Safari bunu şart koşar.
 */
export async function GET(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const sound = await voicePreview(new URL(req.url).searchParams.get("id") ?? "", { store: store(), fetch });
  if (!sound) return new Response(null, { status: 404 });
  const size = sound.bytes.byteLength;
  const headers = { "content-type": sound.mimeType, "cache-control": "private, max-age=3600", "accept-ranges": "bytes", "x-content-type-options": "nosniff" };
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (!range) return new Response(sound.bytes.slice(), { headers: { ...headers, "content-length": String(size) } });
  const start = Number(range[1]);
  const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  return new Response(sound.bytes.slice(start, end + 1), { status: 206, headers: { ...headers, "content-range": `bytes ${start}-${end}/${size}`, "content-length": String(end - start + 1) } });
}
