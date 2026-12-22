"use client";

import { videoHref } from "../lib/routes";
import Link from "next/link";
import { formatText } from "@ys/core/messages";
import type { EpisodeEstimate, LibraryCharacter, MotionMode, SeriesSummary } from "@ys/pipeline/light";
import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { STYLE_AUTO, STYLE_CUSTOM, STYLE_PACKS, stylePackOf } from "@ys/core/styles";
import { VIDEO_PRESETS, type VideoPresetId, type VideoWorkInput } from "@ys/core/video-presets";
import type { AgentRole, ModelChoice } from "@ys/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { MessageKey } from "../lib/i18n";
import { VOICES } from "../lib/voices";
import { errorKey } from "../lib/errors";
import { providerText } from "../lib/text";
import { useI18n } from "./locale-provider";
import { CustomStyleEditor } from "./custom-style-editor";
import { StyleGallery, type SampleKeys } from "./style-gallery";
import { CharacterBankPicker, type DrawingNeededCharacter, type VideoCharacter } from "./character-bank-picker";
import { ModelPicker, withRoleModel } from "../ui/model-picker";
import { ToolFlow } from "../ui/tool-flow";
import { limitOf } from "../lib/limit";
import { LimitNote } from "../ui/limit-note";
import { spentText, unpricedRows } from "../lib/limit.ts";

const LANGS = ["tr", "en", "es", "pt-BR", "de", "fr", "ar", "hi", "ja", "id"];

const MODES: MotionMode[] = ["animated", "mixed", "still", "vector"];

type Estimates = Record<MotionMode, EpisodeEstimate>;

/** Formdaki tahmine etki eden alanlar. */
function estimateInput(form: HTMLFormElement) {
  const f = new FormData(form);
  const agentModels = JSON.parse(String(f.get("agentModels") || "{}")) as Partial<Record<AgentRole, ModelChoice>>;
  return {
    lang: f.get("lang"),
    minutes: Number(f.get("minutes")),
    tier: f.get("tier"),
    motionMode: f.get("motionMode"),
    voiceId: f.get("voiceId"),
    budgetUsd: limitOf(f.get("budgetUsd")),
    vertical: f.get("vertical") === "on",
    qa: f.get("qa") === "on",
    realism: f.get("realism") === "on",
    providerId: f.get("providerId") || undefined,
    ...(Object.keys(agentModels).length ? { agentModels } : {}),
    sideViews: f.get("sideViews") === "on",
    // Ters açı yalnız vektör modunda (anahtar yalnız orada görünür); yoksa açık sayılır.
    reverseViews: f.get("motionMode") !== "vector" || f.get("reverseViews") === "on",
    setDressing: f.get("motionMode") !== "vector" || f.get("setDressing") === "on",
  };
}

/**
 * Yeni bölüm formu (kendi sayfasında, tam genişlik): solda başlıklı ayar bölümleri, sağda kayarken yerinde duran
 * maliyet tahmini ve gönder düğmesi. Hareket modu, her modun tahmini fiyatını gösteren kartlarla seçilir.
 */
/** Form taslağının sessionStorage anahtarı. */
const DRAFT_KEY = "avf.videoDraft";
/** Taslak bu süreden eskiyse (ms) ya da başka bir sayfaya aitse geri yüklenmez. */
const DRAFT_TTL_MS = 30 * 60 * 1000;
const DRAFT_TEXT = ["topic", "series", "lang", "minutes", "voiceId", "tier", "styleHint", "budgetUsd"] as const;
const DRAFT_CHECKS = ["vertical", "captions", "qa", "realism", "sideViews", "music", "short", "sfx", "reverseViews", "setDressing", "world"] as const;

interface Draft {
  at: number;
  path: string;
  step: number;
  mode: string;
  pack: string;
  preset?: string;
  lineStyle?: string;
  providerId?: string;
  agentModels?: Partial<Record<AgentRole, ModelChoice>>;
  customStyleId?: string;
  presenter?: string;
  bankCast?: string[];
  cardIds?: string[];
  text: Record<string, string>;
  checks: Record<string, boolean>;
}

/** Saklanan taslağı okur; bozuk ya da eski/başka sayfaya aitse yok sayılır. */
function readDraft(): Draft | undefined {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return undefined;
    sessionStorage.removeItem(DRAFT_KEY);
    const d = JSON.parse(raw) as Draft;
    if (typeof d.at !== "number" || Date.now() - d.at > DRAFT_TTL_MS || d.path !== window.location.pathname || typeof d.text !== "object" || d.text === null) return undefined;
    return d;
  } catch {
    return undefined;
  }
}

