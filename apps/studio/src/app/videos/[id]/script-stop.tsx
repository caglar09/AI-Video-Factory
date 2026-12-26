"use client";

import { useEffect, useRef, useState } from "react";
import { narrationOf } from "@ys/core/dialogue";
import { langWordsPerMinute } from "@ys/core/rules";
import type { EstimateRow } from "@ys/pipeline/light";
import type { Locale } from "../../../lib/i18n";
import { langLocked, SCRIPT_LANGS } from "../../../lib/stops";
import { videoStopHref } from "../../../lib/routes";
import { unpricedRows } from "../../../lib/limit";
import type { EpisodeResponse } from "../../../lib/types";
import { VOICES } from "../../../lib/voices";
import { OnayKarti } from "../../../ui/kit/approve-card";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import type { Estimate } from "../../../ui/kit/cost-line";
import { Pencere } from "../../../ui/kit/dialog";
import { YerindeMetin } from "../../../ui/kit/inline-text";
import { NotAlani } from "../../../ui/kit/note-box";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { useI18n } from "../../locale-provider";
import { AFTER_SCRIPT, approved as isApproved, modeOf, type Act } from "../../episodes/[id]/parts";
import { VoiceAuditCard } from "../../episodes/[id]/voice-audit-card";
import { EkranOgeleri, useElementDrafts } from "./dialogue-elements";
import { DiyalogDuzelttir } from "./dialogue-revise";
import { ReplikKonusani, ReplikNotu } from "./line-extras";
import { OkunusSatiri, useReadings } from "./reads-as";
import { DayanakKarti, sourceBadge, useResearch } from "./sources-card";
import { KonusanSesleri } from "./speaker-voices";
import { useLineEdits, useNarration } from "./use-narration";
import { VoiceField } from "./voice-field";

type State = EpisodeResponse["state"];
type Scene = NonNullable<State["script"]>["scenes"][number];
type Ask = { kind: "note" | "sources" } | { kind: "lang"; lang: string };

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Sahnenin süresi: okunmuşsa sesin süresi, değilse dilin konuşma hızından tahmin (senaristin bütçesiyle aynı tablo). */
const sceneSeconds = (state: State, scene: Scene) =>
  Math.max(1, Math.round(state.voice?.[scene.id] ? state.voice[scene.id]!.durationMs / 1000 : (words(scene.narration) * 60) / langWordsPerMinute(state.input.lang)));
/** Bu senaryodaki elle düzeltmeler (sunucudaki `narrationEditCount` ile aynı kural: eski kayıt 1 sayılır). */
export const savedEdits = (state: State) => (state.narrationEdit ? (state.narrationEdit.count ?? 1) : 0);
export const languageName = (code: string, locale: Locale) => {
  try {
    // Varsayılan fallback "code": bilinmeyen kod olduğu gibi döner, undefined dönmez.
    return String(new Intl.DisplayNames([locale], { type: "language" }).of(code));
  } catch {
    return code;
  }
};

/** Onay kartının tutarı: onaylayınca çalışacak aşamaların (kadro, adaylar) tahmini; fiyatı bilinmeyende sayı yazılmaz. */
function afterScriptCost(data: EpisodeResponse): Estimate {
  const rows: EstimateRow[] = data.estimates[modeOf(data.state.input)].rows.filter((r) => AFTER_SCRIPT.includes(r.stage));
  const unknown = rows.filter((r) => r.priceKnown === false && !r.reason).map((r) => r.providerId ?? r.stage);
  return { usd: rows.reduce((n, r) => n + r.costUsd, 0), priceKnown: unpricedRows(rows) === 0, unknownProviders: [...new Set(unknown)], minutes: rows.reduce((n, r) => n + r.seconds, 0) / 60 };
}

const GUARD = "ysGuard";
/**
 * Tarayıcının Geri düğmesi: gezinme iptal edilemediği için metin yazılınca geçmişe aynı adresin bir kopyası eklenir; Geri önce
 * onu tüketir ve sayfa durur. Kalınırsa kopya yeniden eklenir, çıkılırsa ya da metin kaydedilmişse bir adım daha geri gidilir.
 */
