import { beforeEach, describe, expect, it, vi } from "vitest";
import { msg, trText, type Capability } from "@ys/core";
import { InMemoryLedger, MediaGateway, type PriceRule, type ProviderAdapter } from "@ys/media-gateway";
import { approveCost, redrawShots, setMotion, setShotMotion } from "../src/actions.ts";
import { clipsNeedOwnApproval, episodeSpendLimits } from "../src/cost-approval.ts";
import { remainingPaid } from "../src/estimate.ts";
import type { EpisodeInput, EpisodeState, PlannedShotState } from "../src/state.ts";
import { callsOf, onAgent, resetFakes } from "./pipeline-fakes.ts";
import { harness, makeState, MemStore, SCRIPT, STYLE, voiceOf, type Harness } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());

/*
 * Hareket notu (plan §7.18): yönetmenin seçtiği çekimler, tek tek açıp kapama ve ücretli klipten önceki soru. Ağ geçidi
 * gerçektir, sağlayıcılar sahtedir ve her çağrı sayılır. Para harcanmaz, ağa çıkılmaz.
 */

const calls: string[] = [];
beforeEach(() => {
  resetFakes();
  calls.length = 0;
});

function provider(id: string, capabilities: Capability[], price: PriceRule): ProviderAdapter {
  return {
    id,
    local: false,
    capabilities,
    limits: {},
    qualityPrior: 0.8,
    price,
    async generate() {
      calls.push(id);
      return { files: [{ bytes: new TextEncoder().encode(`${id}-${calls.length}`), mimeType: capabilities.includes("i2v") ? "video/mp4" : "image/png" }] };
    },
  };
}
const CLIP: PriceRule = { unit: "per_second", usd: 0.1, stepSec: 5, minSec: 5 };
const clipCalls = () => calls.filter((id) => id === "p:clip").length;

/** Dört çekimlik plan: yönetmen ikincisini ve üçüncüsünü hareketli işaretler. */
const planOf = (extra: object = {}, moving = [false, true, true, false]) => {
  const shots = moving.map((on, i) => ({ kind: on ? "ai_clip" : "still_motion", startWord: i % 2, description: `çekim ${i}`, imagePrompt: `resim ${i}`, motionPrompt: `hareket ${i}`, camera: "static", characterIds: [], locationId: "" }));
  return { scenes: [{ sceneId: "s1", shots: shots.slice(0, 2) }, { sceneId: "s2", shots: shots.slice(2) }], ...extra };
};

/** İki sözcüklü, sekiz saniyelik sahne: sözcük başına dört saniyelik bir çekim. */
const voice = (id: string) => ({ ...voiceOf(id, 8000), words: [{ text: "bir", startMs: 0, endMs: 500 }, { text: "iki", startMs: 4000, endMs: 4500 }] });

function video(input: Partial<EpisodeInput>, o: { clip?: PriceRule; image?: PriceRule; other?: PriceRule } = {}) {
  const store = new MemStore();
  const ledger = new InMemoryLedger();
  const gateway = new MediaGateway({ store, ledger, providers: [provider("p:img", ["t2i", "i2i_multiref"], o.image ?? { unit: "free" }), provider("p:clip", ["i2v"], o.clip ?? CLIP), ...(o.other ? [provider("p:other", ["i2v"], o.other)] : [])] });
  const h = harness({ store, ledger, gateway });
  const state = makeState(
    { budgetUsd: undefined, qa: false, aiClipRatio: 0.2, motionMode: "animated", ...input },
    {
      style: STYLE, script: SCRIPT, voice: { s1: voice("s1"), s2: voice("s2") }, concept: { candidates: {}, selected: {} },
      done: { style: "t", story: "t", script: "t", cast: "t", concept: "t", voice: "t" }, approvals: { script: "t", concept: "t" },
    },
  );
  return { h, state, ledger };
}
const run = async (h: Harness, state: EpisodeState) => {
  const id = await h.seed(state);
  const go = () => h.pipeline.run(id, { until: "clips" });
  const update = async (change: (s: EpisodeState) => void) => {
    const s = await h.load(id);
    change(s);
    await h.pipeline.save(s);
  };
  const approve = () => update((s) => approveCost(s, s.costRequest!.usd));
  return { id, go, approve, update, load: () => h.load(id) };
};

