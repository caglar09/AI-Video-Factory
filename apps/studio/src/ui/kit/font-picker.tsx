"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import type { FontValue } from "../../lib/font-choice";
import type { MessageKey } from "../../lib/i18n";
import { Dugme } from "./button";
import { Secenek } from "./choice-group";
import { Pencere } from "./dialog";
import { foldText } from "./style-picker";

export type { FontValue };
export interface CatalogueItem { id: string; family: string; category: string; bold: boolean }
type Slot = "heading" | "body";

/** Türkçe harflerin hepsini gösteren örnek cümle; arayüz dili değil, denetlenen harfler. */
export const FONT_SENTENCE = "Pijamalı hasta yağız şoföre çabucak güvendi. İĞÜŞÖÇ";
const CATEGORIES = ["all", "sans-serif", "serif", "display", "handwriting", "monospace"] as const;
const PAGE = 24;

let catalogue: Promise<CatalogueItem[]> | undefined;
export function loadCatalogue(): Promise<CatalogueItem[]> {
  catalogue ??= fetch("/api/fonts").then(async (response) => {
    if (!response.ok) throw new Error(String(response.status));
    return ((await response.json()) as { fonts: CatalogueItem[] }).fonts;
  });
  // Başarısız istek saklanmaz: "Tekrar dene" yeniden sorar.
  catalogue.catch(() => { catalogue = undefined; });
  return catalogue;
}

interface Preview { family: string; weight: number }
const previews = new Map<string, Promise<Preview>>();
/** Önizleme yüzünü bizim sunucudan yükler; dönen CSS adı ve ağırlık videonun kullanacağı dosyanındır. */
export function loadPreview(id: string, role: Slot, look: "plain" | "bold", lang: string): Promise<Preview> {
  const key = `${id}/${role}/${look}/${lang}`;
  let task = previews.get(key);
  if (!task) {
    task = (async () => {
      const response = await fetch("/api/fonts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, role, look, lang }) });
      if (!response.ok) throw new Error(String(response.status));
      const { weight, files } = (await response.json()) as { weight: number; files: Record<string, string> };
      const families = await Promise.all(Object.entries(files).map(async ([subset, file]) => {
        const family = `YSP-${id}-${weight}-${subset}`;
        document.fonts.add(await new FontFace(family, `url(${JSON.stringify(`/api/assets/${file}`)})`, { weight: String(weight) }).load());
        return `'${family}'`;
      }));
      return { family: families.join(", "), weight };
    })();
    previews.set(key, task);
    task.catch(() => previews.delete(key));
  }
  return task;
}

/** Test için: saklanan liste ve önizlemeler unutulur. */
export function forgetFonts(): void {
  catalogue = undefined;
  previews.clear();
}

/** Bir satırın örneği: yalnız görünür olunca yüklenir. */
function Ornek({ font, role, look, lang }: { font: CatalogueItem; role: Slot; look: "plain" | "bold"; lang: string }) {
  const { t } = useI18n();
  const box = useRef<HTMLSpanElement>(null);
  const [face, setFace] = useState<Partial<Preview> & { failed?: boolean }>({});
  useEffect(() => {
    setFace({});
    let live = true;
    const load = () => loadPreview(font.id, role, look, lang).then(
      (preview) => { if (live) setFace(preview); },
      () => { if (live) setFace({ failed: true }); },
    );
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      watcher.disconnect();
      void load();
    });
    watcher.observe(box.current!);
    return () => { live = false; watcher.disconnect(); };
  }, [font.id, role, look, lang]);
  return (
    <span ref={box} data-part="yazi-ornegi" className={`block min-h-8 text-[20px]/[32px] [overflow-wrap:anywhere] ${face.family ? "" : "text-kit-soft"}`} style={face.family ? { fontFamily: face.family, fontWeight: face.weight } : undefined}>
      {face.failed ? <span className="text-kit-small">{t("fonts.unavailable")}</span> : FONT_SENTENCE}
    </span>
  );
}

