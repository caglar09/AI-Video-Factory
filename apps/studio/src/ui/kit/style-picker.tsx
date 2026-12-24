"use client";

import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { stylePacksFor, type VideoLook } from "@ys/core/look";
import { STYLE_AUTO, STYLE_CUSTOM, STYLE_GROUPS, STYLE_PACKS, stylePackOf, suitsCharacter, type StyleGroup, type StylePack } from "@ys/core/styles";
import { useI18n } from "../../app/locale-provider";
import { translator, type Locale, type MessageKey, type Translate } from "../../lib/i18n";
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
/** Paket ya da kendi stilin olmayan kayıtlı bir değer (Kütüphane süzgeci: konuya göre, eski kimlikler). */
export interface OtherStyleOption { stylePack: string; name: string }
/** Seçim yokken: fotoğrafta "stil yok", videoda "konuya göre", süzgeçte "bütün stiller". */
type NoneKind = "none" | "auto" | "any";

/** Pencerede bir kart: hazır paket, kendi stilin ya da kayıtlı başka bir değer, aynı biçimde. */
interface Option { pick: StylePick; key: string; name: string; group?: StyleGroup; realistic: boolean; palette: readonly string[]; search: string; pack?: StylePack; custom?: boolean }

const keyOf = (pick: StylePick) => (pick.stylePack === STYLE_CUSTOM && pick.customStyleId ? `custom:${pick.customStyleId}` : pick.stylePack);
/** Türkçe "ı/i" ve aksanlar aramada fark etmez: "gravur" "gravür"ü bulur. */
export const foldText = (text: string) => text.toLocaleLowerCase("tr").replaceAll("ı", "i").normalize("NFD").replace(/\p{M}/gu, "");

/** Hazır paketin resmi (`pnpm styles:previews` yazar); resmi olmayan pakette undefined. */
export const stylePicture = (id: string): string | undefined => (STYLE_PREVIEWS[id] ? `/style-previews/${id}.jpg?v=${STYLE_PREVIEWS[id]}` : undefined);