describe("hangi çekimler hareketli olur", () => {
  it("not iki çekimi seçerse yalnız iki klip istenir; not yoksa hepsi", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen", motionReason: "Yolculuk sahneleri." }));
    const noted = video({ motionBrief: "yalnız yolculuk sahneleri", budgetUsd: 50 });
    const state = await (await run(noted.h, noted.state)).go();
    expect(clipCalls()).toBe(2);
    expect(state.shots!.map((s) => s.kind)).toEqual(["still_motion", "ai_clip", "ai_clip", "still_motion"]);
    expect(Object.keys(state.clips!)).toEqual(state.shots!.filter((s) => s.kind === "ai_clip").map((s) => s.id));
    expect(callsOf("director")[0]!.args[3]).toMatchObject({ motionBrief: "yalnız yolculuk sahneleri", lang: "tr" });

    calls.length = 0;
    onAgent("director", () => planOf());
    const plain = video({ budgetUsd: 50 });
    await (await run(plain.h, plain.state)).go();
    expect(clipCalls()).toBe(4);
    expect(callsOf("director")[1]!.args[3]).not.toHaveProperty("motionBrief");
  });

  it("\"Hiçbiri\" seçiliyken not klip açtıramaz", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionMode: "still", motionBrief: "yolculuk hareketli olsun", budgetUsd: 50 });
    const after = await (await run(h, state)).go();
    expect(clipCalls()).toBe(0);
    expect(after.shots!.every((s) => s.kind === "still_motion")).toBe(true);
    expect(h.logs.some((l) => l.includes("uyan çekim"))).toBe(false);
  });

  it("nota uyan çekim yoksa hiçbiri hareketli olmaz ve günlükte yazar", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }, [false, false, false, false]));
    const { h, state } = video({ motionBrief: "denizaltı sahneleri", budgetUsd: 50 });
    const after = await (await run(h, state)).go();
    expect(clipCalls()).toBe(0);
    expect(after.shots!.every((s) => s.kind === "still_motion")).toBe(true);
    expect(h.logs).toContain(trText(msg("log.motionBrief.noMatch")));
  });
});

