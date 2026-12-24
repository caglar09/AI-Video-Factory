// Karakter kurma (06) ve görünüm onayı (07): sayfa verisi, adım yönlendirmesi ve ad/tarif rotası (F15).
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";
import { acquireLockForKey, addGalleryItem, CHARACTER_BANK_ID, CharacterRepository, ProjectRepo, type WorkState } from "@ys/pipeline/light";
import { FsAssetStore, putJson } from "@ys/storage";
import type { CharacterBuild } from "../../src/lib/character-build-types.ts";

const fake = vi.hoisted(() => ({
  store: undefined as unknown,
  jobs: new Map<string, { status: string; bankForm?: { characterId: string } }>(),
  summaries: undefined as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => ({ get: () => null }) }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error(`NEXT_REDIRECT:${url}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));
vi.mock("../../src/lib/server", () => ({
  store: () => fake.store,
  repo: () => ({ summaries: async () => (fake.summaries as () => unknown)() }),
  getJob: (id: string) => fake.jobs.get(id),
}));

const { loadCharacterBuild } = await import("../../src/lib/character-build.ts");
const DetailPage = (await import("../../src/app/characters/[id]/page.tsx")).default;
const BuildPage = (await import("../../src/app/characters/[id]/build/page.tsx")).default;
const { PATCH } = await import("../../src/app/api/characters/studio/[id]/route.ts");

let root = "";
let store: FsAssetStore;
let characters: CharacterRepository;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ys-character-build-"));
  store = new FsAssetStore(root);
  fake.store = store;
  fake.jobs.clear();
  fake.summaries = () => ({ episodes: [] });
  characters = new CharacterRepository(store);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const picture = (title?: string, kind: "photo" | "character" = "character") => addGalleryItem(store, new TextEncoder().encode(`${kind}-${title ?? Math.random()}`), {
  media: "image", mimeType: "image/png", source: { kind, projectId: "p", workId: "w", stage: "generate" }, ...(title ? { title } : {}), characterIds: [], tags: [],
});
const load = async (id: string) => (await loadCharacterBuild(id, "tr")) as CharacterBuild;
const boxOf = (build: CharacterBuild, slotId: string) => build.boxes.find((box) => box.slotId === slotId)!;
const requested = (build: CharacterBuild) => build.boxes.filter((box) => box.requested).map((box) => box.slotId);
const slot = (slotId: string, group: "direction" | "expression" | "pose" | "custom", itemId: string, extra: Record<string, unknown> = {}) => ({ slotId, group, label: slotId, itemId, ...extra });
const card = (characterId: string, slots: ReturnType<typeof slot>[], extra: Record<string, unknown> = {}) => characters.saveIdentityCard(characterId, {
  id: "card", characterId, views: {}, expressions: [], poses: [], status: "draft", slots, createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z", ...extra,
} as never);

/** Karakter işini doğrudan yazar; `createdAt` sırayı belirler. */
async function addWork(characterId: string, input: Record<string, unknown>, patch: Partial<WorkState> = {}, projectName = "Proje"): Promise<WorkState> {
  const projects = new ProjectRepo(store);
  const project = await projects.create(projectName);
  const work = { ...await projects.createWork(project.id, "character", { characterId, ...input }), ...patch };
  await projects.saveWork(work);
  return work;
}

describe("sayfa verisi", () => {
  it("eski karttaki kutusuz görünümler de onayla birlikte gönderilmek üzere sayfaya gelir", async () => {
    const { id } = await characters.create({ name: "Eski", description: "d" });
    await characters.saveIdentityCard(id, {
      id: "card", characterId: id, views: { front: "f" }, expressions: [{ id: "e0", label: "e0", itemId: "gulus" }], poses: [], status: "draft", createdAt: "2026-12-23T00:00:00.000Z", updatedAt: "2026-12-23T00:00:00.000Z",
    } as never);
    const build = await load(id);
    expect(build.hiddenItems).toEqual(["gulus"]);
  });

  it("olmayan karakterde boş döner", async () => {
    expect(await loadCharacterBuild("yok", "tr")).toBeNull();
  });

  it("yeni karakter: on iki boş kutu, örnek fotoğraf resim olur; bölüm listesi okunamazsa da açılır", async () => {
    const photo = await picture("Portre", "photo");
    const untitled = await picture(undefined, "photo");
    const { id } = await characters.create({ name: "Evliya", description: "Sarıklı", stylePack: "flat-explainer" });
    await characters.update(id, { referenceItemIds: [photo.id] });
    fake.summaries = () => { throw new Error("bozuk"); };
    const build = await load(id);
    expect(build.boxes).toHaveLength(12);
    expect(build).toMatchObject({ name: "Evliya", description: "Sarıklı", stylePack: "flat-explainer", candidates: [], hasCard: false, usable: false, approved: false, vector: "none", drawn: false, image: photo.key, references: [photo.id], series: [], seriesChoices: [] });
    expect(build.work).toBeUndefined();
    expect(build.front).toBeUndefined();
    expect(build.referenceChoices).toEqual(expect.arrayContaining([{ id: photo.id, title: "Portre" }, { id: untitled.id }]));
    expect(requested(build)).toEqual([]);
  });

  it("karttan kutular: kusur ekran dilinde, kabul edilen işaretli, silinmiş görsel resimsiz; özel görünümler sonda", async () => {
    const [front, back, custom] = [await picture("on"), await picture("arka"), await picture("ozel")];
    const { id } = await characters.create({ name: "Mira", description: "" });
    const issue = { code: "low_score", text: msg("log.identity.weak", { shot: "s", score: 3 }) };
    await card(id, [
      slot("front", "direction", front.id),
      slot("back", "direction", back.id, { issues: [issue] }),
      slot("left", "direction", "silinmis", { issues: [issue], acceptedAt: "2026-12-23T00:00:00.000Z" }),
      slot("custom-1", "custom", custom.id, { label: "At üstünde", description: "at üstünde, profilden" }),
    ], { approvedAt: "2026-12-23T00:00:00.000Z" });
    const build = await load(id);
    expect(build.front).toEqual({ itemId: front.id, image: front.key });
    expect(build.candidates).toEqual([{ itemId: front.id, image: front.key }]);
    expect(build).toMatchObject({ hasCard: true, usable: true, approved: true, image: front.key });
    expect(boxOf(build, "back")).toMatchObject({ image: back.key, accepted: false });
    expect(boxOf(build, "back").reasons[0]).toContain("s");
    expect(boxOf(build, "left")).toMatchObject({ itemId: "silinmis", accepted: true });
    expect(boxOf(build, "left").image).toBeUndefined();
    expect(build.boxes.at(-1)).toMatchObject({ slotId: "custom-1", group: "custom", label: "At üstünde", description: "at üstünde, profilden" });
  });

  it("çizgi çizimi olan karakter: resim çizim olur, seri yüzü ve seri önerileri gelir", async () => {
    const { id } = await characters.create({ name: "Ada", description: "" });
    const key = `library/vector/character/${"a".repeat(32)}.svg`;
    await store.put(key, new TextEncoder().encode("<svg/>"));
    await putJson(store, `${key}.json`, {
      check: { kind: "character", name: "Ada", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
      identity: { name: "Ada", description: "", artStyle: "a", lineStyle: "outline", episodes: [], mascotOf: ["Masal"] },
    });
    await characters.linkVector(id, key);
    fake.summaries = () => ({ episodes: [{ series: "masal" }, { series: "Uzay" }, { series: "uzay " }].map((input, i) => ({ id: `e${i}`, input, createdAt: "2026-12-23T00:00:00.000Z", shots: 0, done: {}, approved: {} })) });
    const build = await load(id);
    expect(build).toMatchObject({ vector: "ready", drawn: true, image: key, libraryId: "a".repeat(32), series: ["Masal"] });
    expect(build.seriesChoices.map((name) => name.trim().toLowerCase())).toEqual(["uzay"]);
    // Yalnız kitaplıkta duran karakter de aynı ekranla açılır.
    expect(await load("a".repeat(32))).toMatchObject({ name: "Ada", vector: "ready", hasCard: false, libraryId: "a".repeat(32) });
  });

  it("süren ve hata veren çizim bildirilir", async () => {
    const { id } = await characters.create({ name: "John", description: "" });
    fake.jobs.set(CHARACTER_BANK_ID, { status: "running", bankForm: { characterId: id } });
    expect(await load(id)).toMatchObject({ vector: "drawing" });
    fake.jobs.set(CHARACTER_BANK_ID, { status: "error", bankForm: { characterId: id } });
    expect(await load(id)).toMatchObject({ vector: "none", drawingError: true });
    fake.jobs.set(CHARACTER_BANK_ID, { status: "error", bankForm: { characterId: "baska" } });
    expect((await load(id)).drawingError).toBeUndefined();
  });

  it("işlerden süren olan, yoksa en yenisi seçilir; canlı kilit süren sayılır", async () => {
    const { id } = await characters.create({ name: "Mira", description: "" });
    const old = await addWork(id, { slots: ["right"] }, { createdAt: "2026-12-01T00:00:00.000Z" }, "Eski");
    const recent = await addWork(id, { slots: ["back"] }, { createdAt: "2026-12-02T00:00:00.000Z", waitingFor: "views" }, "Yeni");
    await addWork("baska", { slots: [] }, {}, "Başka");
    expect((await load(id)).work).toMatchObject({ id: recent.id, projectId: recent.projectId, state: "waiting", gate: "views", drawingMain: false });
    const release = await acquireLockForKey(store, `${old.projectId}/${old.id}`, `projects/${old.projectId}/works/${old.id}/lock`);
    expect((await load(id)).work).toMatchObject({ id: old.id, state: "running" });
    await release();
    // Kilidi okunamayan iş listeyi düşürmez.
    await store.put(`projects/${old.projectId}/works/${old.id}/lock`, new TextEncoder().encode("bozuk"));
    expect((await load(id)).work).toMatchObject({ id: recent.id });
  });

  it("bekleyen işin model seçimi tahmin için ekrana verilir", async () => {
    const { id } = await characters.create({ name: "Mira", description: "" });
    await addWork(id, { slots: [] });
    expect((await load(id)).work!.engine).toEqual({ tier: "economy" });
    await addWork(id, { slots: [], tier: "premium", providerId: "fal:x", fallbackProviderIds: ["openai:y"] }, { createdAt: "2027-01-01T00:00:00.000Z" }, "Yeni");
    expect((await load(id)).work!.engine).toEqual({ tier: "premium", providerId: "fal:x", fallbackProviderIds: ["openai:y"] });
  });

  it("ana resim adayları çizilirken bildirilir", async () => {
    const [a, b] = [await picture("a"), await picture("b")];
    const { id } = await characters.create({ name: "Mira", description: "" });
    const work = await addWork(id, { slots: [] });
    fake.jobs.set(work.id, { status: "running" });
    expect((await load(id)).work).toMatchObject({ state: "running", drawingMain: true });
    const set = async (input: Record<string, unknown>) => {
      await new ProjectRepo(store).saveWork({ ...work, input: { characterId: id, slots: [], ...input } });
      return load(id);
    };
    const half = await set({ mainTarget: 2, mainCandidates: [a.id] });
    expect(half.work!.drawingMain).toBe(true);
    expect(half.candidates).toEqual([{ itemId: a.id, image: a.key }]);
    expect((await set({ mainTarget: 2, mainCandidates: [a.id, b.id, "silinmis"] })).work!.drawingMain).toBe(false);
    expect((await set({ mainItemId: a.id })).work!.drawingMain).toBe(false);
  });

  it("istenmiş kutular: incelenmemiş işte istenenler ve yeniden çizilecekler, eski kutusuz işte on ikisi, incelenmişte hiçbiri", async () => {
    const [front, back] = [await picture("on"), await picture("arka")];
    const { id } = await characters.create({ name: "Mira", description: "" });
    await card(id, [slot("front", "direction", front.id), slot("back", "direction", back.id)]);
    const custom = { slotId: "custom-1", label: "Profil" };
    const second = { slotId: "custom-2", label: "Sırttan" };
    const work = await addWork(id, { slots: ["back", "right", "custom-1"], redraw: { back: { note: "daha net" }, front: {} }, customSlots: [second, custom] });
    let build = await load(id);
    expect(requested(build)).toEqual(["right", "back", "custom-1"]);
    expect(boxOf(build, "custom-1")).toMatchObject({ label: "Profil", requested: true });
    expect(build.boxes.slice(-2).map((box) => box.slotId)).toEqual(["custom-1", "custom-2"]);
    const projects = new ProjectRepo(store);
    await projects.saveWork({ ...work, input: { characterId: id } });
    expect(requested(await load(id))).toHaveLength(10);
    // Onaydan sonra yeniden açılan iş: eski onay kaydı durur, istenen kutular yine bildirilir.
    await projects.saveWork({ ...work, approved: { review: "2026-12-23T00:00:00.000Z" } });
    expect(requested(await load(id))).toEqual(["right", "back", "custom-1"]);
    await projects.saveWork({ ...work, done: { review: "2026-12-23T00:00:00.000Z" } });
    expect(requested(await load(id))).toEqual([]);
    // Okunamayan girdi ekranı düşürmez.
    await projects.saveWork({ ...work, input: { characterId: id, slots: "bozuk" } });
    build = await load(id);
    expect(build.work!.id).toBe(work.id);
    expect(build.boxes).toHaveLength(12);
  });

  it("hata tek cümleyle, harcama sorusu tutarıyla gelir", async () => {
    const { id } = await characters.create({ name: "Mira", description: "" });
    const work = await addWork(id, { slots: [] }, { lastError: { stage: "generate", message: "bilinmeyen", at: "2026-12-23T00:00:00.000Z" } });
    const failed = (await load(id)).work!;
    expect(failed.state).toBe("error");
    expect(failed.error).toBeTruthy();
    const projects = new ProjectRepo(store);
    // Deneme kaydı okunamasa da hata cümlesi gelir.
    mkdirSync(join(root, "projects", work.projectId, "works", work.id, "attempts.json"), { recursive: true });
    expect((await load(id)).work!.error).toBeTruthy();
    const costRequest = { usd: 0.4, ceilingUsd: 0.5, spentUsd: 0, providerId: "fal:x", unknownProviders: [], at: "2026-12-23T00:00:00.000Z" };
    await projects.saveWork({ ...work, lastError: undefined, waitingFor: "cost", costRequest });
    expect((await load(id)).work).toMatchObject({ state: "waiting", gate: "cost", cost: costRequest });
    await projects.saveWork({ ...work, lastError: undefined, waitingFor: "cost" });
    expect((await load(id)).work!.cost).toBeUndefined();
  });
});

describe("sayfalar", () => {
  const props = <T,>(element: unknown) => (element as ReactElement<T>).props;
  const args = (id: string, query?: Record<string, string>) => ({ params: Promise.resolve({ id }), ...(query ? { searchParams: Promise.resolve(query) } : {}) });

  it("07: veri, dönüş isteği ve uyarı ekrana verilir; olmayan karakter bulunamadı", async () => {
    const { id } = await characters.create({ name: "Mira", description: "" });
    const plain = props<{ build: CharacterBuild; ret?: unknown; notice?: string; extras: ReactElement<{ usageUrl: string }> }>(await DetailPage(args(id)));
    expect(plain.build.id).toBe(id);
    expect(plain.ret).toBeUndefined();
    expect(plain.notice).toBeUndefined();
    expect(plain.extras.props.usageUrl).toBe(`/api/characters/studio/${id}/usage`);
    const back = props<{ ret?: unknown; notice?: string }>(await DetailPage(args(id, { return: "video", project: "p1", referenceFailed: "1" })));
    expect(back.ret).toEqual({ target: { kind: "tool", tool: "video" }, project: "p1" });
    expect(back.notice).toBe("referenceFailed");
    await expect(DetailPage(args("yok"))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("06: adım iş durumundan çıkar; onay adımı karakter sayfasına yönlenir", async () => {
    const front = await picture("on");
    const { id } = await characters.create({ name: "Mira", description: "" });
    const open = async (query?: Record<string, string>) => props<{ step: string; ret?: unknown }>(await BuildPage(args(id, query)));
    expect((await open()).step).toBe("main");
    expect((await open({ step: "describe", return: "photo" }))).toMatchObject({ step: "describe", ret: { target: { kind: "tool", tool: "photo" } } });
    await card(id, [slot("front", "direction", front.id)]);
    expect((await open()).step).toBe("views");
    await card(id, [slot("front", "direction", front.id), slot("back", "direction", front.id)]);
    await expect(BuildPage(args(id))).rejects.toThrow(`NEXT_REDIRECT:/characters/${id}`);
    await expect(BuildPage(args(id, { return: "video" }))).rejects.toThrow(`NEXT_REDIRECT:/characters/${id}?return=video`);
    await expect(BuildPage(args("yok"))).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("ad ve tarif rotası", () => {
  const patch = (id: string, body: string) => PATCH(new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body }), { params: Promise.resolve({ id }) });

  it("yalnız ad ve tarifi yazar", async () => {
    const { id } = await characters.create({ name: "Mira", description: "Eski" });
    const response = await patch(id, JSON.stringify({ name: "Mira 2", description: "Yeni", stylePack: "noir" }));
    expect(response.status).toBe(200);
    expect(await characters.get(id)).toMatchObject({ name: "Mira 2", description: "Yeni" });
    expect((await characters.get(id))!.stylePack).toBeUndefined();
    // Alanlar ayrı ayrı da yazılır.
    expect((await patch(id, JSON.stringify({ name: "Mira 3" }))).status).toBe(200);
    expect(await characters.get(id)).toMatchObject({ name: "Mira 3", description: "Yeni" });
  });

  it("geçersiz gövde 400, olmayan ya da geçersiz karakter 404", async () => {
    const { id } = await characters.create({ name: "Mira", description: "" });
    expect((await patch(id, JSON.stringify({ name: " ", description: "" }))).status).toBe(400);
    expect((await patch(id, "bozuk")).status).toBe(400);
    expect((await patch("yok", JSON.stringify({ name: "A", description: "" }))).status).toBe(404);
    expect((await patch("../x", JSON.stringify({ name: "A", description: "" }))).status).toBe(404);
  });
});
