import { LineStyle, LocalizedError, msg, VoicesByLang } from "@ys/core";
import type { ProviderAdapter } from "@ys/media-gateway";
import { identityOf, listLibraryCharacters, readVoiceChoice, setCharacterVoice, setMascot, UPLOAD_KEY, type EpisodePipeline } from "@ys/pipeline";
import { CharacterRepository } from "@ys/pipeline/light";
import type { AssetStore } from "@ys/storage";
import { readFile } from "node:fs/promises";

export interface BankArgs {
  name?: string;
  desc?: string;
  pack?: string;
  line?: string;
  role?: string;
  reference?: string;
  referenceImages?: string;
  /** Örnek görseller (yalnız esin): galeri anahtarları. */
  exampleImages?: string;
  note?: string;
  characterId?: string;
  agentModels?: Record<string, string>;
  series?: string;
  remove?: boolean;
  /** import: gerçek boy (m). */
  height?: string;
  /** import ve voice: varsayılan sesin servisi (`openai:<örnek>:<model>`, `elevenlabs:tts`…). */
  voiceService?: string;
  /** import: dil başına ses, `tr=<ses kimliği>` (yinelenebilir). */
  langVoice?: string[];
  /** voice: dil ve ses kimliği. */
  lang?: string;
  voice?: string;
}

export interface BankDeps {
  pipeline: Pick<EpisodePipeline, "createBankCharacter" | "fixBankDrawing" | "importBankCharacter">;
  store: AssetStore;
  /** Bağlı servisler: varsayılan ses bunlardan biri olmalı. */
  providers?: readonly ProviderAdapter[];
  print: (line: string) => void;
}

/** `--reference-images` / `--example-images` JSON'unu doğrular ve depodan okur. */
async function storedImages(store: AssetStore, json: string | undefined): Promise<{ key: string; mimeType: string; data: Uint8Array }[] | undefined> {
  if (!json) return undefined;
  let entries: unknown;
  try { entries = JSON.parse(json); } catch { throw new LocalizedError(msg("err.character.referencePayload")); }
  if (!Array.isArray(entries) || entries.some((item: unknown) => {
    if (!item || typeof item !== "object") return true;
    const { key, mimeType } = item as { key?: unknown; mimeType?: unknown };
    const validKey = typeof key === "string" && (/^gallery\/blobs\/[a-f0-9]{64}\.[a-z0-9]+$/.test(key) || UPLOAD_KEY.test(key));
    return !validKey || typeof mimeType !== "string";
  })) throw new LocalizedError(msg("err.character.referencePayload"));
  return Promise.all(entries.map(async (item) => {
    const entry = item as { key: string; mimeType: string };
    const data = await store.get(entry.key);
    if (!data) throw new LocalizedError(msg("err.character.referenceImageMissing", { id: entry.key }));
    return { key: entry.key, mimeType: entry.mimeType, data };
  }));
}

/** Varsayılan sesler: servis bağlı olmalı; `tr=ID` biçimi. Verilmemişse undefined. */
function readVoices(args: BankArgs, providers: readonly ProviderAdapter[]): VoicesByLang | undefined {
  if (!args.voiceService && !args.langVoice?.length) return undefined;
  if (!args.voiceService || !args.langVoice?.length) throw new Error("--voice-service ile en az bir --lang-voice <dil>=<ses kimliği> birlikte verilir");
  const entries = args.langVoice.map((item) => {
    const at = item.indexOf("=");
    if (at < 1 || at === item.length - 1) throw new Error(`--lang-voice <dil>=<ses kimliği> biçiminde olmalı: ${item}`);
    const { providerId, voiceId } = readVoiceChoice({ providerId: args.voiceService, voiceId: item.slice(at + 1) }, providers);
    return [item.slice(0, at), { providerId: providerId!, voiceId: voiceId! }] as const;
  });
  return VoicesByLang.parse(Object.fromEntries(entries));
}

/** Kısa ya da tam kimlik; bulunamazsa olduğu gibi (sonraki adım "bankada yok" der). */
const fullId = async (store: AssetStore, id: string) => (await listLibraryCharacters(store)).find((c) => c.id === id || c.id.startsWith(id))?.id ?? id;

/**
 * Karakter bankası: kütüphanedeki onaylı karakterler (bölümlerde çizilenler + bankada çizilenler).
 *   bank [list]                                   listeler
 *   bank add --name --desc --pack [--line] [--role] [--reference]   Claude çizer, kapı denetler (~$0.15–0.35)
 *   bank fix <çizim> [--note "..."]                                  reddedilen çizimi notla yeniden çizer
 *   bank import <dosya.svg> --name --desc --pack [--line] [--role] [--height] [--voice-service .. --lang-voice tr=..]
 *                                                                    hazır iskeletli çizimi kalite kapısından geçirip alır
 *   bank voice <kimlik> --lang tr --voice-service .. [--voice ..] | --remove   dildeki varsayılan sesi
 *   bank mascot <kimlik> --series "Seri" [--remove]                 serinin maskotu yapar/çıkarır
 */
