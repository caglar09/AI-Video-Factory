"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CHARACTER_SLOT_LIMITS } from "@ys/core";
import type { CharacterBuild, LookBox } from "../../../../lib/character-build-types";
import { boxName, FIXED_GROUPS, keepReturn, type BuildStep } from "../../../../lib/character-steps";
import { useDraft } from "../../../../lib/drafts";
import type { ReturnRequest } from "../../../../lib/return-to";
import { characterBuildHref, characterHref, workDetailHref } from "../../../../lib/routes";
import { approveWorkCostRequest, CostApprovalCard } from "../../../../ui/cost-approval-card";
import { DeleteWorkButton } from "../../../../ui/delete-work-button";
import { Dugme } from "../../../../ui/kit/button";
import { costText } from "../../../../ui/kit/cost-line";
import { TikSimgesi } from "../../../../ui/kit/icons";
import { useI18n } from "../../../locale-provider";
import { FIELD, useEstimate } from "../../../studio/panel-common";
import { createWork, resumeWork, useActions, workAction, type WorkRef } from "../actions";
import { CharacterShell } from "../character-shell";
import { EditDialog } from "../edit-dialog";
import { LookIcon } from "../look-icons";
import { PhotoConfirm } from "./photo-confirm";

/** Üç turdan sonra düğme tarifi değiştirmeyi önerir (plan §4.6). */
const ROUNDS_BEFORE_ADVICE = 6;

export function BuildView({ build, step, ret }: { build: CharacterBuild; step: BuildStep; ret?: ReturnRequest }) {
  const [editing, setEditing] = useState(step === "describe");
  const router = useRouter();
  const close = () => {
    setEditing(false);
    if (step === "describe") router.replace(keepReturn(characterBuildHref(build.id), ret));
  };
  return (
    <CharacterShell build={build} active={step} ret={ret}>
      {build.photoConfirm ? <PhotoConfirm build={build} ret={ret} /> : step === "views" ? <Views build={build} ret={ret} /> : <Main build={build} ret={ret} onDescribe={() => setEditing(true)} />}
      <EditDialog open={editing} onClose={close} character={build} />
    </CharacterShell>
  );
}

