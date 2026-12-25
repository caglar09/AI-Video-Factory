"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CHARACTER_SLOT_LIMITS } from "@ys/core";
import { STYLE_PACKS, stylePackOf } from "@ys/core/styles";
import type { CharacterBuild, LookBox } from "../../../lib/character-build-types";
import { boxName, FIXED_GROUPS, keepReturn, returnKind } from "../../../lib/character-steps";
import { returnHref, type ReturnRequest } from "../../../lib/return-to";
import { characterBuildHref, toolHref, workDetailHref } from "../../../lib/routes";
import { approveWorkCostRequest, CostApprovalCard } from "../../../ui/cost-approval-card";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { StilSatiri } from "../../../ui/kit/style-picker";
import { useI18n } from "../../locale-provider";
import { Alan, FIELD } from "../../studio/panel-common";
import { createWork, deleteTo, postTo, resumeWork, useActions, workAction, type WorkRef } from "./actions";
import { CharacterShell } from "./character-shell";
import { EditDialog } from "./edit-dialog";

/** 07: görünüm onayı. */

/** Bu uzunluğu geçen tarif dört satıra kapanır; satır genişliği sınırlıdır ki geniş kartta da taşsın ve düğme boşa durmasın. */
const LONG_DESCRIPTION = 200;

