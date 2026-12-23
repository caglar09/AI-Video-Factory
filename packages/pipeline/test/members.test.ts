import { describe, expect, it } from "vitest";
import { isLocalizedError } from "@ys/core";
import {
  emptyMembers,
  grantsMembership,
  INBOX_PROJECT_ID,
  isAutoVideoProject,
  isCharacterMember,
  isItemMember,
  isWorkMember,
  itemHomes,
  linkMember,
  membershipIndex,
  membersKey,
  projectsOf,
  readMembers,
  unlinkMember,
  updateLinks,
  updateMembers,
  type Members,
} from "../src/members.ts";
import { addGalleryItem, getInboxProject, ProjectRepo } from "../src/works.ts";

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

const json = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const at = "2026-12-22T00:00:00.000Z";
const project = (id: string, patch: object = {}) => ({ id, name: id, createdAt: at, ...patch });
const work = { type: "work" as const, id: "w1", projectId: "a" };
const item = { type: "item" as const, id: "11111111-1111-4111-8111-111111111111", source: { projectId: "a", workId: "w1" } };
const character = { type: "character" as const, id: "evliya" };
const entry = (type: "work" | "item" | "character", id: string) => ({ type, id, at });
const members = (added: Members["added"] = [], removed: Members["removed"] = []): Members => ({ version: 1, added, removed });
const meta = (projectId: string, workId: string) => ({
  media: "image" as const,
  mimeType: "image/png",
  characterIds: [],
  tags: [],
  source: { projectId, workId, kind: "photo" as const, stage: "generate" },
});

async function errorKey(run: () => Promise<unknown>): Promise<{ key: string | undefined; status: unknown }> {
  try {
    await run();
  } catch (error) {
    return { key: isLocalizedError(error) ? error.text.key : undefined, status: (error as { ysHttpStatus?: unknown }).ysHttpStatus };
  }
  return { key: undefined, status: undefined };
}

