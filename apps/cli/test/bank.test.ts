import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LibraryCharacter } from "@ys/pipeline";
import { bankCommand } from "../src/bank.ts";

/** CLI karakter bankası komutu: listeleme, çizim isteği ve seri maskotu (kütüphane bellekte, çizim sahte). */

const DIR = "library/vector/character/";
const ID = "abcdef12".padEnd(32, "0");

function memStore() {
  const map = new Map<string, Uint8Array>();
  return {
    map,
    put: async (k: string, b: Uint8Array) => (map.set(k, b), `mem://${k}`),
    get: async (k: string) => map.get(k) ?? null,
    compareAndSwap: async (k: string, _expected: Uint8Array | null, b: Uint8Array) => (map.set(k, b), true),
    list: async (p: string) => [...map.keys()].filter((k) => k.startsWith(p)),
    delete: async (k: string) => void map.delete(k),
  };
}

function setup() {
  const store = memStore();
  const json = (k: string, v: unknown) => store.map.set(k, new TextEncoder().encode(JSON.stringify(v)));
  const check = { kind: "character", name: "x", recognizable: 9, passed: true, defects: [], attempts: 1, sources: [], refs: [] };
  json(`${DIR}${ID}.svg.json`, { check, identity: { name: "Ada", description: "", role: "sunucu", bank: true, pack: "flat-explainer", artStyle: "a", lineStyle: "outline", episodes: ["e1"], mascotOf: ["Seri"] } });
  json(`${DIR}${"1".repeat(32)}.svg.json`, { check, identity: { name: "Eski", description: "", artStyle: "a", lineStyle: "ink", episodes: [] } });
  const lines: string[] = [];
  const created: object[] = [];
  const pipeline = {
    importBankCharacter: vi.fn(async (o: { name: string }) => ({ id: ID, name: o.name, key: `${DIR}${ID}.svg` }) as LibraryCharacter),
    fixBankDrawing: vi.fn(async () => ({ character: { id: ID, name: "Ada", key: `${DIR}${ID}.svg` } as LibraryCharacter, characterId: undefined as string | undefined })),
    createBankCharacter: vi.fn(async (o: { name: string }) => {
      created.push(o);
      return { id: ID, name: o.name, key: `${DIR}${ID}.svg` } as LibraryCharacter;
    }),
  };
  return { deps: { pipeline, store, print: (l: string) => lines.push(l) }, lines, created, store };
}

