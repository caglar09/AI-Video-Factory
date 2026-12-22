/**
 * Eski biçimli kayıtlar (§7.12): 11 görselli kimlik kartı, `kind`'sız proje, tavansız foto işi ve eski otomatik
 * video projesi. Örnekler elle yazılmıştır; gerçek kayıtlardan kopyalanmaz. Bütün okuyucular bunları okur ve hiçbir
 * eski dosyanın baytı değişmez.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parsePhotoWorkInput } from "@ys/core";
import { FsAssetStore } from "@ys/storage";
import { CharacterRepository } from "../src/characters.ts";
import { membershipIndex, readMembers } from "../src/members.ts";
import { migrateEpisodes, projectDeleteImpact, projectOverview, ProjectRepo, queryGallery } from "../src/works.ts";

const at = "2026-10-01T10:00:00.000Z";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CHARACTER = "eski-karakter";

describe("eski biçimli kayıtlar", () => {
  let dir: string;
  let store: FsAssetStore;
  const write = (key: string, value: unknown) => store.put(key, new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value, null, 2)));

  /** Depodaki her dosyanın içeriği; yeniden kurulan türetilmiş galeri indeksi dışında. */
  async function snapshot(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const key of (await store.list("")).sort()) {
      if (key === "gallery/index.json" || key.startsWith(".store-cas")) continue;
      out[key] = Buffer.from((await store.get(key))!).toString("base64");
    }
    return out;
  }

  const item = async (n: number, projectId: string, workId: string, extra: object = {}) => {
    const key = `gallery/blobs/${String(n).padStart(64, "a")}.png`;
    await write(key, "png");
    await write(`gallery/items/${uuid(n)}.json`, {
      id: uuid(n), media: "image", key, mimeType: "image/png", bytes: 3, characterIds: [], tags: [], createdAt: at,
      source: { kind: "photo", projectId, workId, stage: "generate" }, ...extra,
    });
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "ys-compat-"));
    store = new FsAssetStore(dir);

    // `kind`'sız, "Genel" adlı proje ve bütçe tavanı olmayan, `draws` yerine yalnız `attempts` taşıyan foto işi.
    await write("projects/genel-1/project.json", { id: "genel-1", name: "Genel", createdAt: at });
    await write("projects/genel-1/works/foto-1/state.json", {
      id: "foto-1", projectId: "genel-1", kind: "photo", createdAt: at, done: { brief: at }, approved: {}, stats: {},
      input: {
        prompt: "Kırmızı bisiklet",
        photoOutputs: [{ index: 0, prompt: "Kırmızı bisiklet", fileKey: "assets/x.png", mimeType: "image/png", providerId: "fake", costMicros: 0, cacheHit: false, attempts: 3, passed: false }],
      },
    });
    await item(1, "genel-1", "foto-1", { title: "Bisiklet" });

    // 11 görselli eski kimlik kartı: 3 açı, 4 ifade, 4 poz.
    await write(`library/characters/${CHARACTER}/character.json`, {
      id: CHARACTER, name: "Ada", description: "kısa saç", source: { type: "studio" }, identityCardId: "kart-1",
    });
    const part = (prefix: string, from: number) => Array.from({ length: 4 }, (_, i) => ({ id: `${prefix}${i}`, label: `${prefix} ${i}`, itemId: uuid(from + i) }));
    await write(`library/characters/${CHARACTER}/identity-card.json`, {
      id: "kart-1", characterId: CHARACTER, status: "ready", createdAt: at, updatedAt: at,
      views: { front: uuid(10), side: uuid(11), back: uuid(12) },
      expressions: part("ifade", 13),
      poses: part("poz", 17),
    });
    for (let n = 10; n <= 20; n++) await item(n, "genel-1", "kart-isi", { characterIds: [CHARACTER] });

    // Eski otomatik video projeleri: biri `kind` işaretli, biri yalnız işinden tanınır.
    for (const [id, kind] of [["oto-isaretli", "auto-video"], ["oto-eski", undefined]] as const) {
      await write(`projects/${id}/project.json`, { id, name: `Video ${id}`, createdAt: at, ...(kind ? { kind } : {}) });
      await write(`projects/${id}/works/video-${id}/state.json`, {
        id: `video-${id}`, projectId: id, kind: "video", createdAt: at, done: {}, approved: {}, stats: {},
        input: { episodeId: `bolum-${id}`, preset: "youtube", characterIds: [], projectCreatedForEpisode: true },
      });
      await write(`episodes/bolum-${id}/state.json`, { id: `bolum-${id}`, createdAt: at, done: {}, input: { topic: "Eski", lang: "tr" }, agentCostUsd: 0 });
    }

    // Sürüm 1 galeri indeksi.
    await write("gallery/index.json", { version: 1, items: [{ id: uuid(1), kind: "photo", projectId: "genel-1", characterIds: [], status: "completed", createdAt: at, searchText: "bisiklet" }] });
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("bütün okuyucular okur ve hiçbir eski dosyanın baytı değişmez", async () => {
    const before = await snapshot();
    const repo = new ProjectRepo(store);

    expect((await repo.list()).map((project) => project.id).sort()).toEqual(["genel-1", "oto-eski", "oto-isaretli"]);
    expect((await repo.get("genel-1"))?.name).toBe("Genel");
    expect((await repo.listWorks("genel-1")).map((work) => work.id)).toEqual(["foto-1"]);
    const photo = (await repo.getWork("genel-1", "foto-1"))!;
    expect(parsePhotoWorkInput(photo.input)).toMatchObject({ prompt: "Kırmızı bisiklet", mode: "single" });
    expect(await readMembers(store, "genel-1")).toEqual({ version: 1, added: [], removed: [] });

    const characters = new CharacterRepository(store);
    expect((await characters.get(CHARACTER))?.name).toBe("Ada");
    expect((await characters.list()).map((character) => character.id)).toContain(CHARACTER);
    const card = (await characters.getIdentityCard(CHARACTER))!;
    expect(Object.keys(card.views).length + card.expressions.length + card.poses.length).toBe(11);

    // "Genel" sıradan projedir; iki otomatik proje listede yoktur, videoları projesizdedir.
    const overview = await projectOverview(store);
    expect(overview.projects.map((row) => row.project.id)).toEqual(["genel-1"]);
    expect(overview.loose.works.map((work) => work.id).sort()).toEqual(["video-oto-eski", "video-oto-isaretli"]);
    expect(overview.inbox).toMatchObject({ project: { id: "projesiz" }, totalWorks: 2 });
    expect((await membershipIndex(store)).workProjects(photo)).toEqual(["genel-1"]);

    expect((await queryGallery(store)).total).toBe(12);
    expect((await queryGallery(store, { projectId: "genel-1" })).total).toBe(12);
    expect((await queryGallery(store, { projectId: "projesiz" })).total).toBe(0);
    // Sürüm 1 indeks yeni alanlarla yeniden kurulur; yalnız türetilmiş dosyadır.
    const index = JSON.parse(new TextDecoder().decode((await store.get("gallery/index.json"))!)) as { version: number };
    expect(index.version).toBe(2);

    // İki üretim: foto işi ve kayıt dosyası olmayan kart işinin görselleri. Karakterin kartı görselleri korur.
    expect(await projectDeleteImpact(store, "genel-1")).toMatchObject({ keep: { moved: 2 }, withWorks: { deleted: 1, shared: 1 } });
    expect(await migrateEpisodes(store, { dryRun: true })).toMatchObject({ linkedEpisodes: 0 });

    expect(await snapshot()).toEqual(before);
  });
});
