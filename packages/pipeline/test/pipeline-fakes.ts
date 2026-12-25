import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { vi, type Mock } from "vitest";

// Sahteler gevşek tiplidir: testler her çağrıda farklı biçimde veri döndürebilsin.
type Loose = Mock<(...args: any[]) => any>;
const loose = (impl: (...args: any[]) => any): Loose => vi.fn(impl);

/**
 * pipeline.ts testlerinin sahteleri. Bu dosya kaynak koda (../src) dokunmaz: vi.mock fabrikaları bunu içe aktarır,
 * kaynağı içe aktarsaydı sahte modül kurulurken döngüye girerdi. Hiçbir sahte ağa, Claude'a ya da Remotion'a gitmez.
 */

type AnyFn = (...args: never[]) => unknown;

/** Sahte ajanlar: ad → işleyici (dönen değer ajanın `data`sı; fırlatırsa çağrı başarısız). */
export const handlers = new Map<string, AnyFn>();
export const agentCalls: { name: string; args: unknown[] }[] = [];

export const AGENT_NAMES = [
  "artDirector",
  "castingDirector",
  "director",
  "frameInspector",
  "identityChecker",
  "screenwriter",
  "sceneCritic",
  "storyCritic",
  "stylePicker",
  "scriptDoctor",
  "storyArchitect",
  "vectorDesigner",
  "propPhysics",
  "assetGate",
  "likenessAnalyst",
  "assetPlanner",
  "assetGuess",
  "vectorDirector",
  "lessonCurator",
  "packager",
  "figureDesigner",
  "pronouncer",
  "setDresser",
  "footageEditor",
  "footageInspector",
  "youtubeAnalyst",
  "youtubeCurator",
  "motionDirector",
  "filmCritic",
] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export function onAgent(name: AgentName, fn: (...args: any[]) => unknown): void {
  handlers.set(name, fn as AnyFn);
}

export const callsOf = (name: AgentName) => agentCalls.filter((c) => c.name === name);

export function mockAgents(orig: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...orig };
  for (const name of AGENT_NAMES) {
    out[name] = vi.fn(async (...args: unknown[]) => {
      agentCalls.push({ name, args });
      const h = handlers.get(name);
      if (!h) throw new Error(`sahte ajan tanımsız: ${name}`);
      const data = await (h as (...a: unknown[]) => unknown)(...args);
      return { data, name, costUsd: 0.01, model: "claude-test", durationMs: 1500 };
    });
  }
  return out;
}

/**
 * Görüntü denetçisinin kontrol listesi maddeleri (agents/src/review.ts IMAGE_CHECKS; kaynak içe aktarılamaz). Liste değişirse
 * pipeline'ın doğrulaması (checklistProblem) "eksik madde" diye yakalar, testler kırılır.
 */
const MAJOR = ["off_story", "empty", "character_cut_off", "character_floating", "backdrop_box", "text_overlap", "text_on_subtitles"];
const MINOR = ["cluttered", "repetitive", "wrong_scale", "unreadable_text", "broken_anatomy", "other", "no_action"];

/** Kontrol listeli sahte denetçi yanıtı: `fails` kalan maddeler (değer kanıttır), gerisi kanıtlı "pass". */
export function checked(shotId: string, fails: Record<string, string> = {}) {
  return {
    shotId,
    checks: Object.fromEntries(
      [...MAJOR, ...MINOR].map((id) => [id, id in fails ? { evidence: fails[id]!, verdict: "fail" } : { evidence: `looked at ${id} in the frame`, verdict: "pass" }]),
    ),
  };
}

/** Anlatım denetçisinin yanıtı (STORY_CHECKS); `fails` kalanlar, gerisi kanıtlı "pass". */
export function told(shotId: string, fails: Record<string, string> = {}) {
  return {
    shotId,
    checks: Object.fromEntries(["off_story", "left_behind", "no_action"].map((id) => [id, id in fails ? { evidence: fails[id]!, verdict: "fail" } : { evidence: `looked at ${id} in the frame`, verdict: "pass" }])),
  };
}

/** Film denetçisinin maddeleri (agents/src/review.ts FILM_CHECKS); `fails` kalanlar, gerisi kanıtlı "pass". */
const FILM_IDS = ["missing", "text_cut", "overlap", "unreadable", "off_brief", "cluttered", "unbalanced"];
export function filmChecked(shotId: string, fails: Record<string, string> = {}) {
  return {
    shotId,
    checks: Object.fromEntries(FILM_IDS.map((id) => [id, id in fails ? { evidence: fails[id]!, verdict: "fail" } : { evidence: `looked at ${id} in the frame`, verdict: "pass" }])),
  };
}