function optionsFor(packs: readonly StylePack[], customs: readonly CustomStyleOption[], others: readonly OtherStyleOption[], t: Translate, other: Translate, locale: Locale): Option[] {
  const groupWords = (group: StyleGroup) => [t(`tools.style.group.${group}`), other(`tools.style.group.${group}`), t(`tools.style.hint.${group}`), other(`tools.style.hint.${group}`)];
  return [
    ...customs.map((style) => ({
      pick: { stylePack: STYLE_CUSTOM, customStyleId: style.id }, key: `custom:${style.id}`, name: style.name, realistic: Boolean(style.realistic), palette: style.palette, custom: true,
      search: foldText([style.name, t("tools.style.custom"), other("tools.style.custom")].join(" ")),
    })),
    ...others.map((item) => ({ pick: { stylePack: item.stylePack }, key: item.stylePack, name: item.name, realistic: false, palette: [], search: foldText(item.name) })),
    ...packs.map((pack) => ({
      pick: { stylePack: pack.id }, key: pack.id, name: pack.name[locale], group: pack.group, realistic: Boolean(pack.realistic), palette: pack.palette, pack,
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

/** Kartın resmi: hazır pakette kendi resmi; kendi stilinde (ve resmi olmayanda) paletten çizim. İkisi de 16:9, yer baştan ayrılır. */
function Thumb({ option }: { option: Option }) {
  const picture = option.pack && stylePicture(option.pack.id);
  if (picture) return <img src={picture} alt="" loading="lazy" width={640} height={360} className="block aspect-video h-auto w-full bg-kit-card object-cover" />;
  return <PaletteScene palette={option.palette} className="block aspect-video w-full" />;
}

/** Seçimin adı ve alt satırı: satırda ve pencerenin altında aynı. */
function describe(pick: StylePick, customs: readonly CustomStyleOption[], others: readonly OtherStyleOption[], t: Translate, locale: Locale, noneKind: NoneKind): { name: string; hint: string; palette: readonly string[]; pack?: StylePack; other?: boolean } {
  const known = others.find((item) => item.stylePack === keyOf(pick));
  if (known) return { name: known.name, hint: "", palette: [], other: true };
  if (pick.stylePack === STYLE_CUSTOM) {
    const own = customs.find((style) => style.id === pick.customStyleId);
    return { name: own?.name ?? t("tools.style.custom"), hint: t("tools.style.customHint"), palette: own?.palette ?? [] };
  }
  const pack = stylePackOf(pick.stylePack);
  if (!pack) return { name: t(`tools.style.${noneKind}`), hint: t(`tools.style.${noneKind}Hint`), palette: [] };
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
  /**
   * Stilsiz devam edilebilir mi. Fotoğraf ve oyun varlığında "Stilsiz devam et", videoda "Stili konuya göre sen seç"
   * (`noneKind: "auto"`), süzgeçte "Stil süzgecini kaldır" (`"any"`, seçim `stylePack: ""`).
   */
  allowNone?: boolean;
  noneKind?: NoneKind;
  customs?: readonly CustomStyleOption[];
  onCreated?: (style: CustomStyleOption) => void;
  /** Kendi stilin kurulamayan yerde (karakter çizimi, süzgeç) false. */
  canCreate?: boolean;
  others?: readonly OtherStyleOption[];
  /**
   * Karakter için stil seçilen yer: karaktere uyan paketler gruplarında önde, uymayanlar en sonda "Diğerleri" bölümünde
   * (gizlenmez, aranır ve seçilir). "drawing": stil çizgi video çizimine de gider. Verilmezse düzen her yerdeki gibi.
   */
  characterUse?: "photo" | "drawing";
  /** Test ve ölçüm için paket listesi; verilmezse STYLE_PACKS. Yeni paket yalnız listeye eklenerek pencerede çıkar. */
  packs?: readonly StylePack[];
}

/**
 * Stil penceresi (14. ekran, §4.14): stil seçilen her yerde aynı pencere. Arama (ad ve açıklama, iki dilde), sekiz süzgeç
 * (gruplardan); "Hepsi"de kartlar grup başlıklarıyla ayrılır. Dört kolon, altta seçili stil. Karta basmak ön seçimdir;
 * "Bu stili kullan" seçer ve kapatır. "Kapat", Esc ya da dışarı basmak seçimi değiştirmez, odak açan düğmeye döner.
 * Izgara tek Tab durağıdır, oklarla gezilir (yukarı ve aşağı bir satır). Açılınca seçili kart görünür yere kayar.
 * Açıklama üstüne gelince ve klavye odağında görünür; dokunmatik ekranda karttaki "i" düğmesiyle, seçmeden.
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

/**
 * Yukarı ve aşağı ok: her bölüm yeni satırdan başladığı için satırlar bölüm bölüm kurulur. Yan satır kısaysa o satırın
 * sonuna gidilir; ilk satırın üstü ilk karta, son satırın altı son karta.
 */
function rowStep(sizes: readonly number[], at: number, columns: number, by: 1 | -1): number {
  const rows: number[][] = [];
  let next = 0;
  for (const size of sizes) {
    for (let left = size; left > 0; left -= columns) rows.push(Array.from({ length: Math.min(columns, left) }, () => next++));
  }
  const row = rows.findIndex((items) => items.includes(at));
  const target = rows[row + by];
  if (!target) return by < 0 ? 0 : next - 1;
  return target[Math.min(rows[row]!.indexOf(at), target.length - 1)]!;
}

function Acik({ value, onPick, onClose, title, sub, look, allowNone = false, noneKind = "none", customs = [], onCreated, canCreate = true, others = [], characterUse, packs = STYLE_PACKS }: StilPenceresiProps) {
  const { t, locale } = useI18n();
  // Arama iki dilde çalışsın diye öbür dilin sözlüğü de okunur.
  const other = useMemo(() => translator(locale === "tr" ? "en" : "tr"), [locale]);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<StyleGroup | "all">("all");
  const [chosen, setChosen] = useState<StylePick>(value);
  const [cursor, setCursor] = useState<string>();
  const [about, setAbout] = useState<string>();
  const [own, setOwn] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const uid = useId();
  const all = optionsFor(stylePacksFor(look, packs), customs, others, t, other, locale);
  const words = foldText(query.trim()).split(/\s+/).filter(Boolean);
  const inGroup = (option: Option, g: StyleGroup) => option.group === g || (g === "realistic" && !option.pack && option.realistic);
  const shown = all.filter((option) => (group === "all" || inGroup(option, group)) && words.every((word) => option.search.includes(word)));
  // Bu yerde hiç stili olmayan grubun düğmesi gösterilmez.
  const groups = STYLE_GROUPS.filter((g) => all.some((option) => inGroup(option, g)));
  const chosenKey = keyOf(chosen);
  const showOwn = canCreate && group === "all" && !query.trim();
  const lead = shown.filter((option) => !option.pack);
  const poor = (option: Option) => Boolean(characterUse && option.pack && !suitsCharacter(option.pack, characterUse === "drawing"));
  const main = shown.filter((option) => !poor(option));
  // "Hepsi"de: önce kendi stillerin, sonra gruplar süzgeç sırasıyla. Bir grup seçiliyken tek liste. Karakter için seçimde
  // uymayanlar her iki durumda da en sona ayrılır.
  const sections = [
    ...(group === "all"
      ? [
        { id: "lead", title: lead.some((option) => option.custom) ? t("tools.style.yours") : undefined, items: lead },
        ...STYLE_GROUPS.map((g) => ({ id: g, title: t(`tools.style.group.${g}`), items: main.filter((option) => option.group === g) })),
      ]
      : [{ id: group, title: undefined, items: main }]),
    { id: "poor", title: t("tools.style.others"), items: shown.filter(poor) },
  ].filter((section) => section.items.length > 0 || (section.id === "lead" && showOwn));
  const sizes = sections.map((section) => section.items.length + (section.id === "lead" && showOwn ? 1 : 0));
  const keys = sections.flatMap((section) => [...(section.id === "lead" && showOwn ? ["own"] : []), ...section.items.map((option) => option.key)]);
  const focusKey = cursor && keys.includes(cursor) ? cursor : keys.includes(chosenKey) ? chosenKey : keys[0];
  const current = describe(chosen, customs, others, t, locale, noneKind);

  // Açılışta seçili kart kaydırma alanının ortasına gelir (pencerenin kendisi kaymaz).
  useEffect(() => {
    const box = grid.current;
    const on = box?.querySelector<HTMLElement>("[aria-pressed=true]")?.parentElement;
    if (box && on) box.scrollTop = on.offsetTop - (box.clientHeight - on.offsetHeight) / 2;
  }, []);

  const move = (event: KeyboardEvent<HTMLButtonElement>, key: string) => {
    const at = keys.indexOf(key);
    const last = keys.length - 1;
    const target = event.key === "Home" ? 0
      : event.key === "End" ? last
        : event.key === "ArrowRight" ? Math.min(last, at + 1)
          : event.key === "ArrowLeft" ? Math.max(0, at - 1)
            : event.key === "ArrowDown" ? rowStep(sizes, at, columnsOf(grid.current!), 1)
              : event.key === "ArrowUp" ? rowStep(sizes, at, columnsOf(grid.current!), -1)
                : undefined;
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
      <div role="group" aria-label={t("tools.style.filters")} data-part="stil-suzgeci" className="no-scrollbar -m-1 flex flex-wrap gap-2 p-1 max-[639px]:flex-nowrap max-[639px]:overflow-x-auto">
        {(["all", ...groups] as const).map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={group === g}
            onClick={() => { setGroup(g); grid.current!.scrollTop = 0; }}
            className={`kit-focus min-h-9 flex-none cursor-pointer whitespace-nowrap rounded-[10px] border px-3.5 ${group === g ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-card text-kit-soft hover:text-kit-text"}`}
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
        className="relative grid max-h-[min(640px,calc(100dvh-341px))] min-h-[180px] grid-cols-4 no-scrollbar content-start gap-3 overflow-y-auto overscroll-contain max-[1100px]:grid-cols-2 max-[639px]:max-h-[max(180px,calc(100dvh-440px))]"
      >
        {shown.length === 0 && <p className="col-span-full py-10 text-center text-kit-soft">{t("tools.style.empty")}</p>}
        {sections.map((section) => (
          <Fragment key={section.id}>
            {section.title && <h3 data-part="stil-grubu" className="col-span-full pt-1 text-kit-small font-semibold text-kit-soft">{section.title}</h3>}
            {section.id === "lead" && showOwn && (
              <button
                type="button"
                data-grid-item
                tabIndex={focusKey === "own" ? 0 : -1}
                onKeyDown={(event) => move(event, "own")}
                onClick={() => setOwn(true)}
                // Yanında kart yoksa ince bir satır; kendi stillerin varsa onların boyunda bir kart.
                className={`kit-focus min-h-11 cursor-pointer rounded-[14px] border border-dashed border-kit-line text-kit-accent ${section.items.length ? "" : "col-span-full"}`}
              >
                + {t("tools.own.title")}
              </button>
            )}
            {section.items.map((option) => {
              const on = option.key === chosenKey;
              const text = option.pack && STYLE_PREVIEWS[option.pack.id] ? t(`style-about.${option.pack.id}` as MessageKey) : undefined;
              const textId = `${uid}-${option.key}`;
              return (
                <div key={option.key} className="group relative">
                  <button
                    type="button"
                    data-style-option
                    data-grid-item
                    aria-pressed={on}
                    aria-describedby={text ? textId : undefined}
                    tabIndex={option.key === focusKey ? 0 : -1}
                    onClick={() => { setChosen(option.pick); setCursor(option.key); setAbout(undefined); }}
                    onDoubleClick={() => use(option.pick)}
                    onKeyDown={(event) => move(event, option.key)}
                    className={`peer kit-focus relative flex size-full cursor-pointer flex-col overflow-hidden rounded-[14px] bg-kit-field p-0 text-left -outline-offset-2! ${on ? "border-[3px] border-kit-accent" : "border border-kit-line hover:border-kit-line-strong"}`}
                  >
                    <Thumb option={option} />
                    <span className={`flex min-h-11 items-center px-3 py-2 leading-5 font-medium max-[639px]:px-2.5 max-[639px]:text-kit-small ${text ? "[@media(any-pointer:coarse)]:pr-11" : ""}`}>
                      <span className="line-clamp-2 [overflow-wrap:anywhere]">{option.name}</span>
                    </span>
                    {on && <span className="absolute top-2.5 right-2.5 flex size-7 items-center justify-center rounded-full bg-kit-accent text-kit-on-accent"><TikSimgesi /></span>}
                  </button>
                  {text && (
                    <>
                      <span
                        id={textId}
                        data-part="stil-aciklamasi"
                        data-open={about === option.key || undefined}
                        className="pointer-events-none absolute inset-x-0 top-0 flex aspect-video items-center overflow-hidden rounded-t-[14px] bg-black/85 px-2.5 py-1.5 text-[12px]/[15px] text-white opacity-0 group-hover:opacity-100 peer-focus-visible:opacity-100 data-open:opacity-100"
                      >
                        {text}
                      </span>
                      <button
                        type="button"
                        tabIndex={-1}
                        data-part="stil-bilgi"
                        aria-label={t("tools.style.info", { name: option.name })}
                        aria-expanded={about === option.key}
                        aria-controls={textId}
                        onClick={() => setAbout(about === option.key ? undefined : option.key)}
                        className="kit-focus absolute right-0 bottom-0 hidden size-11 cursor-pointer items-center justify-center rounded-xl text-kit-soft [@media(any-pointer:coarse)]:flex"
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current stroke-2"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" strokeLinecap="round" /></svg>
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </Fragment>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-kit-line pt-[18px]">
        <div className="min-w-0 flex-[1_1_260px]">
          <p className="text-[15px]/[22px] font-semibold">{current.name}</p>
          <p className="text-kit-small text-kit-soft">{current.hint}</p>
        </div>
        {allowNone && <Dugme look="ghost" size={48} onClick={() => use(noneKind === "any" ? { stylePack: "" } : NO_STYLE)}>{t(noneKind === "auto" ? "tools.style.useAuto" : noneKind === "any" ? "tools.style.useAny" : "tools.style.useNone")}</Dugme>}
        <Dugme look="primary" size={48} disabled={!current.pack && !current.other && chosen.stylePack !== STYLE_CUSTOM} onClick={() => use(chosen)}>{t("tools.style.use")}</Dugme>
      </div>
    </Pencere>
  );
}

/**
 * Seçili stil satırı (02 ve 04, 56×48 resim): ad, alt satır ve "Değiştir". "Değiştir" stil penceresini açar; pencere
 * kapanınca odak bu düğmeye döner. Stil yoksa satır "Stil yok" ya da videoda "Konuya göre seçilecek" der.
 */
export function StilSatiri({ value, onChange, hint, part, cover, ...dialog }: Omit<StilPenceresiProps, "open" | "onPick" | "onClose"> & {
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
  const current = describe(value, customs, dialog.others ?? [], t, locale, dialog.noneKind ?? "none");
  const picker = <StilPenceresi {...dialog} customs={customs} onCreated={(style) => { setCreated((list) => [style, ...list]); dialog.onCreated?.(style); }} value={value} open={open} onClose={() => setOpen(false)} onPick={onChange} />;
  const preview = current.pack && stylePicture(current.pack.id);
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
        {preview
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