export function NewEpisodeForm({
  video = false,
  projectId,
  series = [],
  initialSeries,
  initialPresenter,
  initialTopic,
  initialVideoInput,
  initialMotionMode,
  bank = [],
  drawingNeeded = [],
  cardOptions = [],
  samples = {},
}: {
  video?: boolean;
  projectId?: string;
  series?: SeriesSummary[];
  initialSeries?: string;
  initialPresenter?: string;
  initialTopic?: string;
  initialVideoInput?: VideoWorkInput;
  /** Eski bir işten açılırken o videonun hareket modu (karaktersiz çizgi video "Tamamen animasyon"a dönmesin). */
  initialMotionMode?: MotionMode;
  /** Stil örnekleri (paket → karakter/mekân anahtarı): galeride önizleme. */
  samples?: SampleKeys;
  /** Karakter bankası: yalnız bugünkü bir stil paketiyle çizilmiş (stili kurulabilen, seçilebilir) karakterler. */
  bank?: VideoCharacter[];
  drawingNeeded?: DrawingNeededCharacter[];
  /** Gerçekçi (raster) modda seçilebilen, kimlik kartı hazır karakterler. */
  cardOptions?: { id: string; name: string; draft?: boolean; partial?: boolean }[];
}) {
  const router = useRouter();
  const { t, fmt, locale } = useI18n();
  const [pack, setPack] = useState<string>(initialVideoInput?.stylePack ?? STYLE_AUTO);
  const [lineStyle, setLineStyle] = useState(initialVideoInput?.lineStyle ?? "");
  const [customStyleId, setCustomStyleId] = useState<string>();
  const [customStyleDirty, setCustomStyleDirty] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [estimates, setEstimates] = useState<Estimates>();
  const [mode, setMode] = useState<MotionMode>(initialPresenter || initialVideoInput?.characterIds?.length ? "vector" : initialMotionMode ?? "animated");
  const [videoPreset, setVideoPreset] = useState<VideoPresetId>(initialVideoInput?.preset ?? "youtube");
  const [providerId, setProviderId] = useState(initialVideoInput?.providerId ?? "");
  const [agentModels, setAgentModels] = useState<Partial<Record<AgentRole, ModelChoice>>>(initialVideoInput?.agentModels ?? {});
  const [presenter, setPresenter] = useState(initialPresenter ?? initialVideoInput?.characterIds?.[0] ?? "");
  const [bankCast, setBankCast] = useState<string[]>(initialVideoInput?.characterIds?.slice(1) ?? []);
  const [cardIds, setCardIds] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [summary, setSummary] = useState<{ topic: string; lang: string; minutes: string; series: string; voiceId: string; budget: string }>();
  const [restored, setRestored] = useState(false);
  const [estimateFailed, setEstimateFailed] = useState(false);
  const submitting = useRef(false);
  const pendingInvalid = useRef<HTMLInputElement>(undefined);
  const firstStep = useRef(true);
  // Karakter yolu: otomatik (ajan seçer), hazır karakterler ya da yeni karakter (Karakter sayfası).
  const [path, setPath] = useState<"auto" | "ready" | "new">(initialPresenter || initialVideoInput?.characterIds?.length ? "ready" : "auto");
  const [budget, setBudget] = useState<number>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const findSeries = (name: string) => series.find((s) => s.name.trim().toLocaleLowerCase("tr") === name.trim().toLocaleLowerCase("tr"));
  const [matched, setMatched] = useState<SeriesSummary | undefined>(() => (initialSeries ? findSeries(initialSeries) : undefined));

  // Var olan bir seri seçilince ayarlar serinin son bölümünden doldurulur (dil, süre, mod, paket, ses, bütçe).
  function applySeries(name: string) {
    const s = findSeries(name);
    setMatched(s);
    const f = formRef.current;
    if (!s || !f) return;
    const d = s.defaults;
    const set = (field: string, value: string | number | undefined) => {
      const el = f.elements.namedItem(field) as HTMLInputElement | HTMLSelectElement | null;
      if (el && value !== undefined) el.value = String(value);
    };
    set("series", s.name);
    set("lang", d.lang);
    set("minutes", d.minutes);
    set("tier", d.tier);
    set("voiceId", d.voiceId);
    set("budgetUsd", d.budgetUsd);
    // Mod kartları denetimli (state): seçili kart state'ten gelir.
    if (d.motionMode) setMode(d.motionMode);
    if (d.stylePack) setPack(d.stylePack);
    setLineStyle(d.lineStyle ?? "");
    setCustomStyleId(d.customStyleId);
    setCustomStyleDirty(false);
    scheduleEstimate();
  }

  // Form değiştikçe (400 ms gecikmeyle) maliyet/süre tahminini yenile. Para harcamaz.
  function scheduleEstimate() {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      // Savunma: form kaldırılınca zamanlayıcı temizlendiği için burada form hep bağlıdır.
      /* v8 ignore next */
      if (!formRef.current) return;
      const input = estimateInput(formRef.current);
      setMode(input.motionMode as MotionMode);
      setBudget(input.budgetUsd);
      try {
        const res = await fetch("/api/estimate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
        });
        if (res.ok) {
          setEstimates((await res.json()) as Estimates);
          setEstimateFailed(false);
        } else setEstimateFailed(true);
      } catch {
        setEstimateFailed(true);
      }
    }, 400);
  }

  const draftChecks = useRef<Record<string, boolean>>({});
  useEffect(() => {
    for (const [name, value] of Object.entries(draftChecks.current)) {
      const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
      if (el && "checked" in el) { el.checked = value; delete draftChecks.current[name]; }
    }
  }, [mode, restored]);
  useEffect(() => {
    // Karakter sayfasına gidip dönenin yazdıkları geri gelir (tek seferlik, aynı sayfa, kısa süre içinde).
    const d = initialVideoInput ? undefined : readDraft();
    const f = formRef.current;
    if (d && f) {
      const set = (name: string, apply: (el: HTMLInputElement) => void) => { const el = f.elements.namedItem(name) as HTMLInputElement | null; if (el) apply(el); };
      for (const [name, value] of Object.entries(d.text)) set(name, (el) => { el.value = value; });
      for (const [name, value] of Object.entries(d.checks ?? {})) set(name, (el) => { el.checked = value; });
      // Yalnız çizgi modunda görünen anahtarlar mod değişince oluşur; o zaman da uygulanır (aşağıdaki etki).
      draftChecks.current = d.checks ?? {};
      // Karakterle (?characterId) gelindiyse çizgi modu o karakter içindir: taslağın modu onu bozmasın.
      if (!initialPresenter && MODES.includes(d.mode as MotionMode)) setMode(d.mode as MotionMode);
      if (d.pack) setPack(d.pack);
      if (d.lineStyle) setLineStyle(d.lineStyle);
      if (video && d.preset && d.preset in VIDEO_PRESETS) setVideoPreset(d.preset as VideoPresetId);
      if (typeof d.providerId === "string") setProviderId(d.providerId);
      if (d.agentModels && typeof d.agentModels === "object") setAgentModels(d.agentModels);
      if (typeof d.customStyleId === "string") setCustomStyleId(d.customStyleId);
      if (!initialPresenter && typeof d.presenter === "string") setPresenter(d.presenter);
      if (Array.isArray(d.bankCast)) setBankCast(d.bankCast.filter((id) => typeof id === "string"));
      // Artık hazır olmayan ya da silinmiş kartlar geri gelmez; en çok 4.
      if (Array.isArray(d.cardIds)) setCardIds(d.cardIds.filter((id) => cardOptions.some((c) => c.id === id)).slice(0, 4));
      setPath("ready");
      setSummary(readSummary());
      setStep(Math.min(Math.max(0, Math.floor(d.step) || 0), 3));
      setRestored(true);
      // Karakter sayfasında yeni karakter eklenmiş olabilir: sunucu verisini tazele.
      router.refresh();
    }
    // Seri sayfasından açıldıysa ayarlar o serinin son bölümünden doldurulur.
    if (initialSeries && !initialVideoInput) applySeries(initialSeries);
    scheduleEstimate();
    return () => clearTimeout(timer.current);
  }, []);

  const STEPS = ["topic", "look", "characters", "voice", "summary"] as const;
  /** Özet adımında gösterilen değerleri formdan okur. */
  function readSummary() {
    const data = new FormData(formRef.current!);
    const text = (name: string) => data.getAll(name).join("");
    return { topic: text("topic"), lang: text("lang"), minutes: text("minutes"), series: text("series"), voiceId: text("voiceId"), budget: text("budgetUsd") };
  }
  /** Karakter sayfasına gitmeden önce formdaki yazılanları saklar (aynı sayfaya kısa süre içinde dönünce geri gelir). */
  function keepDraft() {
    const f = formRef.current!;
    const data = new FormData(f);
    const draft: Draft = {
      at: Date.now(),
      path: window.location.pathname,
      step,
      mode,
      pack,
      lineStyle,
      providerId,
      agentModels,
      ...(customStyleId ? { customStyleId } : {}),
      presenter,
      bankCast,
      cardIds,
      ...(video ? { preset: videoPreset } : {}),
      text: Object.fromEntries(DRAFT_TEXT.map((k) => [k, data.getAll(k).join("")])),
      // Ekranda olmayan anahtar (ör. çizgi dışı modda sfx) kaydedilmez; yoksa varsayılanı "kapalı" olarak ezerdi.
      checks: Object.fromEntries(DRAFT_CHECKS.filter((k) => f.elements.namedItem(k)).map((k) => [k, data.get(k) === "on"])),
    };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }
  /** Şu adıma kadarki adımlarda ilk geçersiz alanı bulur (gizli adımlar da denetlenir). */
  function firstInvalid(upTo: number) {
    const f = formRef.current;
    for (let n = 0; f && n < upTo; n++) {
      for (const el of f.querySelectorAll<HTMLInputElement>(`[data-step="${STEPS[n]}"] input, [data-step="${STEPS[n]}"] select, [data-step="${STEPS[n]}"] textarea`)) {
        if (!el.checkValidity()) return { step: n, el };
      }
    }
    return undefined;
  }
  /** Adım değiştirir; ileri giderken aradaki adımların alanları denetlenir, ilk geçersiz alanın adımı açılır. */
  function goTo(next: number) {
    if (next > step) {
      const bad = firstInvalid(next);
      if (bad) {
        if (bad.step === step) bad.el.reportValidity();
        else { pendingInvalid.current = bad.el; setStep(bad.step); }
        return;
      }
    }
    if (next === STEPS.length - 1) setSummary(readSummary());
    setStep(next);
  }
  // Yeni adım açılınca (özellikle telefonda) sayfa adımın başına kayar, odak başlığa gelir; bekleyen geçersiz alan uyarılır.
  useEffect(() => {
    if (firstStep.current) { firstStep.current = false; return; }
    const box = formRef.current?.querySelector(`[data-step="${STEPS[step]}"]`);
    box?.scrollIntoView?.({ block: "start" });
    (box?.querySelector("h2") as HTMLElement | null)?.focus();
    pendingInvalid.current?.reportValidity();
    pendingInvalid.current = undefined;
  }, [step]);
  const shown = (n: number) => (step === n ? "grid content-start gap-6" : "hidden");
  const shakyNames = cardOptions.filter((c) => (c.draft || c.partial) && cardIds.includes(c.id)).map((c) => c.name).join(", ");

  async function submit(form: FormData) {
    if (pack === STYLE_CUSTOM && customStyleDirty) { setError(t("custom.unsaved")); return; }
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch("/api/episodes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topic: form.get("topic"),
          lang: form.get("lang"),
          minutes: Number(form.get("minutes")),
          tier: form.get("tier"),
          motionMode: form.get("motionMode"),
          voiceId: form.get("voiceId"),
          styleHint: form.get("styleHint"),
          series: form.get("series"),
          budgetUsd: limitOf(form.get("budgetUsd")),
          vertical: form.get("vertical") === "on",
          ...(video ? { videoPreset } : {}),
          ...(video && providerId ? { providerId } : {}),
          ...(video && Object.keys(agentModels).length ? { agentModels } : {}),
          qa: form.get("qa") === "on",
          realism: form.get("realism") === "on",
          sideViews: form.get("sideViews") === "on",
          captions: form.get("captions") === "on",
          ...(mode === "vector" ? { sfx: form.get("sfx") === "on", reverseViews: form.get("reverseViews") === "on", setDressing: form.get("setDressing") === "on", world: form.get("world") === "on" } : {}),
          music: form.get("music") === "on",
          short: form.get("short") === "on",
          ...(projectId ? { projectId } : {}),
          lineStyle: form.get("lineStyle") || undefined,
          stylePack: form.get("stylePack"),
          ...(pack === STYLE_CUSTOM && customStyleId ? { customStyleId } : {}),
          ...(path === "ready" && mode === "vector" && presenter ? { presenter } : {}),
          ...(path === "ready" && mode === "vector" && bankCast.length ? { bankCast } : {}),
          ...(path === "ready" && mode !== "vector" && cardIds.length ? { cardCharacters: cardIds } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !body.id) {
        const known = body.error ? errorKey(body.error) : undefined;
        setError(known ? t(known.key, known.vars) : (body.error ?? t("form.failed")));
        submitting.current = false;
        setBusy(false);
        return;
      }
      router.push(videoHref(body.id));
    } catch {
      setError(t("form.failed"));
      submitting.current = false;
      setBusy(false);
    }
  }

  const est = estimates?.[mode];
  const overBudget = est && budget !== undefined && est.totalUsd > budget;
  // Fiyat bildirmeyen servisle toplam sıfır görünüyorsa "$0" yazılmaz.
  const amount = (e: Estimates[MotionMode]) => spentText(t, fmt.usd, e.totalUsd, unpricedRows(e.rows));

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        // Enter ile son adıma varmadan gönderilmesin: özet görülmeden video başlamaz.
        if (step < STEPS.length - 1) { goTo(step + 1); return; }
        void submit(new FormData(event.currentTarget));
      }}
      onInvalidCapture={(event) => {
        // Kapalı bir bölümün ya da gizli bir adımın içindeki geçersiz alan tarayıcıda odaklanamaz: önce aç.
        const el = event.target as HTMLElement;
        for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
        const n = STEPS.findIndex((id) => id === el.closest("[data-step]")?.getAttribute("data-step"));
        if (n >= 0 && n !== step) setStep(n);
      }}
      onChange={() => {
        scheduleEstimate();
        // Özet adımında bütçe gibi bir değer değişince özet de güncellenir.
        if (step === STEPS.length - 1) setSummary(readSummary());
      }}
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]"
    >
      <div className="grid content-start gap-6">
        <nav aria-label={t("form.step.nav")} className="flex flex-wrap items-center gap-2 text-sm">
          {STEPS.map((id, n) => (
            <button
              key={id}
              type="button"
              aria-current={step === n ? "step" : undefined}
              onClick={() => goTo(n)}
              className={`rounded-full border px-3 py-1 ${step === n ? "border-accent bg-accent/10 text-accent" : "border-line text-muted hover:text-white"}`}
            >
              {n + 1}. {t(`form.step.${id}` as MessageKey)}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted">{t("form.step.of", { n: step + 1, total: STEPS.length })}</span>
        </nav>
        <p className="text-sm text-muted">{t("form.briefHint")}</p>
        {restored && <p role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-panel-2 p-3 text-xs">{t("form.draft.restored")} <button type="button" className="underline" onClick={() => window.location.reload()}>{t("form.draft.startOver")}</button></p>}
        <div className={shown(0)} data-step="topic">
        {video && <Section title={t("video.preset")}>
          <label className="label" htmlFor="videoPreset">{t("video.preset")}</label>
          <select id="videoPreset" className="field" value={videoPreset} onChange={(event) => {
            const next = event.target.value as VideoPresetId;
            setVideoPreset(next);
            const controls = VIDEO_PRESETS[next];
            const form = formRef.current!;
            (form.elements.namedItem("vertical") as HTMLInputElement).checked = controls.vertical;
            (form.elements.namedItem("captions") as HTMLInputElement).checked = controls.captions;
            (form.elements.namedItem("short") as HTMLInputElement).checked = controls.short;
            scheduleEstimate();
          }}>
            {(Object.keys(VIDEO_PRESETS) as VideoPresetId[]).map((id) => <option key={id} value={id}>{t(`video.preset.${id}` as MessageKey)}</option>)}
          </select>
          <input type="hidden" name="providerId" value={providerId} />
          <input type="hidden" name="agentModels" value={JSON.stringify(agentModels)} />
        </Section>}
        <Section title={t("form.section.topic")}>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div>
              <label className="label" htmlFor="series">{t("series.field")}</label>
              <input
                id="series"
                name="series"
                list="series-list"
                maxLength={80}
                defaultValue={initialSeries}
                className="field"
                placeholder={t("series.placeholder")}
                onChange={(e) => applySeries(e.target.value)}
              />
              <datalist id="series-list">
                {series.map((s) => (
                  <option key={s.name} value={s.name} />
                ))}
              </datalist>
              <p className="mt-1 text-xs text-muted">{matched ? t("series.inherit", { n: matched.episodes }) : t("series.hint")}</p>
            </div>
            <div>
              <label className="label" htmlFor="topic">{t("form.topic")}</label>
              <textarea id="topic" name="topic" required rows={4} className="field" defaultValue={initialTopic} placeholder={t("form.topic.placeholder")} />
            </div>
          </div>
          {series.length > 0 && <div className="grid gap-2"><h3 className="text-xs text-muted">{t("form.presets")}</h3><div className="flex flex-wrap gap-2">{series.slice(0, 6).map(s => <button key={s.name} type="button" className="chip max-w-full break-words text-left" onClick={() => applySeries(s.name)} title={t("form.presetHint", { lang: s.defaults.lang.toUpperCase(), minutes: s.defaults.minutes, mode: t(`motion.${s.defaults.motionMode ?? "animated"}`), usd: s.defaults.budgetUsd === undefined ? t("limit.none") : fmt.usd(s.defaults.budgetUsd) })}>{t("form.preset", { name: s.name })}</button>)}</div></div>}
        </Section>

        </div>

        <div className={shown(1)} data-step="look">
        <Section title={t("form.section.look")}>
          <div role="radiogroup" aria-label={t("form.motion")} className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {MODES.map((m) => (
              <label
                key={m}
                className={`cursor-pointer rounded-xl border p-3 transition ${mode === m ? "border-accent bg-accent/10" : "border-line bg-panel-2 hover:border-muted"}`}
              >
                <input type="radio" id={`motionMode-${m}`} name="motionMode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
                <span className="flex items-baseline justify-between gap-2 text-sm font-medium">
                  <span className={mode === m ? "text-accent" : ""}>{t(`motion.${m}`)}</span>
                  {estimates?.[m] && <span className="shrink-0 text-xs text-muted tabular-nums">{amount(estimates[m])}</span>}
                </span>
                <span className="mt-1 block text-xs text-muted">{t(`motion.${m}.hint`)}</span>
              </label>
            ))}
          </div>
          <details className="grid gap-4">
          <summary className="cursor-pointer text-sm font-semibold">{t("form.advancedLook")}</summary>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="stylePack">{t("form.stylePack")}</label>
              <div className="flex items-center gap-2">
              <select id="stylePack" name="stylePack" className="field" value={pack} onChange={(e) => setPack(e.target.value)}>
                  <option value={STYLE_AUTO}>{t("form.stylePack.auto")}</option>
                  {STYLE_PACKS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name[locale]}
                    </option>
                  ))}
                  <option value={STYLE_CUSTOM}>{t("form.stylePack.custom")}</option>
                </select>
                {stylePackOf(pack)?.palette.map((c) => (
                  <span key={c} title={c} className="h-6 w-6 shrink-0 rounded border border-line" style={{ background: c }} />
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">
                {stylePackOf(pack)
                  ? t("form.stylePack.line", { line: t(`line.${stylePackOf(pack)!.lineStyle}` as MessageKey) })
                  : t(pack === STYLE_CUSTOM ? "form.stylePack.customHint" : "form.stylePack.autoHint", { n: STYLE_PACKS.length })}
              </p>
            </div>
            <div>
              <label className="label" htmlFor="styleHint">{t("form.style")}</label>
              <input id="styleHint" name="styleHint" className="field" placeholder={t("form.style.placeholder")} />
            </div>
            {mode === "vector" && (
              <div>
                <label className="label" htmlFor="lineStyle">{t("form.lineStyle")}</label>
                <select id="lineStyle" name="lineStyle" className="field" value={lineStyle} onChange={e => setLineStyle(e.target.value)}>
                  <option value="">{t("line.pack")}</option>
                  {(["outline", "flat", "sketch", "ink"] as const).map((s) => (
                    <option key={s} value={s}>{t(`line.${s}`)}</option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <CustomStyleEditor active={pack === STYLE_CUSTOM} selected={customStyleId} onSelect={(id) => { setCustomStyleId(id); if (id) { setPresenter(""); setBankCast([]); } }} onDirty={setCustomStyleDirty} />
          </details>
          <StyleGallery samples={samples} pack={pack} onPick={setPack} />
        </Section>
        </div>

        <div className={shown(2)} data-step="characters">
        <Section title={t("form.chars.title")}>
          <p className="text-sm text-muted">{t("form.chars.intro")}</p>
          <div role="radiogroup" aria-label={t("form.chars.title")} className="grid gap-2 sm:grid-cols-3">
            {(["auto", "ready", "new"] as const).map((id) => (
              <label key={id} className={`cursor-pointer rounded-xl border p-3 transition ${path === id ? "border-accent bg-accent/10" : "border-line bg-panel-2 hover:border-muted"}`}>
                <input type="radio" name="charPath" value={id} checked={path === id} onChange={() => setPath(id)} className="sr-only" />
                <span className={`block text-sm font-medium ${path === id ? "text-accent" : ""}`}>{t(`form.chars.${id}` as MessageKey)}</span>
                <span className="mt-1 block text-xs text-muted">{t(`form.chars.${id}.hint` as MessageKey)}</span>
              </label>
            ))}
          </div>
          {path === "new" && <div className="grid gap-1"><Link href="/characters?new=1" className="btn w-fit" onClick={keepDraft}>{t("form.chars.newLink")}</Link><p className="text-xs text-muted">{t("form.chars.newKept")}</p></div>}
          <div className={path === "ready" ? "grid gap-4" : "hidden"}>
          {(mode === "vector" ? bank.length === 0 : cardOptions.length === 0) && <p className="text-sm text-muted">{t("form.chars.none")}</p>}
          {mode === "vector" && (
            <CharacterBankPicker bank={bank} drawingNeeded={drawingNeeded} presenter={presenter} setPresenter={setPresenter} cast={bankCast} setCast={setBankCast} disabled={busy} />
          )}
          {mode !== "vector" && cardOptions.length > 0 && (
            <fieldset className="grid gap-2" data-testid="card-picker">
              <legend className="label">{t("form.cards.title")}</legend>
              <p className="text-xs text-muted">{t("form.cards.hint", { n: 4 })}</p>
              <div className="flex flex-wrap gap-2">
                {cardOptions.map((c) => {
                  const on = cardIds.includes(c.id);
                  return (
                    <label key={c.id} className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${on ? "border-accent/40 bg-accent/10 text-accent" : "border-line"}`}>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={busy || (!on && cardIds.length >= 4)}
                        onChange={() => setCardIds(on ? cardIds.filter((id) => id !== c.id) : [...cardIds, c.id])}
                      />
                      {c.name}{(c.draft || c.partial) && <span className="text-muted"> · {t(c.draft ? "form.cards.draftTag" : "form.cards.partialTag")}</span>}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          )}
          {mode !== "vector" && shakyNames && <p role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">{t("form.cards.draftWarning", { names: shakyNames })}</p>}
          </div>
        </Section>
        </div>

        <div className={shown(3)} data-step="voice">
        <Section title={t("form.section.voice")}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div>
              <label className="label" htmlFor="lang">{t("form.lang")}</label>
              <select id="lang" name="lang" className="field" defaultValue="tr">
                {LANGS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="minutes">{t("form.minutes")}</label>
              <input id="minutes" name="minutes" type="number" min={1} max={20} step={0.5} defaultValue={2} className="field" />
            </div>
            <div>
              <label className="label" htmlFor="voiceId">{t("form.voice")}</label>
              <select id="voiceId" name="voiceId" className="field" defaultValue={VOICES[0]?.id}>
                {VOICES.map((v) => (
                  <option key={v.id} value={v.id}>{t(v.label)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="tier">{t("form.tier")}</label>
              <select id="tier" name="tier" className="field" defaultValue="standard">
                <option value="economy">{t("form.tier.economy")}</option>
                <option value="standard">{t("form.tier.standard")}</option>
                <option value="premium">{t("form.tier.premium")}</option>
              </select>
            </div>
          </div>
        </Section>
        </div>

        <div className={shown(4)} data-step="summary">
        <Section title={t("form.summary.title")}>
          <p className="text-sm text-muted">{t("form.summary.intro")}</p>
          <dl className="grid gap-2 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]" data-testid="summary">
            <dt className="text-muted">{t("form.summary.topic")}</dt><dd className="break-words">{summary?.topic}</dd>
            <dt className="text-muted">{t("form.summary.look")}</dt><dd>{t(`motion.${mode}` as MessageKey)} · {stylePackOf(pack)?.name[locale] ?? t(pack === STYLE_CUSTOM ? "form.stylePack.custom" : "form.stylePack.auto")}</dd>
            <dt className="text-muted">{t("form.summary.characters")}</dt><dd>{path !== "ready" ? t("form.chars.summary.auto") : t("form.chars.summary.count", { n: mode === "vector" ? (presenter ? 1 : 0) + bankCast.length : cardIds.length })}</dd>
            {video && <><dt className="text-muted">{t("form.summary.platform")}</dt><dd>{t(`video.preset.${videoPreset}` as MessageKey)}</dd></>}
            {summary?.series && <><dt className="text-muted">{t("form.summary.series")}</dt><dd className="break-words">{summary.series}</dd></>}
            <dt className="text-muted">{t("form.summary.voice")}</dt><dd>{languageName(summary?.lang, locale)} · {t("form.summary.minutes", { n: summary?.minutes ?? "" })}</dd>
            <dt className="text-muted">{t("form.summary.voiceName")}</dt><dd>{voiceLabel(summary?.voiceId, t)}</dd>
            <dt className="text-muted">{t("form.summary.budget")}</dt><dd>{limitOf(summary?.budget) === undefined ? t("limit.none") : fmt.usd(limitOf(summary?.budget)!)}</dd>
          </dl>
          {video && (
            <div className="grid gap-4">
              <ToolFlow tool="video" />
              <ModelPicker capability="i2v" providerId={providerId} onProviderChange={(id) => { setProviderId(id); scheduleEstimate(); }} roles={["director", "vector-director"]} agentModels={agentModels} onAgentModelChange={(role, model) => setAgentModels((current) => withRoleModel(current, role, model))} />
            </div>
          )}
        </Section>

        <Section title={t("form.section.checks")} disclosure={t("form.advancedChecks")}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="budgetUsd">{t("form.budget")}</label>
              <input id="budgetUsd" name="budgetUsd" type="number" min={1} placeholder={t("limit.none")} className="field" />
              <p className="mt-1 text-xs text-muted">{t("limit.hint")}</p>
              {budget !== undefined && <LimitNote services={est?.unknownProviders ?? []} />}
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" name="vertical" defaultChecked={initialVideoInput ? VIDEO_PRESETS[videoPreset].vertical : false} /> {t("form.vertical")}
            </label>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <Toggle name="captions" defaultChecked={initialVideoInput ? VIDEO_PRESETS[videoPreset].captions : undefined} label={t("form.captions")} hint={t("form.captions.hint")} />
            <Toggle name="qa" defaultChecked label={t("form.qa")} hint={t("form.qa.hint")} />
            <Toggle name="realism" defaultChecked label={t("form.realism")} hint={t("form.realism.hint")} />
            <Toggle name="sideViews" label={t("form.sideViews")} hint={t("form.sideViews.hint")} />
            {mode === "vector" && <Toggle name="sfx" defaultChecked label={t("form.sfx")} hint={t("form.sfx.hint")} />}
            {mode === "vector" && <Toggle name="reverseViews" defaultChecked label={t("form.reverseViews")} hint={t("form.reverseViews.hint")} />}
            {mode === "vector" && <Toggle name="setDressing" defaultChecked label={t("form.setDressing")} hint={t("form.setDressing.hint")} />}
            {mode === "vector" && <Toggle name="world" label={t("form.world")} hint={t("form.world.hint")} />}
            <Toggle name="music" defaultChecked label={t("form.music")} hint={t("form.music.hint")} />
            <Toggle name="short" defaultChecked={initialVideoInput ? VIDEO_PRESETS[videoPreset].short : true} label={t("form.short")} hint={t("form.short.hint")} />
          </div>
        </Section>
        </div>

        <div className="flex justify-between gap-2">
          <button type="button" className="btn" onClick={() => goTo(step - 1)} disabled={step === 0}>{t("form.step.back")}</button>
          {step < STEPS.length - 1 && <button type="button" className="btn-primary" onClick={() => goTo(step + 1)}>{t("form.step.next")}</button>}
        </div>
      </div>

      <aside className="grid content-start gap-4 lg:sticky lg:top-6 lg:self-start">
        <p className="text-xs text-muted">{budget === undefined ? t("limit.none") : t("library.budget", { usd: fmt.usd(budget) })}</p>
        {est && estimates ? (
          <div className={`card grid gap-1 text-sm ${overBudget ? "border-bad/50 bg-bad/10" : ""}`}>
            <div className="flex items-baseline justify-between">
              <span className="text-muted">{t("form.estCost")}</span>
              <span className="text-2xl font-semibold tabular-nums">{amount(est)}</span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-muted">{t("form.estTime")}</span>
              <span>~{fmt.duration(est.totalSeconds)}</span>
            </div>
            <ul className="mt-2 grid gap-0.5 border-t border-line pt-2 text-xs text-muted">
              {est.rows
                .filter((r) => r.costUsd > 0 || r.priceKnown === false)
                // Aynı aşama iki satır olabilir (vektörde kareler: çizim + taslak denetimi).
                .map((r, i) => (
                  <li key={`${r.stage}-${i}`} className="flex justify-between gap-2">
                    <span className="truncate">
                      {t(`stage.${r.stage}` as MessageKey)} · {providerText(locale, r)}
                    </span>
                    {/* Aday yoksa fiyat da yoktur: nedeni aşağıdaki uyarı yazar. */}
                    <span>{r.reason ? "—" : r.priceKnown === false ? t("limit.unpriced") : fmt.usd(r.costUsd)}</span>
                  </li>
                ))}
            </ul>
            {overBudget && <p className="mt-2 text-xs text-bad">{t("form.overBudget")}</p>}
            {est.warnings
              .map((w) => formatText(locale, w))
              .map((w) => (
                <p key={w} className="mt-1 text-xs text-bad">⚠ {w}</p>
              ))}
          </div>
        ) : (
          <div className="card text-sm text-muted">{estimateFailed ? t("form.estFailed") : t("form.estPending")}</div>
        )}
        {error && <p className="text-sm text-bad">{error}</p>}
        <div className={step === STEPS.length - 1 ? "grid" : "hidden"}><SubmitButton busy={busy} blocked={pack === STYLE_CUSTOM && customStyleDirty} /></div>
      </aside>
    </form>
  );
}

/** Formun başlıklı bölümü. */
function Section({ title, children, disclosure }: { title: string; children: ReactNode; disclosure?: string }) {
  if (disclosure) return <details className="card min-w-0"><summary className="cursor-pointer text-sm font-semibold">{disclosure}</summary><div className="mt-4 grid gap-4">{children}</div></details>;
  return (
    <section className="card grid gap-4">
      <h2 tabIndex={-1} className="text-sm font-semibold tracking-wide text-muted uppercase outline-none">{title}</h2>
      {children}
    </section>
  );
}

/** Açıklamalı onay kutusu. */
function Toggle({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-line bg-panel-2 p-3 text-sm transition hover:border-muted">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-1" />
      <span>
        {label}
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  );
}

/** Gönder düğmesi; gönderim sürerken (busy) kilitlenir, çift tık ikinci bir video açmaz. */
function SubmitButton({ busy, blocked = false }: { busy: boolean; blocked?: boolean }) {
  const { t } = useI18n();
  const locked = busy || blocked;
  return (
    <button type="submit" className="btn-primary justify-center py-3 text-base" disabled={locked}>
      <Sparkles size={16} /> {blocked ? t("custom.unsavedShort") : locked ? t("form.submitting") : t("form.submit")}
    </button>
  );
}

/** Dil kodunun okunur adı ("tr" → "Türkçe"); desteklenmiyorsa kodun kendisi. */
function languageName(code: string | undefined, locale: string): string {
  if (!code) return "";
  try {
    return String(new Intl.DisplayNames([locale], { type: "language" }).of(code));
  } catch {
    return code;
  }
}

/** Ses kimliğinin okunur adı. */
function voiceLabel(id: string | undefined, t: (key: MessageKey) => string): string {
  const voice = VOICES.find((v) => v.id === id);
  return voice ? t(voice.label) : id ?? "";
}