/** İstenen puanı veren yanıt (10'dan ağır kusur başına 3, hafif başına 1): ağırlar listenin başından, hafifler sonra. */
export function scored(shotId: string, score: number) {
  const lost = 10 - score;
  const fails: Record<string, string> = {};
  for (const id of MAJOR.slice(0, Math.floor(lost / 3))) fails[id] = `${id} problem seen`;
  for (const id of MINOR.slice(0, lost % 3)) fails[id] = `${id} problem seen`;
  return checked(shotId, fails);
}

/** Remotion sahtesi: kareler gerçek (küçük) dosya olarak yazılır, çünkü pipeline onları diskten okur. */
export const render = {
  stills: loose(async (opts: { frames: Record<string, number>; outDir: string; onWait?: (pid: number) => void }) => {
    opts.onWait?.(4242);
    const out: Record<string, string> = {};
    await mkdir(opts.outDir, { recursive: true });
    for (const name of Object.keys(opts.frames)) {
      const file = join(opts.outDir, `${name}.jpg`);
      await writeFile(file, `jpeg:${name}`);
      out[name] = file;
    }
    return out;
  }),
  episode: loose(async (opts: { outputPath: string }) => opts.outputPath),
  figures: loose(async (opts: { figures: Record<string, unknown>; outDir: string }) => {
    const out: Record<string, string> = {};
    await mkdir(opts.outDir, { recursive: true });
    for (const name of Object.keys(opts.figures)) {
      const file = join(opts.outDir, `${name}.png`);
      await writeFile(file, `png:${name}`);
      out[name] = file;
    }
    return out;
  }),
  thumbnail: loose(async (opts: { output: string; onWait?: (pid: number) => void }) => {
    opts.onWait?.(4242);
    await writeFile(opts.output, "jpeg:thumb");
    return opts.output;
  }),
};

/** @ys/video/render yerine: Remotion çağrıları sahte, küçük resim seçimi ve başlık kısaltma gerçek (saf fonksiyonlar). */
export async function renderModule() {
  const real = await import("../../video/src/thumbnail.ts");
  return {
    renderEpisode: (o: any) => render.episode(o),
    renderStills: (o: any) => render.stills(o),
    renderThumbnail: (o: any) => render.thumbnail(o),
    renderFigurePreviews: (o: any) => render.figures(o),
    thumbnailShot: real.thumbnailShot,
    thumbnailTitle: real.thumbnailTitle,
  };
}

export const media = {
  probe: loose(async () => 2000),
  silences: loose(async () => [] as { start: number; end: number }[]),
  normalize: loose(async (_input: string, output: string) => {
    await writeFile(output, "normalized");
  }),
};

export const refs = {
  find: loose(async () => ({ images: [] as unknown[], sources: [] as { title: string; url: string }[], keys: [] as string[] })),
  vectors: loose(async () => [] as { svg: string; source: { title: string; url: string; license?: string } }[]),
  rasterize: loose(async () => ({ data: new Uint8Array([1, 2, 3]), mimeType: "image/png" })),
};

export const geo = {
  map: loose(async () => ({ svg: '<svg viewBox="0 0 1920 1080"><rect width="10" height="10"/></svg>', width: 1920, height: 1080, meta: { exact: true } })),
  flag: loose(async () => ({ svg: '<svg viewBox="0 0 30 20"><rect width="30" height="20" fill="#e30a17"/></svg>', width: 30, height: 20, meta: { exact: true } })),
};

/** Her testten önce: işleyiciler, çağrı kayıtları ve sahtelerin varsayılan davranışı sıfırlanır. */
export function resetFakes(): void {
  handlers.clear();
  // Telaffuz ajanı her seslendirmede çağrılır: varsayılan olarak okunuşu değişecek terim yok.
  handlers.set("pronouncer", () => ({ terms: [] }));
  // Set düzenleyici her kare aşamasında döşenmemiş mekânlara sorulur: varsayılan olarak eşya yok.
  handlers.set("setDresser", () => ({ locations: [] }));
  // Anlatım denetçisi her görüntü denetimiyle birlikte sorulur: varsayılan olarak her kare anlatıma uyuyor.
  handlers.set("storyCritic", (frames: { shotId: string }[]) => ({ shots: frames.map((f) => told(f.shotId)) }));
  // Footage kadraj denetçisi her kesimden sonra sorulur: varsayılan olarak her parça yerinde.
  handlers.set("footageInspector", (parts: { id: string }[]) => ({ parts: parts.map((p) => ({ id: p.id, evidence: "subject whole", verdict: "ok", focusX: 0.5, fit: "cover" })) }));
  agentCalls.length = 0;
  for (const group of [render, media, refs, geo]) for (const fn of Object.values(group)) fn.mockReset();
}
