import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listGallery, ProjectRepo } from "@ys/pipeline/light";
import { resetStudio } from "./fakes.ts";

// Resim yükleme ucu (F9): footage ucuyla aynı güvenlik denetimleri; imza, boy, köken ve proxy kuralı.
vi.mock("server-only", () => ({}));

await vi.hoisted(async () => {
  const { tempRoot } = await import("./fakes.ts");
  process.env.YS_ROOT = tempRoot();
  delete process.env.STORE;
  delete process.env.LEDGER;
});

const server = await import("../../src/lib/server.ts");
const upload = await import("../../src/app/api/gallery/upload/route.ts");
const { proxy } = await import("../../src/proxy.ts");

const TR = { "accept-language": "tr-TR,tr;q=0.9" };
/** Çözülebilir 8×4 PNG; yalnız başlığı yazılı bir dosya artık reddedilir (aşağıda). */
const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVQImWMwTpuJFTFQTwIAbI0mQVZibO4AAAAASUVORK5CYII=", "base64"));
const send = (body: BodyInit | null, headers: Record<string, string>, query = "") =>
  upload.POST(new Request(`http://localhost:3100/api/gallery/upload${query}`, { method: "POST", body, headers: { ...TR, ...headers } }));
const errorOf = async (res: Response) => ((await res.json()) as { error: string }).error;

beforeEach(() => resetStudio());
afterEach(() => vi.restoreAllMocks());