/** İşin durumu: süren aday çizimi, harcama sorusu ya da hata. */
export function WorkNotice({ build, busy, onResume }: { build: CharacterBuild; busy: boolean; onResume: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { work } = build;
  if (!work) return null;
  if (work.state === "running") return <p role="status" className="text-kit-soft">{t(work.drawingMain ? "character-build.main.drawing" : "character-build.bar.busy")}</p>;
  if (work.cost) {
    return <CostApprovalCard request={work.cost} onApprove={async () => { try { await approveWorkCostRequest(work.projectId, work.id, work.cost!); } finally { router.refresh(); } }} />;
  }
  if (work.state !== "error" && work.state !== "stopped") return null;
  return (
    <div className="flex flex-col gap-3 rounded-[18px] border border-kit-red p-4">
      <p role="alert">{work.error ?? t(work.state === "error" ? "character-build.page.failed" : "character-build.page.stopped")}</p>
      <div className="flex flex-wrap gap-2">
        <Dugme look="primary" busy={busy} onClick={onResume}>{t("character-build.page.resume")}</Dugme>
        <Dugme look="ghost" href={workDetailHref(work.projectId, work.id)}>{t("character-build.page.details")}</Dugme>
        {/* Yalnız iş kaydı silinir; karakter ve çizilen resimleri kalır. */}
        <DeleteWorkButton projectId={work.projectId} workId={work.id} title={build.name} running={false} kind="character" />
      </div>
    </div>
  );
}

function useMain(build: CharacterBuild, ret?: ReturnRequest) {
  const actions = useActions();
  const work: WorkRef | undefined = build.work;
  const draw = () => actions.run(() => (work
    ? workAction(work, { action: "redraw-main" })
    : createWork(ret?.project ?? "projesiz", { characterId: build.id, slots: [] })));
  const select = (itemId: string) => actions.run(() => workAction(work!, { action: "select-main", itemId }));
  const resume = () => void actions.run(() => resumeWork(work!));
  return { ...actions, draw, select, resume };
}

function Thumbs({ build, chosen, onChoose, size = "size-[60px]" }: { build: CharacterBuild; chosen?: string; onChoose: (itemId: string) => void; size?: string }) {
  const { t } = useI18n();
  return (
    <>
      {build.candidates.map((candidate, i) => (
        <button
          key={candidate.itemId}
          type="button"
          aria-label={t("character-build.main.candidate", { n: i + 1 })}
          aria-pressed={candidate.itemId === chosen}
          onClick={() => onChoose(candidate.itemId)}
          className={`kit-focus ${size} flex-none cursor-pointer overflow-hidden rounded-xl border-2 bg-kit-field ${candidate.itemId === chosen ? "border-kit-accent" : "border-transparent"}`}
        >
          <img src={`/api/assets/${candidate.image}`} alt="" className="size-full object-cover object-[50%_22%]" />
        </button>
      ))}
    </>
  );
}

function AnotherButtons({ build, busy, onDraw, onDescribe }: { build: CharacterBuild; busy: boolean; onDraw: () => void; onDescribe: () => void }) {
  const { t } = useI18n();
  const disabled = build.work?.state === "running";
  if (build.candidates.length < ROUNDS_BEFORE_ADVICE) {
    return <Dugme look="ghost" busy={busy} disabled={disabled} onClick={onDraw}>{t("character-build.main.another")}</Dugme>;
  }
  return (
    <div className="flex w-full flex-col gap-2">
      <p className="text-kit-small text-kit-soft">{t("character-build.main.manyTried")}</p>
      <div className="flex flex-wrap gap-2">
        <Dugme look="secondary" onClick={onDescribe}>{t("character-build.main.describe")}</Dugme>
        <Dugme look="ghost" busy={busy} disabled={disabled} onClick={onDraw}>{t("character-build.main.anyway")}</Dugme>
      </div>
    </div>
  );
}

/** 2. adım: ana resmi seç. */
function Main({ build, ret, onDescribe }: { build: CharacterBuild; ret?: ReturnRequest; onDescribe: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { busy, error, draw, select, resume } = useMain(build, ret);
  const [picked, setPicked] = useState<string>();
  const chosen = build.candidates.some((c) => c.itemId === picked) ? picked : build.front?.itemId ?? build.candidates[0]?.itemId;
  const running = build.work?.state === "running";
  const requested = build.boxes.some((box) => box.requested || (box.slotId !== "front" && box.itemId));

  async function confirm() {
    // Bekleyen iş seçimle ilerler; seçili resim zaten ana resimse yalnız sonraki adıma geçilir.
    const act = build.work && (build.work.gate === "main" || chosen !== build.front?.itemId);
    if (act && !(await select(chosen!))) return;
    router.push(keepReturn(requested ? characterHref(build.id) : characterBuildHref(build.id, "views"), ret));
  }

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-4 px-6 pt-7 pb-8 max-[1100px]:px-4">
      <div data-part="ana-resim" className="flex flex-col gap-4">
        <div>
          <h2 className="text-[24px]/8 font-semibold tracking-[-.02em]">{t("character-build.main.pickTitle")}</h2>
          <p className="text-kit-soft">{t("character-build.main.pickSub")}</p>
        </div>
        <WorkNotice build={build} busy={busy} onResume={resume} />
        {build.candidates.length ? (
          <div className="flex flex-wrap gap-4">
            <Thumbs build={build} chosen={chosen} onChoose={setPicked} size="h-[340px] w-[260px] max-[600px]:h-[240px] max-[600px]:w-[160px]" />
          </div>
        ) : (
          !running && <p className="text-kit-soft">{t("character-build.main.none")}</p>
        )}
        {error && <p role="alert" className="text-kit-red">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {build.candidates.length ? (
            <>
              <Dugme look="primary" size={48} busy={busy} disabled={running} onClick={() => void confirm()}>{t("character-build.main.confirm")}</Dugme>
              <AnotherButtons build={build} busy={busy} onDraw={() => void draw()} onDescribe={onDescribe} />
            </>
          ) : (
            !running && !build.work?.cost && <Dugme look="primary" size={48} busy={busy} onClick={() => void draw()}>{t("character-build.main.draw")}</Dugme>
          )}
        </div>
      </div>
    </div>
  );
}

interface CustomDraft { label: string; description?: string }
const PRESETS = ["angles", "full", "own"] as const;

/** 3. adım (06): hangi görünümler çizilecek. */
function Views({ build, ret }: { build: CharacterBuild; ret?: ReturnRequest }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const { busy, error, run, select, draw, resume } = useMain(build, ret);
  const draft = useDraft(`karakter-${build.id}`.slice(0, 120), undefined, { off: [] as string[], manual: false, customs: [] as CustomDraft[] });
  const off = new Set(draft.values.off.filter((id) => typeof id === "string"));
  const customs = draft.values.customs.filter((custom) => typeof custom?.label === "string");
  const [text, setText] = useState("");

  const locked = (box: LookBox) => box.slotId === "front" || Boolean(box.itemId);
  const on = (box: LookBox) => locked(box) || !off.has(box.slotId);
  const count = build.boxes.filter(on).length + customs.length;
  const fresh = build.boxes.filter((box) => !locked(box) && on(box)).map((box) => box.slotId);
  const stored = build.boxes.filter((box) => box.group === "custom");
  const full = stored.length + customs.length >= CHARACTER_SLOT_LIMITS.custom;
  const running = build.work?.state === "running";
  const preset = draft.values.manual ? "own" : off.size === 0 ? "full" : "angles";

  const { cost, failed: costFailed } = useEstimate(fresh.length + customs.length && build.front
    ? JSON.stringify({ kind: "character", slots: [...fresh, ...customs.map((_, i) => `custom-${i + 1}`)], mainItemId: build.front.itemId, referenceItemIds: build.references, agentModels: {} })
    : undefined);

  const choose = (name: (typeof PRESETS)[number]) => {
    if (name === "own") return draft.set({ manual: true });
    const ids = name === "full" ? [] : build.boxes.filter((box) => box.group !== "direction").map((box) => box.slotId);
    draft.set({ off: ids, manual: false });
  };
  const toggle = (box: LookBox) => {
    if (locked(box)) return;
    const next = new Set(off);
    if (!next.delete(box.slotId)) next.add(box.slotId);
    draft.set({ off: [...next], manual: true });
  };
  const add = () => {
    const value = text.trim();
    if (!value || full) return;
    // Uzun yazı kutuda kısalır; tamamı çizimin tarifi olur.
    const label = value.slice(0, CHARACTER_SLOT_LIMITS.label).trim();
    draft.set({ customs: [...customs, { label, ...(value === label ? {} : { description: value }) }] });
    setText("");
  };

  async function submit() {
    const ok = await run(async () => {
      if (build.work) {
        const added: string[] = [];
        for (const [i, custom] of customs.entries()) {
          const { slotId } = await workAction<{ slotId: string }>(build.work, { action: "add-slot", ...custom });
          added.push(slotId);
          // Eklenen görünüm taslaktan düşer: yarıda kalan gönderim onu ikinci kez eklemez.
          draft.set({ customs: customs.slice(i + 1) });
        }
        await workAction(build.work, { action: "generate-slots", slots: [...fresh, ...added] });
      } else {
        const last = Math.max(0, ...stored.map((box) => Number(box.slotId.split("-")[1])));
        const customSlots = customs.map((custom, i) => ({ slotId: `custom-${last + i + 1}`, ...custom }));
        await createWork(ret?.project ?? "projesiz", { characterId: build.id, mainItemId: build.front!.itemId, slots: [...fresh, ...customSlots.map((c) => c.slotId)], customSlots });
      }
    });
    if (!ok) return;
    draft.clear();
    router.push(keepReturn(characterHref(build.id), ret));
  }

  const chosen = build.front?.itemId;
  const groups = [...FIXED_GROUPS.map((g) => g.group), "custom" as const];
  return (
    <>
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-start gap-8 px-6 pt-7 pb-8 max-[1100px]:px-4">
        <div data-part="ana-resim" className="flex max-w-[400px] flex-[1_1_340px] flex-col overflow-hidden rounded-[20px] border border-kit-line bg-kit-card max-[800px]:max-w-none">
          {build.front && <img src={`/api/assets/${build.front.image}`} alt={build.name} className="h-[420px] w-full object-cover object-[50%_22%] max-[800px]:h-[300px]" />}
          <div className="flex flex-col gap-3.5 px-5 pt-[18px] pb-5">
            <div>
              <h2 className="text-[17px]/[25px] font-semibold">{t("character-build.main.title")}</h2>
              <p className="text-kit text-kit-soft">{t("character-build.main.sub")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Thumbs build={build} chosen={chosen} onChoose={(itemId) => { if (itemId !== chosen && build.work && !running) void select(itemId); }} />
              <AnotherButtons build={build} busy={busy} onDraw={() => void draw()} onDescribe={() => router.push(keepReturn(characterBuildHref(build.id, "describe"), ret))} />
            </div>
          </div>
        </div>

        <div data-part="gorunum-secimi" className="flex min-w-0 flex-[999_1_560px] flex-col gap-7">
          <div>
            <h2 className="text-[24px]/[35px] font-semibold tracking-[-.02em]">{t("character-build.views.title")}</h2>
            <p className="text-[15px]/[22px] text-kit-soft">{t("character-build.views.sub")}</p>
          </div>
          <WorkNotice build={build} busy={busy} onResume={resume} />
          <div role="group" aria-label={t("character-build.preset.label")} className="grid grid-cols-3 gap-2.5 max-[700px]:grid-cols-1">
            {PRESETS.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={preset === name}
                onClick={() => choose(name)}
                className={`kit-focus cursor-pointer rounded-[14px] border px-4 py-3.5 text-left ${preset === name ? "border-kit-accent bg-kit-accent/10" : "border-kit-line bg-kit-card hover:border-kit-dashed"}`}
              >
                <span className="block font-semibold">{t(`character-build.preset.${name}`)}</span>
                <span className="block text-kit-small text-kit-soft">{t(`character-build.preset.${name}Sub`)}</span>
              </button>
            ))}
          </div>
          {groups.map((group) => {
            const boxes = build.boxes.filter((box) => box.group === group);
            const pending = group === "custom" ? customs : [];
            if (!boxes.length && !pending.length) return null;
            return (
              <fieldset key={group} className="flex min-w-0 flex-col gap-2.5">
                <legend className="mb-3 flex flex-wrap items-baseline gap-x-3">
                  <span className="font-semibold">{t(`character-build.group.${group}`)}</span>
                  <span className="text-kit-small text-kit-soft">{t(`character-build.group.${group}Sub`)}</span>
                </legend>
                <div className="grid grid-cols-4 gap-2.5 max-[700px]:grid-cols-2">
                  {boxes.map((box) => (
                    <Box
                      key={box.slotId}
                      slotId={box.slotId}
                      name={boxName(box, t)}
                      title={box.description}
                      on={on(box)}
                      note={box.slotId === "front" ? t("character-build.box.locked") : box.itemId ? t("character-build.box.drawn") : undefined}
                      onClick={() => toggle(box)}
                    />
                  ))}
                  {pending.map((custom, i) => (
                    <div key={`new-${i}`} className="relative">
                      <Box slotId="custom" name={custom.label} title={custom.description ?? custom.label} on onClick={() => {}} />
                      <button type="button" aria-label={t("character-build.custom.remove", { name: custom.label })} onClick={() => draft.set({ customs: customs.filter((_, at) => at !== i) })} className="kit-focus absolute top-1 left-1 flex size-9 cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text">✕</button>
                    </div>
                  ))}
                </div>
              </fieldset>
            );
          })}
          <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); add(); }}>
            <label htmlFor="ozel-gorunum" className="font-medium">{t("character-build.custom.label")}</label>
            <div className="flex flex-wrap gap-2">
              <input id="ozel-gorunum" value={text} maxLength={CHARACTER_SLOT_LIMITS.description} placeholder={t("character-build.custom.placeholder")} onChange={(event) => setText(event.target.value)} className={`${FIELD} min-h-11 flex-[1_1_240px] py-2`} />
              <Dugme type="submit" disabled={!text.trim() || full}>{t("character-build.custom.add")}</Dugme>
            </div>
            {full && <p className="text-kit-tiny text-kit-soft">{t("character-build.custom.limit", { n: CHARACTER_SLOT_LIMITS.custom })}</p>}
          </form>
          {error && <p role="alert" className="text-kit-red">{error}</p>}
        </div>
      </div>
      <div data-part="secim-cubugu" className="sticky bottom-0 z-10 border-t border-kit-line bg-kit-card">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-3 px-6 py-3.5 max-[1100px]:px-4">
          <div>
            <p className="font-semibold">{t("character-build.bar.selected", { n: count })}</p>
            <p className="text-kit-small text-kit-soft">
              {running ? t("character-build.bar.busy") : !fresh.length && !customs.length ? t("character-build.bar.nothingNew") : t("character-build.bar.sub")}
              {cost && <span> · {costText(cost, t, locale)}</span>}
              {costFailed && <span> · {t("common.cost.failed")}</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Dugme look="ghost" href={keepReturn(characterBuildHref(build.id, "main"), ret)}>{t("character-build.bar.back")}</Dugme>
            <Dugme look="primary" size={48} busy={busy} disabled={running || !build.front || (!fresh.length && !customs.length)} onClick={() => void submit()}>{t("character-build.bar.make", { n: count })}</Dugme>
          </div>
        </div>
      </div>
    </>
  );
}

/** Seçilebilir görünüm kutusu. Kapanamayan kutu da odaklanabilir: klavyeyle okunur, basınca değişmez. */
function Box({ slotId, name, title, on, note, onClick }: { slotId: string; name: string; title?: string; on: boolean; note?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-disabled={note ? true : undefined}
      title={title ?? name}
      onClick={onClick}
      className={`kit-focus relative flex min-h-[118px] w-full cursor-pointer flex-col items-center justify-between gap-2 rounded-[14px] border-2 px-1.5 pt-3.5 pb-2.5 aria-disabled:cursor-default ${on ? "border-kit-accent bg-kit-accent/[.07]" : "border-kit-line bg-kit-card opacity-70"}`}
    >
      {on && <span aria-hidden="true" className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-md bg-kit-accent text-kit-on-accent"><TikSimgesi size={13} /></span>}
      <LookIcon slotId={slotId} />
      <span className="line-clamp-2 text-center text-kit-small break-words">{name}</span>
      {note && <span className="sr-only">, {note}</span>}
    </button>
  );
}
