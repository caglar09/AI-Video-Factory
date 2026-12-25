import { existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readVersions } from "../src/index.ts";
import { onAgent, render, resetFakes } from "./pipeline-fakes.ts";
import { harness, makeState, SCRIPT, STYLE, voiceOf } from "./pipeline-harness.ts";

vi.mock("@ys/agents", async (orig) => (await import("./pipeline-fakes.ts")).mockAgents(await orig()));
vi.mock("@ys/video/render", async () => (await import("./pipeline-fakes.ts")).renderModule());

/** Her render kendi klasörüne yazılır: önceki video, altyazı ve küçük resim olduğu gibi kalır (sürümler onları gösterir). */

const SHOT = { id: "s1-sh1", sceneId: "s1", kind: "still_motion" as const, startMs: 0, endMs: 4000, description: "", imagePrompt: "", motionPrompt: "", camera: "static" as const };
const PKG = { title: "Başlık", thumbnailText: "Kısa", description: "Açıklama.", chapters: [], tags: [], hashtags: [], short: { from: "s1", to: "s1", title: "Short" } };

async function prepared() {
  const h = harness();
  for (const v of [voiceOf("s1"), voiceOf("s2")]) h.store.map.set(v.key, new Uint8Array([9]));
  h.store.putText("assets/kare.png", "png");
  const id = await h.seed(makeState({ qa: false, short: false }, { style: STYLE, script: SCRIPT, voice: { s1: voiceOf("s1"), s2: voiceOf("s2") }, shots: [SHOT], keyframes: { "s1-sh1": { key: "assets/kare.png", mimeType: "image/png" } } }));
  await h.pipeline.run(id, { only: "timeline" });
  return { h, id, dir: join(h.workDir, id) };
}

/** Sahte render çıktıyı yazar. */
const writes = () => render.episode.mockImplementation(async (opts: any) => {
  await writeFile(opts.outputPath, "mp4");
  return opts.outputPath;
});

beforeEach(() => resetFakes());

describe("render çıktıları", () => {
  it("yeniden render önceki videoyu ve altyazısını bırakır; parça önbelleği aynı yerde; ikisi de listede", async () => {
    const { h, id, dir } = await prepared();
    writes();
    const first = (await h.pipeline.run(id, { only: "render" })).render!;
    expect(relative(dir, first.path)).toBe(join("renders", first.exportId!, `${id}.mp4`));
    const second = (await h.pipeline.run(id, { only: "render" })).render!;
    expect(second.path).not.toBe(first.path);
    expect([readFileSync(first.path, "utf8"), readFileSync(second.path, "utf8")]).toEqual(["mp4", "mp4"]);
    for (const path of [first.path, second.path]) expect(existsSync(path.replace(/\.mp4$/, ".srt"))).toBe(true);
    expect(render.episode.mock.calls.map((c) => c[0].cacheDir)).toEqual([join(dir, ".render-cache", id), join(dir, ".render-cache", id)]);
    expect((await readVersions(h.store, id))!.renders).toMatchObject([
      { kind: "main", path: first.path, exportId: first.exportId, version: 1, sec: expect.any(Number) },
      { kind: "main", path: second.path, exportId: second.exportId, version: 1 },
    ]);
  });

  it("sürümlerden önceki yoldaki video yeni render'da kalır ve listeye girer", async () => {
    const { h, id, dir } = await prepared();
    const state = await h.load(id);
    const old = join(dir, `${id}.mp4`);
    await mkdir(dir, { recursive: true });
    await writeFile(old, "eski");
    state.render = { path: old, at: "2026-12-01T00:00:00Z" };
    state.done.render = state.render.at;
    await h.pipeline.save(state);
    writes();
    const next = (await h.pipeline.run(id, { only: "render" })).render!;
    expect(readFileSync(old, "utf8")).toBe("eski");
    expect((await readVersions(h.store, id))!.renders.map((r) => r.path)).toEqual([old, next.path]);
  });

  it("düşen render yarım klasör bırakmaz; önceki video durur", async () => {
    const { h, id, dir } = await prepared();
    writes();
    const first = (await h.pipeline.run(id, { only: "render" })).render!;
    render.episode.mockImplementationOnce(async (opts: any) => {
      await writeFile(opts.outputPath, "yarim");
      throw new Error("disk dolu");
    });
    await expect(h.pipeline.run(id, { only: "render" })).rejects.toThrow("disk dolu");
    expect(await readdir(join(dir, "renders"))).toEqual([first.exportId]);
    expect((await h.load(id)).render!.path).toBe(first.path);
    expect((await readVersions(h.store, id))!.renders).toHaveLength(1);
  });

  it("paket yeniden yazılınca eski küçük resmin üstüne yazmaz; videonun klasörü yoksa bölüm klasörüne yazar", async () => {
    const { h, id, dir } = await prepared();
    writes();
    onAgent("packager", () => PKG);
    await h.pipeline.run(id, { only: "render" });
    const first = (await h.pipeline.run(id, { only: "package" })).render!;
    await writeFile(first.thumbnail!, "eski kapak");
    const second = (await h.pipeline.run(id, { only: "package" })).render!;
    expect(second.thumbnail).not.toBe(first.thumbnail);
    expect(dirname(second.thumbnail!)).toBe(dirname(first.path));
    expect(readFileSync(first.thumbnail!, "utf8")).toBe("eski kapak");

    const state = await h.load(id);
    state.render!.path = "/tasinmis/klasor/video.mp4";
    await h.pipeline.save(state);
    const moved = (await h.pipeline.run(id, { only: "package" })).render!;
    expect(dirname(moved.thumbnail!)).toBe(dir);
  });
});
