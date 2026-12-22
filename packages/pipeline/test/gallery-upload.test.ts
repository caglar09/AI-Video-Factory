import { describe, expect, it } from "vitest";
import { isLocalizedError } from "@ys/core";
import { GALLERY_UPLOAD_MAX_MB, imageSize, isGalleryUploadExt, storeGalleryUpload } from "../src/gallery-upload.ts";
import { isItemMember, readMembers } from "../src/members.ts";
import { listGallery, ProjectRepo } from "../src/works.ts";

class FakeStore {
  files = new Map<string, Uint8Array>();
  async put(key: string, bytes: Uint8Array): Promise<string> { this.files.set(key, bytes.slice()); return key; }
  async get(key: string): Promise<Uint8Array | null> { return this.files.get(key)?.slice() ?? null; }
  async list(prefix: string): Promise<string[]> { return [...this.files.keys()].filter((key) => key.startsWith(prefix)); }
  async delete(key: string): Promise<void> { this.files.delete(key); }
  async compareAndSwap(key: string, expected: Uint8Array | null, bytes: Uint8Array): Promise<boolean> {
    const current = this.files.get(key) ?? null;
    if (current?.toString() !== expected?.toString()) return false;
    this.files.set(key, bytes.slice());
    return true;
  }
}

/** Başlığı yazılı en küçük örnekler: PNG IHDR, JPEG SOF0 (önünde APP0), üç WebP biçimi. */
const png = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
};
const jpeg = (w: number, h: number, marker = 0xc0) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc4, 0, 2, 0xff, marker, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0]);
const riff = (chunk: string, body: number[]) => new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP"), ...Buffer.from(chunk), ...body]);

describe("imageSize", () => {
  it("PNG, JPEG ve üç WebP biçiminin boyunu başlıktan okur", () => {
    expect(imageSize(png(640, 360), "png")).toEqual({ width: 640, height: 360 });
    expect(imageSize(jpeg(1024, 768), "jpg")).toEqual({ width: 1024, height: 768 });
    expect(imageSize(jpeg(300, 200, 0xc2), "jpeg")).toEqual({ width: 300, height: 200 });
    // VP8: 10 bayt çerçeve başı, sonra 14 bitlik genişlik ve yükseklik.
    expect(imageSize(riff("VP8 ", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x80, 0x02, 0x68, 0x01]), "webp")).toEqual({ width: 640, height: 360 });
    // VP8L: imza baytından sonra 14+14 bit, değer - 1.
    const l = (640 - 1) | ((360 - 1) << 14);
    expect(imageSize(riff("VP8L", [0, 0, 0, 0, 0x2f, l & 255, (l >> 8) & 255, (l >> 16) & 255, (l >> 24) & 255]), "webp")).toEqual({ width: 640, height: 360 });
    expect(imageSize(riff("VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 0x7f, 0x02, 0, 0x67, 0x01, 0]), "webp")).toEqual({ width: 640, height: 360 });
  });

  it("okunamayan başlıkta boyut yok", () => {
    expect(imageSize(png(0, 10), "png")).toBeUndefined();
    expect(imageSize(png(10, 10).subarray(0, 20), "png")).toBeUndefined();
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]), "jpg")).toBeUndefined();
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), "jpg")).toBeUndefined();
    expect(imageSize(riff("VP8 ", [0]), "webp")).toBeUndefined();
    expect(imageSize(riff("VP8L", [0]), "webp")).toBeUndefined();
    expect(imageSize(riff("VP8X", [0]), "webp")).toBeUndefined();
    expect(imageSize(riff("ALPH", [0]), "webp")).toBeUndefined();
  });

  it("izinli uzantılar yalnız resim", () => {
    expect(["png", "jpg", "jpeg", "webp", "gif", "html", "constructor"].map(isGalleryUploadExt)).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("storeGalleryUpload", () => {
  it("projesiz resim: kayıt yükleme işaretli, boyutlu, adı uzantısız başlık", async () => {
    const store = new FakeStore();
    const item = await storeGalleryUpload(store as never, { name: "klasör/alt\\Gün doğumu.PNG", bytes: png(64, 32) });
    expect(item).toMatchObject({ media: "image", mimeType: "image/png", width: 64, height: 32, title: "klasör_alt_Gün doğumu", tags: ["upload"], characterIds: [] });
    expect(item.source).toMatchObject({ kind: "photo", projectId: "projesiz", stage: "upload" });
    expect(item.source.workId).toMatch(/^upload-[0-9a-f]{8}-[0-9a-f]{4}$/);
    expect(item.key).toMatch(/^gallery\/blobs\/[0-9a-f]{64}\.png$/);
    expect((await listGallery(store as never, { projectless: true })).map((i) => i.id)).toEqual([item.id]);
    // "none" ve "projesiz" de projesizdir; adı yalnız uzantıysa ad kalır.
    expect((await storeGalleryUpload(store as never, { name: ".webp", bytes: riff("VP8X", [0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0]), projectId: "none" })).title).toBe(".webp");
    expect((await storeGalleryUpload(store as never, { name: "a.jpeg", bytes: jpeg(2, 2), projectId: "projesiz" })).source.projectId).toBe("projesiz");
  });

  it("proje verilince o projenin üyesidir", async () => {
    const store = new FakeStore();
    const project = await new ProjectRepo(store as never).create("Ada");
    const item = await storeGalleryUpload(store as never, { name: "a.jpg", bytes: jpeg(4, 4), projectId: project.id });
    expect(item.source.projectId).toBe(project.id);
    expect(isItemMember(project, await readMembers(store as never, project.id), item)).toBe(true);
  });

  it("imzası uymayan (PNG uzantılı HTML), izinsiz uzantı, büyük dosya ve olmayan proje reddedilir", async () => {
    const store = new FakeStore();
    const fail = async (params: Parameters<typeof storeGalleryUpload>[1]) => storeGalleryUpload(store as never, params).then(() => undefined, (e: unknown) => e as Error & { ysHttpStatus?: number });
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
    const typed = await fail({ name: "kedi.png", bytes: html });
    expect(isLocalizedError(typed) && typed.text.key).toBe("api.upload.type");
    expect(isLocalizedError(await fail({ name: "anim.gif", bytes: png(1, 1) })) ).toBe(true);
    expect(((await fail({ name: "", bytes: png(1, 1) })) as unknown as { text: { params: { name: string } } }).text.params.name).toBe("?");
    const big = new Uint8Array(GALLERY_UPLOAD_MAX_MB * 1024 * 1024 + 1);
    big.set(png(1, 1));
    const large = await fail({ name: "b.png", bytes: big });
    expect([isLocalizedError(large) && large.text.key, large!.ysHttpStatus]).toEqual(["api.upload.tooLarge", 413]);
    const missing = await fail({ name: "c.png", bytes: png(1, 1), projectId: "yok" });
    expect([isLocalizedError(missing) && missing.text.key, missing!.ysHttpStatus]).toEqual(["err.work.projectMissing", 404]);
    const project = await new ProjectRepo(store as never).create("Silinen");
    await store.put(`projects/${project.id}/project.json`, new TextEncoder().encode(JSON.stringify({ ...project, deletedAt: "2026-12-22T00:00:00.000Z" })));
    expect((await fail({ name: "d.png", bytes: png(1, 1), projectId: project.id }))!.ysHttpStatus).toBe(404);
    // Yalnız proje kaydı var: reddedilen hiçbir resim yazılmadı.
    expect([...store.files.keys()]).toEqual([`projects/${project.id}/project.json`]);
  });
});