const nameOf = (list: readonly CatalogueItem[], id: string) => list.find((font) => font.id === id)?.family ?? id;

export interface FontPickerProps {
  value: FontValue;
  /** Videonun dili: önizleme dosyası bu dilin harfleriyle denetlenir. */
  lang: string;
  onPick: (value: FontValue) => void;
  onClose: () => void;
}

/** Yazı tipi penceresi: başlık ve altyazı ayrı seçilir; "Bu seçimi kullan" uygular, kapatmak değiştirmez. */
export function YaziTipiPenceresi({ value, lang, onPick, onClose }: FontPickerProps) {
  const { t } = useI18n();
  const [list, setList] = useState<CatalogueItem[]>();
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState(value);
  const [slot, setSlot] = useState<Slot>("heading");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("all");
  const [count, setCount] = useState(PAGE);
  const load = () => {
    setFailed(false);
    loadCatalogue().then(setList, () => setFailed(true));
  };
  useEffect(load, []);
  const look = chosen.captionLook === "bold" ? "bold" : "plain";
  const words = foldText(query.trim());
  const shown = (list ?? []).filter((font) => (category === "all" || font.category === category) && (slot !== "body" || look !== "bold" || font.bold) && foldText(font.family).includes(words));
  const pick = (id: string) => setChosen({ ...chosen, [slot]: id });
  const option = (on: boolean) => `kit-focus block w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left ${on ? "border-kit-accent bg-kit-selected" : "border-kit-line bg-kit-field hover:border-kit-line-strong"}`;
  return (
    <Pencere open top size="large" part="yazi-penceresi" title={t("fonts.title")} onClose={onClose}>
      <div className="grid grid-cols-2 gap-3 max-[639px]:grid-cols-1">
        <Secenek label={t("fonts.slot")} part="yazi-yeri" value={slot} onChange={(next) => { setSlot(next); setCount(PAGE); }} options={[{ value: "heading", label: t("fonts.heading") }, { value: "body", label: t("fonts.body") }]} />
        <Secenek label={t("fonts.look")} part="altyazi-gorunumu" value={look} onChange={(captionLook) => setChosen({ ...chosen, captionLook })} options={[{ value: "plain", label: t("fonts.look.plain") }, { value: "bold", label: t("fonts.look.bold") }]} />
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="search"
          data-autofocus
          data-part="yazi-arama"
          aria-label={t("fonts.search")}
          placeholder={t("fonts.search")}
          value={query}
          onChange={(event) => { setQuery(event.target.value); setCount(PAGE); }}
          className="kit-focus min-h-11 min-w-0 flex-[1_1_220px] rounded-xl border border-kit-line bg-kit-card px-3 text-kit-text placeholder:text-kit-soft"
        />
        <select aria-label={t("fonts.category")} data-part="yazi-turu" value={category} onChange={(event) => { setCategory(event.target.value as typeof category); setCount(PAGE); }} className="kit-focus min-h-11 rounded-xl border border-kit-line bg-kit-card px-3 text-kit-text">
          {CATEGORIES.map((name) => <option key={name} value={name}>{t(`fonts.category.${name}` as MessageKey)}</option>)}
        </select>
      </div>
      <div data-part="yazi-listesi" className="flex max-h-[min(520px,calc(100dvh-420px))] min-h-[180px] flex-col gap-2 overflow-y-auto overscroll-contain max-[639px]:max-h-[max(180px,calc(100dvh-500px))]">
        {failed ? (
          <div role="alert" className="flex flex-col items-start gap-2 py-6"><p>{t("fonts.failed")}</p><Dugme onClick={load}>{t("fonts.retry")}</Dugme></div>
        ) : !list ? (
          <p role="status" className="py-6 text-kit-soft">{t("fonts.loading")}</p>
        ) : (
          <>
            <button type="button" aria-pressed={!chosen[slot]} onClick={() => pick("")} className={option(!chosen[slot])}>{t("fonts.auto")}</button>
            {shown.length === 0 && <p className="py-6 text-center text-kit-soft">{t("fonts.empty")}</p>}
            {shown.slice(0, count).map((font) => (
              <button key={font.id} type="button" data-font={font.id} aria-pressed={chosen[slot] === font.id} onClick={() => pick(font.id)} className={option(chosen[slot] === font.id)}>
                <span className="block text-kit-small text-kit-soft">{font.family}</span>
                <Ornek font={font} role={slot} look={look} lang={lang} />
              </button>
            ))}
            {shown.length > count && <Dugme look="ghost" onClick={() => setCount(count + PAGE)}>{t("fonts.more")}</Dugme>}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-kit-line pt-[18px]">
        <p data-part="yazi-secimi" className="min-w-0 flex-[1_1_260px] text-kit-small">
          {t("fonts.pair", { heading: chosen.heading ? nameOf(list ?? [], chosen.heading) : t("fonts.auto"), body: chosen.body ? nameOf(list ?? [], chosen.body) : t("fonts.auto") })}
        </p>
        <Dugme look="primary" size={48} onClick={() => { onPick(chosen); onClose(); }}>{t("fonts.use")}</Dugme>
      </div>
    </Pencere>
  );
}

/** "Yazı tipi" satırı (video paneli, Önizleme, Bitti): seçimin adı, altyazı görünümü ve "Değiştir". */
export function YaziTipiSatiri({ value, lang, onChange, names, reasons, disabled }: {
  value: FontValue;
  lang: string;
  onChange: (value: FontValue) => void;
  /** Videonun indirilmiş yüzlerinin adı: verilirse katalog sorulmaz ve otomatik seçim de adıyla yazılır. */
  names?: { heading?: string; body?: string };
  /** Planlayıcının (ya da kodun) her yüz için yazdığı gerekçe. */
  reasons?: { heading: string; body: string };
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<CatalogueItem[]>([]);
  const chosen = Boolean(value.heading || value.body);
  useEffect(() => {
    let live = true;
    if (chosen && !names) loadCatalogue().then((fonts) => { if (live) setList(fonts); }, () => {});
    return () => { live = false; };
  }, [value.heading, value.body]);
  const name = (slot: Slot) => names?.[slot] ?? (value[slot] ? nameOf(list, value[slot]) : t("fonts.auto"));
  const hint = value.captionLook === "bold" ? "fonts.boldHint" : value.captionLook === "plain" ? "fonts.plainHint" : "fonts.autoHint";
  return (
    <div data-part="yazi-satiri" className="flex items-center gap-3 rounded-[14px] bg-kit-field p-2.5">
      <span aria-hidden="true" className="flex h-12 w-14 flex-none items-center justify-center rounded-[10px] bg-kit-card">
        <svg viewBox="0 0 24 24" className="size-6 fill-none stroke-current stroke-2"><path d="M5 7V5h14v2M12 5v14M9 19h6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-kit-tiny text-kit-soft">{t("fonts.title")}</span>
        <span className="block font-medium [overflow-wrap:anywhere]">{chosen || names?.heading || names?.body ? t("fonts.pair", { heading: name("heading"), body: name("body") }) : t("fonts.auto")}</span>
        <span className="block text-kit-tiny text-kit-soft">{t(hint)}</span>
        {reasons && [...new Set([reasons.heading, reasons.body])].map((reason) => <span key={reason} data-part="yazi-gerekcesi" className="block text-kit-tiny text-kit-soft [overflow-wrap:anywhere]">{t("fonts.why", { reason })}</span>)}
      </span>
      <button type="button" data-part="yaziyi-degistir" aria-label={t("fonts.change.label")} disabled={disabled} onClick={() => setOpen(true)} className="kit-focus cursor-pointer rounded-lg px-1.5 py-3 text-kit-small text-kit-accent hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40">
        {t("fonts.change")}
      </button>
      {open && <YaziTipiPenceresi value={value} lang={lang} onPick={onChange} onClose={() => setOpen(false)} />}
    </div>
  );
}
