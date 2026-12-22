/**
 * Eski biçimli kimlik kartlarının (F5 öncesi) hangi referansları hangi sırayla verdiğini sabitler.
 * Satır içi anlık görüntüler F5 kodu yazılmadan ÖNCE bugünkü kodla üretildi; sonradan güncellenmez.
 * Kartlar şemadan geçirilmeden, diske eski sürümün yazdığı biçimde elle yazılır; her resim ayrı renktedir ve
 * sağlayıcıya giden her referansın baytı kaynak PNG'den yeniden üretilip karşılaştırılır.
 */
import { describe, expect, it, vi } from "vitest";
import { PhotoWorkInput } from "@ys/core";
import type { GenerationRequest, MediaGateway } from "@ys/media-gateway";
import { putJson, type AssetStore } from "@ys/storage";
import { joinSheet, loadCardCharacter, planShotRefs, rankCardImages, shrinkRef, type CardCharacter } from "../src/card-refs.ts";
import { CharacterWorkModule } from "../src/character-work.ts";
import { CharacterRepository, identityCardKey } from "../src/characters.ts";
import { GameAssetWorkModule } from "../src/game-asset-work.ts";
import { PhotoWorkModule } from "../src/photo.ts";
import { addGalleryItem, ProjectRepo, runWork } from "../src/works.ts";
import { MemStore } from "./pipeline-harness.ts";
import { png } from "./card-fixtures.ts";

const gate = vi.hoisted(() => vi.fn(async (input: { references: { data: Uint8Array }[] }) => ({ data: { recognizable: 8, fidelity: 8, limbs: null as number | null, defects: [] as string[] }, name: "asset-gate", model: "fake", costUsd: 0, durationMs: 1, input })));
vi.mock("@ys/agents", () => ({
  improvePhotoPrompt: vi.fn(async (prompt: string) => prompt),
  assetGuess: vi.fn(async () => ({ data: { guess: "Elif", confidence: 9 }, name: "asset-guess", model: "fake", costUsd: 0, durationMs: 1 })),
  assetGate: gate,
  AgentError: class extends Error {},
}));

const COLORS: Record<string, string> = {
  front: "#c33", side: "#3c3", back: "#33c",
  happy: "#cc3", sad: "#3cc", angry: "#c3c", surprised: "#888",
  standing: "#444", walking: "#bbb", sitting: "#a63", gesturing: "#36a",
  photo: "#fa0", location: "#0af",
};
const MOODS = ["happy", "sad", "angry", "surprised"];
const POSES = ["standing", "walking", "sitting", "gesturing"];
const source = new Map<string, Uint8Array>();
async function bytesOf(name: string): Promise<Uint8Array> {
  let bytes = source.get(name);
  if (!bytes) source.set(name, (bytes = await png(COLORS[name]!, 60, 80)));
  return bytes;
}

interface LegacyShape { views: string[]; moods: string[]; poses: string[]; status: "ready" | "draft" }
const FULL: LegacyShape = { views: ["front", "side", "back"], moods: MOODS, poses: POSES, status: "ready" };
const NO_SIDE: LegacyShape = { views: ["front", "back"], moods: MOODS, poses: POSES, status: "draft" };
// Sıra kaydın sırasıdır: kimlik numarasına göre yeniden dizilmez.
const PARTIAL: LegacyShape = { views: ["front", "side"], moods: ["sad", "happy"], poses: ["sitting"], status: "draft" };

/** Karakter kaydı (şemalı) + F5 öncesi biçimde, şemadan geçmeden yazılmış kart. */
async function legacy(store: AssetStore, name: string, shape: LegacyShape, opts: { photo?: boolean } = {}): Promise<{ id: string; ids: Record<string, string> }> {
  const repo = new CharacterRepository(store);
  const character = await repo.create({ name, description: `${name} look`, distinctive: ["mole"] });
  const ids: Record<string, string> = {};
  const add = async (label: string, kind: "character" | "photo" = "character") => {
    const item = await addGalleryItem(store, await bytesOf(label), {
      media: "image", mimeType: "image/png", characterIds: kind === "character" ? [character.id] : [],
      source: { kind, projectId: "proj-1", workId: "work-1", stage: "generate" },
      title: `${name} · ${label}`, tags: ["identity-card"],
    } as never);
    ids[label] = item.id;
    return item.id;
  };
  const views: Record<string, string> = {};
  for (const view of shape.views) views[view] = await add(view);
  const expressions = [];
  for (const label of shape.moods) expressions.push({ id: `expression-${MOODS.indexOf(label) + 1}`, label, itemId: await add(label) });
  const poses = [];
  for (const label of shape.poses) poses.push({ id: `pose-${POSES.indexOf(label) + 1}`, label, itemId: await add(label) });
  const at = "2026-12-01T00:00:00.000Z";
  await putJson(store, identityCardKey(character.id), { id: `${character.id}-card`, characterId: character.id, views, expressions, poses, status: shape.status, createdAt: at, updatedAt: at });
  if (opts.photo) await repo.update(character.id, { referenceItemIds: [await add("photo", "photo")] });
  return { id: character.id, ids };
}