describe("üyelik kuralı", () => {
  it("projesiz ve silinmiş proje üyelik vermez", () => {
    expect(grantsMembership(project("a"))).toBe(true);
    expect(grantsMembership(project(INBOX_PROJECT_ID, { kind: "inbox" }))).toBe(false);
    expect(grantsMembership(project("a", { deletedAt: at }))).toBe(false);
    const gone = project("a", { deletedAt: at, defaultCharacterIds: ["evliya"] });
    const all = members([entry("work", "w1"), entry("item", item.id), entry("character", "evliya")]);
    expect(isWorkMember(gone, all, work)).toBe(false);
    expect(isItemMember(gone, all, item)).toBe(false);
    expect(isCharacterMember(gone, all, "evliya")).toBe(false);
  });

  it("iş kendi klasöründeyse ve çıkarılmadıysa ya da eklendiyse üyedir", () => {
    const home = project("a");
    const other = project("b");
    expect(isWorkMember(home, emptyMembers(), work)).toBe(true);
    expect(isWorkMember(home, members([], [entry("work", "w1")]), work)).toBe(false);
    expect(isWorkMember(other, emptyMembers(), work)).toBe(false);
    expect(isWorkMember(other, members([entry("work", "w1")]), work)).toBe(true);
  });

  it("çıktı işi üyeyse ve çıkarılmadıysa ya da eklendiyse üyedir", () => {
    const home = project("a");
    expect(isItemMember(home, emptyMembers(), item)).toBe(true);
    expect(isItemMember(home, members([], [entry("item", item.id)]), item)).toBe(false);
    expect(isItemMember(home, members([], [entry("work", "w1")]), item)).toBe(false);
    expect(isItemMember(home, members([entry("item", item.id)], [entry("work", "w1")]), item)).toBe(true);
    expect(isItemMember(project("b"), members([entry("work", "w1")]), item)).toBe(true);
    expect(isItemMember(project("b"), emptyMembers(), item)).toBe(false);
  });

  it("karakter eklendiyse ya da varsayılansa ve çıkarılmadıysa üyedir", () => {
    const withDefault = project("a", { defaultCharacterIds: ["evliya"] });
    expect(isCharacterMember(withDefault, emptyMembers(), "evliya")).toBe(true);
    expect(isCharacterMember(withDefault, members([], [entry("character", "evliya")]), "evliya")).toBe(false);
    expect(isCharacterMember(project("a"), emptyMembers(), "evliya")).toBe(false);
    expect(isCharacterMember(project("a"), members([entry("character", "evliya")]), "evliya")).toBe(true);
  });

  it("ekleme ve çıkarma yalnız gereken kaydı tutar", () => {
    const home = project("a");
    const other = project("b");
    // Doğal üyeye ekleme kayıt açmaz; yabancıya ekleme açar; tekrar ekleme çoğaltmaz.
    expect(linkMember(home, emptyMembers(), work, at)).toEqual(emptyMembers());
    const linked = linkMember(other, emptyMembers(), work, at);
    expect(linked.added).toEqual([{ type: "work", id: "w1", projectId: "a", at }]);
    expect(linkMember(other, linked, work, at)).toEqual(linked);
    expect(linkMember(other, emptyMembers(), item, at).added).toEqual([{ type: "item", id: item.id, at }]);
    expect(linkMember(other, emptyMembers(), character, at).added).toEqual([{ type: "character", id: "evliya", at }]);
    // Çıkarma: eklenen silinir; doğal üye `removed`'a yazılır; üye olmayana kayıt açılmaz.
    expect(unlinkMember(other, linked, work, at)).toEqual(emptyMembers());
    const removed = unlinkMember(home, emptyMembers(), work, at);
    expect(removed.removed).toEqual([{ type: "work", id: "w1", at }]);
    expect(unlinkMember(home, removed, work, at)).toEqual(removed);
    expect(unlinkMember(other, emptyMembers(), work, at)).toEqual(emptyMembers());
    // Çıkarılanı geri ekleme `removed` kaydını siler.
    expect(linkMember(home, removed, work, at)).toEqual(emptyMembers());
  });

  it("yalnız otomatik video işleri olan proje otomatiktir", () => {
    const auto = { kind: "video", input: { projectCreatedForEpisode: true } } as never;
    const photo = { kind: "photo", input: {} } as never;
    expect(isAutoVideoProject(project("a", { kind: "auto-video" }), [])).toBe(true);
    expect(isAutoVideoProject(project("a", { kind: "auto-video" }), [auto])).toBe(true);
    expect(isAutoVideoProject(project("a", { kind: "auto-video" }), [auto, photo])).toBe(false);
    expect(isAutoVideoProject(project("a"), [auto])).toBe(true);
    expect(isAutoVideoProject(project("a"), [])).toBe(false);
    expect(isAutoVideoProject(project("a", { kind: "standard" }), [auto])).toBe(false);
    expect(isAutoVideoProject(project("a", { kind: "inbox" }), [auto])).toBe(false);
  });
});

describe("members.json", () => {
  it("yoksa boştur, bozuksa sessizce boş sayılmaz", async () => {
    const store = new FakeStore();
    expect(await readMembers(store, "a")).toEqual(emptyMembers());
    for (const bad of ["{", "null", JSON.stringify({ version: 2, added: [], removed: [] }), JSON.stringify({ version: 1, added: [{ type: "x", id: "1", at }], removed: [] }), JSON.stringify({ version: 1, added: [], removed: {} }), JSON.stringify({ version: 1, added: [1], removed: [] })]) {
      await store.put(membersKey("a"), new TextEncoder().encode(bad));
      expect(await errorKey(() => readMembers(store, "a"))).toEqual({ key: "err.members.invalid", status: undefined });
      expect((await errorKey(() => updateMembers(store, "a", (m) => m))).key).toBe("err.members.invalid");
    }
    expect((await errorKey(() => readMembers(store, "../x"))).key).toBe("err.work.invalidId");
  });

  it("eşzamanlı iki yazma ikisini de korur", async () => {
    const store = new FakeStore();
    await Promise.all(["w1", "w2", "w3"].map((id) => updateMembers(store, "a", (current) => ({ ...current, added: [...current.added, entry("work", id)] }))));
    expect((await readMembers(store, "a")).added.map((e) => e.id).sort()).toEqual(["w1", "w2", "w3"]);
  });

  it("değişiklik yoksa yazmaz; CAS yoksa ya da hep kaybederse hata verir", async () => {
    const store = new FakeStore();
    await updateMembers(store, "a", (current) => current);
    expect(store.files.size).toBe(0);
    store.compareAndSwap = async () => false;
    expect((await errorKey(() => updateMembers(store, "a", () => members([entry("work", "w1")])))).key).toBe("err.members.busy");
    const plain = { put: store.put.bind(store), get: store.get.bind(store), list: store.list.bind(store), delete: store.delete.bind(store) };
    expect((await errorKey(() => updateMembers(plain, "a", (m) => m))).key).toBe("err.members.unavailable");
  });
});

