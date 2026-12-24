"use client";

import type { AgentRole, ModelChoice } from "@ys/core";
import { STYLE_AUTO, STYLE_CUSTOM, stylePackOf } from "@ys/core/styles";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { useI18n } from "../locale-provider";
import { useDraft, withPickedCharacter } from "../../lib/drafts";
import { limitOf } from "../../lib/limit";
import { withReturn } from "../../lib/return-to";
import { characterHref, toolHref } from "../../lib/routes";
import { GelismisBolum } from "../../ui/kit/advanced";
import { Dugme } from "../../ui/kit/button";
import { KarakterKutulari, PhotoLookNeeded } from "../../ui/kit/character-boxes";
import { Secenek } from "../../ui/kit/choice-group";
import type { Estimate } from "../../ui/kit/cost-line";
import { Pencere } from "../../ui/kit/dialog";
import type { Failure } from "../../ui/kit/failure-line";
import { KapatSimgesi } from "../../ui/kit/icons";
import { ModelSecici } from "../../ui/kit/model-select";
import { ReferansAlani, refItemOf } from "../../ui/kit/reference-drop";
import { SecimKutusu } from "../../ui/kit/select-box";
import { StilSatiri, type CustomStyleOption, type StyleSamples } from "../../ui/kit/style-picker";
import { Anahtar } from "../../ui/kit/switch";
import { AracPaneli } from "../../ui/kit/tool-panel";
import { LimitNote } from "../../ui/limit-note";
import type { PhotoPrefill, PhotoValues, StudioCharacter, StudioProject } from "./types";
import { characterStyleOf, isProjectStyle } from "./panel-common";

/** Kodun sınırları (`packages/core/src/photo.ts`): en çok 8 tarif ya da çeşit, karakter ve örnek resim birlikte en çok 4. */
export const PHOTO_MAX_PROMPTS = 8;
export const PHOTO_MAX_REFS = 4;
/** Karakter kutularında görünen en çok kutu; fazlası "Bütün karakterler" penceresinde (§4.2). */
const VISIBLE_CHARACTERS = 4;
const ESTIMATE_DELAY_MS = 300;

/** Sunucuya giden iş girdisi; ekranda kip adı geçmez, kip tarif ve sayı sayısından çıkar (§6.12). */
export function photoInput(values: PhotoValues) {
  const prompts = values.prompts.map((prompt) => prompt.trim()).filter(Boolean);
  const mode = prompts.length > 1 ? "batch" : values.count > 1 ? "variations" : "single";
  const style = values.style !== STYLE_AUTO && stylePackOf(values.style) ? values.style : undefined;
  const refs = values.refs.flatMap((item) => refItemOf(item)?.id ?? []);
  const agentModels: Partial<Record<AgentRole, ModelChoice>> = values.improveModel ? { "art-director": values.improveModel as ModelChoice } : {};
  return {
    mode,
    prompt: mode === "batch" ? "" : prompts[0] ?? "",
    batchPrompts: mode === "batch" ? prompts : [],
    count: mode === "variations" ? values.count : 1,
    aspectRatio: values.aspect,
    sizePreset: values.size,
    ...(style ? { stylePackId: style } : {}),
    ...(values.style === STYLE_CUSTOM && values.customStyleId ? { customStyleId: values.customStyleId } : {}),
    styleLock: Boolean(style || (values.style === STYLE_CUSTOM && values.customStyleId)) && values.styleLock,
    improvePrompt: values.improve,
    tier: "economy" as const,
    ...(limitOf(values.limit) !== undefined ? { budgetUsd: limitOf(values.limit) } : {}),
    ...(values.characterIds[0] ? { characterId: values.characterIds[0] } : {}),
    characterIds: values.characterIds,
    referenceItemIds: refs,
    ...(values.model ? { providerId: values.model } : {}),
    ...(values.model && values.backups.length ? { fallbackProviderIds: values.backups } : {}),
    ...(Object.keys(agentModels).length ? { agentModels } : {}),
  };
}

/** Kaç fotoğraf çıkacak: tarif sayısı ya da çeşit sayısı. */
export const photoCount = (values: PhotoValues): number => {
  const prompts = values.prompts.filter((prompt) => prompt.trim()).length;
  return prompts > 1 ? prompts : values.count;
};

export interface StartedWork { id: string; projectId: string; kind?: string; createdAt?: string; input?: Record<string, unknown>; /** Kartın başlığı; girdide tarif yoksa (karakter, oyun varlığı) panel verir. */ title?: string }