describe("ücretli klipten önce ayrı soru", () => {
  it("not ve ücretli klip: onaydan önce klip servisi hiç çağrılmaz, soru gerçek çekim sayısıyla gelir", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yalnız yolculuk" });
    const work = await run(h, state);
    await work.go();
    let now = await work.load();
    expect(clipCalls()).toBe(0);
    expect(now.waitingFor).toBe("cost");
    // Dört saniyelik iki çekim: ikisi de 5 saniyelik klip.
    expect(now.costRequest).toMatchObject({ usd: 1, providerId: "p:clip", clips: { shots: 4, moving: 2 } });
    await work.go();
    expect(clipCalls()).toBe(0);

    await work.approve();
    await work.go();
    now = await work.load();
    expect(clipCalls()).toBe(2);
    expect(now.waitingFor).toBeUndefined();
    expect(now.costApproval).toMatchObject({ clips: true });
  });

  it("fiyat bildirmeyen klip servisi: onaydan önce çağrılmaz, $0 sayılmaz; onay aynı iş için bir kez sorulur", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yalnız yolculuk" }, { clip: { unit: "unknown" } });
    const work = await run(h, state);
    await work.go();
    let now = await work.load();
    expect(clipCalls()).toBe(0);
    expect(now.waitingFor).toBe("cost");
    expect(now.costRequest).toMatchObject({ usd: 0, providerId: "p:clip", unknownProviders: ["p:clip"], clips: { shots: 4, moving: 2 } });
    await work.go();
    expect(clipCalls()).toBe(0);

    await work.approve();
    await work.go();
    expect(clipCalls()).toBe(2);
    // Klipler yeniden üretilecek olsa da çekim listesi aynıdır: yeniden sorulmaz.
    await h.pipeline.run(work.id, { from: "clips", until: "clips" });
    now = await work.load();
    expect(now.waitingFor).toBeUndefined();

    // Yeni çekim planı yeni listedir: yeni klip üretilecekse yeniden sorulur.
    onAgent("director", () => planOf({ motionScope: "chosen" }, [true, false, false, true]));
    await h.pipeline.run(work.id, { from: "shots", until: "clips" });
    expect((await work.load()).waitingFor).toBe("cost");
    expect(clipCalls()).toBe(2);
  });

  it("fiyat bildirmeyen servis: onaydan sonra elle hareketli yapılan yeni çekim yeniden sorulur", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yalnız yolculuk" }, { clip: { unit: "unknown" } });
    const work = await run(h, state);
    await work.go();
    await work.approve();
    let now = await work.go();
    expect(clipCalls()).toBe(2);

    const added = now.shots!.find((s) => s.kind !== "ai_clip")!.id;
    await work.update((s) => setShotMotion(s, [added], true));
    await work.go();
    now = await work.load();
    expect(clipCalls()).toBe(2);
    expect(now.costRequest).toMatchObject({ usd: 0, unknownProviders: ["p:clip"], clips: { shots: 4, moving: 3 } });

    await work.approve();
    now = await work.go();
    expect(now.waitingFor).toBeUndefined();
    expect(clipCalls()).toBe(3);
  });

  it("fiyatlı servise verilen onay, sonradan seçilen fiyat bildirmeyen servise geçmez", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yalnız yolculuk", providerId: "p:clip" }, { other: { unit: "unknown" } });
    const work = await run(h, state);
    await work.go();
    await work.approve();
    await work.update((s) => { s.input.providerId = "p:other"; });
    let now = await work.go();
    expect(calls.filter((id) => id === "p:other")).toEqual([]);
    expect(now.costRequest).toMatchObject({ providerId: "p:other", unknownProviders: ["p:other"] });

    await work.approve();
    now = await work.go();
    expect(now.waitingFor).toBeUndefined();
    expect(calls.filter((id) => id === "p:other")).toHaveLength(2);
  });

  it("klip onayı fiyat bildirmeyen servise yalnız görülen çekimler için geçer", () => {
    const base = { input: { motionBrief: "yolculuk" }, costApproval: { usd: 1, at: "t", clips: true, clipShots: ["a"], clipUnpriced: ["u"] } };
    expect(episodeSpendLimits(base, true, "a")).toMatchObject({ approvedUnpriced: ["u"] });
    expect(episodeSpendLimits(base, true, "b")).not.toHaveProperty("approvedUnpriced");
    // Elle `ys video`: çekim kimliği yok, yalnız servise bakılır.
    expect(episodeSpendLimits(base, true)).toMatchObject({ approvedUnpriced: ["u"] });
    // Kapsamı yazılmamış eski onay fiyatsız servise geçmez; klip olmayan çağrı, sınırlı ve notsuz video etkilenmez.
    expect(episodeSpendLimits({ ...base, costApproval: { usd: 1, at: "t", clips: true } }, true, "a")).not.toHaveProperty("approvedUnpriced");
    for (const [state, clips] of [[base, false], [{ ...base, input: {} }, true], [{ ...base, input: { motionBrief: "yolculuk", budgetUsd: 2 } }, true]] as const) {
      expect(episodeSpendLimits(state, clips, "b")).toHaveProperty("budgetUsd" in state.input ? "budgetCapMicros" : "approvalCapMicros");
    }
  });

  it("yazılı sınır fiyat bildirmeyen klibi onaylamaz; adıyla bir kez onaylanır (notsuz videoda da)", async () => {
    for (const input of [{ motionBrief: "yalnız yolculuk", budgetUsd: 5 }, {}]) {
      calls.length = 0;
      onAgent("director", () => planOf());
      const { h, state } = video(input, { clip: { unit: "unknown" } });
      const work = await run(h, state);
      const waiting = await work.go();
      expect(clipCalls()).toBe(0);
      expect(waiting.costRequest).toMatchObject({ usd: 0, unknownProviders: [expect.any(String)] });
      await work.approve();
      const after = await work.go();
      expect(clipCalls()).toBe(4);
      expect(after.waitingFor).toBeUndefined();
    }
  });

  it("resim de ücretliyse ilk onay klipleri kapsamaz ve en çok tutarını yazar; klip ayrıca sorulur", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yalnız yolculuk" }, { image: { unit: "per_output", usd: 0.2 } });
    const work = await run(h, state);
    await work.go();
    expect((await work.load()).costRequest).toMatchObject({ providerId: "p:img", usd: 0.8, clipUpperUsd: 1 });
    expect((await work.load()).costRequest).not.toHaveProperty("clips");
    await work.approve();
    await work.go();
    // Resim onayının artanı klibe gitmez.
    expect(clipCalls()).toBe(0);
    expect((await work.load()).costRequest).toMatchObject({ providerId: "p:clip", usd: 1, clips: { shots: 4, moving: 2 } });
    await work.approve();
    await work.go();
    expect(clipCalls()).toBe(2);
  });

  it("yazılı sınır onaydır; ücretsiz klip de sorulmaz", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    for (const v of [video({ motionBrief: "yolculuk", budgetUsd: 5 }), video({ motionBrief: "yolculuk" }, { clip: { unit: "free" } })]) {
      calls.length = 0;
      const after = await (await run(v.h, v.state)).go();
      expect(after.waitingFor).not.toBe("cost");
      expect(clipCalls()).toBe(2);
    }
  });

  it("çekim planı yenilenirse eski listenin onayı düşer", async () => {
    onAgent("director", () => planOf({ motionScope: "chosen" }));
    const { h, state } = video({ motionBrief: "yolculuk" });
    state.costApproval = { usd: 3, at: "t", spentUsd: 0, clips: true };
    const id = await h.seed(state);
    const after = await h.pipeline.run(id, { only: "shots" });
    expect(after.costApproval).toEqual({ usd: 3, at: "t", spentUsd: 0 });
    expect(clipsNeedOwnApproval(after)).toBe(true);
  });

  it("sonraki onay, daha önce onaylanan çekim listesini düşürmez", () => {
    const state = makeState({ motionBrief: "yolculuk", budgetUsd: undefined }, {
      waitingFor: "cost", costApproval: { usd: 1, at: "t", clips: true }, costRequest: { usd: 0.4, at: "t", spentUsd: 1, providerId: "p", ceilingUsd: 0.5, unknownProviders: [] },
    });
    expect(approveCost(state)).toEqual(["episode", "run", state.id]);
    expect(state.costApproval).toMatchObject({ usd: 0.4, spentUsd: 1, clips: true });
    expect(clipsNeedOwnApproval(state)).toBe(false);
  });

  it("kalan tutar: klip onaylandıysa ya da bittiyse ayrılmaz", async () => {
    const gateway = { providers: [provider("p:img", ["t2i", "i2i_multiref"], { unit: "per_output", usd: 0.2 }), provider("p:clip", ["i2v"], CLIP)], routeOf: async () => undefined };
    const shot = (id: string, kind: "ai_clip" | "still_motion") => ({ ...planShot(id), kind });
    const base = (extra: Partial<EpisodeState>, input: Partial<EpisodeInput> = {}) => makeState({ motionBrief: "yolculuk", budgetUsd: undefined, qa: false, motionMode: "animated", ...input }, { shots: [shot("a", "ai_clip"), shot("b", "still_motion")], done: { concept: "t" }, ...extra });
    expect(await remainingPaid(base({}), gateway)).toMatchObject({ usd: expect.closeTo(0.4), clipUpperUsd: 0.5 });
    expect((await remainingPaid(base({ costApproval: { usd: 1, at: "t", clips: true } }), gateway)).usd).toBeCloseTo(0.9);
    expect((await remainingPaid(base({}, { motionBrief: undefined }), gateway)).usd).toBeCloseTo(0.9);
    expect(await remainingPaid(base({ done: { concept: "t", clips: "t" } }), gateway)).toMatchObject({ usd: expect.closeTo(0.4), clipUpperUsd: 0 });
    expect(await remainingPaid(base({}), gateway, "clips")).toMatchObject({ usd: 0.5, clips: { shots: 2, moving: 1 } });
  });
});

