import { describe, expect, it } from "vitest";
import { isLocalizedError } from "@ys/core";
import sharp from "sharp";
import { decodedSize, GALLERY_UPLOAD_MAX_MB, isGalleryUploadExt, storeGalleryUpload } from "../src/gallery-upload.ts";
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

/** Gerçek, çözülebilir küçük resimler (sharp ile yerelde üretilir; servis çağrısı yok). */
const solid = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#336699" } });
const png = (w: number, h: number) => solid(w, h).png().toBuffer().then((b) => new Uint8Array(b));
const jpeg = (w: number, h: number) => solid(w, h).jpeg().toBuffer().then((b) => new Uint8Array(b));
const webp = (w: number, h: number) => solid(w, h).webp().toBuffer().then((b) => new Uint8Array(b));

describe("decodedSize", () => {
  it("PNG, JPEG ve WebP'yi çözer; boy çözücüden, EXIF yönüyle", async () => {
    expect(await decodedSize(await png(640, 360))).toEqual({ width: 640, height: 360 });
    expect(await decodedSize(await jpeg(300, 200))).toEqual({ width: 300, height: 200 });
    expect(await decodedSize(await webp(64, 32))).toEqual({ width: 64, height: 32 });
    // Yön 6 (90° döndür): kayda gösterilen boy yazılır.
    const turned = new Uint8Array(await solid(40, 10).jpeg().withMetadata({ orientation: 6 }).toBuffer());
    expect(await decodedSize(turned)).toEqual({ width: 10, height: 40 });
  });

  it("imzası doğru ama içi bozuk ya da yarım resim çözülemez", async () => {
    const good = await png(300, 200);
    expect(await decodedSize(good.subarray(0, 40))).toBeUndefined();
    const broken = good.slice();
    for (let i = 40; i < broken.length - 12; i++) broken[i]! ^= 0x55;
    expect(await decodedSize(broken)).toBeUndefined();
    const half = await jpeg(300, 200);
    expect(await decodedSize(half.subarray(0, half.length >> 1))).toBeUndefined();
  });

  it("izinli uzantılar yalnız resim", () => {
    expect(["png", "jpg", "jpeg", "webp", "gif", "html", "constructor"].map(isGalleryUploadExt)).toEqual([true, true, true, true, false, false, false]);
  });
});

