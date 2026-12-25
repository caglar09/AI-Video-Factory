import { describe, expect, it, vi } from "vitest";
import { msg } from "@ys/core";
import { approvalDigest, EpisodeRepo } from "../src/actions.ts";
import { approveEpisodeGate, dispatchEpisodeAction, type EpisodeAction } from "../src/service.ts";
import type { EpisodeState, Gate } from "../src/state.ts";
import { makeState, MemStore, SCRIPT } from "./pipeline-harness.ts";

const concept = { candidates: { c1: [{ key: "a.png", mimeType: "image/png" }, { key: "b.png", mimeType: "image/png" }] }, selected: { c1: { key: "a.png", mimeType: "image/png" } } };
const cast = { characters: [{ id: "c1", name: "Ada", kind: "person" as const, role: "r", visualDescription: "v", scenes: ["s1"] }], locations: [] };

/** Üç kapıda da onaylanabilecek bölüm. */
async function fixture() {
  const store = new MemStore(), repo = new EpisodeRepo(store);
  const state = makeState({}, {
    script: structuredClone(SCRIPT), cast: structuredClone(cast), concept: structuredClone(concept),
    done: { style: "t", story: "t", script: "t", cast: "t", concept: "t", timeline: "t" },
    timeline: { visuals: [] } as never,
  });
  await repo.save(state);
  const startJob = vi.fn(async () => ({}));
  const deps = { store, repo, isBusy: async () => false, startJob, cancelJob: () => {} };
  const act = (action: EpisodeAction) => dispatchEpisodeAction(deps, state.id, action);
  const change = (mutate: (s: EpisodeState) => void) => repo.update(state.id, mutate);
  return { repo, id: state.id, startJob, deps, act, change, load: () => repo.load(state.id) };
}

const CHANGES: Record<Gate, (s: EpisodeState) => void> = {
  script: (s) => { s.script!.scenes[0]!.narration = "bambaşka bir cümle"; },
  concept: (s) => { s.concept!.selected.c1 = s.concept!.candidates.c1![1]!; },
  preview: (s) => { s.timeline = { visuals: [{ shotId: "s1-sh1" }] } as never; },
};

describe("onay yalnız görülen içeriğe yazılır", () => {
  for (const gate of ["script", "concept", "preview"] as const) {
    it(`${gate}: içerik değiştiyse 409 döner, hiçbir şey yazılmaz; güncel içerik onaylanır`, async () => {
      const t = await fixture();
      const seen = approvalDigest(await t.load(), gate);
      await t.change(CHANGES[gate]);
      const before = await t.load();
      await expect(t.act({ type: `approve-${gate}`, seen })).rejects.toMatchObject({ text: msg(`err.approve.${gate}Changed`), ysHttpStatus: 409 });
      expect(await t.load()).toEqual(before);
      expect(t.startJob).not.toHaveBeenCalled();
      await t.act({ type: `approve-${gate}`, seen: approvalDigest(before, gate) });
      expect((await t.load()).approvals?.[gate]).toBeDefined();
    });
  }

  it("özet vermeyen istemci güncel kaydı onaylar", async () => {
    const t = await fixture();
    await t.change(CHANGES.script);
    await t.act({ type: "approve-script" });
    expect((await t.load()).approvals?.script).toBeDefined();
  });

  it("kendi kaydından dönen özetle onaylanır; kayıttan önce ekran eskiyse yeni özet verilmez", async () => {
    const t = await fixture();
    const seen = approvalDigest(await t.load(), "script");
    const first = await t.act({ type: "edit-narration", sceneId: "s1", narration: "kendi düzelttiğim cümle", seen });
    expect(first.seen).toBe(approvalDigest(await t.load(), "script"));
    // Metin aynıysa kayıt yoktur, görülen özet geçerli kalır.
    expect((await t.act({ type: "edit-narration", sceneId: "s1", narration: "kendi düzelttiğim cümle", seen: first.seen })).seen).toBe(first.seen);
    await t.act({ type: "approve-script", seen: first.seen });
    expect((await t.load()).approvals?.script).toBeDefined();

    const other = await fixture();
    const stale = approvalDigest(await other.load(), "script");
    await other.change((s) => { s.script!.scenes[1]!.narration = "öteki sekmenin cümlesi"; });
    const saved = await other.act({ type: "edit-narration", sceneId: "s1", narration: "kendi cümlem", seen: stale });
    expect(saved.seen).toBeUndefined();
    await expect(other.act({ type: "approve-script", seen: stale })).rejects.toMatchObject({ ysHttpStatus: 409 });
    // Özet göndermeyen kayıt özet döndürmez.
    expect((await other.act({ type: "edit-narration", sceneId: "s1", narration: "bir cümle daha" })).seen).toBeUndefined();
  });

  it("MCP kapı onayı: özet seçimden önceki içerikle karşılaştırılır", async () => {
    const t = await fixture();
    const seen = approvalDigest(await t.load(), "concept");
    await approveEpisodeGate(t.deps, { episodeId: t.id, gate: "concept", entityId: "c1", index: 1, seen });
    expect((await t.load()).concept!.selected.c1!.key).toBe("b.png");
    const before = await t.load();
    await expect(approveEpisodeGate(t.deps, { episodeId: t.id, gate: "concept", entityId: "c1", index: 0, seen })).rejects.toMatchObject({ ysHttpStatus: 409 });
    expect(await t.load()).toEqual(before);
  });
});
