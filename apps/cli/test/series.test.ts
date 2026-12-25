import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { listSeries } from "@ys/pipeline/light";
import { EpisodeRepo } from "@ys/pipeline/service";
import { makeState, MemStore } from "../../../packages/pipeline/test/pipeline-harness.ts";
import { seriesCommand } from "../src/series.ts";

/** `ys series …`: kurulum dosyadan okunur; ücretli çağrı yoktur. */

const ID = "ab".repeat(16);
const dir = mkdtempSync(join(tmpdir(), "ys-cli-series-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, value: unknown) => {
  const path = join(dir, name);
  writeFileSync(path, JSON.stringify(value));
  return path;
};

async function setup() {
  const store = new MemStore();
  const meta = {
    check: { kind: "character", name: "Walt", passed: true, recognizable: 9, defects: [] },
    identity: { name: "Walt", description: "host", artStyle: "flat", lineStyle: "outline", pack: "office-comedy", episodes: [], bank: true, mascotOf: [] },
  };
  await store.put(`library/vector/character/${ID}.svg.json`, new TextEncoder().encode(JSON.stringify(meta)));
  const lines: string[] = [];
  const providers = [{ id: "local:say", capabilities: ["tts"], limits: {} }] as never[];
  return { store, lines, deps: { store, providers, print: (l: string) => lines.push(l) } };
}

describe("series komutu", () => {
  it("kurar, listeler, gösterir, değiştirir ve yalnız kaydı siler", async () => {
    const { store, lines, deps } = await setup();
    await seriesCommand(deps, undefined, undefined, {});
    expect(lines).toEqual([]);
    await seriesCommand(deps, "new", undefined, { file: file("a.json", { name: "Desk", cast: [{ characterId: ID, voices: { tr: { providerId: "local:say", voiceId: "Cem" } } }] }) });
    expect(lines.at(-1)).toMatch(/^[0-9a-f]{16} {2}Desk {2}kurulum 1 {2}tr {2}9:16 {2}Walt$/);
    await seriesCommand(deps, "list", undefined, {});
    expect(lines).toHaveLength(2);
    await seriesCommand(deps, "edit", "desk", { file: file("b.json", { setting: "a studio", captions: false, music: false, sfx: false, cast: [{ characterId: ID, name: "W", voices: { en: { providerId: "local:say" } } }] }) });
    expect((await listSeries(store))[0]!.version).toBe(2);
    const state = makeState({ series: "Desk", topic: "First one" });
    await new EpisodeRepo(store).save(state);
    lines.length = 0;
    await seriesCommand(deps, "show", "Desk", {});
    expect(lines.join("\n")).toContain("mekân: a studio");
    expect(lines.join("\n")).toContain("altyazı: kapalı  müzik: kapalı  efekt: kapalı");
    expect(lines.join("\n")).toContain("oyuncu: W (abababab) tr=local:say/Cem en=local:say");
    expect(lines.at(-1)).toBe(`  bölüm: ${state.id}  First one`);
    await seriesCommand(deps, "edit", "Desk", { file: file("c.json", { setting: "", captions: true, music: true, sfx: true }) });
    lines.length = 0;
    await seriesCommand(deps, "show", "Desk", {});
    expect(lines.join("\n")).not.toContain("mekân");
    expect(lines.join("\n")).toContain("altyazı: açık  müzik: açık  efekt: açık");
    await seriesCommand(deps, "delete", "Desk", {});
    expect(await listSeries(store)).toEqual([]);
    expect((await new EpisodeRepo(store).load(state.id)).input.series).toBe("Desk");
  });

  it("çıkarılan oyuncuyu ayrı yazar; eksik bilgi kullanım metni verir", async () => {
    const { store, lines, deps } = await setup();
    await seriesCommand(deps, "new", undefined, { file: file("d.json", { name: "Solo", cast: [{ characterId: ID }] }) });
    const [record] = await listSeries(store);
    record!.cast.push({ characterId: "cd".repeat(16), name: "Gone", voices: {}, active: false });
    await store.put(`series/${record!.id}.json`, new TextEncoder().encode(JSON.stringify(record)));
    lines.length = 0;
    await seriesCommand(deps, "show", record!.id, {});
    expect(lines.join("\n")).toContain("çıkarıldı: Gone (cdcdcdcd) ");
    await expect(seriesCommand(deps, "new", undefined, {})).rejects.toThrow("Kullanım: series");
    await expect(seriesCommand(deps, "edit", "Solo", {})).rejects.toThrow("Kullanım: series");
    await expect(seriesCommand(deps, "show", undefined, {})).rejects.toThrow("Kullanım: series");
    await expect(seriesCommand(deps, "nope", "Solo", {})).rejects.toThrow("Kullanım: series");
  });
});
