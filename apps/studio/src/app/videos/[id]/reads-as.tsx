"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from "react";
import type { ListenCost, pronunciationSettingsView } from "@ys/pipeline/light";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { Secenek } from "../../../ui/kit/choice-group";
import { costText } from "../../../ui/kit/cost-line";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useOutsidePress } from "../../../ui/kit/use-outside-press";
import { usePopup } from "../../../ui/kit/use-popup";
import { useI18n } from "../../locale-provider";
import type { Formatters, Locale, Translate } from "../../../lib/i18n";
import { asset, type Act } from "../../episodes/[id]/parts";

export type Readings = ReturnType<typeof pronunciationSettingsView>;
type Scope = "episode" | "shared";

export async function post<T>(id: string, body: unknown, fallback: string): Promise<T> {
  const res = await fetch(`/api/episodes/${id}/pronunciations`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? fallback);
  return data;
}

/** Videonun okunuş görünümü. version değişince yeniden okunur; iş sürerken eldeki görünüm kalır. Okunamazsa satır çizilmez. */
export function useReadings(id: string, version: string, busy: boolean) {
  const [view, setView] = useState<Readings>();
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (busy) return;
    let active = true;
    void fetch(`/api/episodes/${id}/pronunciations`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<Readings>) : undefined))
      .then((data) => { if (active && data?.lines) setView(data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [id, version, busy, turn]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  return { view, reload };
}

/** Sunucudaki terim anahtarıyla aynı karşılaştırma: boşluk ve büyük-küçük harf fark etmez. */
const keyOf = (text: string, lang: string) => text.trim().replace(/\s+/g, " ").toLocaleLowerCase(lang);

/** Tek kelime ya da yeniden okunacak sahneler için tutar cümlesi: kotalı seste karakter sayısı, fiyat bildirmeyen serviste "$0" yok. */
export function priceText(cost: ListenCost, t: Translate, locale: Locale, fmt: Formatters): string {
  return [cost.chars ? t("video-stops.reads.chars", { n: fmt.number(cost.chars) }) : "", cost.chars && !cost.usd && cost.priceKnown ? "" : costText(cost, t, locale)].filter(Boolean).join(" · ");
}

/** Okunuş penceresinin içi: kelime, böyle okunacak, dinle, nerede geçerli, kaydet, eski hâline dön. */
function WordForm({ id, start, view, busy, reload, onDone }: { id: string; start: string; view: Readings; busy: boolean; reload: () => void; onDone: () => void }) {
  const { t, locale, fmt } = useI18n();
  const [word, setWord] = useState(start);
  const [typed, setTyped] = useState<string>();
  const key = keyOf(word, view.lang);
  const own = Object.entries(view.overrides).find(([written]) => keyOf(written, view.lang) === key);
  const shared = view.shared.find((entry) => keyOf(entry.written, view.lang) === key);
  const found = Object.values(view.lines).flat().find((reading) => keyOf(reading.written, view.lang) === key);
  const spoken = typed ?? own?.[1] ?? shared?.spoken ?? found?.spoken ?? word;
  const [picked, setPicked] = useState<Scope>();
  const scope = picked ?? (own ? "episode" : "shared");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [cost, setCost] = useState<ListenCost & { text: string }>();
  const player = useRef<HTMLAudioElement>(null);
  const ready = Boolean(word.trim() && spoken.trim());

  // Tutar, düğmeye basılmadan önce yazılır; yazı sürerken her harfte sorulmaz.
  useEffect(() => {
    if (!ready || busy) return;
    let active = true;
    const timer = setTimeout(() => {
      post<ListenCost>(id, { type: "listen", written: word, spoken, estimate: true }, t("video-stops.reads.failed"))
        .then((data) => { if (active) { setCost({ ...data, text: spoken }); setError(""); } })
        .catch((cause: Error) => { if (active) setError(cause.message); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [id, word, spoken, ready, busy, t]);

  const run = async (work: () => Promise<void>) => {
    setWorking(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError((cause as Error).message);
      // Sürüm çakışmasında güncel görünüm okunur; yoksa her deneme aynı hatayı verir.
      reload();
    } finally {
      setWorking(false);
    }
  };
  const send = (body: Record<string, unknown>) => post(id, body, t("video-stops.reads.failed"));
  const listen = () => run(async () => {
    const { key: sound } = await post<{ key: string }>(id, { type: "listen", written: word, spoken, usd: cost!.usd, unpriced: cost!.unknownProviders }, t("video-stops.reads.failed"));
    player.current!.src = asset(sound);
    await player.current!.play();
  });
  const save = () => run(async () => {
    await send({ type: "put", scope, written: word.trim(), spoken: spoken.trim(), ...(scope === "shared" ? { revision: view.revision } : { fingerprint: view.fingerprint }) });
    // "Her videoda" seçildiyse bu videonun kendi kuralı ortak kaydın önünde kalmasın. Ortak kayıt yazılmadan silinmez.
    if (scope === "shared" && own) await send({ type: "remove", scope: "episode", written: own[0], fingerprint: view.fingerprint });
    onDone();
  });
  const restore = () => run(async () => {
    await send(own
      ? { type: "remove", scope: "episode", written: own[0], fingerprint: view.fingerprint }
      : { type: "remove", scope: "shared", written: shared!.written, revision: view.revision });
    onDone();
  });

  const price = cost && cost.text === spoken ? priceText(cost, t, locale, fmt) : undefined;
  const locked = busy || working;
  return (
    <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); if (ready && !locked) void save(); }}>
      {start ? <p className="font-semibold break-words">{start}</p> : <MetinKutusu label={t("video-stops.reads.word")} value={word} onChange={setWord} autofocus />}
      <MetinKutusu label={t("video-stops.reads.spoken")} value={spoken} onChange={setTyped} autofocus={Boolean(start)} />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <audio ref={player} preload="none" />
        <Dugme size={40} disabled={locked || !ready || price === undefined} onClick={() => void listen()}>{t("video-stops.reads.listen")}</Dugme>
        {price && <span className="text-kit-small text-kit-soft">{price}</span>}
      </div>
      <Secenek label={t("video-stops.reads.scope")} value={scope} onChange={setPicked} options={[{ value: "episode", label: t("video-stops.reads.episode") }, { value: "shared", label: t("video-stops.reads.shared") }]} />
      {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Dugme look="primary" size={40} type="submit" busy={working} disabled={busy || !ready}>{t("common.save")}</Dugme>
        {(own || shared) && <Dugme look="ghost" size={40} disabled={locked} onClick={() => void restore()}>{t("video-stops.reads.restore")}</Dugme>}
      </div>
    </form>
  );
}

/** Seçilen metinden sözlük terimi: sunucu ek ve noktalamayı kelimeye saymaz; onlarla kaydedilen kural hiç eşleşmez. */
export const termOf = (text: string) => text.replace(/^["'“‘«([]+|[.,;:!?…"'”’»)\]]+$/gu, "").replace(/(?<=.)['’]\p{Ll}+$/u, "");

const CHIP = "kit-focus min-h-9 cursor-pointer rounded-lg border border-kit-line bg-kit-field px-2.5 text-left break-words hover:border-kit-dashed";

interface PencereProps {
  /** Pencereyi açan düğme: pencere yanına konur, Esc odağı ona döndürür. */
  anchor: RefObject<HTMLButtonElement | null>;
  id: string;
  word: string;
  view: Readings;
  busy: boolean;
  reload: () => void;
  onDone: () => void;
  /** Esc ya da dışarı basma. */
  onClose: (by: "escape" | "outside") => void;
}

/** Okunuş penceresi: düğmesinin yanında açılır, odağı alana verir. Kelimesi değişince `key` ile yeniden kurulur. */
export function OkunusPenceresi({ anchor, onClose, ...form }: PencereProps): ReactNode {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const outside = useCallback(() => onClose("outside"), [onClose]);
  usePopup(true, anchor, box, "left");
  useOutsidePress(box, true, outside);
  useEffect(() => { box.current!.querySelector<HTMLInputElement>("[data-autofocus]")?.focus(); }, []);
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onClose("escape");
  };
  return (
    <div ref={box} role="dialog" aria-label={t("video-stops.reads.label")} onKeyDown={onKeyDown} className="fixed z-50 w-[min(340px,calc(100vw-12px))] no-scrollbar overflow-y-auto rounded-2xl border border-kit-line bg-kit-card p-4 text-kit text-kit-text shadow-xl">
      <WordForm start={form.word} id={form.id} view={form.view} busy={form.busy} reload={form.reload} onDone={form.onDone} />
    </div>
  );
}

/**
 * Sahne satırının altındaki okunuş çizgisi (plan §6.1). Farklı okunacak kelime yoksa çizilmez; metinde kelime seçilince
 * "Okunuşunu düzelt" aynı pencereyi açar. Sesi eski okunuşla kalmış sahnede "Sesi yenile" görünür.
 */
export function OkunusSatiri({ id, sceneId, view, selection, busy, reload, act }: { id: string; sceneId: string; view: Readings | undefined; selection: string; busy: boolean; reload: () => void; act: Act }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<{ word: string }>();
  const [redoing, setRedoing] = useState(false);
  const [error, setError] = useState("");
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback((by?: "escape" | "outside") => {
    setOpen(undefined);
    if (by === "escape") anchor.current?.focus();
  }, []);

  if (!view) return null;
  const readings = view.lines[sceneId] ?? [];
  const outdated = view.outdated.includes(sceneId);
  const word = selection.length <= 120 ? termOf(selection) : "";
  if (!readings.length && !word && !outdated && !open) return null;

  const show = (next: string) => (event: MouseEvent<HTMLButtonElement>) => { anchor.current = event.currentTarget; setOpen({ word: next }); reload(); };
  // Etki hesabı ve uygulama sunucudaki parmak iziyle yapılır; yalnız etkilenen sahnelerin sesi yeniden üretilir.
  const redo = async () => {
    setRedoing(true);
    setError("");
    try {
      const impact = await post<{ affected: string[]; fingerprint: string; revision: number; rulesFingerprint: string }>(id, { type: "preview" }, t("video-stops.reads.failed"));
      if (impact.affected.length) {
        await post(id, { type: "apply", fingerprint: impact.fingerprint, revision: impact.revision, rulesFingerprint: impact.rulesFingerprint }, t("video-stops.reads.failed"));
        await act({ type: "resume" });
      }
      reload();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setRedoing(false);
    }
  };

  return (
    <div data-part="okunus" className="mt-1 flex flex-col gap-1.5 text-kit-small text-kit-soft">
      <div className="flex flex-wrap items-center gap-1.5">
        {readings.length > 0 && (
          <>
            <span>{t("video-stops.reads.label")}:</span>
            {readings.map((reading) => (
              <button key={reading.written} type="button" aria-haspopup="dialog" className={CHIP} onClick={show(reading.written)}>
                {reading.written} → {keyOf(reading.written, view.lang) === keyOf(reading.spoken, view.lang) ? t("video-stops.reads.same") : reading.spoken}
              </button>
            ))}
            <button type="button" aria-haspopup="dialog" className={buttonClass("ghost", 36)} onClick={show("")}>{t("video-stops.reads.pick")}</button>
          </>
        )}
        {word && <button type="button" aria-haspopup="dialog" className={CHIP} onClick={show(word)}>{t("video-stops.reads.fix")}</button>}
      </div>
      {outdated && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Dugme size={40} busy={redoing} disabled={busy} onClick={() => void redo()}>{t("video-stops.reads.redo")}</Dugme>
          <span>{t("video-stops.reads.redoNote")}</span>
        </div>
      )}
      {error && <p role="alert" className="break-words text-kit-red">{error}</p>}
      {open && <OkunusPenceresi key={open.word} anchor={anchor} id={id} word={open.word} view={view} busy={busy} reload={reload} onDone={() => { close(); reload(); }} onClose={close} />}
    </div>
  );
}
