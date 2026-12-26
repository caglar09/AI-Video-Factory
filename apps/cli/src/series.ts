import { readFile } from "node:fs/promises";
import { activeMembers, type SeriesRecord } from "@ys/core";
import type { ProviderAdapter } from "@ys/media-gateway";
import { createSeries, deleteSeries, episodesOfSeries, findSeries, listSeries, updateSeries } from "@ys/pipeline/light";
import { EpisodeRepo } from "@ys/pipeline/service";
import type { AssetStore } from "@ys/storage";

export interface SeriesCommandDeps {
  store: AssetStore;
  /** Yeni ya da değiştirilen seslerin denetimi için. */
  providers: readonly ProviderAdapter[];
  print: (line: string) => void;
}

const USAGE = "Kullanım: series list | series show <seri> | series new --file kurulum.json | series edit <seri> --file degisiklik.json | series delete <seri>";

const summary = (s: SeriesRecord): string => `${s.id}  ${s.name}  kurulum ${s.version}  ${s.lang}  ${s.aspect}  ${activeMembers(s).map((m) => m.name).join(", ")}`;

async function setupFile(path: string | undefined): Promise<unknown> {
  if (!path) throw new Error(USAGE);
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

/** `ys series …`: kayıtlı seri kurulumları. Stüdyo ve MCP ile aynı denetimden geçer; ücretli çağrı yapmaz. */
export async function seriesCommand(deps: SeriesCommandDeps, sub: string | undefined, ref: string | undefined, options: { file?: string }): Promise<void> {
  const { store, providers, print } = deps;
  if (sub === undefined || sub === "list") {
    for (const series of await listSeries(store)) print(summary(series));
    return;
  }
  if (sub === "new") {
    print(summary(await createSeries(await setupFile(options.file), { store, providers })));
    return;
  }
  if (!ref || (sub !== "show" && sub !== "edit" && sub !== "delete")) throw new Error(USAGE);
  const series = await findSeries(store, ref);
  if (sub === "edit") {
    print(summary(await updateSeries(series.id, await setupFile(options.file), { store, providers })));
    return;
  }
  if (sub === "delete") {
    await deleteSeries(store, series.id);
    print(`Seri kurulumu silindi: ${series.name}. Bölümler ve karakterler duruyor.`);
    return;
  }
  print(summary(series));
  if (series.setting) print(`  mekân: ${series.setting}`);
  print(`  görünüm: ${series.look.stylePack}/${series.look.lineStyle}  altyazı: ${series.captions ? "açık" : "kapalı"}  müzik: ${series.music ? "açık" : "kapalı"}  efekt: ${series.sfx ? "açık" : "kapalı"}  tempo: ${series.format.tempo}  yerleşim: ${series.format.layout}`);
  for (const member of series.cast) {
    const voices = Object.entries(member.voices).map(([lang, v]) => `${lang}=${v.providerId}${v.voiceId ? `/${v.voiceId}` : ""}`);
    print(`  ${member.active ? "oyuncu" : "çıkarıldı"}: ${member.name} (${member.characterId.slice(0, 8)}) ${voices.join(" ")}`);
  }
  for (const episode of episodesOfSeries(series, (await new EpisodeRepo(store).summaries()).episodes)) {
    print(`  bölüm: ${episode.id}  ${episode.input.topic}`);
  }
}