/** Küçültülmüş referans baytından kaynak resmin adı; tanınmıyorsa "?". */
async function nameOf(bytes: Uint8Array): Promise<string> {
  for (const name of Object.keys(COLORS)) {
    if (Buffer.from((await shrinkRef(await bytesOf(name))).bytes).equals(Buffer.from(bytes))) return name;
  }
  return "?";
}
/** Ham (küçültülmemiş) referans baytından kaynak resmin adı: fotoğraf, oyun varlığı ve karakter işi baytı aynen gönderir. */
async function rawNameOf(bytes: Uint8Array): Promise<string> {
  for (const name of Object.keys(COLORS)) if (Buffer.from(await bytesOf(name)).equals(Buffer.from(bytes))) return name;
  return "?";
}
const rawNames = (list: readonly { bytes?: Uint8Array; data?: Uint8Array }[]) => Promise.all(list.map((x) => rawNameOf((x.bytes ?? x.data)!)));

const HINTS = [
  "",
  "she waits at the station",
  "tight close-up portrait",
  "she stands in profile, looking out",
  "yandan bakıyor",
  "seen from behind, walking away down the road",
  "she smiles brightly at the camera",
  "a shocked gasp, wide eyes",
  "he shouts in anger, seated at a table",
  "tears and grief",
  "she walks across the square",
  "smiling, in profile",
  "she stands on the left of the desk",
  "he walks from left to right",
  "seen from the left, facing left",
  "seen from the right",
  "soldan sağa yürüyor",
];

const slotsOf = async (card: CardCharacter, hint: string) => Promise.all(rankCardImages(card.images, hint).map((i) => rawNameOf(i.bytes)));

describe("eski kartlar: kart görsellerinin yükleme ve sıralama düzeni", () => {
  it("tam 11'li kart: yüklenen görsellerin yuvası, etiketi ve türü", async () => {
    const store = new MemStore();
    const { id } = await legacy(store, "Elif", FULL);
    const card = await loadCardCharacter(store, id);
    expect(card.images.map((i) => `${i.slot}|${i.label}|${i.kind}`)).toMatchInlineSnapshot(`
      [
        "front|front|view",
        "side|side|view",
        "back|back|view",
        "expression-1|happy|expression",
        "expression-2|sad|expression",
        "expression-3|angry|expression",
        "expression-4|surprised|expression",
        "pose-1|standing|pose",
        "pose-2|walking|pose",
        "pose-3|sitting|pose",
        "pose-4|gesturing|pose",
      ]
    `);
  });

  it.each([["full", FULL], ["no-side", NO_SIDE], ["partial", PARTIAL]] as const)("%s kart: çekim ipucuna göre sıra", async (label, shape) => {
    const store = new MemStore();
    const { id } = await legacy(store, "Elif", shape);
    const card = await loadCardCharacter(store, id);
    const orders: string[] = [];
    for (const hint of HINTS) orders.push(`${hint || "-"} => ${(await slotsOf(card, hint)).join(" ")}`);
    await expect(orders.join("\n") + "\n").toMatchFileSnapshot(`__snapshots__/card-legacy-rank-${label}.txt`);
  });
});

describe("eski kartlar: çekim referans planı (video kareleri)", () => {
  const plans = async (chars: { alias: string; card: CardCharacter }[], location: boolean) => {
    const lines: string[] = [];
    for (const hint of ["", "she stands in profile", "seen from behind", "she smiles at the camera", "he walks from left to right"]) {
      for (const limit of [1, 2, 3, 4]) {
        const plan = await planShotRefs({ characters: chars, ...(location ? { location: { name: "Cafe", bytes: await bytesOf("location"), mimeType: "image/png" } } : {}), hint, limit });
        const sent: string[] = [];
        for (const ref of plan.refs) {
          if (plan.summary.mode === "single") {
            sent.push(`${ref.role}:${await nameOf(ref.bytes!)}`);
            continue;
          }
          // Sayfa: öğe listesindeki görsellerin aynı sırayla birleşmiş hâliyle bayt bayt aynı olmalı.
          const parts = await Promise.all(plan.summary.items.map(async (item) => {
            const [cardId, slot] = item.split(":");
            return chars.find((c) => c.card.id === cardId)!.card.images.find((i) => i.slot === slot)!.bytes;
          }));
          expect(Buffer.from(ref.bytes!).equals(Buffer.from((await joinSheet(parts)).bytes))).toBe(true);
          sent.push(`${ref.role}:sheet`);
        }
        const items = chars.reduce((all, c) => all.map((item) => item.replace(`${c.card.id}:`, `${c.card.name}:`)), plan.summary.items);
        lines.push(`${hint || "-"} @${limit} ${plan.summary.mode} [${sent.join(" ")}] {${items.join(" ")}}${plan.summary.locationDropped ? " (mekânsız)" : ""}\n  ${plan.text}`);
      }
    }
    return lines.join("\n") + "\n";
  };

  it("tek karakter + mekân", async () => {
    const store = new MemStore();
    const elif = await loadCardCharacter(store, (await legacy(store, "Elif", FULL)).id);
    await expect(await plans([{ alias: "Ada", card: elif }], true)).toMatchFileSnapshot("__snapshots__/card-legacy-plan-single.txt");
  });
  it("iki karakter, mekânsız", async () => {
    const store = new MemStore();
    const elif = await loadCardCharacter(store, (await legacy(store, "Elif", FULL)).id);
    const kaan = await loadCardCharacter(store, (await legacy(store, "Kaan", PARTIAL)).id);
    await expect(await plans([{ alias: "Ada", card: elif }, { alias: "Ben", card: kaan }], false)).toMatchFileSnapshot("__snapshots__/card-legacy-plan-pair.txt");
  });
});

