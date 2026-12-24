"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { stylePacksFor, type VideoLook } from "@ys/core/look";
import { STYLE_AUTO, STYLE_CUSTOM, STYLE_GROUPS, STYLE_PACKS, stylePackOf, type StyleGroup, type StylePack } from "@ys/core/styles";
import { useI18n } from "../../app/locale-provider";
import { translator, type Locale, type Translate } from "../../lib/i18n";
import { STYLE_PREVIEWS } from "../../lib/style-previews";
import { Dugme } from "./button";
import { Pencere } from "./dialog";
import { TikSimgesi } from "./icons";
import { OwnStyle } from "./own-style";

/** Seçim: hazır paket ya da kendi stilin (`stylePack: "custom"` + kimlik). Stilsiz / konuya göre: `stylePack: "auto"`. */
export interface StylePick { stylePack: string; customStyleId?: string }
export const NO_STYLE: StylePick = { stylePack: STYLE_AUTO };

/** Kayıtlı kendi stili (GET /api/styles/custom kaydının ekranda gereken kısmı). */
export interface CustomStyleOption { id: string; name: string; palette: readonly string[]; realistic?: boolean }
/** Stil örneklerinin anahtarları (`loadStyleSamples`); olmayan pakette kart paletinden çizilir. */
export type StyleSamples = Record<string, { character?: string; background?: string; figure?: string } | undefined>;

/** Pencerede bir kart: hazır paket ya da kendi stilin, aynı biçimde. */
interface Option { pick: StylePick; key: string; name: string; group?: StyleGroup; realistic: boolean; palette: readonly string[]; search: string; pack?: StylePack }

const keyOf = (pick: StylePick) => (pick.stylePack === STYLE_CUSTOM ? `custom:${pick.customStyleId}` : pick.stylePack);
/** Türkçe "ı/i" ve aksanlar aramada fark etmez: "gravur" "gravür"ü bulur. */
export const foldText = (text: string) => text.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

function optionsFor(packs: readonly StylePack[], customs: readonly CustomStyleOption[], t: Translate, other: Translate): Option[] {
  const groupWords = (group: StyleGroup) => [t(`tools.style.group.${group}`), other(`tools.style.group.${group}`), t(`tools.style.hint.${group}`), other(`tools.style.hint.${group}`)];
  return [
    ...customs.map((style) => ({
      pick: { stylePack: STYLE_CUSTOM, customStyleId: style.id }, key: `custom:${style.id}`, name: style.name, realistic: Boolean(style.realistic), palette: style.palette,
      search: foldText([style.name, t("tools.style.custom"), other("tools.style.custom")].join(" ")),
    })),
    ...packs.map((pack) => ({
      pick: { stylePack: pack.id }, key: pack.id, name: pack.name.tr, group: pack.group, realistic: Boolean(pack.realistic), palette: pack.palette, pack,
      search: foldText([pack.name.tr, pack.name.en, pack.suits, ...groupWords(pack.group)].join(" ")),
    })),
  ];
}

/** Göreli parlaklık: paletten gök, güneş ve tepeler seçilir. */
const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const chroma = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return Math.max(...c) - Math.min(...c);
};

/** Örneği olmayan stilin kartı: paletten çizilmiş küçük manzara (14. ekrandaki kartların biçimi). Kod üretir, ağ yok. */
export function PaletteScene({ palette, className = "" }: { palette: readonly string[]; className?: string }) {
  const colors = palette.length ? [...palette] : ["#2c2c31"];
  const byLight = [...colors].sort((a, b) => light(b) - light(a));
  const sky = byLight[0]!;
  const sun = [...colors].sort((a, b) => chroma(b) - chroma(a))[0]!;
  const far = byLight[Math.min(1, byLight.length - 1)]!;
  const near = byLight.at(-1)!;
  const mid = byLight[Math.floor(byLight.length / 2)]!;
  return (
    <svg aria-hidden="true" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" className={className}>
      <rect width="160" height="100" fill={sky} />
      <circle cx="34" cy="28" r="11" fill={sun === sky ? mid : sun} />
      <path d="M0 74Q40 48 82 66T160 58V100H0z" fill={far === sky ? mid : far} />
      <path d="M0 88Q50 70 96 84T160 80V100H0z" fill={near} />
    </svg>
  );
}

const sampleSrc = (pack: string, kind: "character" | "background", key: string) => `/api/styles/${encodeURIComponent(pack)}/sample?kind=${kind}&v=${encodeURIComponent(key)}`;