export async function bankCommand(deps: BankDeps, sub: string | undefined, id: string | undefined, args: BankArgs): Promise<void> {
  switch (sub ?? "list") {
    case "list": {
      for (const c of await listLibraryCharacters(deps.store)) {
        const tags = [c.bank ? "banka" : "", c.mascotOf.length ? `maskot: ${c.mascotOf.join(", ")}` : ""].filter(Boolean).join(" · ");
        deps.print(
          `${c.id.slice(0, 8)}  ${c.name.padEnd(24)} ${(c.role ?? "").padEnd(16)} ${(c.pack ?? "özel").padEnd(18)} ${c.lineStyle.padEnd(8)} ${c.episodes.length} bölüm${tags ? `  ${tags}` : ""}`,
        );
      }
      return;
    }
    case "add": {
      if (!args.name?.trim() || !args.desc?.trim() || !args.pack) throw new Error("Kullanım: bank add --name \"...\" --desc \"...\" --pack <paket> [--line outline|flat|sketch|ink] [--role \"...\"]");
      const referenceImages = await storedImages(deps.store, args.referenceImages);
      const examples = await storedImages(deps.store, args.exampleImages);
      const keys = (images: typeof examples) => images?.map(({ key, mimeType }) => ({ key, mimeType }));
      const c = await deps.pipeline.createBankCharacter({
        name: args.name.trim(),
        description: args.desc.trim(),
        role: args.role,
        pack: args.pack,
        lineStyle: args.line ? LineStyle.parse(args.line) : undefined,
        reference: args.reference?.trim() || undefined,
        referenceIdentity: identityOf(referenceImages),
        referenceImages: referenceImages?.map(({ mimeType, data }) => ({ mimeType, data })),
        examples: examples?.map(({ mimeType, data }) => ({ mimeType, data })),
        exampleIdentity: identityOf(examples),
        request: { characterId: args.characterId, references: keys(referenceImages), examples: keys(examples), agentModels: args.agentModels },
      });
      if (args.characterId) await new CharacterRepository(deps.store).linkVector(args.characterId, c.key);
      deps.print(`${c.id.slice(0, 8)}  ${c.name} bankaya eklendi`);
      return;
    }
    case "import": {
      if (!id || !args.name?.trim() || !args.desc?.trim() || !args.pack) throw new Error("Kullanım: bank import <dosya.svg> --name \"...\" --desc \"...\" --pack <paket> [--line ...] [--role \"...\"] [--height 1.7] [--voice-service <servis> --lang-voice tr=<kimlik>]");
      const height = args.height === undefined ? undefined : Number(args.height);
      if (height !== undefined && !(height > 0 && height <= 4)) throw new Error("--height metre olarak 0 ile 4 arasında olmalı");
      // Sesler çizim denetlenmeden önce okunur: yazım hatası kapı harcamasından sonra çıkmasın.
      const voices = readVoices(args, deps.providers ?? []);
      const c = await deps.pipeline.importBankCharacter({
        name: args.name.trim(),
        description: args.desc.trim(),
        role: args.role,
        pack: args.pack,
        lineStyle: args.line ? LineStyle.parse(args.line) : undefined,
        svg: await readFile(id, "utf8"),
        height,
        voices,
      });
      deps.print(`${c.id.slice(0, 8)}  ${c.name} bankaya eklendi`);
      return;
    }
    case "voice": {
      if (!id || !args.lang || (!args.remove && !args.voiceService)) throw new Error("Kullanım: bank voice <kimlik> --lang <dil> (--voice-service <servis> [--voice <ses kimliği>] | --remove)");
      const voice = args.remove
        ? undefined
        : readVoiceChoice({ providerId: args.voiceService, voiceId: args.voice }, deps.providers ?? []);
      const c = await setCharacterVoice(deps.store, await fullId(deps.store, id), args.lang, voice && { providerId: voice.providerId!, ...(voice.voiceId ? { voiceId: voice.voiceId } : {}) });
      deps.print(`${c.id.slice(0, 8)}  ${c.name}: ${Object.entries(c.voices ?? {}).map(([lang, v]) => `${lang}=${v.providerId}${v.voiceId ? ` ${v.voiceId}` : ""}`).join(", ") || "varsayılan ses yok"}`);
      return;
    }
    case "fix": {
      if (!id) throw new Error("Kullanım: bank fix <çizim> [--note \"...\"]");
      const { character, characterId } = await deps.pipeline.fixBankDrawing(id, args.note);
      if (characterId) await new CharacterRepository(deps.store).linkVector(characterId, character.key);
      deps.print(`${character.id.slice(0, 8)}  ${character.name} bankaya eklendi`);
      return;
    }
    case "mascot": {
      if (!id || !args.series?.trim()) throw new Error("Kullanım: bank mascot <kimlik> --series \"Seri\" [--remove]");
      const full = (await listLibraryCharacters(deps.store)).find((c) => c.id === id || c.id.startsWith(id))?.id ?? id;
      await setMascot(deps.store, full, args.series, !args.remove);
      deps.print(args.remove ? "maskotluktan çıkarıldı" : "seri maskotu yapıldı");
      return;
    }
    default:
      throw new Error(`Bilinmeyen bank komutu: ${sub}`);
  }
}