function recordingGateway(store: AssetStore) {
  const calls: GenerationRequest[] = [];
  let n = 0;
  const generate = vi.fn(async (request: GenerationRequest) => {
    calls.push(request);
    const key = `assets/fake/${n++}.png`;
    await store.put(key, new Uint8Array([n]), "image/png");
    return { providerId: "fake:image", costMicros: 0, cacheHit: false, files: [{ key, uri: key, mimeType: "image/png" }] };
  });
  return { gateway: { generate } as unknown as Pick<MediaGateway, "generate">, calls };
}

describe("eski kartlar: foto, oyun varlığı ve karakter işinin referansları", () => {
  it.each([["tek karakter", 1, false], ["tek karakter + referans fotoğraf", 1, true], ["iki karakter", 2, false]] as const)("foto (%s): üretim ve kalite denetimi referansları", async (_label, count, withRef) => {
    const store = new MemStore();
    gate.mockClear();
    const project = await new ProjectRepo(store).create("Foto");
    const characters = [await legacy(store, "Elif", FULL)];
    if (count === 2) characters.push(await legacy(store, "Kaan", FULL));
    const reference = withRef ? await addGalleryItem(store, await bytesOf("photo"), { media: "image", mimeType: "image/png", source: { kind: "photo", projectId: project.id, workId: "w", stage: "generate" }, characterIds: [], tags: [] } as never) : undefined;
    const { gateway, calls } = recordingGateway(store);
    const work = await new ProjectRepo(store).createWork(project.id, "photo", PhotoWorkInput.parse({ prompt: "Elif", characterIds: characters.map((c) => c.id), referenceItemIds: reference ? [reference.id] : [], budgetUsd: 1 }));
    await runWork(store, work, PhotoWorkModule({ store, gateway }), {});
    expect(calls).toHaveLength(1);
    const sent = await rawNames(calls[0]!.refs!);
    const judged = await Promise.all(gate.mock.calls.map(([input]) => rawNames(input.references)));
    const expected = {
      "tek karakter": { sent: ["front", "side", "back"], judged: [["front", "side", "back"]] },
      "tek karakter + referans fotoğraf": { sent: ["front", "photo"], judged: [["front", "side", "back"]] },
      "iki karakter": { sent: ["front", "front"], judged: [["front", "side", "back"], ["front", "side", "back"]] },
    }[_label];
    expect({ sent, judged }).toEqual(expected);
  });

  it.each([[1, ["front", "side", "back"]], [2, ["front", "front"]]] as const)("oyun varlığı (%s karakter): referanslar", async (count, expected) => {
    const store = new MemStore();
    const project = await new ProjectRepo(store).create("Varlık");
    const characters = [await legacy(store, "Elif", FULL)];
    if (count === 2) characters.push(await legacy(store, "Kaan", FULL));
    const { gateway, calls } = recordingGateway(store);
    const work = await new ProjectRepo(store).createWork(project.id, "game-asset", { projectId: project.id, assetType: "icon", names: ["gem"], count: 1, characterIds: characters.map((c) => c.id), styleDescription: "pixel art", maxCostMicroUsd: 100 });
    await runWork(store, work, GameAssetWorkModule({ store, gateway }), { until: "generate" });
    expect(await rawNames(calls[0]!.refs!)).toEqual(expected);
  });

  it("karakter işi eksik pozu çizerken: referans önceliği ön, fotoğraf, yan, arka, ifadeler, pozlar", async () => {
    const store = new MemStore();
    gate.mockClear();
    const project = await new ProjectRepo(store).create("Karakter");
    const { id } = await legacy(store, "Elif", { ...FULL, poses: POSES.slice(0, 3), status: "draft" }, { photo: true });
    const { gateway, calls } = recordingGateway(store);
    const work = await new ProjectRepo(store).createWork(project.id, "character", { characterId: id, budgetUsd: 2 });
    await runWork(store, work, CharacterWorkModule({ store, gateway }), {});
    expect(calls).toHaveLength(1);
    expect(await rawNames(calls[0]!.refs!)).toMatchInlineSnapshot(`
      [
        "front",
        "photo",
        "side",
      ]
    `);
    expect(await rawNames(gate.mock.calls[0]![0].references)).toMatchInlineSnapshot(`
      [
        "front",
        "photo",
        "side",
      ]
    `);
  });
});