describe("bank komutu", () => {
  it("listeler: kısa kimlik, rol, paket, bölüm sayısı, banka ve maskot işaretleri", async () => {
    const { deps, lines } = setup();
    await bankCommand(deps, undefined, undefined, {});
    expect(lines).toHaveLength(2);
    expect(lines.find((l) => l.includes("Ada"))).toMatch(/^abcdef12 {2}Ada .*sunucu .*flat-explainer .*outline .*1 bölüm {2}banka · maskot: Seri$/);
    expect(lines.find((l) => l.includes("Eski"))).toMatch(/özel .*ink .*0 bölüm$/);
  });

  it("add: zorunlu alanlar; çizgi stili doğrulanır, boş referans gönderilmez", async () => {
    const { deps, lines, created } = setup();
    await expect(bankCommand(deps, "add", undefined, { name: "Ada" })).rejects.toThrow("Kullanım: bank add");
    await bankCommand(deps, "add", undefined, { name: " Ada ", desc: " young host ", pack: "flat-explainer", line: "ink", role: "sunucu", reference: " " });
    expect(created[0]).toEqual({ name: "Ada", description: "young host", role: "sunucu", pack: "flat-explainer", lineStyle: "ink", reference: undefined, request: {} });
    expect(lines).toEqual(["abcdef12  Ada bankaya eklendi"]);
    await bankCommand(deps, "add", undefined, { name: "B", desc: "d", pack: "flat-explainer", reference: "Atatürk" });
    expect(created[1]).toMatchObject({ lineStyle: undefined, reference: "Atatürk" });
    await expect(bankCommand(deps, "add", undefined, { name: "B", desc: "d", pack: "p", line: "kalın" })).rejects.toThrow();
  });

  it("attaches supplied identity-card reference images and links the resulting SVG", async () => {
    const { deps, store } = setup();
    const characterId = "studio-character";
    store.map.set(`library/characters/${characterId}/character.json`, new TextEncoder().encode(JSON.stringify({ id: characterId, name: "Mina", description: "Mavi ceket", distinctive: [], source: { type: "studio" }, referenceItemIds: [] })));
    const imageKey = `gallery/blobs/${"a".repeat(64)}.png`;
    store.map.set(imageKey, new Uint8Array([1, 2, 3]));
    await bankCommand(deps, "add", undefined, { name: "Mina", desc: "Mavi ceket", pack: "flat-explainer", characterId, referenceImages: JSON.stringify([{ key: imageKey, mimeType: "image/png" }]) });
    const linked = JSON.parse(new TextDecoder().decode(store.map.get(`library/characters/${characterId}/character.json`)!));
    expect(linked.vector.bankKey).toBe(`${DIR}${ID}.svg`);
    expect((deps.pipeline.createBankCharacter as ReturnType<typeof vi.fn>).mock.calls[0]![0].referenceImages).toEqual([{ mimeType: "image/png", data: new Uint8Array([1, 2, 3]) }]);
    expect((deps.pipeline.createBankCharacter as ReturnType<typeof vi.fn>).mock.calls[0]![0].referenceIdentity).toBe(imageKey);
    await expect(bankCommand(deps, "add", undefined, { name: "Mina", desc: "x", pack: "flat-explainer", referenceImages: "not-json" })).rejects.toThrow("Karakterin gerçekçi görünüm görselleri geçersiz");
    await expect(bankCommand(deps, "add", undefined, { name: "Mina", desc: "x", pack: "flat-explainer", referenceImages: "{}" })).rejects.toThrow("Karakterin gerçekçi görünüm görselleri geçersiz");
    await expect(bankCommand(deps, "add", undefined, { name: "Mina", desc: "x", pack: "flat-explainer", referenceImages: JSON.stringify([{ key: `gallery/blobs/${"b".repeat(64)}.png`, mimeType: "image/png" }]) })).rejects.toThrow("görseli bulunamadı");
    await expect(bankCommand(deps, "add", undefined, { name: "Mina", desc: "x", pack: "flat-explainer", referenceImages: JSON.stringify([null]) })).rejects.toThrow("görselleri geçersiz");

    const uploadKey = `uploads/footage/${"c".repeat(24)}.png`;
    store.map.set(uploadKey, new Uint8Array([9, 8, 7]));
    await bankCommand(deps, "add", undefined, { name: "Mina2", desc: "Upload ref", pack: "flat-explainer", referenceImages: JSON.stringify([{ key: uploadKey, mimeType: "image/png" }]) });
    expect((deps.pipeline.createBankCharacter as ReturnType<typeof vi.fn>).mock.calls.at(-1)?.[0].referenceIdentity).toBe(uploadKey);
  });

  it("mascot: kısa kimlikle eklenir ve çıkarılır; eksik bilgi ve bilinmeyen alt komut hata", async () => {
    const { deps, lines, store } = setup();
    await bankCommand(deps, "mascot", "abcdef", { series: "Yeni Seri" });
    const meta = () => JSON.parse(new TextDecoder().decode(store.map.get(`${DIR}${ID}.svg.json`)!)).identity.mascotOf;
    expect(meta()).toEqual(["Seri", "Yeni Seri"]);
    await bankCommand(deps, "mascot", ID, { series: "seri", remove: true });
    expect(meta()).toEqual(["Yeni Seri"]);
    expect(lines).toEqual(["seri maskotu yapıldı", "maskotluktan çıkarıldı"]);
    await expect(bankCommand(deps, "mascot", ID, {})).rejects.toThrow("Kullanım: bank mascot");
    await expect(bankCommand(deps, "mascot", "zzzzzzzz", { series: "S" })).rejects.toThrow("Karakter bankasında yok");
    await expect(bankCommand(deps, "sil", undefined, {})).rejects.toThrow("Bilinmeyen bank komutu: sil");
  });

  it("add: örnek görseller küçük harfli anahtarla okunur, çizime ve isteğe ayrı geçer", async () => {
    const { deps, store } = setup();
    const imageKey = `gallery/blobs/${"c".repeat(64)}.png`;
    store.map.set(imageKey, new Uint8Array([4]));
    await bankCommand(deps, "add", undefined, { name: "E", desc: "d", pack: "flat-explainer", exampleImages: JSON.stringify([{ key: imageKey, mimeType: "image/png" }]), agentModels: { "asset-gate": "claude-haiku-5-5" } });
    expect(deps.pipeline.createBankCharacter).toHaveBeenCalledWith(expect.objectContaining({
      examples: [{ mimeType: "image/png", data: new Uint8Array([4]) }],
      exampleIdentity: imageKey,
      referenceImages: undefined,
      request: { examples: [{ key: imageKey, mimeType: "image/png" }], agentModels: { "asset-gate": "claude-haiku-5-5" } },
    }));
    await expect(bankCommand(deps, "add", undefined, { name: "E", desc: "d", pack: "flat-explainer", exampleImages: JSON.stringify([{ key: "../x", mimeType: "image/png" }]) })).rejects.toThrow("görselleri geçersiz");
  });

  it("fix: çizimi notla sürdürür; karakter için başlamışsa sonucu ona bağlar", async () => {
    const { deps, lines, store } = setup();
    await expect(bankCommand(deps, "fix", undefined, {})).rejects.toThrow("Kullanım: bank fix");
    await bankCommand(deps, "fix", ID, { note: "kollar" });
    expect(deps.pipeline.fixBankDrawing).toHaveBeenCalledWith(ID, "kollar");
    expect(lines.at(-1)).toBe("abcdef12  Ada bankaya eklendi");
    store.map.set("library/characters/c-1/character.json", new TextEncoder().encode(JSON.stringify({ id: "c-1", name: "Ada", description: "d", distinctive: [], source: { type: "studio" }, referenceItemIds: [] })));
    deps.pipeline.fixBankDrawing.mockResolvedValueOnce({ character: { id: ID, name: "Ada", key: `${DIR}${ID}.svg` } as LibraryCharacter, characterId: "c-1" });
    await bankCommand(deps, "fix", ID, {});
    expect(JSON.parse(new TextDecoder().decode(store.map.get("library/characters/c-1/character.json")!)).vector.bankKey).toBe(`${DIR}${ID}.svg`);
  });

  it("import: dosyayı okur, sesleri çizimden önce denetler; eksik ya da yanlış seçenek içe alma yapmaz", async () => {
    const { deps, lines } = setup();
    const dir = mkdtempSync(join(tmpdir(), "ys-bank-"));
    const file = join(dir, "kisi.svg");
    writeFileSync(file, "<svg/>");
    const providers = [{ id: "openai:ses:model", capabilities: ["tts"], limits: {} }] as never;
    const args = { name: " Kişi ", desc: " tarif ", pack: "office-comedy", line: "outline", height: "1.6", voiceService: "openai:ses:model", langVoice: ["tr=abc", "en=def"] };
    await bankCommand({ ...deps, providers }, "import", file, args);
    expect(deps.pipeline.importBankCharacter).toHaveBeenCalledWith({
      name: "Kişi",
      description: "tarif",
      role: undefined,
      pack: "office-comedy",
      lineStyle: "outline",
      svg: "<svg/>",
      height: 1.6,
      voices: { tr: { providerId: "openai:ses:model", voiceId: "abc" }, en: { providerId: "openai:ses:model", voiceId: "def" } },
    });
    expect(lines.at(-1)).toContain("Kişi bankaya eklendi");
    // Sessiz karakter de alınır.
    await bankCommand(deps, "import", file, { name: "K", desc: "d", pack: "office-comedy" });
    expect(deps.pipeline.importBankCharacter).toHaveBeenLastCalledWith(expect.objectContaining({ voices: undefined, height: undefined, lineStyle: undefined }));
    deps.pipeline.importBankCharacter.mockClear();
    const run = (over: object, id: string | undefined = file) => bankCommand({ ...deps, providers }, "import", id, { ...args, ...over });
    await expect(bankCommand(deps, "import", undefined, args)).rejects.toThrow("bank import");
    await expect(run({ name: " " })).rejects.toThrow("bank import");
    await expect(run({ height: "9" })).rejects.toThrow("--height");
    await expect(run({ langVoice: undefined })).rejects.toThrow("--lang-voice");
    await expect(run({ voiceService: undefined })).rejects.toThrow("--voice-service");
    await expect(run({ langVoice: ["abc"] })).rejects.toThrow("--lang-voice");
    await expect(run({ langVoice: ["tr="] })).rejects.toThrow("--lang-voice");
    await expect(run({ voiceService: "yok:servis" })).rejects.toThrow();
    await expect(bankCommand(deps, "import", file, args)).rejects.toThrow();
    expect(deps.pipeline.importBankCharacter).not.toHaveBeenCalled();
    rmSync(dir, { recursive: true });
  });

  it("voice: dildeki varsayılan sesi yazar ve kaldırır", async () => {
    const { deps, lines } = setup();
    const providers = [{ id: "openai:ses:model", capabilities: ["tts"], limits: {} }] as never;
    await bankCommand({ ...deps, providers }, "voice", "abcdef12", { lang: "tr", voiceService: "openai:ses:model", voice: "abc" });
    expect(lines.at(-1)).toBe("abcdef12  Ada: tr=openai:ses:model abc");
    await bankCommand({ ...deps, providers }, "voice", ID, { lang: "en", voiceService: "openai:ses:model" });
    expect(lines.at(-1)).toBe("abcdef12  Ada: tr=openai:ses:model abc, en=openai:ses:model");
    await bankCommand(deps, "voice", ID, { lang: "tr", remove: true });
    await bankCommand(deps, "voice", ID, { lang: "en", remove: true });
    expect(lines.at(-1)).toBe("abcdef12  Ada: varsayılan ses yok");
    await expect(bankCommand(deps, "voice", ID, { lang: "tr" })).rejects.toThrow("bank voice");
    await expect(bankCommand(deps, "voice", undefined, { lang: "tr", remove: true })).rejects.toThrow("bank voice");
    await expect(bankCommand(deps, "voice", ID, { lang: "tr", voiceService: "openai:ses:model" })).rejects.toThrow();
    await expect(bankCommand(deps, "voice", "yok", { lang: "tr", remove: true })).rejects.toThrow();
  });
});