function useBackGuard(dirty: boolean, message: string) {
  const armed = useRef(false);
  const live = useRef({ dirty, message });
  useEffect(() => { live.current = { dirty, message }; });
  useEffect(() => {
    const onCopy = () => Boolean(window.history.state?.[GUARD]);
    // Öteki sayfadan Geri ile kopyanın üstüne dönülmüş olabilir.
    armed.current = onCopy();
    const href = window.location.href;
    const pop = () => {
      // Sayfa içi bağlantı (#…) da bu olayı üretir: adres değiştiyse ya da kopyanın üstündeysek kopya tüketilmemiştir.
      if (!armed.current || window.location.href !== href || onCopy()) return;
      if (live.current.dirty && !window.confirm(live.current.message)) return pushGuard();
      armed.current = false;
      window.history.back();
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);
  useEffect(() => {
    if (!dirty || armed.current) return;
    armed.current = true;
    pushGuard();
  }, [dirty]);
}
// Next'in kendi geçmiş alanları korunur: kopya aynı sayfa sayılır, sayfa yeniden yüklenmez.
const pushGuard = () => window.history.pushState({ ...window.history.state, [GUARD]: true }, "", window.location.href);

/** Kaydedilmemiş metin varken sayfadan çıkmak (bağlantı, Geri ya da sekmeyi kapatmak) sorar. */
export function useLeaveGuard(dirty: boolean, message: string) {
  useBackGuard(dirty, message);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      if (!window.confirm(message)) { event.preventDefault(); event.stopPropagation(); }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", click, true); };
  }, [dirty, message]);
}

/** Sahnenin yer tutucu resmi: asıl çizimler kadrodan sonra gelir; renkler videonun stilinden. */
function Placeholder({ index, palette }: { index: number; palette?: string[] }) {
  const [ground, sun, hill, deep] = palette && palette.length >= 4 ? palette : ["#e9d8a6", "#c1502e", "#6b9080", "#3d6b63"];
  const shapes = [
    <path key="city" d="M0 100V56h22V44h18v18h20V38h24v26h18V50h22v16h36v34z" fill={hill} />,
    <path key="sea" d="M0 74Q40 48 82 66T160 58V100H0z" fill={hill} />,
    <path key="hills" d="M0 80L34 44 58 66 92 30 160 82V100H0z" fill={hill} />,
  ];
  return (
    <span className="w-[132px] flex-none overflow-hidden rounded-[10px]">
      <svg aria-hidden="true" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" className="block h-[82px] w-full">
        <rect width="160" height="100" fill={ground} />
        <circle cx={index % 2 ? 130 : 34} cy="28" r="11" fill={sun} />
        {shapes[index % shapes.length]}
        <path d="M0 92Q30 80 60 92T160 90V100H0z" fill={deep} />
      </svg>
    </span>
  );
}

/**
 * Senaryo durağı (ekran 08, plan §4.8, §6.3). Sahne metinleri satırda yazılır ve hemen kaydolur (onaydan önce pencere
 * açılmaz; geri alma bugünkü parmak izi denetimini korur). Yan kolonda onay, notla yeniden yazma, ses ve dil.
 */