describe("bağlar", () => {
  async function scene() {
    const store = new FakeStore();
    const repo = new ProjectRepo(store);
    const a = await repo.create("Ada");
    const b = await repo.create("Bulut");
    const workRecord = await repo.createWork(a.id, "photo", {});
    const output = await addGalleryItem(store, new Uint8Array([1]), meta(a.id, workRecord.id));
    return { store, repo, a, b, work: workRecord, output };
  }

  it("aynı çıktı iki projede görünür; birinden çıkınca dosya ve öteki bağ kalır", async () => {
    const { store, a, b, output } = await scene();
    const added = await updateLinks(store, { targets: [{ type: "item", id: output.id }], add: [b.id] });
    expect(added).toEqual([{ type: "item", id: output.id, projects: expect.arrayContaining([a.id, b.id]) }]);
    const before = new Map(store.files);
    await updateLinks(store, { targets: [{ type: "item", id: output.id }], remove: [a.id] });
    expect(await projectsOf(store, { type: "item", id: output.id })).toEqual([b.id]);
    expect(store.files.get(output.key)).toEqual(before.get(output.key));
    expect(store.files.get(`gallery/items/${output.id}.json`)).toEqual(before.get(`gallery/items/${output.id}.json`));
  });

  it("iş ve karakter de bağlanır; üyelik dizini hepsini gösterir", async () => {
    const { store, a, b, work: workRecord, output } = await scene();
    await store.put("library/characters/evliya/character.json", json({ id: "evliya", name: "Evliya", description: "", source: { type: "studio" } }));
    await updateLinks(store, { targets: [{ type: "work", id: workRecord.id }, { type: "character", id: "evliya" }], add: [b.id] });
    expect((await readMembers(store, b.id)).added.map((e) => [e.type, e.id, e.projectId])).toEqual([["work", workRecord.id, a.id], ["character", "evliya", undefined]]);
    const index = await membershipIndex(store);
    expect(index.workProjects({ id: workRecord.id, projectId: a.id }).sort()).toEqual([a.id, b.id].sort());
    expect(index.itemProjects(output).sort()).toEqual([a.id, b.id].sort());
    expect(index.characterProjects("evliya")).toEqual([b.id]);
    expect(await projectsOf(store, { type: "character", id: "evliya" })).toEqual([b.id]);
    expect((await projectsOf(store, { type: "work", id: workRecord.id })).sort()).toEqual([a.id, b.id].sort());
  });

  it("gizli otomatik projeye ekleme onu normal proje yapar ve videosu o projede sayılmaz", async () => {
    const { store, repo, b, output } = await scene();
    const auto = await repo.create("Otomatik", { kind: "auto-video" });
    const video = await repo.createWork(auto.id, "video", { episodeId: "2026-bir", projectCreatedForEpisode: true });
    const legacy = await repo.create("Eski otomatik");
    const legacyVideo = await repo.createWork(legacy.id, "video", { episodeId: "2026-iki", projectCreatedForEpisode: true });
    expect(await projectsOf(store, { type: "work", id: video.id })).toEqual([]);
    expect(await projectsOf(store, { type: "work", id: legacyVideo.id })).toEqual([]);
    await updateLinks(store, { targets: [{ type: "item", id: output.id }], add: [auto.id] });
    expect((await repo.get(auto.id))?.kind).toBe("standard");
    expect(await projectsOf(store, { type: "work", id: video.id })).toEqual([auto.id]);
    // Çıkarma otomatik projeyi normal yapmaz.
    await updateLinks(store, { targets: [{ type: "work", id: video.id }], add: [b.id], remove: [legacy.id] });
    expect((await repo.get(legacy.id))?.kind).toBeUndefined();
  });

  it("geçersiz istek, olmayan proje ya da hedefte hiçbir şey yazmaz", async () => {
    const { store, repo, a, b, output } = await scene();
    const inbox = await getInboxProject(store);
    const gone = await repo.create("Silinmiş");
    await repo.delete(gone.id, "keep");
    const target = { type: "item" as const, id: output.id };
    const before = [...store.files.keys()].sort();
    const bad = async (request: unknown) => errorKey(() => updateLinks(store, request as never));
    for (const request of [
      null,
      {},
      { targets: [], add: [b.id] },
      { targets: "x", add: [b.id] },
      { targets: [null], add: [b.id] },
      { targets: [{ type: "video", id: "x" }], add: [b.id] },
      { targets: [{ type: "item", id: 3 }], add: [b.id] },
      { targets: [target] },
      { targets: [target], add: b.id },
      { targets: [target], add: [3] },
      { targets: [target], add: [b.id], remove: [b.id] },
    ]) expect(await bad(request)).toEqual({ key: "err.links.invalid", status: 400 });
    expect(await bad({ targets: [target], add: [inbox.id] })).toEqual({ key: "err.links.inbox", status: 400 });
    for (const id of ["yok", gone.id, "../x"]) expect(await bad({ targets: [target], add: [id] })).toEqual({ key: "err.work.projectMissing", status: 404 });
    expect(await bad({ targets: [{ type: "item", id: "22222222-2222-4222-8222-222222222222" }], add: [a.id] })).toEqual({ key: "err.gallery.notFound", status: 404 });
    expect(await bad({ targets: [{ type: "item", id: "kötü" }], add: [a.id] })).toEqual({ key: "err.gallery.notFound", status: 404 });
    for (const id of ["yok", "../x"]) expect(await bad({ targets: [{ type: "work", id }], add: [a.id] })).toEqual({ key: "mcp.work.notFound", status: 404 });
    for (const id of ["yok", "../x"]) expect(await bad({ targets: [{ type: "character", id }], add: [a.id] })).toEqual({ key: "err.character.notFound", status: 404 });
    // Biri yanlışsa öteki de bağlanmaz.
    expect((await bad({ targets: [target, { type: "work", id: "yok" }], add: [b.id] })).key).toBe("mcp.work.notFound");
    expect([...store.files.keys()].sort()).toEqual(before);
    await store.put(`gallery/items/${output.id}.json`, new TextEncoder().encode("{}"));
    expect((await bad({ targets: [target], add: [b.id] })).key).toBe("err.gallery.notFound");
  });

  it("bozuk proje kaydı varken üyelik hesaplanmaz", async () => {
    const { store, a } = await scene();
    await store.put(`projects/${a.id}/project.json`, new TextEncoder().encode("{"));
    expect((await errorKey(() => membershipIndex(store))).key).toBe("err.members.invalid");
  });
});

