// Çizim karakterinin sayfa verisi, kart resmi ve "Fotoğraf görünümünü kaldır" rotası.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addGalleryItem, CharacterRepository, listGallery, ProjectRepo, type WorkState } from "@ys/pipeline/light";
import { FsAssetStore, putJson } from "@ys/storage";

const fake = vi.hoisted(() => ({ store: undefined as unknown, jobs: new Map<string, { status: string }>() }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/server", () => ({
  store: () => fake.store,
  repo: () => ({ summaries: async () => ({ episodes: [] }) }),
  getJob: (id: string) => fake.jobs.get(id),
}));

const { loadCharacterBuild } = await import("../../src/lib/character-build.ts");
const { characterSummary } = await import("../../src/lib/character-library.ts");
const { DELETE } = await import("../../src/app/api/characters/studio/[id]/identity-card/route.ts");

let root = "";
let store: FsAssetStore;
let characters: CharacterRepository;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ys-drawn-studio-"));
  store = new FsAssetStore(root);
  fake.store = store;
  fake.jobs.clear();
  characters = new CharacterRepository(store);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const id = "d".repeat(32);
const svgKey = `library/vector/character/${id}.svg`;

/** Kullanıcının kabul ettiği banka çizimi. */
async function bankCharacter(role?: string): Promise<void> {
  await store.put(svgKey, new TextEncoder().encode("<svg/>"));
  await putJson(store, `${svgKey}.json`, {
    check: { kind: "character", name: "Evliya", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] },
    identity: { name: "Evliya", description: "Sarıklı", artStyle: "a", lineStyle: "outline", pack: "ottoman-miniature", episodes: [], mascotOf: [], ...(role ? { role } : {}) },
  });
}
/** Onaylanmamış eski fotoğraf görünümü: kart ve bekleyen iş. */
async function photoLook(input: Record<string, unknown> = {}): Promise<{ work: WorkState; frontKey: string }> {
  const front = await addGalleryItem(store, new TextEncoder().encode("on"), { media: "image", mimeType: "image/png", source: { kind: "character", projectId: "p", workId: "w", stage: "generate" }, characterIds: [id], tags: [] });
  await characters.saveIdentityCard(id, {
    id: "card", characterId: id, views: {}, expressions: [], poses: [], status: "draft", createdAt: "2026-12-24T00:00:00.000Z", updatedAt: "2026-12-24T00:00:00.000Z",
    slots: [{ slotId: "front", group: "direction", label: "front", itemId: front.id }],
  } as never);
  const projects = new ProjectRepo(store);
  const project = await projects.create("Proje");
  // Onaysız eski kayıt: deponun kapısı dışından yazılır.
  const created = await projects.createWork(project.id, "character", { characterId: id, slots: [], photoLook: "drawing" });
  const { photoLook: _, stylePackId: __, ...old } = created.input;
  const work: WorkState = { ...created, input: { ...old, ...input }, waitingFor: "views" };
  await projects.saveWork(work);
  return { work, frontKey: front.key };
}
const remove = () => DELETE(new Request("http://localhost/x", { method: "DELETE" }), { params: Promise.resolve({ id }) });

describe("sayfa verisi ve kart resmi", () => {
  it("çizim karakterinin resmi fotoğraf görünümü olsa da çizimidir; onaysız iş onay ister", async () => {
    await bankCharacter("sunucu");
    expect(await loadCharacterBuild(id, "tr")).toMatchObject({ drawnOnly: true, photoConfirm: true, image: svgKey, drawn: true, role: "sunucu", lineStyle: "outline", stylePack: "ottoman-miniature" });
    const { work, frontKey } = await photoLook();
    const build = await loadCharacterBuild(id, "tr");
    expect(build).toMatchObject({ drawnOnly: true, photoConfirm: true, image: svgKey, drawn: true, front: { image: frontKey }, work: { id: work.id } });
    await new ProjectRepo(store).saveWork({ ...work, input: { ...work.input, photoLook: "realistic" } });
    expect(await loadCharacterBuild(id, "tr")).toMatchObject({ photoConfirm: false });
    // Kaldırılan görünümün kapatılan işi sayılmaz.
    await new ProjectRepo(store).saveWork({ ...work, input: { ...work.input, photoLook: "realistic", detachedAt: "2026-12-24T00:00:00.000Z" } });
    const detached = await loadCharacterBuild(id, "tr");
    expect(detached).toMatchObject({ photoConfirm: true });
    expect(detached!.work).toBeUndefined();
  });

  it("karakter kitaplığında çizim karakterinin kartı çizimini gösterir; karma karakterde fotoğraf kalır", async () => {
    await bankCharacter();
    const { frontKey } = await photoLook();
    const card = await characters.getIdentityCard(id);
    const keys = new Map((await listGallery(store)).map((item) => [item.id, item.key]));
    const context = { drawing: false, keyOf: (itemId: string) => keys.get(itemId) };
    const drawn = (await characters.get(id))!;
    expect(characterSummary(drawn, card, context)).toMatchObject({ image: svgKey, drawn: true });
    const mixed = { ...drawn, source: { type: "studio" as const }, vector: { bankKey: svgKey } };
    const summary = characterSummary(mixed, card, context);
    expect(summary.image).toBe(frontKey);
    expect(summary.drawn).toBeUndefined();
  });
});

describe("DELETE kimlik kartı", () => {
  it("kartı ayırır ve bekleyen işi kapatır; çizim ve galeri kalır", async () => {
    await bankCharacter();
    const { work } = await photoLook();
    const response = await remove();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ closed: 1 });
    expect(await characters.getIdentityCard(id)).toBeNull();
    expect((await new ProjectRepo(store).getWork(work.projectId, work.id))!.input.detachedAt).toBeDefined();
    expect(await store.list("library/vector/character/")).toContain(svgKey);
    expect(await listGallery(store)).toHaveLength(1);
  });

  it("süren işte 409; olmayan karakterde 404; beklenmedik hata 500", async () => {
    await bankCharacter();
    const { work } = await photoLook();
    fake.jobs.set(work.id, { status: "running" });
    expect((await remove()).status).toBe(409);
    expect(await characters.getIdentityCard(id)).not.toBeNull();
    const gone = await DELETE(new Request("http://localhost/x", { method: "DELETE" }), { params: Promise.resolve({ id: "e".repeat(32) }) });
    expect(gone.status).toBe(404);
    fake.jobs.clear();
    vi.spyOn(store, "delete").mockRejectedValueOnce(new Error("disk"));
    expect((await remove()).status).toBe(500);
  });
});