const planShot = (id: string): PlannedShotState => ({ id, sceneId: "s1", kind: "still_motion", startMs: 0, endMs: 4000, description: "", imagePrompt: `resim ${id}`, motionPrompt: `hareket ${id}`, camera: "static" }) as PlannedShotState;

describe("hareket seçimi ve notu sonradan değişir", () => {
  it("not verilmezse kalır, boş yazı siler, çizgiye geçince gider; görünüm kutusu ayak uydurur", () => {
    const s = makeState({ motionMode: "animated", look: "realistic", motionBrief: "eski", stylePack: "photoreal-cinematic" });
    setMotion(s, "mixed");
    expect(s.input).toMatchObject({ motionMode: "mixed", motionBrief: "eski", look: "realistic" });
    setMotion(s, "mixed", undefined, " yeni ");
    expect(s.input.motionBrief).toBe("yeni");
    setMotion(s, "mixed", undefined, "");
    expect(s.input).not.toHaveProperty("motionBrief");
    setMotion(s, "animated", undefined, "yine");
    setMotion(s, "vector");
    expect(s.input).toMatchObject({ motionMode: "vector", look: "drawing" });
    expect(s.input).not.toHaveProperty("motionBrief");
    expect(() => setMotion(s, "vector", undefined, "olmaz")).toThrow();
    // Çizgiden çıkınca görünüm seçili stilden okunur.
    setMotion(s, "still");
    expect(s.input.look).toBe("realistic");
  });

  it("bekleyen tutar sorusu eski seçime göredir: silinir, başka kapı durur", () => {
    const request = { usd: 1, at: "t", spentUsd: 0, providerId: "p", ceilingUsd: 2, unknownProviders: [] };
    const asked = makeState({}, { waitingFor: "cost", costRequest: request });
    setMotion(asked, "mixed", 0.2);
    expect(asked).not.toHaveProperty("costRequest");
    expect(asked.waitingFor).toBeUndefined();
    const gate = makeState({}, { waitingFor: "script" });
    setMotion(gate, "mixed");
    expect(gate.waitingFor).toBe("script");
  });

  it("kendi çekimlerin olan videoda not yoktur", () => {
    const s = makeState({ footage: { sources: [] } as never, motionMode: "animated" });
    expect(() => setMotion(s, "animated", undefined, "yavaş")).toThrow();
  });
});