describe("storeGalleryUpload", () => {
  it("projesiz resim: kayıt yükleme işaretli, boyutlu, adı uzantısız başlık", async () => {
    const store = new FakeStore();
    const item = await storeGalleryUpload(store as never, { name: "klasör/alt\\Gün doğumu.PNG", bytes: await png(64, 32) });
    expect(item).toMatchObject({ media: "image", mimeType: "image/png", width: 64, height: 32, title: "klasör_alt_Gün doğumu", tags: ["upload"], characterIds: [] });
    expect(item.source).toMatchObject({ kind: "photo", projectId: "projesiz", stage: "upload" });
    expect(item.source.workId).toMatch(/^upload-[0-9a-f]{8}-[0-9a-f]{4}$/);
    expect(item.key).toMatch(/^gallery\/blobs\/[0-9a-f]{64}\.png$/);
    expect((await listGallery(store as never, { projectless: true })).map((i) => i.id)).toEqual([item.id]);
    // "none" ve "projesiz" de projesizdir; adı yalnız uzantıysa ad kalır.
    expect((await storeGalleryUpload(store as never, { name: ".webp", bytes: await webp(2, 2), projectId: "none" })).title).toBe(".webp");
    expect((await storeGalleryUpload(store as never, { name: "a.jpeg", bytes: await jpeg(2, 2), projectId: "projesiz" })).source.projectId).toBe("projesiz");
  });

  it("kaynak çıktı verilince kayıt ondan türemiş yazılır; olmayan ya da bozuk kaynak 404 (F11)", async () => {
    const store = new FakeStore();
    const parent = await storeGalleryUpload(store as never, { name: "model.png", bytes: await png(4, 4) });
    expect((await storeGalleryUpload(store as never, { name: "aci.png", bytes: await png(5, 5), parentId: parent.id })).parentId).toBe(parent.id);
    for (const parentId of ["00000000-0000-4000-8000-000000000000", "../x"]) {
      const error = (await storeGalleryUpload(store as never, { name: "aci.png", bytes: await png(6, 6), parentId }).catch((e: unknown) => e)) as Error & { ysHttpStatus?: number };
      expect([isLocalizedError(error) && error.text.key, error.ysHttpStatus]).toEqual(["api.upload.parentMissing", 404]);
    }
    const broken = { ...store, get: async () => { throw new Error("disk"); } };
    const error = await storeGalleryUpload(Object.assign(new FakeStore(), { get: broken.get }) as never, { name: "aci.png", bytes: await png(6, 6), parentId: parent.id }).catch((e: unknown) => e as Error);
    expect(isLocalizedError(error) && error.text.key).toBe("api.upload.parentMissing");
  });

  it("proje verilince o projenin üyesidir", async () => {
    const store = new FakeStore();
    const project = await new ProjectRepo(store as never).create("Ada");
    const item = await storeGalleryUpload(store as never, { name: "a.jpg", bytes: await jpeg(4, 4), projectId: project.id });
    expect(item.source.projectId).toBe(project.id);
    expect(isItemMember(project, await readMembers(store as never, project.id), item)).toBe(true);
  });

  it("imzası uymayan (PNG uzantılı HTML), içi bozuk, izinsiz uzantı, büyük dosya ve olmayan proje reddedilir", async () => {
    const store = new FakeStore();
    const fail = async (params: Parameters<typeof storeGalleryUpload>[1]) => storeGalleryUpload(store as never, params).then(() => undefined, (e: unknown) => e as Error & { ysHttpStatus?: number });
    const html = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
    const typed = await fail({ name: "kedi.png", bytes: html });
    expect(isLocalizedError(typed) && typed.text.key).toBe("api.upload.type");
    // İmza doğru, içi yarım: galeride kırık resim olurdu.
    const cut = await fail({ name: "yarim.png", bytes: (await png(300, 200)).subarray(0, 40) });
    expect([isLocalizedError(cut) && cut.text.key, cut!.ysHttpStatus]).toEqual(["api.upload.type", undefined]);
    expect(isLocalizedError(await fail({ name: "anim.gif", bytes: await png(1, 1) })) ).toBe(true);
    expect(((await fail({ name: "", bytes: await png(1, 1) })) as unknown as { text: { params: { name: string } } }).text.params.name).toBe("?");
    const big = new Uint8Array(GALLERY_UPLOAD_MAX_MB * 1024 * 1024 + 1);
    big.set(await png(1, 1));
    const large = await fail({ name: "b.png", bytes: big });
    expect([isLocalizedError(large) && large.text.key, large!.ysHttpStatus]).toEqual(["api.upload.tooLarge", 413]);
    const missing = await fail({ name: "c.png", bytes: await png(1, 1), projectId: "yok" });
    expect([isLocalizedError(missing) && missing.text.key, missing!.ysHttpStatus]).toEqual(["err.work.projectMissing", 404]);
    const project = await new ProjectRepo(store as never).create("Silinen");
    await store.put(`projects/${project.id}/project.json`, new TextEncoder().encode(JSON.stringify({ ...project, deletedAt: "2026-12-22T00:00:00.000Z" })));
    expect((await fail({ name: "d.png", bytes: await png(1, 1), projectId: project.id }))!.ysHttpStatus).toBe(404);
    // Yalnız proje kaydı var: reddedilen hiçbir resim yazılmadı.
    expect([...store.files.keys()]).toEqual([`projects/${project.id}/project.json`]);
  });
});