/** Kartın resmi: hareketli önizlemesi olanın karesi (üstüne gelince oynar), örneği olanın mekânı ve karakteri, yoksa paletten çizim. */
function Thumb({ option, samples, playing }: { option: Option; samples?: StyleSamples; playing: boolean }) {
  const id = option.pack?.id;
  const motion = id ? STYLE_PREVIEWS[id] : undefined;
  const keys = id ? samples?.[id] : undefined;
  const box = "block h-[118px] w-full";
  if (motion && id) {
    return (
      <span className={`relative ${box}`}>
        <img src={`/style-previews/${id}.jpg?v=${motion.version}`} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
        {playing && <video aria-hidden="true" src={`/style-previews/${id}.mp4?v=${motion.version}`} autoPlay muted loop playsInline className="absolute inset-0 size-full object-cover" />}
      </span>
    );
  }
  if (id && keys?.background) {
    return (
      <span className={`relative overflow-hidden ${box}`}>
        <img src={sampleSrc(id, "background", keys.background)} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
        {keys.character && <img src={keys.figure ? `/api/assets/${keys.figure}` : sampleSrc(id, "character", keys.character)} alt="" loading="lazy" className="absolute bottom-[4%] left-1/2 h-[80%] -translate-x-1/2 object-contain" />}
      </span>
    );
  }
  return <PaletteScene palette={option.palette} className={box} />;
}

const reducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Seçimin adı ve alt satırı: satırda ve pencerenin altında aynı. */
function describe(pick: StylePick, customs: readonly CustomStyleOption[], t: Translate, locale: Locale, noneKind: "none" | "auto"): { name: string; hint: string; palette: readonly string[]; pack?: StylePack } {
  if (pick.stylePack === STYLE_CUSTOM) {
    const own = customs.find((style) => style.id === pick.customStyleId);
    return { name: own?.name ?? t("tools.style.custom"), hint: t("tools.style.customHint"), palette: own?.palette ?? [] };
  }
  const pack = stylePackOf(pick.stylePack);
  if (!pack) return { name: t(`tools.style.${noneKind}`), hint: t(noneKind === "auto" ? "tools.style.autoHint" : "tools.style.noneHint"), palette: [] };
  return { name: pack.name[locale], hint: t(`tools.style.hint.${pack.group}`), palette: pack.palette, pack };
}

export interface StilPenceresiProps {
  open: boolean;
  value: StylePick;
  onPick: (pick: StylePick) => void;
  onClose: () => void;
  /** Başlık; verilmezse "Stil seç". */
  title?: string;
  sub?: string;
  /** Görünüme göre izinli stiller (§7.6); verilmezse hepsi. */
  look?: VideoLook;
  /** Stilsiz devam edilebilir mi. Fotoğraf ve oyun varlığında "Stilsiz devam et", videoda "Stili konuya göre sen seç" (`noneKind: "auto"`). */
  allowNone?: boolean;
  noneKind?: "none" | "auto";
  customs?: readonly CustomStyleOption[];
  onCreated?: (style: CustomStyleOption) => void;
  samples?: StyleSamples;
  /** Test ve ölçüm için paket listesi; verilmezse STYLE_PACKS. Yeni paket yalnız listeye eklenerek pencerede çıkar. */
  packs?: readonly StylePack[];
}

/**
 * Stil penceresi (14. ekran, §4.14): arama (ad ve açıklama, iki dilde), sekiz süzgeç (gruplardan), dört kolon, altta seçili
 * stil. Karta basmak ön seçimdir; "Bu stili kullan" seçer ve kapatır. "Kapat", Esc ya da dışarı basmak seçimi değiştirmez,
 * odak açan düğmeye döner. Izgara tek Tab durağıdır, oklarla gezilir (yukarı ve aşağı bir satır).
 */
export function StilPenceresi(props: StilPenceresiProps) {
  return props.open ? <Acik {...props} /> : null;
}

const COLUMNS = 4;

/** Izgaranın o anki kolon sayısı: 1100 px altında iki kolon. Okunamazsa (çizilmemiş) dört kabul edilir. */
function columnsOf(grid: HTMLElement): number {
  const tracks = getComputedStyle(grid).gridTemplateColumns.trim();
  return tracks && tracks !== "none" ? tracks.split(/\s+/).length : COLUMNS;
}

