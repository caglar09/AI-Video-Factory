"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import type { MessageKey } from "../../lib/i18n";
import { VOICE_FILTERS, VOICE_PAGE_MAX, VOICE_SEARCH_MAX, type VoiceFilterName, type VoiceFilters, type VoiceListFailure, type VoicePage, type VoiceRow } from "../../lib/voyslity-types";
import { Dugme } from "./button";
import { Pencere } from "./dialog";
import { SecimKutusu } from "./select-box";

/*
 * VoysLity ses listesi: ses kimliğinin elle yazıldığı her yerde aynı pencere. Seçim, kimliği o alana yazar; kayıtlı
 * olan yine kimliktir, ad yalnız gösterilir. Liste ve örnekler Stüdyo sunucusundan gelir, tarayıcı servise bağlanmaz.
 */

export const isVoysLity = (providerId: string | undefined): boolean => Boolean(providerId?.startsWith("voyslity:"));

interface VoiceRef { providerId?: string; voiceId?: string }

/** Seçili VoysLity seslerinin bu bilgisayarda bilinen adları; bilinmeyen kimlik sonuçta yoktur. */
export function useVoiceNames(picks: readonly (VoiceRef | undefined)[]): Readonly<Record<string, string>> {
  const ids = [...new Set(picks.flatMap((pick) => (pick?.voiceId && isVoysLity(pick.providerId) ? [pick.voiceId] : [])))].sort().join(",");
  const [names, setNames] = useState<Readonly<Record<string, string>>>({});
  useEffect(() => {
    if (!ids) return;
    let active = true;
    void fetch(`/api/voices/voyslity/names?ids=${encodeURIComponent(ids)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as { names?: Record<string, string> }).names : undefined))
      .then((found) => { if (active && found) setNames(found); })
      // Ad yalnız gösterim içindir: okunamazsa kimlik yazılı kalır.
      .catch(() => {});
    return () => { active = false; };
  }, [ids]);
  return names;
}

/** Seçili sesin adı (biliniyorsa) ve listeyi açan düğme. */
export function SesKutuphanesi({ value, lang, onPick, disabled, speaker }: {
  value: string;
  /** Videonun ya da serinin dili: liste bu dille açılır. */
  lang: string;
  onPick: (voiceId: string) => void;
  disabled?: boolean;
  /** Aynı ekranda birden çok konuşan varsa düğmenin hangisine ait olduğu. */
  speaker?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const name = useVoiceNames([{ providerId: "voyslity:", voiceId: value }])[value];
  return (
    <div data-part="ses-kutuphanesi" className="flex min-w-0 flex-col gap-1.5">
      {name && <p className="text-kit-small break-words text-kit-soft">{t("voice-library.picked", { name })}</p>}
      <Dugme size={40} disabled={disabled} label={speaker ? t("voice-library.openFor", { name: speaker }) : undefined} onClick={() => setOpen(true)}>{t("voice-library.open")}</Dugme>
      <Pencere open={open} size="large" top title={t("voice-library.title")} sub={t("voice-library.sub")} onClose={() => setOpen(false)} part="ses-listesi">
        <Liste value={value} lang={lang} onPick={(id) => { onPick(id); setOpen(false); }} />
      </Pencere>
    </div>
  );
}

const SELECTS: readonly VoiceFilterName[] = ["language", "gender", "age", "quality", "useCase", "sort"];

function startFilters(lang: string): VoiceFilters {
  const base = lang.split("-")[0]!.toLowerCase();
  return { search: "", language: (VOICE_FILTERS.language as readonly string[]).includes(base) ? base : "", gender: "", age: "", quality: "", useCase: "", sort: "" };
}

interface Failure { code: VoiceListFailure; retryAfter?: number }

const FAILURES: Record<VoiceListFailure, MessageKey> = {
  noKey: "voice-library.error.noKey",
  key: "voice-library.error.key",
  licence: "voice-library.error.licence",
  busy: "voice-library.error.busy",
  filter: "voice-library.error.filter",
  unavailable: "voice-library.error.unavailable",
};

function Liste({ value, lang, onPick }: { value: string; lang: string; onPick: (voiceId: string) => void }) {
  const { t, locale } = useI18n();
  const [filters, setFilters] = useState(() => startFilters(lang));
  const [typed, setTyped] = useState("");
  const query = new URLSearchParams(Object.entries(filters).filter(([, one]) => one)).toString();
  // Sayfa sorguya aittir: filtre değişince ilk sayfadan başlanır.
  const [paging, setPaging] = useState({ query, page: 1 });
  const page = paging.query === query ? paging.page : 1;
  const [turn, setTurn] = useState(0);
  const [result, setResult] = useState<VoicePage & { query: string }>();
  const [failure, setFailure] = useState<Failure & { query: string }>();
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState("");
  const [broken, setBroken] = useState("");
  const player = useRef<HTMLAudioElement>(null);
  const sounding = useRef("");

  // Her harfte istek gitmez: servisin dakika sınırı seslendirmeyle ortaktır.
  useEffect(() => {
    const timer = setTimeout(() => setFilters((old) => (old.search === typed.trim() ? old : { ...old, search: typed.trim() })), 500);
    return () => clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    // Eski sorgunun yanıtı yenisinin üstüne yazamaz.
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setFailure(undefined);
    void (async () => {
      try {
        const res = await fetch(`/api/voices/voyslity?${query}${query ? "&" : ""}page=${page}`, { cache: "no-store", signal: controller.signal });
        const data = (await res.json()) as VoicePage & Partial<Failure>;
        if (!active) return;
        if (!res.ok || !data.voices) {
          setFailure({ query, code: data.code && data.code in FAILURES ? data.code : "unavailable", retryAfter: data.retryAfter });
        } else {
          setResult((old) => {
            const before = page > 1 && old?.query === query ? old.voices : [];
            return { ...data, query, voices: [...before, ...data.voices.filter((voice) => !before.some((one) => one.id === voice.id))] };
          });
        }
      } catch {
        if (active) setFailure({ query, code: "unavailable" });
      }
      if (active) setLoading(false);
    })();
    return () => { active = false; controller.abort(); };
  }, [query, page, turn]);

  const stop = () => {
    sounding.current = "";
    player.current!.pause();
    setPlaying("");
  };
  // Sorgu değişince çalan ses listeden düşebilir; durdurulacak düğmesi kalmaz.
  useEffect(() => stop(), [query]);
  const fail = (id: string) => {
    // Başka bir örneğe geçilirken kesilen çalma hata değildir.
    if (!id || sounding.current !== id) return;
    sounding.current = "";
    setPlaying("");
    setBroken(id);
  };
  const play = (id: string) => {
    sounding.current = id;
    setBroken("");
    setPlaying(id);
    player.current!.src = `/api/voices/voyslity/preview?id=${encodeURIComponent(id)}`;
    // Basışla aynı anda çağrılır: bekleyen bir çalma tarayıcıda engellenir.
    void player.current!.play().catch(() => fail(id));
  };

  const names = new Intl.DisplayNames([locale], { type: "language" });
  const label = (filter: VoiceFilterName, one: string): string => (filter === "language" ? names.of(one)! : t(`voice-library.${filter}.${one}` as MessageKey));
  const known = (filter: "gender" | "age" | "useCase", one: string | undefined) => (one && (VOICE_FILTERS[filter] as readonly string[]).includes(one) ? label(filter, one) : one);
  const filtered = Object.entries(filters).some(([name, one]) => one && name !== "sort") || typed !== "";
  const clear = () => {
    setTyped("");
    setFilters(startFilters(""));
  };
  const shown = result?.query === query ? result : undefined;
  const problem = failure?.query === query ? failure : undefined;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <audio ref={player} preload="none" onEnded={stop} onError={() => fail(sounding.current)} />
      <label className="flex flex-col gap-1.5">
        <span className="text-kit-small text-kit-soft">{t("voice-library.search")}</span>
        <input
          type="search"
          value={typed}
          maxLength={VOICE_SEARCH_MAX}
          autoComplete="off"
          spellCheck={false}
          data-autofocus
          onChange={(event) => setTyped(event.target.value)}
          className="kit-focus min-h-11 w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text"
        />
      </label>
      <div className="grid grid-cols-2 gap-2 min-[900px]:grid-cols-3">
        {SELECTS.map((filter) => (
          <SecimKutusu key={filter} label={t(`voice-library.${filter}`)} value={filters[filter]} onChange={(one) => setFilters((old) => ({ ...old, [filter]: one }))}>
            {/* Sıralamada boş değer servisin varsayılanıdır (öne çıkanlar). */}
            <option value="">{filter === "sort" ? label("sort", "trending") : t("voice-library.all")}</option>
            {VOICE_FILTERS[filter].filter((one) => one !== "trending").map((one) => <option key={one} value={one}>{label(filter, one)}</option>)}
          </SecimKutusu>
        ))}
      </div>
      {filtered && <Dugme look="ghost" size={36} onClick={clear}>{t("voice-library.clear")}</Dugme>}

      {shown && shown.voices.length > 0 && (
        <>
          <p role="status" className="text-kit-small text-kit-soft">{shown.total === undefined ? t("voice-library.shown", { n: shown.voices.length }) : t("voice-library.shownOf", { n: shown.voices.length, total: shown.total })}</p>
          <ul aria-label={t("voice-library.title")} className="flex flex-col gap-2">
            {shown.voices.map((voice) => (
              <Satir
                key={voice.id}
                voice={voice}
                meta={[known("gender", voice.gender), known("age", voice.age), voice.accent, known("useCase", voice.useCase)].filter(Boolean).join(" · ")}
                picked={voice.id === value}
                playing={playing === voice.id}
                broken={broken === voice.id}
                onPlay={() => (playing === voice.id ? stop() : play(voice.id))}
                onPick={() => onPick(voice.id)}
              />
            ))}
          </ul>
        </>
      )}
      {shown && shown.voices.length === 0 && !shown.hasMore && <p role="status" className="text-kit-soft">{t("voice-library.empty")}</p>}
      {loading && <p role="status" className="text-kit-small text-kit-soft">{t("voice-library.loading")}</p>}
      {problem && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 break-words text-kit-red">{t(FAILURES[problem.code], { sec: problem.retryAfter ?? 60 })}</p>
          {problem.code === "noKey" || problem.code === "key"
            ? <Dugme size={36} href="/settings/connections">{t("voice-library.connect")}</Dugme>
            : <Dugme size={36} onClick={() => setTurn((n) => n + 1)}>{t("common.retry")}</Dugme>}
        </div>
      )}
      {shown?.hasMore && !loading && !problem && page < VOICE_PAGE_MAX && (
        <Dugme full onClick={() => setPaging({ query, page: page + 1 })}>{t("voice-library.more")}</Dugme>
      )}
    </div>
  );
}

function Satir({ voice, meta, picked, playing, broken, onPlay, onPick }: { voice: VoiceRow; meta: string; picked: boolean; playing: boolean; broken: boolean; onPlay: () => void; onPick: () => void }) {
  const { t } = useI18n();
  return (
    <li data-voice={voice.id} className={`flex min-w-0 flex-wrap items-center gap-3 rounded-2xl border p-3 ${picked ? "border-kit-accent bg-kit-selected" : "border-kit-line"}`}>
      <div className={`min-w-0 flex-[1_1_240px] ${voice.usable ? "" : "opacity-60"}`}>
        <p className="font-semibold break-words">{voice.name}{picked && <span className="ml-2 text-kit-tiny font-normal text-kit-accent">{t("voice-library.current")}</span>}</p>
        {meta && <p className="text-kit-small break-words text-kit-soft">{meta}</p>}
        {voice.description && <p className="line-clamp-2 text-kit-tiny break-words text-kit-soft">{voice.description}</p>}
      </div>
      <div className="flex flex-none flex-wrap gap-2">
        {voice.preview
          ? <Dugme size={40} label={t(playing ? "voice-library.stopNamed" : "voice-library.playNamed", { name: voice.name })} onClick={onPlay}>{t(playing ? "voice-library.stop" : "voice-library.play")}</Dugme>
          : <span className="self-center text-kit-tiny text-kit-soft">{t("voice-library.noPreview")}</span>}
        <Dugme size={40} look="primary" disabled={!voice.usable} label={t("voice-library.pickNamed", { name: voice.name })} onClick={onPick}>{t("voice-library.pick")}</Dugme>
      </div>
      {!voice.usable && <p className="basis-full text-kit-small text-kit-soft">{t(voice.restriction === "paid" ? "voice-library.unusable.paid" : voice.restriction === "locked" ? "voice-library.unusable.locked" : "voice-library.unusable.other")}</p>}
      {broken && <p role="alert" className="basis-full text-kit-small text-kit-red">{t("voice-library.playFailed")}</p>}
    </li>
  );
}