describe("yeni üretimin açılacağı proje", () => {
  it("görünen kaynak projeyi, yoksa bağlandığı görünen projeyi, o da yoksa projesizi verir", async () => {
    const store = new FakeStore();
    await store.put("projects/a/project.json", json(project("a")));
    await store.put("projects/b/project.json", json(project("b")));
    await store.put("projects/silinmis/project.json", json(project("silinmis", { deletedAt: at })));
    // Video ön ayarının gizlice açtığı proje: listelerde yoktur, adrese yazılmaz.
    await store.put("projects/gizli/project.json", json(project("gizli", { kind: "auto-video" })));
    const gallery = (id: string, projectId: string) => ({ id, source: { projectId, workId: "w" } });
    const own = gallery("11111111-1111-4111-8111-111111111111", "a");
    const linked = gallery("22222222-2222-4222-8222-222222222222", "silinmis");
    const orphan = gallery("33333333-3333-4333-8333-333333333333", "silinmis");
    const hidden = gallery("44444444-4444-4444-8444-444444444444", "gizli");
    await store.put("projects/b/members.json", json(members([entry("item", own.id), entry("item", linked.id)])));
    expect(await itemHomes(store as never, [own, linked, orphan, hidden])).toEqual(new Map([
      [own.id, "a"],
      [linked.id, "b"],
      [orphan.id, INBOX_PROJECT_ID],
      [hidden.id, INBOX_PROJECT_ID],
    ]));
  });
});