function Description({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_DESCRIPTION;
  return (
    <>
      <p className={`text-kit-soft break-words ${long ? "max-w-[34ch]" : ""} ${long && !open ? "line-clamp-4" : ""}`}>{text}</p>
      {long && <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="kit-focus cursor-pointer text-kit-small text-kit-accent underline">{t(open ? "character-build.description.less" : "character-build.description.more")}</button>}
    </>
  );
}

interface Redraw { slots: string[]; note?: string }

const isFlagged = (box: LookBox) => box.reasons.length > 0 && !box.accepted;

/**
 * Yeniden çizim istekleri: bu karakterde bir çizim sürerken sıraya girer, bitince gönderilir. İşi olmayan eski kartta
 * önce ana resimden boş bir iş açılır. Sıra bu sekmededir; sayfa yenilenirse bekleyen istek düşer.
 */
function useRedraws(build: CharacterBuild, project: string) {
  const actions = useActions();
  const [queue, setQueue] = useState<Redraw[]>([]);
  /** Eski bir işten istenen yeniden çizim: kartın ana resmi o işten sonra değişmiş. */
  const [mainMoved, setMainMoved] = useState(false);
  /** İstek gönderildikten sonra yeni sayfa verisi gelmeden ikincisi gönderilmez. */
  const sentFor = useRef<{ build: CharacterBuild; slots: string[] } | undefined>(undefined);
  const running = build.work?.state === "running";

  /** Reddedilen istekte sıra boşalır: kalanlar kendiliğinden gönderilmez, kutular "sırada" kalmaz. */
  const send = (slots: string[], task: () => Promise<unknown>) => {
    sentFor.current = { build, slots };
    void actions.run(task).then((ok) => {
      if (ok) return;
      sentFor.current = undefined;
      setQueue([]);
    });
  };
  const redrawNow = ({ slots, note }: Redraw) => send(slots, async () => {
    const answer = await workAction<{ mainMoved?: boolean }>(build.work!, { action: "redraw-slots", slots, ...(note ? { note } : {}) });
    if (answer.mainMoved) setMainMoved(true);
  });

  useEffect(() => {
    const [next] = queue;
    if (!next || running || !build.work || actions.busy || sentFor.current?.build === build) return;
    setQueue((items) => items.slice(1));
    redrawNow(next);
  }, [queue, running, build, actions.busy]);

  const request = ({ slots, note }: Redraw) => {
    const sent = sentFor.current?.build === build ? sentFor.current : undefined;
    // Sırada ya da yolda olan kutu ikinci kez istenmez: aynı çizime iki kez ödenmez.
    const pending = new Set([...queue.flatMap((item) => item.slots), ...(sent?.slots ?? [])]);
    const redraw = { slots: slots.filter((slot) => !pending.has(slot)), note };
    if (!redraw.slots.length) return;
    if (running || queue.length || actions.busy || sent) return setQueue((items) => [...items, redraw]);
    if (build.work) return redrawNow(redraw);
    setQueue([redraw]);
    send([], () => createWork(project, { characterId: build.id, mainItemId: build.front!.itemId, slots: [] }));
  };
  return { ...actions, request, mainMoved, queued: new Set(queue.flatMap((item) => item.slots)) };
}

export function LooksView({ build, ret, notice, extras }: {
  build: CharacterBuild;
  ret?: ReturnRequest;
  notice?: "referenceFailed";
  extras?: ReactNode;
}) {
  const { t } = useI18n();
  const project = ret?.project ?? "projesiz";
  const redraws = useRedraws(build, project);
  const [opened, setOpened] = useState<string>();
  const [redrawing, setRedrawing] = useState<string>();
  const [adding, setAdding] = useState(false);
  const running = build.work?.state === "running";
  const open = build.boxes.find((box) => box.slotId === opened);
  const target = build.boxes.find((box) => box.slotId === redrawing);
  const shown = build.boxes.filter((box) => box.itemId || box.requested || redraws.queued.has(box.slotId));
  /** Çizim karakterinde fotoğraf görünümü varsa ayrı başlık altında durur. */
  const look = build.hasCard || Boolean(build.work);
  /** Onaylanmamış görünümde yeni resim isteyen (ücretli olabilen) düğmeler gösterilmez. */
  const confirmed = !build.photoConfirm;
  const [removing, setRemoving] = useState(false);

  return (
    <CharacterShell build={build} active="approve" ret={ret}>
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-start gap-8 px-6 pt-7 pb-8 max-[1100px]:px-4">
        <Summary build={build} />
        <div data-part="gorunumler" className="flex min-w-0 flex-[999_1_560px] flex-col gap-7">
          {notice === "referenceFailed" && <p role="alert" className="text-kit-red">{t("characters.referenceFailed")}</p>}
          {build.drawnOnly && <Drawn build={build} ret={ret} />}
          {build.drawnOnly && look && (
            <div className="flex flex-col gap-1">
              <h2 className="text-[19px]/7 font-semibold">{t("character-build.drawn.look")}</h2>
              {!confirmed && (
                <p className="text-kit-soft">
                  {t("character-build.drawn.confirmFirst")}{" "}
                  <Link href={keepReturn(characterBuildHref(build.id, "main"), ret)} className="kit-focus text-kit-accent underline">{t("character-build.drawn.confirmLink")}</Link>
                </p>
              )}
            </div>
          )}
          {(!build.drawnOnly || look) && <Banner build={build} ret={ret} redraw={redraws.request} />}
          {redraws.mainMoved && <p role="status" className="text-kit-accent">{t("character-build.page.mainMoved")}</p>}
          {redraws.error && <p role="alert" className="text-kit-red">{redraws.error}</p>}
          {build.usable && [...FIXED_GROUPS.map((g) => g.group), "custom" as const].map((group) => {
            const boxes = shown.filter((box) => box.group === group);
            if (!boxes.length) return null;
            return (
              <section key={group} aria-label={t(`character-build.group.${group}`)} className="flex flex-col gap-3">
                <h2 className="font-semibold">{t(`character-build.group.${group}`)}</h2>
                <ul className="grid grid-cols-4 gap-3 max-[700px]:grid-cols-2">
                  {boxes.map((box) => (
                    <Look key={box.slotId} box={box} running={running} queued={redraws.queued.has(box.slotId)} onOpen={() => setOpened(box.slotId)} onRedraw={confirmed ? () => setRedrawing(box.slotId) : undefined} />
                  ))}
                </ul>
              </section>
            );
          })}
          <div className="flex flex-wrap items-center gap-2.5">
            {!build.drawnOnly && (build.usable || build.vector === "ready") && <Dugme look={build.usable && !build.approved ? "secondary" : "primary"} href={toolHref("video", { characterId: build.id })}>{t("character-build.use.video")}</Dugme>}
            {build.usable && (
              <>
                <Dugme href={toolHref("photo", { characterId: build.id })}>{t("character-build.use.photo")}</Dugme>
                <Dugme look="ghost" href={toolHref("game-asset", { characterId: build.id })}>{t("character-build.use.gameAsset")}</Dugme>
                <Dugme look="ghost" href={toolHref("model3d", { characterId: build.id })}>{t("character-build.use.model3d")}</Dugme>
                {confirmed && <Dugme look="ghost" onClick={() => setAdding(true)}>{t("character-build.add.button")}</Dugme>}
              </>
            )}
            {build.drawnOnly && look && <Dugme look="ghost" disabled={running} onClick={() => setRemoving(true)}>{t("character-build.drawn.remove")}</Dugme>}
          </div>
        </div>
      </div>
      {extras && <div className="mx-auto flex max-w-[1360px] flex-col gap-4 px-6 pb-10 max-[1100px]:px-4">{extras}</div>}
      {removing && <RemoveDialog build={build} onClose={() => setRemoving(false)} />}
      {open && <LookDialog build={build} box={open} redrawable={confirmed && open.slotId !== "front" && !redraws.queued.has(open.slotId) && !(running && open.requested)} onClose={() => setOpened(undefined)} onRedraw={() => { setOpened(undefined); setRedrawing(open.slotId); }} />}
      {target && (
        <RedrawDialog
          name={boxName(target, t)}
          onClose={() => setRedrawing(undefined)}
          onRedraw={(note) => { setRedrawing(undefined); redraws.request({ slots: [target.slotId], ...(note ? { note } : {}) }); }}
        />
      )}
      <AddDialog open={adding} build={build} ret={ret} project={project} onClose={() => setAdding(false)} />
    </CharacterShell>
  );
}

const DOTS = { ready: "bg-kit-green", waiting: "bg-kit-accent", none: "bg-kit-dashed" } as const;

function Summary({ build }: { build: CharacterBuild }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const photo = !build.usable ? (["character-build.card.noMain", "none"] as const) : build.approved ? (["character-build.card.ready", "ready"] as const) : (["character-build.card.afterApproval", "waiting"] as const);
  const drawn = build.vector === "ready" ? (["character-build.card.ready", "ready"] as const) : build.vector === "drawing" ? (["character-build.card.drawingNow", "waiting"] as const) : (["character-build.card.noDrawing", "none"] as const);
  // Çizim karakterinde fotoğraf görünümü isteğe bağlıdır: yokluğu eksik sayılmaz.
  const optional = build.drawnOnly && !build.hasCard ? (["character-build.card.noPhoto", "none"] as const) : photo;
  const rows = [["character-build.card.photo", optional], ["character-build.card.animation", optional], ["character-build.card.gameAsset", optional], ["character-build.card.drawn", drawn]] as const;
  return (
    <div data-part="karakter-ozeti" className="flex max-w-[360px] flex-[1_1_320px] flex-col gap-4 rounded-[18px] border border-kit-line bg-kit-card p-5 max-[800px]:max-w-none">
      {build.image
        ? <img src={`/api/assets/${build.image}`} alt={build.name} className={`h-[300px] w-full rounded-xl bg-kit-field ${build.drawn ? "object-contain" : "object-cover object-[50%_22%]"}`} />
        : <div className="grid h-[300px] place-items-center rounded-xl bg-kit-field text-kit-soft">{t("characters.noDrawing")}</div>}
      <div>
        <h2 className="text-[24px]/8 font-semibold tracking-[-.02em] break-words">{build.name}</h2>
        {build.description && <Description key={build.id} text={build.description} />}
        {build.distinctive.length > 0 && <p className="text-kit-small break-words">{build.distinctive.join(" · ")}</p>}
      </div>
      <dl>
        {rows.map(([label, [value, tone]]) => (
          <div key={label} className="flex items-center justify-between gap-3 border-t border-kit-line py-[11px]">
            <dt>{t(label)}</dt>
            <dd className="flex items-center gap-2 text-kit-small text-kit-soft"><span aria-hidden="true" className={`size-2 rounded-full ${DOTS[tone]}`} />{t(value)}</dd>
          </div>
        ))}
      </dl>
      {build.drawingError && <p role="alert" className="text-kit-red">{t("character-build.card.drawFailed")}</p>}
      {build.vector === "none" && build.hasCard && <Dugme size={48} full onClick={() => setChoosing(true)}>{t("character-build.card.draw")}</Dugme>}
      <Dugme look="ghost" full onClick={() => setEditing(true)}>{t("character-build.card.edit")}</Dugme>
      <EditDialog open={editing} onClose={() => setEditing(false)} character={build} />
      {choosing && <DrawDialog build={build} onClose={() => setChoosing(false)} />}
    </div>
  );
}

/** Çizgi video çizimi: stil seçilir, tutar yazar, sonra başlar. */
function DrawDialog({ build, onClose }: { build: CharacterBuild; onClose: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useActions();
  const [pack, setPack] = useState(() => (stylePackOf(build.stylePack) ?? STYLE_PACKS[0]!).id);
  const start = async () => {
    if (await run(() => postTo(`/api/characters/studio/${encodeURIComponent(build.id)}/vector`, { confirmed: true, pack }))) onClose();
  };
  return (
    <Pencere open onClose={onClose} title={t("character-build.card.draw")} sub={t("character-build.card.drawNote")} part="cizim-penceresi">
      <div role="group" aria-label={t("bank.add.pack")} className="flex flex-col gap-2">
        <span className="font-medium">{t("bank.add.pack")}</span>
        {/* Çizim yalnız hazır paketle yapılır: kendi stilin burada yok. */}
        <StilSatiri value={{ stylePack: pack }} canCreate={false} characterUse="drawing" onChange={(pick) => setPack(pick.stylePack)} />
      </div>
      {error && <p role="alert" className="text-kit-red">{error}</p>}
      <div className="flex justify-end gap-2">
        <Dugme look="ghost" onClick={onClose}>{t("character-build.edit.cancel")}</Dugme>
        <Dugme look="primary" busy={busy} onClick={() => void start()}>{t("character-build.card.drawStart")}</Dugme>
      </div>
    </Pencere>
  );
}

function Panel({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div data-part="onay-bandi" className="rounded-[18px] border border-kit-accent bg-kit-card p-5">
      <h2 className="text-[19px]/7 font-semibold">{title}</h2>
      {children && <p className="text-kit-soft">{children}</p>}
    </div>
  );
}

/** Çizim karakteri: karakter çizimidir; fotoğraf görünümü ayrı ve ikincil bir seçimdir. */
function Drawn({ build, ret }: { build: CharacterBuild; ret?: ReturnRequest }) {
  const { t } = useI18n();
  const change = toolHref("character", { kind: "video", name: build.name, description: build.description, pack: build.stylePack, lineStyle: build.lineStyle, role: build.role });
  return (
    <div data-part="cizim-paneli" className="flex flex-col gap-3">
      <Panel title={t("character-build.drawn.title")}>{t("character-build.drawn.sub")}</Panel>
      <div className="flex flex-wrap items-center gap-2.5">
        <Dugme look="primary" size={48} href={toolHref("video", { characterId: build.id })}>{t("character-build.use.video")}</Dugme>
        <Dugme look="ghost" href={change}>{t("character-build.drawn.change")}</Dugme>
        {!build.hasCard && !build.work && <Dugme look="secondary" href={keepReturn(characterBuildHref(build.id, "main"), ret)}>{t("character-build.drawn.make")}</Dugme>}
      </div>
    </div>
  );
}

/** Fotoğraf görünümü kaldırılır: kimlik kartı ayrılır, bekleyen iş kapanır; çizim ve galeri kalır. */
function RemoveDialog({ build, onClose }: { build: CharacterBuild; onClose: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useActions();
  const remove = async () => {
    if (await run(() => deleteTo(`/api/characters/studio/${encodeURIComponent(build.id)}/identity-card`))) onClose();
  };
  return (
    <Pencere open onClose={onClose} title={t("character-build.drawn.removeTitle")} part="gorunum-kaldirma">
      <p>{t("character-build.drawn.removeText")}</p>
      {error && <p role="alert" className="text-kit-red">{error}</p>}
      <div className="flex justify-end gap-2">
        <Dugme look="ghost" onClick={onClose}>{t("character-build.edit.cancel")}</Dugme>
        <Dugme look="primary" busy={busy} onClick={() => void remove()}>{t("character-build.drawn.removeConfirm")}</Dugme>
      </div>
    </Pencere>
  );
}

/** Üstteki bant: ana resim yoksa oraya yönlendirir; çizim sürerken ilerleme; sonra onay ya da hata. */
function Banner({ build, ret, redraw }: { build: CharacterBuild; ret?: ReturnRequest; redraw: (request: Redraw) => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const actions = useActions();
  const [warned, setWarned] = useState(false);
  const { work } = build;

  if (work?.state === "running") {
    if (work.drawingMain) return <div role="status"><Panel title={t("character-build.page.drawingMain")} /></div>;
    const wanted = build.boxes.filter((box) => box.slotId !== "front" && (box.itemId || box.requested));
    return (
      <div role="status">
        <Panel title={t("character-build.page.drawing", { done: wanted.filter((box) => !box.requested).length, total: wanted.length })}>{t("character-build.page.drawingSub")}</Panel>
      </div>
    );
  }
  const stopped = work && (work.state === "error" || (work.state === "stopped" && build.boxes.some((box) => box.requested)));
  const notices = (
    <>
      {work?.cost && <CostApprovalCard request={work.cost} onApprove={async () => { try { await approveWorkCostRequest(work.projectId, work.id, work.cost!); } finally { router.refresh(); } }} />}
      {stopped && (
        <div className="flex flex-col gap-3 rounded-[18px] border border-kit-red bg-kit-card p-5">
          <p role="alert">{work.error ?? t(work.state === "error" ? "character-build.page.failed" : "character-build.page.stopped")}</p>
          <div className="flex flex-wrap gap-2">
            <Dugme look="primary" busy={actions.busy} onClick={() => void actions.run(() => resumeWork(work as WorkRef))}>{t("character-build.page.resume")}</Dugme>
            <Dugme look="ghost" href={workDetailHref(work.projectId, work.id)}>{t("character-build.page.details")}</Dugme>
          </div>
        </div>
      )}
      {actions.error && <p role="alert" className="text-kit-red">{actions.error}</p>}
    </>
  );

  if (!build.usable) {
    // Çizim karakterinde yarım kalan fotoğraf görünümü ana eylem olmaz.
    if (build.drawnOnly) {
      return (
        <>
          {notices}
          <p className="text-kit-soft">{t("character-build.drawn.unfinished")}</p>
          <div><Dugme href={keepReturn(characterBuildHref(build.id, "main"), ret)}>{t("character-build.step.main")}</Dugme></div>
        </>
      );
    }
    return (
      <>
        {notices}
        <Panel title={t("character-build.page.chooseMain")}>{t("character-build.page.chooseMainSub")}</Panel>
        <div><Dugme look="primary" size={48} href={keepReturn(characterBuildHref(build.id, "main"), ret)}>{t("character-build.step.main")}</Dugme></div>
      </>
    );
  }

  const ready = build.boxes.filter((box) => box.itemId).length;
  const flagged = build.boxes.filter(isFlagged);
  const missing = build.boxes.filter((box) => box.group !== "custom" && (!box.itemId || isFlagged(box)));
  const onlyLeft = build.approved && missing.map((box) => box.slotId).join() === "left";
  // İşler ekranından gelen kullanıcı: iş bir seçim bekliyorsa o adıma buradan geçilir.
  const pending = work?.gate === "views" || work?.gate === "main" ? work.gate : undefined;
  const redrawAll = !build.photoConfirm && flagged.length > 0 && (
    <Dugme size={48} onClick={() => redraw({ slots: flagged.map((box) => box.slotId) })}>
      {t(flagged.every((box) => box.group === "pose") ? "character-build.page.redrawPoses" : "character-build.page.redrawFlagged", { n: flagged.length })}
    </Dugme>
  );
  const about = flagged.length > 0
    ? t("character-build.page.flagged", { n: flagged.length, reasons: [...new Set(flagged.flatMap((box) => box.reasons))].join(", ") })
    : build.approved ? t("character-build.page.approvedSub") : t("character-build.page.noFlag");

  async function approve() {
    if (missing.length && !warned) return setWarned(true);
    const items = [...build.boxes.flatMap((box) => box.itemId ?? []), ...(build.hiddenItems ?? [])];
    const ok = await actions.run(() => postTo(`/api/characters/studio/${encodeURIComponent(build.id)}/identity-card`, { status: "ready", items }));
    // Reddedilen onayda ekran eskimiş olabilir: yeni resimler gelsin.
    if (!ok) router.refresh();
    else if (ret) router.push(returnHref(ret, build.id));
  }

  return (
    <>
      {notices}
      <div data-part="onay-bandi" className={`flex flex-wrap items-center justify-between gap-4 rounded-[18px] border bg-kit-card p-5 ${build.approved ? "border-kit-green" : "border-kit-accent"}`}>
        <div className="min-w-0 flex-[1_1_300px]">
          <h2 className="text-[19px]/7 font-semibold">{build.approved ? t("character-build.page.approved") : ready === 1 ? t("character-build.page.readyOne") : t("character-build.page.ready", { n: ready })}</h2>
          <p className="text-kit-soft">{about}</p>
          {onlyLeft && <p className="text-kit-soft">{t("character-build.page.noLeft")}</p>}
          {warned && !build.approved && <p role="alert" className="text-kit-accent">{t("character-build.page.missing", { n: missing.length })}</p>}
        </div>
        <div className="flex flex-wrap gap-2.5">
          {pending && !build.photoConfirm && <Dugme size={48} href={keepReturn(characterBuildHref(build.id, pending), ret)}>{t(`character-build.step.${pending}`)}</Dugme>}
          {redrawAll}
          {onlyLeft && !build.photoConfirm && <Dugme size={48} href={keepReturn(characterBuildHref(build.id, "views"), ret)}>{t("character-build.page.addLeft")}</Dugme>}
          {!build.approved && (
            <Dugme look="primary" size={48} busy={actions.busy} onClick={() => void approve()}>
              {warned ? t("character-build.page.approveAnyway") : ret ? t(`character-build.approveReturn.${returnKind(ret)}`) : t("character-build.page.approve")}
            </Dugme>
          )}
        </div>
      </div>
    </>
  );
}

function Look({ box, running, queued, onOpen, onRedraw }: { box: LookBox; running: boolean; queued: boolean; onOpen: () => void; onRedraw?: () => void }) {
  const { t } = useI18n();
  const name = boxName(box, t);
  const drawing = running && box.requested;
  const status = queued ? t("character-build.box.queued") : drawing ? t("character-build.box.drawing") : !box.image ? t("character-build.box.notDrawn") : undefined;
  return (
    <li className={`flex flex-col overflow-hidden rounded-[14px] border-2 bg-kit-field ${isFlagged(box) ? "border-kit-red" : "border-transparent"}`}>
      {box.image ? (
        <button type="button" aria-label={t("character-build.box.open", { name })} onClick={onOpen} className="kit-focus relative aspect-square w-full cursor-pointer">
          <img src={`/api/assets/${box.image}`} alt="" className={`size-full object-cover ${status ? "opacity-40" : ""}`} />
          {status && <span className="absolute inset-0 grid place-items-center font-semibold">{status}</span>}
        </button>
      ) : (
        <div className="grid aspect-square w-full place-items-center text-kit-soft">{status}</div>
      )}
      <div className="flex min-h-11 items-center justify-between gap-2 py-1 pr-1 pl-3">
        <div className="min-w-0">
          <span title={box.description ?? name} className="line-clamp-2 text-kit-small break-words">{name}</span>
          {isFlagged(box) && <p className="text-kit-tiny text-kit-red">{box.reasons.join(", ")}</p>}
          {box.accepted && <p className="text-kit-tiny text-kit-soft">{t("character-build.box.accepted")}</p>}
        </div>
        {onRedraw && box.slotId !== "front" && box.itemId && (
          <button type="button" aria-label={t("character-build.box.redraw", { name })} onClick={onRedraw} disabled={queued || drawing} className="kit-focus flex size-10 flex-none cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text disabled:cursor-not-allowed disabled:opacity-40">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 0 1 14-5l2 2M20 5v4h-4M20 12a8 8 0 0 1-14 5l-2-2M4 19v-4h4" /></svg>
          </button>
        )}
      </div>
    </li>
  );
}

/** Büyük resim: denetim notu, "Bunu kullan", indir, yeniden çiz. Çizim sürerken de kabul edilebilir. */
function LookDialog({ build, box, redrawable, onClose, onRedraw }: { build: CharacterBuild; box: LookBox; redrawable: boolean; onClose: () => void; onRedraw: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const { busy, error, run } = useActions();
  const name = boxName(box, t);
  const accept = async () => {
    if (await run(() => workAction(build.work!, { action: "accept-slot", slotId: box.slotId, itemId: box.itemId }))) onClose();
    // Kutu başka sekmede yeniden çizilmiş olabilir: yeni resim gelsin, pencere nedeni yazarak açık kalır.
    else router.refresh();
  };
  return (
    <Pencere open onClose={onClose} title={name} part="gorunum-penceresi">
      <img src={`/api/assets/${box.image}`} alt={name} className="max-h-[60dvh] w-full rounded-xl bg-kit-field object-contain" />
      {box.reasons.length > 0 && <p className={box.accepted ? "text-kit-soft" : "text-kit-red"}>{box.reasons.join(", ")}{box.accepted && ` · ${t("character-build.box.accepted")}`}</p>}
      {error && <p role="alert" className="text-kit-red">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {redrawable && <Dugme look="ghost" onClick={onRedraw}>{t("character-build.redraw.action")}</Dugme>}
        <a href={`/api/assets/${box.image}`} download={`${build.id}-${box.slotId}.png`} className={buttonClass("secondary", 44)}>{t("character-build.view.download")}</a>
        {isFlagged(box) && build.work && <Dugme look="primary" busy={busy} onClick={() => void accept()}>{t("character-build.view.use")}</Dugme>}
      </div>
    </Pencere>
  );
}

function RedrawDialog({ name, onClose, onRedraw }: { name: string; onClose: () => void; onRedraw: (note: string) => void }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  return (
    <Pencere open onClose={onClose} title={t("character-build.redraw.title", { name })} part="yeniden-cizim">
      <Alan label={t("character-build.redraw.note")} value={note} onChange={setNote} rows={2} maxLength={CHARACTER_SLOT_LIMITS.note} placeholder={t("character-build.redraw.placeholder")} />
      <div className="flex justify-end gap-2">
        <Dugme look="ghost" onClick={onClose}>{t("character-build.edit.cancel")}</Dugme>
        <Dugme look="primary" onClick={() => onRedraw(note.trim())}>{t("character-build.redraw.action")}</Dugme>
      </div>
    </Pencere>
  );
}

/** "Yeni görünüm ekle": yazılan görünüm eklenir ve çizilir. */
function AddDialog({ open, build, ret, project, onClose }: { open: boolean; build: CharacterBuild; ret?: ReturnRequest; project: string; onClose: () => void }) {
  return open ? <AddForm build={build} ret={ret} project={project} onClose={onClose} /> : null;
}

function AddForm({ build, ret, project, onClose }: { build: CharacterBuild; ret?: ReturnRequest; project: string; onClose: () => void }) {
  const { t } = useI18n();
  const { busy, error, run } = useActions();
  const [text, setText] = useState("");
  /** Eklenmiş ama çizimi başlatılamamış görünüm: yeniden denemede ikinci kutu açılmaz. */
  const added = useRef<{ value: string; slotId: string } | undefined>(undefined);
  const stored = build.boxes.filter((box) => box.group === "custom");
  const full = stored.length >= CHARACTER_SLOT_LIMITS.custom;
  const running = build.work?.state === "running";

  async function add() {
    const value = text.trim();
    const label = value.slice(0, CHARACTER_SLOT_LIMITS.label).trim();
    const custom = { label, ...(value === label ? {} : { description: value }) };
    const ok = await run(async () => {
      if (build.work) {
        if (added.current?.value !== value) {
          const { slotId } = await workAction<{ slotId: string }>(build.work, { action: "add-slot", ...custom });
          added.current = { value, slotId };
        }
        await workAction(build.work, { action: "generate-slots", slots: [added.current.slotId] });
      } else {
        const slotId = `custom-${Math.max(0, ...stored.map((box) => Number(box.slotId.split("-")[1]))) + 1}`;
        await createWork(project, { characterId: build.id, mainItemId: build.front!.itemId, slots: [slotId], customSlots: [{ slotId, ...custom }] });
      }
    });
    if (ok) onClose();
  }

  return (
    <Pencere open onClose={onClose} title={t("character-build.add.button")} part="gorunum-ekleme">
      <Alan label={t("character-build.custom.label")} value={text} onChange={setText} maxLength={CHARACTER_SLOT_LIMITS.description} placeholder={t("character-build.custom.placeholder")} />
      {full && <p className="text-kit-small text-kit-soft">{t("character-build.custom.limit", { n: CHARACTER_SLOT_LIMITS.custom })}</p>}
      {running && <p className="text-kit-small text-kit-soft">{t("character-build.bar.busy")}</p>}
      {error && <p role="alert" className="text-kit-red">{error}</p>}
      <div className="flex flex-wrap justify-between gap-2">
        <Dugme look="ghost" href={keepReturn(characterBuildHref(build.id, "views"), ret)}>{t("character-build.add.ready")}</Dugme>
        <Dugme look="primary" busy={busy} disabled={!text.trim() || full || running} onClick={() => void add()}>{t("character-build.add.action")}</Dugme>
      </div>
    </Pencere>
  );
}