describe("Önizleme'de tek çekim (plan §7.18)", () => {
  it("hareketliye çevrilen çekim tek klip ister; sabite dönüp yeniden açılınca klip önbellekten gelir", async () => {
    onAgent("director", () => planOf({}, [false, false, false, false]));
    const { h, state } = video({ motionMode: "mixed", aiClipRatio: 0, budgetUsd: 50 });
    const work = await run(h, state);
    const first = await work.go();
    expect(clipCalls()).toBe(0);
    const turn = async (moving: boolean) => {
      const now = await work.load();
      setShotMotion(now, [first.shots![1]!.id], moving);
      await h.pipeline.save(now);
      return work.go();
    };
    expect(Object.keys((await turn(true)).clips!)).toEqual([first.shots![1]!.id]);
    expect(clipCalls()).toBe(1);
    expect((await turn(false)).clips).toEqual({});
    expect(Object.keys((await turn(true)).clips!)).toEqual([first.shots![1]!.id]);
    expect(clipCalls()).toBe(1);
  });
});

describe("tek tek çekimler", () => {
  const ready = (input: Partial<EpisodeInput> = {}): EpisodeState => makeState({ motionMode: "animated", ...input }, {
    shots: [{ ...planShot("a"), kind: "ai_clip" }, planShot("b"), { ...planShot("c"), kind: "ai_clip" }],
    keyframes: Object.fromEntries(["a", "b", "c"].map((id) => [id, { key: `k/${id}`, mimeType: "image/png" }])) as never,
    clips: { a: { key: "k/a.mp4", mimeType: "video/mp4", durationSec: 5, providerId: "p" } },
    done: { keyframes: "t", clips: "t", timeline: "t", render: "t" }, approvals: { preview: "t" }, timeline: {} as never, lastError: "x" as never,
  });

  it("hareketli yapılan çekimin klibi yeniden açılır, zaman çizelgesi ve önizleme onayı düşer", () => {
    const s = ready();
    setShotMotion(s, ["b", "b"], true);
    expect(s.shots![1]!.kind).toBe("ai_clip");
    expect(s.done).toEqual({ keyframes: "t" });
    expect(s).not.toHaveProperty("timeline");
    expect(s.approvals?.preview).toBeUndefined();
  });

  it("sabite dönen çekimin klip kaydı kalkar, öteki klipler kalır", () => {
    const s = ready();
    setShotMotion(s, ["a"], false);
    expect(s.shots![0]!.kind).toBe("still_motion");
    expect(s.clips).toEqual({});
    expect(s.done).toEqual({ keyframes: "t", clips: "t" });
    delete s.clips;
    setShotMotion(s, ["c"], false);
    expect(s.shots![2]!.kind).toBe("still_motion");
  });

  it("klibi üretilememiş hareketli çekim yeniden denenir; değişen yoksa hiçbir şey düşmez", () => {
    const s = ready();
    setShotMotion(s, ["c"], true);
    expect(s.done.clips).toBeUndefined();
    const same = ready();
    setShotMotion(same, ["a"], true);
    setShotMotion(same, ["b"], false);
    expect(same).toEqual({ ...ready(), id: same.id, createdAt: same.createdAt });
  });

  it("geçersiz istekte hiçbir çekim değişmez", () => {
    for (const [s, ids, moving] of [
      [ready(), ["a", "yok"], false], [ready(), [], true], [ready(), "a", true], [ready(), ["b"], "evet"],
      [ready({ motionMode: "vector" }), ["b"], true], [ready({ footage: { sources: [] } as never }), ["b"], true],
      [{ ...ready(), keyframes: undefined }, ["b"], true], [{ ...ready(), archives: { b: {} } as never }, ["b"], true], [{ ...ready(), shots: undefined }, ["b"], true],
    ] as [EpisodeState, unknown, unknown][]) {
      const before = structuredClone(s);
      expect(() => setShotMotion(s, ids, moving)).toThrow();
      expect(s).toEqual(before);
    }
  });

  it("yeniden çizim notu yalnız seçilen çekimin tarifine eklenir; çizgide yok", () => {
    const s = ready();
    redrawShots(s, ["b"], " daha karanlık ");
    expect(s.shots![1]).toMatchObject({ imagePrompt: "resim b\nShot direction: daha karanlık", motionPrompt: "hareket b\nShot direction: daha karanlık" });
    expect(s.shots![0]!.imagePrompt).toBe("resim a");
    expect(() => redrawShots(ready({ motionMode: "vector" }), ["b"], "karanlık")).toThrow();
    const plain = ready();
    redrawShots(plain, ["b"]);
    expect(plain.shots![1]!.imagePrompt).toBe("resim b");
  });

  it("ikinci yeniden çizim notu öncekinin yerine geçer; notsuz yeniden çizim son notu korur", () => {
    const s = ready();
    redrawShots(s, ["b"], "daha karanlık\nve sisli");
    redrawShots(s, ["b"], "daha aydınlık");
    redrawShots(s, ["b"]);
    expect(s.shots![1]).toMatchObject({ imagePrompt: "resim b\nShot direction: daha aydınlık", motionPrompt: "hareket b\nShot direction: daha aydınlık" });
  });
});