export function ScriptStop({ data, busy, act, focusScene }: { data: EpisodeResponse; busy: boolean; act: Act; focusScene?: string }) {
  const { t, locale } = useI18n();
  const { state } = data;
  const scenes = state.script?.scenes ?? [];
  const locked = isApproved(state, "script");
  const canReopen = Boolean(state.approvals?.script && !state.approvals.concept && !state.input.autoApprove);
  // Senaryonun ardından iş yapılmış ya da onay verilmiş: dil sabit, baştan yazma da önce sorar.
  const settled = langLocked(state);
  // Dil değişimi ya da yeniden yazma yarıda: kayıttaki metin eski, yenisi yazılmadan ne onaylanır ne düzeltilir.
  const unwritten = Boolean(state.script) && !state.done.script;
  const narration = useNarration(state.id, act);
  // Diyalog: metin replik replik düzenlenir; anlatım notu, dil ve tek ses seçimi yoktur.
  const speakers = state.input.dialogue?.speakers;
  const lineEdits = useLineEdits(act);
  const elements = useElementDrafts(state, act);
  // Baştan yazma başlayınca artar: satırlar boş taslakla yeniden kurulur, eski metin yeni senaryonun üstüne yazılmaz.
  const [round, setRound] = useState(0);
  const [approving, setApproving] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [ask, setAsk] = useState<Ask>();
  const answer = useRef<((ok: boolean) => void) | undefined>(undefined);
  const readings = useReadings(state.id, JSON.stringify([state.pronunciationOverrides, state.pronunciationPlan, state.voice, state.script]), busy);
  const research = useResearch(state.id, JSON.stringify(scenes.map((scene) => scene.narration)), busy);
  // Dayanak kartı hangi sahnede açık, satırda hangi metin seçili. asked, satırdaki düğmenin karta isteğidir.
  const [active, setActive] = useState<string>();
  const [selected, setSelected] = useState<{ sceneId: string; text: string }>();
  const [asked, setAsked] = useState<"add" | "show">();
  const selectionOf = (sceneId: string) => (selected?.sceneId === sceneId ? selected.text : "");
  const openSources = (sceneId: string, ask: "add" | "show") => { setActive(sceneId); setAsked(ask); };
  const activeIndex = scenes.findIndex((scene) => scene.id === active);
  const hasExcerpt = Boolean(research.view?.sources.some((source) => source.excerpt));
  const draftOf = (scene: Scene) => narration.draftOf(scene.id, scene.narration);
  const dirty = scenes.filter((scene) => draftOf(scene).trim() !== scene.narration.trim());
  const dirtyLines = scenes.flatMap((scene) => (scene.lines ?? []).filter((line) => lineEdits.draftOf(line.id, line.text).trim() !== line.text).map((line) => ({ scene, line })));
  const dirtyNotes = scenes.flatMap((scene) => (scene.lines ?? []).filter((line) => lineEdits.noteOf(line.id, line.note ?? "").trim() !== (line.note ?? "")).map((line) => ({ scene, line })));
  const edits = savedEdits(state) + dirty.length;
  useLeaveGuard(dirty.length + dirtyLines.length + dirtyNotes.length > 0 || elements.dirty, t("video-stops.script.leave"));

  // "Senaryoda göster" (Bitti, Önizleme) ilgili satıra odaklanır.
  const focused = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focusScene || focused.current === focusScene) return;
    const index = scenes.findIndex((scene) => scene.id === focusScene);
    const box = document.getElementById(`sahne${index}`);
    if (box) { box.focus(); box.scrollIntoView?.({ block: "center" }); focused.current = focusScene; }
  }, [focusScene, scenes]);

  const save = async (scene: Scene, text: string) => { await narration.save(scene.id, scene.narration, text); };
  const undo = async (editId: string) => {
    setNotice(undefined);
    try {
      await narration.undo(editId);
    } catch (cause) {
      setNotice((cause as Error).message);
    }
  };
  // Onay kaydedilmemiş metni önce kaydeder; biri kaydedilemezse onaylanmaz.
  const approve = async () => {
    setApproving(true);
    setNotice(undefined);
    try {
      // Onay ekranda okunan senaryoya verilir; kendi kayıtlarımız özeti ilerletir.
      let seen = data.gateDigests?.script;
      for (const scene of dirty) seen = await narration.save(scene.id, scene.narration, draftOf(scene).trim(), seen);
      for (const { scene, line } of dirtyLines) seen = await lineEdits.save(scene.id, line.id, line.text, lineEdits.draftOf(line.id, line.text).trim(), seen);
      for (const { scene, line } of dirtyNotes) seen = await lineEdits.saveNote(scene.id, line.id, line.note ?? "", lineEdits.noteOf(line.id, line.note ?? ""), seen);
      // Öğeler senaryo özetine girmez; reddedilirse nedenini `act` yazar ve onaylanmaz.
      if (elements.dirty && !(await elements.save())) return;
      await act({ type: "approve-script", seen });
    } catch (cause) {
      setNotice((cause as Error).message);
    } finally {
      setApproving(false);
    }
  };
  const confirm = (request: Ask) => new Promise<boolean>((resolve) => { answer.current = resolve; setAsk(request); });
  const close = (ok: boolean) => { setAsk(undefined); answer.current?.(ok); answer.current = undefined; };
  const dropDrafts = () => { narration.clear(); setRound((n) => n + 1); };
  const rewrite = async (note: string) => {
    if ((edits > 0 || settled) && !(await confirm({ kind: "note" }))) return false;
    const ok = await act({ type: "rewrite-script", note });
    if (ok) dropDrafts();
    return ok;
  };
  const rewriteFromSources = async () => {
    if ((edits > 0 || settled) && !(await confirm({ kind: "sources" }))) return false;
    const ok = await act({ type: "rewrite-script" });
    if (ok) dropDrafts();
    return ok;
  };
  const changeLang = async (lang: string) => {
    if (lang === state.input.lang || !(await confirm({ kind: "lang", lang }))) return;
    if (await act({ type: "set-lang", lang })) dropDrafts();
  };

  // Replikler video boyunca numaralanır (ekran okuyucu ve öğe listesi aynı sırayı söyler).
  const lineIds = scenes.flatMap((scene) => (scene.lines ?? []).map((line) => line.id));
  const lineNumber = (id: string) => lineIds.indexOf(id) + 1;
  const totalWith = (texts?: ReadonlyMap<string, string>) => scenes.reduce((n, scene) => n + sceneSeconds(state, texts ? { ...scene, narration: narrationOf(scene.lines!.map((line) => ({ text: texts.get(line.id) ?? line.text }))) } : scene), 0);
  const total = totalWith();
  const stats = scenes.length === 1 ? t("video-stops.script.statsOne", { sec: total }) : t("video-stops.script.stats", { n: scenes.length, sec: total });
  const knownVoice = VOICES.some((voice) => voice.id === state.input.voiceId);
  const sample = Object.values(state.voice ?? {})[0];
  const heading = !state.script || unwritten ? "video-stops.script.emptyTitle" : locked ? "video-stops.script.lockedTitle" : "video-stops.script.title";
  const sub = !state.script ? (busy ? "video-stops.script.writing" : "video-stops.script.none") : unwritten ? (busy ? "video-stops.script.rewriting" : "video-stops.script.halfway") : locked ? (canReopen ? "video-stops.script.lockedSub" : "video-stops.script.approvedSub") : "video-stops.script.sub";

  return (
    <>
      <div className="mx-auto box-border flex w-full max-w-[1360px] flex-wrap items-start gap-7 px-6 pt-7 pb-10 max-[1100px]:px-4">
        <div data-part="icerik" className="flex min-w-0 flex-[999_1_600px] flex-col gap-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="text-[20px]/[29px] font-semibold">{t(heading)}</h2>
            <p className="text-kit-soft">{t(sub)}</p>
          </div>
          {speakers && state.script && !locked && !unwritten && <DiyalogDuzelttir data={data} busy={busy} act={act} lineEdits={lineEdits} elements={elements} seconds={totalWith} />}
          {scenes.length > 0 && (
            <ol className="flex flex-col gap-2.5">
              {scenes.map((scene, index) => {
                const shots = data.sceneShots?.[scene.id] ?? 0;
                const voiced = Boolean(state.voice?.[scene.id]);
                const impact = voiced ? (shots ? t("video-stops.script.impact", { n: shots }) : t("video-stops.script.impactVoice")) : shots ? t("video-stops.script.impactShots", { n: shots }) : undefined;
                const text = draftOf(scene);
                const edit = state.narrationEdit?.sceneId === scene.id ? state.narrationEdit.id : undefined;
                const badge = sourceBadge(research.view, scene);
                const selection = selectionOf(scene.id);
                return (
                  <li key={scene.id} id={`scene-${state.id}-${scene.id}`} onClick={() => setActive(scene.id)} onFocus={() => setActive(scene.id)} className="flex flex-wrap items-center gap-4 rounded-2xl border border-kit-line bg-kit-card p-3.5 focus-within:border-kit-accent">
                    <Placeholder index={index} palette={state.style?.palette} />
                    <div className="min-w-0 flex-[1_1_280px]">
                      {scene.lines ? (
                        <ul className="flex flex-col gap-2">
                          {scene.lines.map((line, at) => {
                            const speaker = speakers?.find((one) => one.id === line.speaker)?.name ?? line.speaker;
                            const draft = lineEdits.draftOf(line.id, line.text);
                            return (
                              <li key={line.id} data-part="replik" className="flex flex-col border-t border-kit-line pt-2 first:border-t-0 first:pt-0">
                                {!locked && speakers!.length > 1
                                  ? <ReplikKonusani n={lineNumber(line.id)} value={line.speaker} name={speaker} speakers={speakers!} disabled={busy || unwritten} onChange={(next) => void act({ type: "edit-line", sceneId: scene.id, lineId: line.id, speaker: next, before: line.text })} />
                                  : <span aria-hidden="true" className="text-kit-small font-semibold text-kit-soft">{speaker}</span>}
                                <YerindeMetin
                                  // Sahnenin ilk repliği sahne kutusudur: "Senaryoda göster" ona odaklanır.
                                  id={at === 0 ? `sahne${index}` : `replik-${line.id}`}
                                  part={index === 0 && at === 0 ? "sahne-metni" : undefined}
                                  label={t("video-stops.script.line", { n: index + 1, speaker })}
                                  value={line.text}
                                  disabled={busy || unwritten}
                                  readOnly={locked}
                                  onSelection={(value) => setSelected({ sceneId: scene.id, text: value })}
                                  impact={at === 0 ? impact : undefined}
                                  hint={t("video-stops.script.lineSec", { sec: Math.max(1, Math.round((words(draft) * 60) / langWordsPerMinute(state.input.lang))), words: words(draft) })}
                                  onTextChange={(value) => lineEdits.setDraft(line.id, line.text, value)}
                                  onSave={async (value) => { await lineEdits.save(scene.id, line.id, line.text, value); }}
                                />
                                {locked
                                  ? line.note && <p className="border-l-2 border-kit-line pl-2 text-kit-small break-words text-kit-soft">{t("video-stops.line.lockedNote", { note: line.note })}</p>
                                  : <ReplikNotu
                                      n={lineNumber(line.id)}
                                      value={lineEdits.noteOf(line.id, line.note ?? "")}
                                      saved={line.note ?? ""}
                                      disabled={busy || unwritten}
                                      onChange={(value) => lineEdits.setNote(line.id, line.note ?? "", value)}
                                      onSave={() => lineEdits.saveNote(scene.id, line.id, line.note ?? "", lineEdits.noteOf(line.id, line.note ?? ""))}
                                    />}
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <YerindeMetin
                          key={round}
                          id={`sahne${index}`}
                          part={index === 0 ? "sahne-metni" : undefined}
                          label={t("video-stops.script.scene", { n: index + 1 })}
                          value={scene.narration}
                          disabled={busy || unwritten}
                          readOnly={locked}
                          onSelection={(value) => setSelected({ sceneId: scene.id, text: value })}
                          impact={impact}
                          hint={t("video-stops.script.lineHint", { sec: Math.max(1, Math.round((words(text) * 60) / langWordsPerMinute(state.input.lang))), words: words(text) })}
                          onTextChange={(value) => narration.setDraft(scene.id, scene.narration, value)}
                          onSave={(value) => save(scene, value)}
                          onUndo={edit && !busy && !locked && !unwritten ? () => void undo(edit) : undefined}
                        />
                      )}
                      <OkunusSatiri id={state.id} sceneId={scene.id} view={readings.view} selection={selection} busy={busy} reload={readings.reload} act={act} />
                      {!speakers && selection && research.view && <Dugme look="ghost" size={36} onClick={() => openSources(scene.id, "add")}>{t("video-stops.sources.add")}</Dugme>}
                    </div>
                    <span className="ml-auto flex flex-none flex-col items-end gap-1 text-kit-soft">
                      <span>{t("video-stops.script.seconds", { n: sceneSeconds(state, scene) })}</span>
                      {(badge.count > 0 || badge.stale) && (
                        <button type="button" className={`kit-focus min-h-9 cursor-pointer rounded text-kit-small underline underline-offset-4 ${badge.stale ? "text-kit-accent" : ""}`} onClick={() => openSources(scene.id, "show")}>
                          {badge.stale ? t("video-stops.sources.check") : badge.count === 1 ? t("video-stops.sources.one") : t("video-stops.sources.count", { n: badge.count })}
                        </button>
                      )}
                      {badge.missing > 0 && (
                        <button type="button" className="kit-focus min-h-9 cursor-pointer rounded text-kit-small text-kit-accent underline underline-offset-4" onClick={() => openSources(scene.id, "show")}>
                          {badge.missing === 1 ? t("video-stops.sources.unsourcedOne") : t("video-stops.sources.unsourcedMany", { n: badge.missing })}
                        </button>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {speakers && <EkranOgeleri data={data} busy={busy} locked={locked} drafts={elements} />}
          {dirty.length > 0 && <p className="text-kit-small text-kit-soft">{t("video-stops.script.unsaved", { n: dirty.length })}</p>}
          {dirtyLines.length > 0 && <p className="text-kit-small text-kit-soft">{t("video-stops.script.unsavedLines", { n: dirtyLines.length })}</p>}
          {notice && <p role="alert" className="text-kit-small text-kit-red">{notice}</p>}
        </div>

        <aside data-part="yan-panel" className="flex max-w-[460px] min-w-0 flex-[1_1_360px] flex-col gap-4 max-[1100px]:max-w-none">
          {state.script && !unwritten && (locked
            ? (
              <Kart part="onay-karti">
                <h2 className="text-[16px]/[23px] font-semibold">{t("video-stops.script.lockedCard")}</h2>
                <p className="text-kit-soft">{stats}</p>
                <Dugme look="primary" size={48} full href={videoStopHref(state.id, "cast")}>{t("video-stops.script.toCast")}</Dugme>
                {canReopen && <Dugme size={44} full busy={busy} onClick={() => void act({ type: "revoke-script" })}>{t("video-stops.script.reopen")}</Dugme>}
              </Kart>
            )
            : (
              <OnayKarti
                part="onay-karti"
                title={t("video-stops.script.ready")}
                action={{ label: t("video-stops.script.approve"), onClick: () => void approve(), busy: approving, disabled: busy }}
                cost={afterScriptCost(data)}
                note={t("video-stops.script.approveNote")}
              >
                {stats}
              </OnayKarti>
            ))}
          {state.script && !locked && !speakers && (
            <NotAlani part="not-alani" label={t("video-stops.script.noteLabel")} placeholder={t("video-stops.script.notePlaceholder")} submitLabel={t("video-stops.script.rewrite")} disabled={busy} onSubmit={rewrite} />
          )}
          {state.story && state.script && hasExcerpt && !speakers && (
            <div className="flex flex-wrap items-center gap-x-2">
              <Dugme look="ghost" size={40} disabled={busy} onClick={() => void rewriteFromSources()}>{t("video-stops.sources.rewrite")}</Dugme>
              <span className="text-kit-small text-kit-soft">{t("common.cost.subscription")}</span>
            </div>
          )}
          {speakers ? (
            <Kart part="konusanlar">
              <h2 className="text-[16px]/[23px] font-semibold">{t("video-stops.script.speakers")}</h2>
              <KonusanSesleri data={data} busy={busy} act={act} />
              <p className="text-kit-small text-kit-soft">{t("video-stops.script.ownWords")}</p>
            </Kart>
          ) : (
            <Kart part="ses-ve-dil">
              <VoiceField data={data} busy={busy} act={act} />
              <div className="flex flex-col gap-2">
                <SecimKutusu label={t("video-stops.lang.label")} value={state.input.lang} disabled={busy || settled} onChange={(value) => void changeLang(value)}>
                  {!(SCRIPT_LANGS as readonly string[]).includes(state.input.lang) && <option value={state.input.lang}>{languageName(state.input.lang, locale)}</option>}
                  {SCRIPT_LANGS.map((lang) => <option key={lang} value={lang}>{languageName(lang, locale)}</option>)}
                </SecimKutusu>
                {settled && <p className="text-kit-small text-kit-soft">{t(canReopen ? "video-stops.lang.reopenFirst" : "video-stops.lang.fixed")}</p>}
              </div>
            </Kart>
          )}
          {!speakers && activeIndex >= 0 && research.view && (
            <DayanakKarti scene={scenes[activeIndex]!} index={activeIndex} sceneIds={scenes.map((scene) => scene.id)} selection={selectionOf(active!)} view={research.view} error={research.error} busy={busy} asked={asked} onAsked={() => setAsked(undefined)} save={research.save} onClose={() => setActive(undefined)} />
          )}
          {state.story && (
            <details className="rounded-[18px] border border-kit-line bg-kit-card p-5">
              <summary className="kit-focus cursor-pointer rounded font-medium">{t("video-stops.script.brief")}</summary>
              <dl className="mt-3 flex flex-col gap-2 text-kit-soft">
                <dt className="font-medium text-kit-text">{t("video-stops.script.logline")}</dt>
                <dd>{state.story.logline}</dd>
                <dt className="font-medium text-kit-text">{t("video-stops.script.hook")}</dt>
                <dd>{state.story.hook}</dd>
              </dl>
            </details>
          )}
        </aside>
      </div>

      {state.script && (sample || state.voiceAudit) && (
        <section className="mx-auto max-w-[1360px] px-6 pb-10 max-[1100px]:px-4">
          <details className="rounded-[18px] border border-kit-line bg-kit-card p-5 text-kit">
            <summary className="kit-focus cursor-pointer rounded font-medium">{t("video-stops.script.sources")}</summary>
            <div className="mt-4"><VoiceAuditCard key={`voice-${state.id}`} state={state} busy={busy} act={act} /></div>
          </details>
        </section>
      )}

      {ask && (
        <Pencere open title={ask.kind === "lang" ? t("video-stops.confirm.langTitle", { lang: languageName(ask.lang, locale) }) : t(ask.kind === "note" ? "video-stops.confirm.noteTitle" : "video-stops.confirm.sourcesTitle")} size="small" onClose={() => close(false)} part="onay-penceresi">
          <div className="flex flex-col gap-4">
            {edits > 0 && <p>{t("video-stops.confirm.edits", { n: edits })}</p>}
            {settled && <p>{t("video-stops.confirm.approvals")}</p>}
            {ask.kind === "lang" && !knownVoice && <p className="text-kit-soft">{t("video-stops.confirm.voice", { lang: languageName(ask.lang, locale) })}</p>}
            {ask.kind === "lang" && edits === 0 && <p className="text-kit-soft">{t("video-stops.confirm.langBody")}</p>}
            <div className="flex flex-wrap gap-2">
              <Dugme look="primary" size={44} onClick={() => close(true)}>{t("video-stops.confirm.yes")}</Dugme>
              <Dugme look="ghost" size={44} onClick={() => close(false)}>{t("video-stops.confirm.no")}</Dugme>
            </div>
          </div>
        </Pencere>
      )}
    </>
  );
}