export interface PhotoPanelProps {
  project?: string;
  projects: readonly StudioProject[];
  characters: readonly StudioCharacter[];
  samples?: StyleSamples;
  customs?: readonly CustomStyleOption[];
  prefill?: PhotoPrefill;
  /** Adresle gelen dolgu uygulandı; görünüm adresten bir kerelik sorguları siler. */
  onPrefilled?: () => void;
  /** İş açıldı ve başladı: akış kartı hemen gösterir. */
  onStarted: (work: StartedWork) => void;
  onClose?: () => void;
}

interface PhotoEstimateAnswer { totalUsd?: number | null; providerId?: string | null; priceKnown?: boolean; unknownProviders?: string[] }

/** Fotoğraf paneli (02, 04): eski foto formunun bütün alanları yeni yerlerinde (§5.3), taslak tarayıcıda saklanır. */
export function PhotoPanel({ project, projects, characters, samples, customs, prefill, onPrefilled, onStarted, onClose }: PhotoPanelProps) {
  const { t } = useI18n();
  const router = useRouter();
  const current = projects.find((p) => p.id === project);
  const known = useMemo(() => new Set(characters.map((c) => c.id)), [characters]);
  const defaults = useMemo<PhotoValues>(() => ({
    prompts: [""],
    characterIds: (current?.defaultCharacterIds ?? []).filter((id) => known.has(id)).slice(0, PHOTO_MAX_REFS),
    refs: [],
    aspect: current?.aspect ?? "1:1",
    style: current?.defaultCustomStyleId ? STYLE_CUSTOM : current?.defaultStylePackId && stylePackOf(current.defaultStylePackId) ? current.defaultStylePackId : STYLE_AUTO,
    customStyleId: current?.defaultCustomStyleId ?? "",
    count: 1,
    size: "medium",
    improve: false,
    styleLock: false,
    limit: "",
    model: "",
    backups: [],
    improveModel: "",
  }), [current, known]);
  const draft = useDraft("photo", project, defaults);
  const values = draft.values;
  const set = (patch: Partial<PhotoValues>) => draft.set(patch, patch.refs ? patch.refs.map((item) => item.id) : undefined);

  // Adresle gelen dolgu taslağın üstüne bir kez yazılır; silinmiş karakter seçimden düşer ve söylenir.
  const [dropped, setDropped] = useState<string[]>([]);
  const applied = useRef(false);
  useEffect(() => {
    if (!draft.ready || applied.current) return;
    applied.current = true;
    const fill = prefill?.values ?? {};
    let ids = fill.characterIds ?? values.characterIds;
    const gone: string[] = [];
    for (const pick of prefill?.picks ?? [undefined]) {
      const next = withPickedCharacter(ids, pick, { max: PHOTO_MAX_REFS, known });
      ids = next.ids;
      gone.push(...next.dropped);
    }
    if (prefill || gone.length) set({ ...fill, characterIds: ids });
    setDropped([...new Set(gone)]);
    if (prefill) onPrefilled?.();
  }, [draft.ready]);

  // Taslaktaki seçimde artık olmayan karakter varsa düşer (karakter silindi).
  const selected = values.characterIds.filter((id) => known.has(id));
  // Karakterin stili ön seçilince sıkı bağlılık da açılır (yoksa paket yalnız kayda yazılır); kullanıcı kapatabilir.
  const own = characterStyleOf(values, defaults, characters, selected);
  const styled: PhotoValues = own ? { ...values, ...own, styleLock: values.lockChosen ? values.styleLock : true } : values;
  const prompts = values.prompts.length ? values.prompts : [""];
  const refs = values.refs.flatMap((item) => refItemOf(item) ?? []);
  const count = photoCount(values);
  const multiplePrompts = prompts.filter((prompt) => prompt.trim()).length > 1;
  const hasStyle = styled.style === STYLE_CUSTOM ? Boolean(styled.customStyleId) : styled.style !== STYLE_AUTO && Boolean(stylePackOf(styled.style));
  const capability = selected.length || refs.length ? "i2i_multiref" : "t2i";

  // Tutar satırı: alanlar değişince kısa bekleyip sunucudan tahmin (§6.11). Fiyat bilinmiyorsa sayı yazılmaz.
  const [estimate, setEstimate] = useState<PhotoEstimateAnswer>();
  const input = photoInput({ ...styled, characterIds: selected });
  // Sunucu toplu işin adedini tarif listesinden sayar; liste gitmezse "3 fotoğrafı üret" altında 1 fotoğrafın tutarı yazar.
  const estimateBody = JSON.stringify({ kind: "photo", mode: input.mode, count: input.count, batchPrompts: input.batchPrompts, aspectRatio: input.aspectRatio, characterIds: input.characterIds, referenceItemIds: input.referenceItemIds, providerId: values.model, ...(input.fallbackProviderIds ? { fallbackProviderIds: input.fallbackProviderIds } : {}), agentModels: input.agentModels ?? {} });
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      void fetch("/api/estimate", { method: "POST", headers: { "content-type": "application/json" }, body: estimateBody })
        .then(async (response) => {
          if (response.ok && live) setEstimate((await response.json()) as PhotoEstimateAnswer);
        })
        .catch(() => {});
    }, ESTIMATE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [estimateBody]);
  const cost: Estimate | undefined = estimate?.providerId
    ? { usd: estimate.totalUsd ?? null, priceKnown: estimate.priceKnown ?? estimate.totalUsd !== null, unknownProviders: estimate.unknownProviders ?? [] }
    : undefined;

  // Ana düğmenin kapalı olma nedeni: tarif yok, seçili karakter hazır değil, örnek sayısı aşıldı.
  const preparing = characters.find((c) => selected.includes(c.id) && !c.usable && c.state === "preparing");
  const broken = characters.find((c) => selected.includes(c.id) && !c.usable && c.state !== "preparing");
  const blocked = !prompts.some((prompt) => prompt.trim()) ? t("studio.photo.needPrompt")
    : preparing ? t("studio.photo.preparing", { name: preparing.name })
      : broken ? broken.state === "drawn" ? <PhotoLookNeeded name={broken.name} onOpen={() => goComplete(broken.id)} /> : t("studio.photo.cantUse", { name: broken.name })
        : selected.length + refs.length > PHOTO_MAX_REFS ? t("tools.ref.max", { max: PHOTO_MAX_REFS }) : undefined;

  const [failure, setFailure] = useState<Failure>();
  const sending = useRef(false);
  async function submit() {
    // Panelin kilidi çift tıklamayı zaten durdurur; hata satırındaki "Tekrar dene" de aynı kilitten geçer.
    if (sending.current || blocked) return;
    sending.current = true;
    setFailure(undefined);
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(project ?? "projesiz")}/works`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ input: photoInput({ ...styled, characterIds: selected }) }),
      });
      const body = (await response.json().catch(() => ({}))) as { work?: StartedWork; error?: string };
      if (!response.ok || !body.work) {
        setFailure({ sentence: body.error || t("studio.photo.failed"), action: response.status >= 500 ? "retry" : "wait" });
        return;
      }
      onStarted(body.work);
    } catch {
      setFailure({ sentence: t("studio.photo.failed"), action: "retry" });
    } finally {
      sending.current = false;
    }
  }

  // Satır satır yapıştırılan tarif: "5 satır var, 5 ayrı fotoğraf olsun mu?"
  const [split, setSplit] = useState<string[]>();
  const [tooMany, setTooMany] = useState(false);
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const lines = event.clipboardData.getData("text").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length > 1 && prompts.length === 1) setSplit(lines);
  };
  const setPrompts = (next: string[]) => {
    setTooMany(next.length > PHOTO_MAX_PROMPTS);
    set({ prompts: next.slice(0, PHOTO_MAX_PROMPTS) });
  };

  // Karakter kutuları: projenin karakterleri önde, sonra son kullanılanlar; seçili olanlar her zaman görünür.
  const ordered = [...characters].sort((a, b) => {
    const rank = (c: StudioCharacter) => current?.defaultCharacterIds?.indexOf(c.id) ?? -1;
    const ra = rank(a), rb = rank(b);
    return (ra < 0 ? 1e6 : ra) - (rb < 0 ? 1e6 : rb) || a.order - b.order;
  });
  const visible = [...ordered.filter((c) => selected.includes(c.id)), ...ordered.filter((c) => !selected.includes(c.id))].slice(0, Math.max(VISIBLE_CHARACTERS, selected.length));
  const [allOpen, setAllOpen] = useState(false);
  const back = { target: { kind: "tool" as const, tool: "photo" as const }, ...(project ? { project } : {}) };
  const goNew = () => router.push(withReturn(toolHref("character"), back));
  const goComplete = (id: string) => router.push(withReturn(`${characterHref(id)}/build`, { ...back, pick: id }));
  const characterMax = Math.max(1, PHOTO_MAX_REFS - refs.length);

  const modelName = values.model;
  const submitLabel = count > 1 ? t("studio.photo.submitMany", { n: count }) : t("studio.photo.submit");
  const countOptions = ["1", "2", "3", "4"].map((value) => ({ value, label: value }));

  return (
    <AracPaneli
      title={t("studio.photo.title")}
      submitLabel={submitLabel}
      onSubmit={submit}
      disabled={Boolean(blocked)}
      blocked={blocked}
      cost={cost}
      note={estimate && !estimate.providerId ? t("studio.photo.noService") : undefined}
      failure={failure}
      onFailureAction={() => submit()}
      draftUnsaved={draft.unsaved}
      staleDraft={draft.stale ? { onReload: draft.reload } : undefined}
      onClose={onClose}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor="tarif" className="font-medium">{t("studio.photo.prompt")}</label>
        <div data-part="tarif">
          <textarea
            id="tarif"
            rows={4}
            value={prompts[0]}
            maxLength={4000}
            placeholder={t("studio.photo.placeholder")}
            onPaste={onPaste}
            onChange={(event) => setPrompts([event.target.value, ...prompts.slice(1)])}
            className="kit-focus block w-full resize-y rounded-xl border border-kit-line bg-kit-field p-3 text-kit/[21px] text-kit-text placeholder:text-kit-dim"
          />
        </div>
        {prompts.slice(1).map((prompt, index) => {
          const n = index + 2;
          return (
            <div key={n} className="relative">
              <textarea
                aria-label={t("studio.photo.promptN", { n })}
                rows={2}
                value={prompt}
                maxLength={4000}
                onChange={(event) => setPrompts(prompts.map((p, i) => (i === n - 1 ? event.target.value : p)))}
                className="kit-focus w-full resize-y rounded-xl border border-kit-line bg-kit-field p-3 pr-11 text-kit/[21px] text-kit-text"
              />
              <button type="button" aria-label={t("studio.photo.removePrompt", { n })} onClick={() => setPrompts(prompts.filter((_, i) => i !== n - 1))} className="kit-focus absolute top-1 right-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text">
                <KapatSimgesi />
              </button>
            </div>
          );
        })}
        {prompts.length < PHOTO_MAX_PROMPTS && (
          <button type="button" onClick={() => setPrompts([...prompts, ""])} className="kit-focus -mt-1 cursor-pointer self-start rounded text-kit-small text-kit-accent hover:underline">
            {t("studio.photo.addPrompt")}
          </button>
        )}
        {split && (
          <div role="status" className="flex flex-col items-start gap-2 rounded-xl border border-kit-line bg-kit-field p-3 text-kit-small">
            <p>{t("studio.photo.splitAsk", { n: split.length })}</p>
            <div className="flex flex-wrap gap-2">
              <Dugme size={36} look="primary" onClick={() => { setPrompts(split); setSplit(undefined); }}>{t("studio.photo.split")}</Dugme>
              <Dugme size={36} onClick={() => setSplit(undefined)}>{t("studio.photo.keep")}</Dugme>
            </div>
          </div>
        )}
        {tooMany && <p role="alert" className="text-kit-small text-kit-red">{t("studio.photo.tooMany", { max: PHOTO_MAX_PROMPTS })}</p>}
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="font-medium">{t("studio.photo.who")}</div>
        <KarakterKutulari
          characters={visible}
          value={selected}
          max={characterMax}
          use="photo"
          onChange={(characterIds) => set({ characterIds })}
          onNew={goNew}
          onComplete={goComplete}
          part="karakterler"
        />
        {characters.length > visible.length && (
          <span><Dugme look="ghost" size={36} onClick={() => setAllOpen(true)}>{t("studio.photo.allCharacters", { n: characters.length })}</Dugme></span>
        )}
        {dropped.length > 0 && <p role="status" className="text-kit-small text-kit-soft">{t("studio.photo.dropped", { names: dropped.join(", ") })}</p>}
        <Pencere open={allOpen} size="large" title={t("studio.photo.allTitle")} onClose={() => setAllOpen(false)}>
          <KarakterKutulari characters={ordered} value={selected} max={characterMax} use="photo" onChange={(characterIds) => set({ characterIds })} onNew={goNew} onComplete={goComplete} />
        </Pencere>
      </div>

      <ReferansAlani value={refs} max={Math.max(0, PHOTO_MAX_REFS - selected.length)} project={project} onChange={(next) => set({ refs: next })} part="ornek-resim" />

      <div className="flex flex-col gap-2.5">
        <div className="font-medium">{t("studio.photo.format")}</div>
        <Secenek
          label={t("studio.photo.format")}
          value={values.aspect}
          onChange={(aspect) => set({ aspect })}
          part="bicim"
          options={[
            { value: "16:9", label: t("studio.photo.landscape"), icon: <span aria-hidden="true" className="h-3 w-5 rounded-[3px] border-[1.5px] border-current" /> },
            { value: "9:16", label: t("studio.photo.portrait"), icon: <span aria-hidden="true" className="h-5 w-3 rounded-[3px] border-[1.5px] border-current" /> },
            { value: "1:1", label: t("studio.photo.square"), icon: <span aria-hidden="true" className="size-[15px] rounded-[3px] border-[1.5px] border-current" /> },
          ]}
        />
      </div>

      <StilSatiri
        value={{ stylePack: styled.style, customStyleId: styled.customStyleId }}
        customs={customs}
        onCreated={() => router.refresh()}
        onChange={(pick) => set({ style: pick.stylePack, customStyleId: pick.customStyleId ?? "", styleChosen: true, ...(pick.stylePack === STYLE_AUTO ? { styleLock: false } : {}) })}
        allowNone
        noneKind="none"
        samples={samples}
        hint={own ? t("tools.style.fromCharacter") : isProjectStyle(current, values.style, values.customStyleId) ? t("tools.style.fromProject") : undefined}
      />

      <GelismisBolum summary={modelName ? t("studio.photo.modelPicked", { name: modelName }) : t("studio.photo.modelAuto")} part="gelismis">
        <ModelSecici
          capability={capability}
          label={t("studio.photo.drawModel")}
          value={{ model: values.model, backups: values.backups }}
          onChange={(next) => set({ model: next.model, backups: next.backups })}
          hint={t("studio.photo.backupNote")}
        />
        <ModelSecici role="art-director" backups={false} label={t("studio.photo.improveModel")} value={{ model: values.improveModel, backups: [] }} onChange={(next) => set({ improveModel: next.model })} />
        <div className="flex flex-col gap-2.5">
          <div className="font-medium">{t("studio.photo.count")}</div>
          <Secenek label={t("studio.photo.count")} value={values.count <= 4 ? String(values.count) : undefined} onChange={(value) => set({ count: Number(value) })} options={countOptions.map((option) => ({ ...option, disabled: multiplePrompts }))} />
          <SecimKutusu label={t("studio.photo.countMore")} value={values.count > 4 ? String(values.count) : ""} disabled={multiplePrompts} onChange={(value) => set({ count: value ? Number(value) : 1 })}>
            <option value="">{t("studio.photo.countMoreNone")}</option>
            {[5, 6, 7, 8].map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </SecimKutusu>
          {multiplePrompts && <p className="text-kit-tiny text-kit-soft">{t("studio.photo.countBatch")}</p>}
        </div>
        <SecimKutusu label={t("studio.photo.size")} value={values.size} onChange={(size) => set({ size: size as PhotoValues["size"] })}>
          <option value="small">{t("studio.photo.small")}</option>
          <option value="medium">{t("studio.photo.medium")}</option>
          <option value="large">{t("studio.photo.large")}</option>
        </SecimKutusu>
        <Anahtar checked={values.improve} label={t("studio.photo.improve")} onChange={(improve) => set({ improve })} />
        <Anahtar checked={hasStyle && styled.styleLock} disabled={!hasStyle} label={t("studio.photo.styleLock")} hint={hasStyle ? undefined : t("studio.photo.styleLockOff")} onChange={(styleLock) => set({ styleLock, lockChosen: true })} />
        <div className="flex flex-col gap-2">
          <label htmlFor="harcama-siniri" className="font-medium">{t("studio.photo.limit")}</label>
          <input
            id="harcama-siniri"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="0.01"
            value={values.limit}
            placeholder={t("studio.photo.limitNone")}
            onChange={(event) => set({ limit: event.target.value })}
            className="kit-focus min-h-11 w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text placeholder:text-kit-dim"
          />
          {limitOf(values.limit) !== undefined && <LimitNote services={estimate?.unknownProviders ?? []} />}
        </div>
      </GelismisBolum>
    </AracPaneli>
  );
}