describe("resim yükleme ucu", () => {
  it("örnek resim alanının gönderim öncesi sınırı ucun sınırıyla aynı", async () => {
    const { REF_MAX_MB } = await import("../../src/ui/kit/reference-drop.tsx");
    const { GALLERY_UPLOAD_MAX_MB } = await import("@ys/pipeline/service");
    expect(REF_MAX_MB).toBe(GALLERY_UPLOAD_MAX_MB);
  });

  it("imzası uyan PNG galeriye yazılır; cevap kayıttır, projesiz görünür", async () => {
    const res = await send(PNG, { "content-type": "image/png", "x-file-name": encodeURIComponent("klasör/Gün doğumu.png") });
    expect(res.status).toBe(200);
    const { item } = (await res.json()) as { item: { id: string; key: string; title: string; width: number; height: number; source: { projectId: string; stage: string } } };
    expect(item).toMatchObject({ title: "klasör_Gün doğumu", width: 8, height: 4, source: { projectId: "projesiz", stage: "upload" } });
    expect(await server.store().get(item.key)).toEqual(PNG);
    expect((await listGallery(server.store(), { projectless: true })).map((i) => i.id)).toContain(item.id);
  });

  it("?project= verilince o projeye, olmayan projede 404", async () => {
    const project = await new ProjectRepo(server.store()).create("Yükleme projesi");
    const ok = await send(PNG, { "content-type": "image/png", "x-file-name": "a.png" }, `?project=${project.id}`);
    expect(((await ok.json()) as { item: { source: { projectId: string } } }).item.source.projectId).toBe(project.id);
    const missing = await send(PNG, { "content-type": "image/png", "x-file-name": "a.png" }, "?project=yok-boyle");
    expect(missing.status).toBe(404);
    const bad = await send(PNG, { "content-type": "image/png", "x-file-name": "a.png" }, "?project=..%2Fx");
    expect(bad.status).toBe(400);
  });

  it("?episode= kaydı videoya ve saniyesine bağlar (kare alma, F20); olmayan video 404, bozuk saniye 400", async () => {
    await server.repo().save({ id: "vid-1", createdAt: "2026-12-23T00:00:00.000Z", input: { topic: "x" } as never, done: {}, agentCostUsd: 0 });
    const headers = { "content-type": "image/png", "x-file-name": "kare.png" };
    const res = await send(PNG, headers, "?episode=vid-1&at=12.3456");
    expect(((await res.json()) as { item: { video?: unknown } }).item.video).toEqual({ episodeId: "vid-1", atSec: 12.35 });
    expect((await send(PNG, headers, "?episode=vid-1&output=short")).status).toBe(400);
    await server.repo().save({ id: "vid-short", createdAt: "2026-12-23T00:00:00.000Z", input: { topic: "x" } as never, done: {}, agentCostUsd: 0, short: { path: "short.mp4", title: "s", scenes: [], sec: 10, at: "t" } });
    expect(((await (await send(PNG, headers, "?episode=vid-short&at=2&output=short")).json()) as { item: { video?: unknown } }).item.video).toEqual({ episodeId: "vid-short", atSec: 2, output: "short" });
    expect((await send(PNG, headers, "?episode=vid-1&output=other")).status).toBe(400);
    expect(((await (await send(PNG, headers, "?episode=vid-1")).json()) as { item: { video?: unknown } }).item.video).toEqual({ episodeId: "vid-1", atSec: 0 });
    expect((await send(PNG, headers, "?episode=yok-boyle&at=1")).status).toBe(404);
    expect((await send(PNG, headers, "?episode=vid-1&at=-1")).status).toBe(400);
    expect((await send(PNG, headers, "?episode=vid-1&at=x")).status).toBe(400);
    expect((await send(PNG, headers, "?episode=..%2Fx")).status).toBe(400);
    vi.spyOn(server.repo(), "load").mockRejectedValueOnce(new Error("disk"));
    expect((await send(PNG, headers, "?episode=vid-1")).status).toBe(500);
  });

  it("?from= kaydı o çıktıdan türemiş yazar (3D açısı, F11); olmayan kaynak 404", async () => {
    const first = (await (await send(PNG, { "content-type": "image/png", "x-file-name": "a.png" })).json()) as { item: { id: string } };
    const child = await send(PNG, { "content-type": "image/png", "x-file-name": "aci.png" }, `?from=${first.item.id}`);
    expect(((await child.json()) as { item: { parentId?: string } }).item.parentId).toBe(first.item.id);
    expect((await send(PNG, { "content-type": "image/png", "x-file-name": "aci.png" }, "?from=00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await send(PNG, { "content-type": "image/png", "x-file-name": "aci.png" }, "?from=..%2Fx")).status).toBe(404);
  });

  it("yanlış imza (PNG uzantılı HTML), izinsiz uzantı, adsız, bozuk ad ve gövdesiz istek reddedilir", async () => {
    const before = (await server.store().list("gallery/items/")).length;
    const reject = async (body: BodyInit | null, name: string | undefined) => {
      const res = await send(body, { "content-type": "image/png", ...(name === undefined ? {} : { "x-file-name": name }) });
      expect(res.status).toBe(400);
      return errorOf(res);
    };
    expect(await reject("<!doctype html><script>alert(1)</script>", "kedi.png")).toContain("Bu dosya resim değil ya da bozuk: kedi.png");
    expect(await reject(PNG.subarray(0, 40), "yarim.png")).toContain("Bu dosya resim değil ya da bozuk: yarim.png");
    expect(await reject(PNG, "kedi.svg")).toContain("kedi.svg");
    expect(await reject(PNG, "video.mp4")).toContain("video.mp4");
    expect(await reject(PNG, undefined)).toContain(": ?");
    expect(await reject(PNG, "%E0%A4%A")).toContain(": ?");
    expect(await reject(null, "a.png")).toContain("a.png");
    expect(await server.store().list("gallery/items/")).toHaveLength(before);
  });

  it("20 MB'tan büyük dosya: bildirilen boy ya da okunan gövde 413", async () => {
    const declared = await send(PNG, { "content-type": "image/png", "x-file-name": "a.png", "content-length": String(20 * 1024 * 1024 + 1) });
    expect(declared.status).toBe(413);
    expect(await errorOf(declared)).toContain("Resim çok büyük: a.png (en çok 20 MB)");
    const big = new Uint8Array(20 * 1024 * 1024 + 1);
    big.set(PNG);
    const before = (await server.store().list("gallery/items/")).length;
    const streamed = await send(big, { "content-type": "image/png", "x-file-name": "a.png" });
    expect(streamed.status).toBe(413);
    expect(await server.store().list("gallery/items/")).toHaveLength(before);
  });

  it("bildirilen boydan kısa gövde saklanmaz; depo hatası 500", async () => {
    const res = await send(PNG, { "content-type": "image/png", "x-file-name": "a.png", "content-length": "100" });
    expect(res.status).toBe(400);
    expect(await errorOf(res)).toContain(`Yükleme eksik geldi: a.png (${PNG.length}/100 bayt)`);
    vi.spyOn(server.store(), "put").mockRejectedValueOnce(new Error("disk dolu"));
    expect((await send(PNG, { "content-type": "image/png", "x-file-name": "a.png" })).status).toBe(500);
  });

  it("proxy: yalnız bu uçta ve yalnız resim türüne açar; çapraz köken ve yabancı ad reddedilir", () => {
    const call = (path: string, type: string, extra: Record<string, string> = {}) =>
      proxy(new NextRequest(`http://localhost:3100${path}`, { method: "POST", headers: { host: "localhost:3100", "content-type": type, ...extra } }));
    const passed = (r: Response) => r.headers.get("x-middleware-next") === "1";
    expect(passed(call("/api/gallery/upload", "image/png"))).toBe(true);
    expect(passed(call("/api/gallery/upload", "IMAGE/WEBP; q=1"))).toBe(true);
    expect(passed(call("/api/gallery/upload", "image/jpeg", { origin: "http://localhost:3100", "sec-fetch-site": "same-origin" }))).toBe(true);
    for (const type of ["video/mp4", "application/octet-stream", "text/html", "image/svg+xml", "multipart/form-data"]) expect(call("/api/gallery/upload", type).status).toBe(415);
    expect(call("/api/gallery/uploads", "image/png").status).toBe(415);
    expect(call("/api/gallery", "image/png").status).toBe(415);
    expect(call("/api/gallery/upload", "image/png", { origin: "http://evil.example", "sec-fetch-site": "cross-site" }).status).toBe(403);
    expect(call("/api/gallery/upload", "image/png", { "sec-fetch-site": "same-site" }).status).toBe(403);
    expect(proxy(new NextRequest("http://evil.example/api/gallery/upload", { method: "POST", headers: { host: "evil.example:3100", origin: "http://evil.example:3100", "content-type": "image/png" } })).status).toBe(403);
    // Footage ucunun kuralı değişmedi.
    expect(passed(call("/api/footage", "video/mp4"))).toBe(true);
    expect(call("/api/footage", "text/plain").status).toBe(415);
    const unknownStop = proxy(new NextRequest("http://localhost:3100/videos/ep/bogus", { headers: { host: "localhost:3100" } }));
    expect([unknownStop.status, unknownStop.headers.get("x-middleware-rewrite")]).toEqual([404, "http://localhost:3100/_not-found"]);
    // Host denetimi 404'ten önce gelir: yabancı ad bilinmeyen durakta da 403 alır.
    expect(proxy(new NextRequest("http://evil.example:3100/videos/ep/bogus", { headers: { host: "evil.example:3100" } })).status).toBe(403);
    expect(passed(proxy(new NextRequest("http://localhost:3100/videos/ep/details", { headers: { host: "localhost:3100" } })))).toBe(true);
    expect(passed(proxy(new NextRequest("http://localhost:3100/videos/ep/script", { headers: { host: "localhost:3100" } })))).toBe(true);
  });
});