function Acik({ value, onPick, onClose, title, sub, look, allowNone = false, noneKind = "none", customs = [], onCreated, samples, packs = STYLE_PACKS }: StilPenceresiProps) {
  const { t, locale } = useI18n();
  // Arama iki dilde çalışsın diye öbür dilin sözlüğü de okunur.
  const other = useMemo(() => translator(locale === "tr" ? "en" : "tr"), [locale]);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<StyleGroup | "all">("all");
  const [chosen, setChosen] = useState<StylePick>(value);
  const [playing, setPlaying] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const [own, setOwn] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const all = useMemo(() => optionsFor(stylePacksFor(look, packs), customs, t, other), [look, packs, customs, t, other]);
  const words = foldText(query.trim()).split(/\s+/).filter(Boolean);
  const shown = all.filter((option) =>
    (group === "all" || option.group === group || (group === "realistic" && !option.pack && option.realistic)) &&
    words.every((word) => option.search.includes(word)));
  const chosenKey = keyOf(chosen);
  const showOwn = group === "all" && !query.trim();
  const keys = [...(showOwn ? ["own"] : []), ...shown.map((option) => option.key)];
  const focusKey = cursor && keys.includes(cursor) ? cursor : keys.includes(chosenKey) ? chosenKey : keys[0];
  const current = describe(chosen, customs, t, locale, noneKind);

  const move = (event: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const columns = columnsOf(grid.current!);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[event.key];
    const target = event.key === "Home" ? 0 : event.key === "End" ? keys.length - 1 : step === undefined ? undefined : Math.min(keys.length - 1, Math.max(0, at + step));
    if (target === undefined) return;
    event.preventDefault();
    setCursor(keys[target]!);
    grid.current?.querySelectorAll<HTMLButtonElement>("button[data-grid-item]")[target]?.focus();
  };

  const use = (pick: StylePick) => {
    onPick(pick);
    onClose();
  };

  if (own) return <Pencere open top size="large" title={t("tools.own.title")} onClose={onClose}><OwnStyle onBack={() => setOwn(false)} onSaved={(saved) => {
    onCreated?.({ id: saved.id, name: saved.recipe.name, palette: saved.recipe.palette, realistic: saved.recipe.realistic });
    use({ stylePack: STYLE_CUSTOM, customStyleId: saved.id });
  }} /></Pencere>;

  return (
    <Pencere
      open
      top
      size="large"
      part="stil-penceresi"
      titlePart="baslik"
      title={title ?? t("tools.style.title")}
      sub={sub}
      onClose={onClose}
      tools={(
        <label className="relative min-w-[200px] flex-[0_1_260px]">
          <span className="sr-only">{t("tools.style.search", { n: all.length })}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="pointer-events-none absolute top-[13px] left-3 size-[18px] fill-none stroke-kit-soft stroke-2"><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" strokeLinecap="round" /></svg>
          <input
            type="search"
            data-autofocus
            data-part="arama"
            value={query}
            placeholder={t("tools.style.search", { n: all.length })}
            onChange={(event) => setQuery(event.target.value)}
            className="kit-focus min-h-11 w-full rounded-xl border border-kit-line bg-kit-card py-0 pr-3 pl-10 text-kit-text placeholder:text-kit-soft"
          />
        </label>
      )}
    >
      <div role="group" aria-label={t("tools.style.filters")} data-part="stil-suzgeci" className="flex flex-wrap gap-2">
        {(["all", ...STYLE_GROUPS] as const).map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={group === g}
            onClick={() => setGroup(g)}
            className={`kit-focus min-h-9 cursor-pointer whitespace-nowrap rounded-[10px] border px-3.5 ${group === g ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-card text-kit-soft hover:text-kit-text"}`}
          >
            {g === "all" ? t("tools.style.all") : t(`tools.style.group.${g}`)}
          </button>
        ))}
      </div>
      <p aria-live="polite" className="sr-only">{t("tools.style.results", { n: shown.length })}</p>
      <div
        ref={grid}
        role="group"
        aria-label={t("tools.style.list")}
        data-part="stil-kartlari"
        className="grid max-h-[min(506px,calc(100dvh-341px))] min-h-[180px] grid-cols-4 no-scrollbar content-start gap-3 overflow-y-auto overscroll-contain max-[1100px]:grid-cols-2"
      >
        {showOwn && <button type="button" data-grid-item tabIndex={focusKey === "own" ? 0 : -1} onKeyDown={(event) => move(event, 0)} onClick={() => setOwn(true)} className="kit-focus min-h-[160px] rounded-[14px] border border-dashed border-kit-line text-kit-accent">+ {t("tools.own.title")}</button>}
        {shown.length === 0 && <p className="col-span-full py-10 text-center text-kit-soft">{t("tools.style.empty")}</p>}
        {shown.map((option, at) => {
          const on = option.key === chosenKey;
          const name = option.pack ? option.pack.name[locale] : option.name;
          return (
            <button
              key={option.key}
              type="button"
              data-style-option
              data-grid-item
              aria-pressed={on}
              tabIndex={option.key === focusKey ? 0 : -1}
              onClick={() => { setChosen(option.pick); setCursor(option.key); }}
              onDoubleClick={() => use(option.pick)}
              onKeyDown={(event) => move(event, at + (showOwn ? 1 : 0))}
              onFocus={() => !reducedMotion() && setPlaying(option.key)}
              onBlur={() => setPlaying(undefined)}
              onMouseEnter={() => !reducedMotion() && setPlaying(option.key)}
              onMouseLeave={() => setPlaying(undefined)}
              className={`kit-focus relative cursor-pointer overflow-hidden rounded-[14px] bg-kit-field p-0 text-left -outline-offset-2! ${on ? "border-[3px] border-kit-accent" : "border border-kit-line hover:border-kit-line-strong"}`}
            >
              <Thumb option={option} samples={samples} playing={playing === option.key} />
              <span className="block truncate px-3 py-2.5 font-medium">{name}</span>
              {on && <span className="absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-full bg-kit-accent text-kit-on-accent"><TikSimgesi /></span>}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-kit-line pt-[18px]">
        <div className="min-w-0 flex-[1_1_260px]">
          <p className="text-[15px]/[22px] font-semibold">{current.name}</p>
          <p className="text-kit-small text-kit-soft">{current.hint}</p>
        </div>
        {allowNone && <Dugme look="ghost" size={48} onClick={() => use(NO_STYLE)}>{t(noneKind === "auto" ? "tools.style.useAuto" : "tools.style.useNone")}</Dugme>}
        <Dugme look="primary" size={48} disabled={!current.pack && chosen.stylePack !== STYLE_CUSTOM} onClick={() => use(chosen)}>{t("tools.style.use")}</Dugme>
      </div>
    </Pencere>
  );
}

/**
 * Seçili stil satırı (02 ve 04, 56×48 resim): ad, alt satır ve "Değiştir". "Değiştir" stil penceresini açar; pencere
 * kapanınca odak bu düğmeye döner. Stil yoksa satır "Stil yok" ya da videoda "Konuya göre seçilecek" der.
 */
export function StilSatiri({ value, onChange, hint, part, cover, samples, ...dialog }: Omit<StilPenceresiProps, "open" | "onPick" | "onClose"> & {
  onChange: (pick: StylePick) => void;
  /** Alt satır; verilmezse stilin grubuna göre ("Tarih anlatımları için uygun"). Projeden gelen stilde "Stil projeden geldi". */
  hint?: string;
  part?: string;
  /** Proje sayfasının yan paneli (13. ekran): küçük satır yerine büyük resim, ad, `note` ve `action` düğmesi. */
  cover?: { note: string; action: string };
}) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CustomStyleOption[]>([]);
  const customs = [...created, ...(dialog.customs ?? []).filter((style) => !created.some((item) => item.id === style.id))];
  const current = describe(value, customs, t, locale, dialog.noneKind ?? "none");
  const picker = <StilPenceresi {...dialog} samples={samples} customs={customs} onCreated={(style) => { setCreated((list) => [style, ...list]); dialog.onCreated?.(style); }} value={value} open={open} onClose={() => setOpen(false)} onPick={onChange} />;
  const preview = current.pack && STYLE_PREVIEWS[current.pack.id]
    ? `/style-previews/${current.pack.id}.jpg?v=${STYLE_PREVIEWS[current.pack.id]!.version}`
    : current.pack && samples?.[current.pack.id]?.background ? sampleSrc(current.pack.id, "background", samples[current.pack.id]!.background!) : undefined;
  if (cover) {
    return (
      <div data-part={part ?? "stil-kapagi"}>
        <div className="relative h-[190px] bg-kit-field">
          {preview ? <img src={preview} alt="" className="size-full object-cover" /> : <PaletteScene palette={current.palette} className="block size-full" />}
          <button type="button" data-part="stili-degistir" onClick={() => setOpen(true)} className="kit-focus absolute bottom-3 left-3 min-h-11 cursor-pointer rounded-xl bg-kit-ground px-4 font-medium">{cover.action}</button>
        </div>
        <div className="px-5 pt-5">
          <h2 className="text-[18px]/[26px] font-semibold break-words">{current.name}</h2>
          <p className="text-kit-soft">{cover.note}</p>
        </div>
        {picker}
      </div>
    );
  }
  return (
    <div data-part={part ?? "stil-satiri"} className="flex items-center gap-3 rounded-[14px] bg-kit-field p-2.5">
      <span className="h-12 w-14 flex-none overflow-hidden rounded-[10px] bg-kit-card">
        {current.pack && STYLE_PREVIEWS[current.pack.id]
          ? <img src={preview} alt="" className="size-full object-cover" />
          : current.palette.length > 0 && <PaletteScene palette={current.palette} className="block size-full" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{current.name}</span>
        <span className="block truncate text-kit-tiny text-kit-soft">{hint ?? current.hint}</span>
      </span>
      <button type="button" data-part="stili-degistir" onClick={() => setOpen(true)} className="kit-focus cursor-pointer rounded-lg px-1.5 py-3 text-kit-small text-kit-accent hover:brightness-110">
        {t("tools.style.change")}
      </button>
      {picker}
    </div>
  );
}
