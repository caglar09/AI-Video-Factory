"use client";

import { WORK_KINDS, type CostRequest, type WorkKindId } from "@ys/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../locale-provider";
import type { Translate } from "../../lib/i18n";
import { CONNECTIONS_HREF, jobHref, model3dThumbHref, MODELS_HREF, resultHref, toolHref, videoHref, videoStopHref } from "../../lib/routes";
import { FEED_FILTERS, type FeedFilter, type FeedItem } from "../../lib/studio-feed-types";
import { approveWorkCostRequest, CostApprovalCard } from "../../ui/cost-approval-card";
import { Dugme } from "../../ui/kit/button";
import { Pencere } from "../../ui/kit/dialog";
import { BosDurum } from "../../ui/kit/empty";
import { IsKarti, type CardView, type JobCardAction, type JobCardVisual } from "../../ui/kit/job-card";
import type { MenuItem } from "../../ui/kit/menu";
import { SecimKutusu } from "../../ui/kit/select-box";
import { Bildirim } from "../../ui/kit/toast";
import type { StudioProject } from "./types";

const RUN_KEYS: Record<string, string> = {
  "character/generate": "studio.run.character.generate",
  "game-asset/generate": "studio.run.game.generate",
};
const RUN_STAGES = new Set(["style", "story", "script", "cast", "concept", "voice", "shots", "keyframes", "clips", "timeline", "render", "package", "short", "review", "brief", "prompt", "generate", "identity", "references", "transparency", "atlas", "export", "plan", "build"]);

/** Sürüyor kartının yazısı: aşamanın düz adı ("Resim çiziliyor"). */
export function runLabel(item: Pick<FeedItem, "kind" | "stage">, t: Translate): string {
  const own = item.stage && RUN_KEYS[`${item.kind}/${item.stage}`];
  if (own) return t(own as never);
  return item.stage && RUN_STAGES.has(item.stage) ? t(`studio.run.${item.stage}` as never) : t("studio.run.other");
}

/** Bekleyen işin düğmesi ve gideceği yer; harcama onayı kartın içindedir. */
function waitingAction(item: FeedItem, t: Translate): JobCardAction | undefined {
  const video = item.episodeId;
  if (item.gate === "cost") return item.costRequest ? undefined : { id: "open", label: t("studio.action.approve"), href: item.href, look: "primary" };
  if (video && item.gate === "script") return { id: "script", label: t("studio.action.script"), href: videoStopHref(video, "script"), look: "primary" };
  if (video && item.gate === "concept") return { id: "cast", label: t("studio.action.cast"), href: videoStopHref(video, "cast"), look: "primary" };
  if (video && item.gate === "preview") return { id: "preview", label: t("studio.action.preview"), href: videoStopHref(video, "preview"), look: "primary" };
  if (video) return { id: "analysis", label: t("studio.action.analysis"), href: videoStopHref(video, "analysis"), look: "primary" };
  // Ana resim kartın içindeki iki küçük resimden seçilir.
  if (item.mains?.length) return undefined;
  if (item.kind === "character") return { id: "views", label: t("studio.action.views"), href: item.href, look: "primary" };
  if (item.kind === "model3d") return { id: "preview", label: t("studio.action.preview"), href: item.href, look: "primary" };
  // Oyun varlığının öğe öğe incelemesi sonuç sayfasındadır (§6.13).
  const image = item.kind === "game-asset" ? item.outputs.find((output) => output.media === "image") : undefined;
  return { id: "review", label: t("studio.action.review"), href: image ? resultHref(image.id) : item.href, look: "primary" };
}

/** Hata kartının tek ana düğmesi (§10.4); "bekle" düğmesizdir. */
function failureAction(item: FeedItem, t: Translate): JobCardAction | undefined {
  const label = item.failureButton;
  switch (item.failureAction ?? "retry") {
    // Projesi ve videosu olmayan iş (karakter bankasına çizim) buradan yeniden başlatılamaz: kendi sayfasında açılır.
    case "retry":
      // Yeni çizim ücretli bir seçim ister: karttan sürdürmek yerine iş sayfası açılır.
      if (item.choiceHref) return { id: "open", label: t("studio.action.open"), href: item.choiceHref, look: "light" };
      return item.projectId || item.episodeId
      ? { id: "retry", label: label ?? t("common.failure.retry"), look: "light" }
      : { id: "open", label: t("studio.action.open"), href: item.href, look: "light" };
    case "other-model": return { id: "open", label: label ?? t("common.failure.other-model"), href: item.kind === "photo" && item.projectId ? toolHref("photo", { project: item.projectId, fromWork: item.id }) : item.href, look: "light" };
    case "connections": return { id: "open", label: label ?? t("common.failure.connections"), href: CONNECTIONS_HREF, look: "light" };
    case "models": return { id: "open", label: label ?? t("common.failure.models"), href: MODELS_HREF, look: "light" };
    case "approve-cost": return { id: "open", label: label ?? t("common.failure.approve-cost"), href: item.href, look: "light" };
    default: return undefined;
  }
}

function subOf(item: FeedItem, t: Translate, locale: string, now: number): string {
  const kind = t(`common.tool.${item.kind}` as never);
  if (item.card === "running") {
    const seconds = Math.max(0, Math.floor((now - Date.parse(item.startedAt ?? item.createdAt)) / 1000));
    if (seconds < 5) return t("studio.card.started", { kind });
    if (seconds < 60) return t("studio.card.runningSec", { kind, n: seconds });
    if (seconds < 3600) return t("studio.card.runningMin", { kind, n: Math.floor(seconds / 60) });
    return t("studio.card.runningHour", { kind, n: Math.floor(seconds / 3600) });
  }
  if (item.card === "waiting") {
    const gate = item.gate === "concept" ? "cast" : item.gate;
    return t(gate === "script" || gate === "cast" || gate === "preview" || gate === "cost" ? `studio.card.waiting.${gate}` : "studio.card.waiting.other", { kind });
  }
  if (item.card === "error") return item.error ?? t("studio.card.stopped", { kind });
  if (item.card === "stopped") return t("studio.card.stopped", { kind });
  const at = new Date(item.at);
  const numbers = locale === "tr" ? "tr-TR" : "en-US";
  return new Date(now).toDateString() === at.toDateString()
    ? t("studio.card.doneToday", { kind, time: at.toLocaleTimeString(numbers, { hour: "2-digit", minute: "2-digit" }) })
    : t("studio.card.doneOn", { kind, date: at.toLocaleDateString(numbers, { day: "numeric", month: "long" }) });
}

function visualOf(item: FeedItem, t: Translate): JobCardVisual {
  if (item.card === "running") return { type: "progress", label: runLabel(item, t), ...(item.progress ? { value: item.progress.done / Math.max(1, item.progress.total) } : {}) };
  if (item.preview?.length) return { type: "text", lines: item.preview };
  if (item.picture) return { type: "image", src: item.picture, href: item.href, name: item.title, contain: true, paper: true };
  const image = item.outputs.find((output) => output.media === "image");
  if (image) return { type: "image", src: `/api/assets/${image.key}`, href: resultHref(image.id), name: item.title, drag: { id: image.id, image: `/api/assets/${image.key}`, title: item.title } };
  const model = item.outputs.find((output) => output.media === "model3d");
  if (model) return { type: "image", src: model3dThumbHref(model.key), href: item.href, name: item.title, contain: true };
  if (item.thumbnail && item.episodeId) return { type: "image", src: `/api/assets/${item.thumbnail}`, href: videoHref(item.episodeId), name: item.title };
  if (item.slots?.length) return { type: "slots", images: item.slots.map((key) => (key ? `/api/assets/${key}` : null)), name: t("studio.card.views", { name: item.title }) };
  return { type: "blank" };
}

export interface CardHandlers {
  project?: string;
  onLink: (item: FeedItem) => void;
  onUnlink: (item: FeedItem) => void;
  onRename: (item: FeedItem) => void;
  onDelete: (item: FeedItem) => void;
}

/** Akış kaydını karta çevirir: durumun yazısı, görseli, tek ana düğmesi ve "⋯" menüsü (§4.2, §7.9). */
export function cardOf(item: FeedItem, t: Translate, locale: string, now: number, handlers: CardHandlers): CardView {
  const log: JobCardAction = { id: "log", label: t("studio.action.log"), href: jobHref({ job: item.id }) };
  const card = { id: item.id, state: item.card, title: item.title, sub: subOf(item, t, locale, now), href: item.href, visual: visualOf(item, t) };
  if (item.card === "running") return { ...card, primary: { id: "stop", label: t("studio.action.stop") }, secondary: log };
  // Süren iş dışında her kart silinebilir: yarıda kalan ve hata veren kartın da "⋯" menüsü vardır.
  const erase: MenuItem = { label: t("studio.menu.delete"), danger: true, onSelect: () => handlers.onDelete(item) };
  const base = { ...card, menu: [erase] };
  if (item.card === "waiting") {
    const primary = waitingAction(item, t);
    // Kartın kendisi de bekleyen işin düğmesinin gittiği yere gider.
    return { ...base, href: primary?.href ?? item.href, ...(primary ? { primary } : { secondary: log }) };
  }
  // Sonucu belirsiz öğe varken karttan sürdürülmez: seçim iş sayfasında yapılır.
  if (item.kind === "game-asset" && item.unknownResult && (item.card === "stopped" || item.card === "error")) {
    return { ...base, primary: { id: "open", label: t("studio.action.why"), href: item.href, look: "light" }, secondary: log };
  }
  if (item.card === "stopped") return { ...base, primary: { id: "resume", label: t("studio.action.resume"), look: "light" }, secondary: log };
  if (item.card === "error") {
    const primary = failureAction(item, t);
    return { ...base, ...(primary ? { primary } : {}), secondary: { id: "why", label: t("studio.action.why"), href: jobHref({ job: item.id }) } };
  }
  const image = item.outputs.find((output) => output.media === "image");
  const primary: JobCardAction = item.kind === "video" && item.episodeId
    ? { id: "watch", label: t("studio.action.watch"), href: videoHref(item.episodeId) }
    : image ? { id: "use", label: t("studio.action.use"), href: `${resultHref(image.id)}?ask=video` }
      : { id: "open", label: t("studio.action.open"), href: item.href };
  const first = item.outputs[0];
  const menu: MenuItem[] = [
    ...(first ? [{ label: t("studio.menu.download"), href: `/api/assets/${first.key}`, download: "" }] : []),
    ...(item.projectId ? [{ label: t("studio.menu.link"), onSelect: () => handlers.onLink(item) }] : []),
    ...(item.projectId && handlers.project && item.projectIds.includes(handlers.project) ? [{ label: t("studio.menu.unlink"), onSelect: () => handlers.onUnlink(item) }] : []),
    ...((item.kind === "photo" || item.kind === "video") && item.projectId ? [{ label: t("studio.menu.again"), href: toolHref(item.kind, { project: item.projectId, fromWork: item.id }) }] : []),
    ...(first ? [{ label: t("studio.menu.rename"), onSelect: () => handlers.onRename(item) }] : []),
    erase,
  ];
  // Biten kartta "Kullan" bir sonraki işi sorar; karta basmak sonucun kendisini açar.
  const href = item.kind === "video" && item.episodeId ? videoHref(item.episodeId) : image ? resultHref(image.id) : item.href;
  return { ...base, href, primary, menu };
}

/** İçerik türü süzgeci (Hepsi, Video, Fotoğraf…), proje seçicinin yanında; boş değer hepsi demektir. */
export function FeedTypeFilter({ value, onChange }: { value: WorkKindId | undefined; onChange: (type: WorkKindId | undefined) => void }) {
  const { t } = useI18n();
  return (
    <div className="w-44 max-w-full">
      <SecimKutusu part="tur-suzgeci" label={t("studio.type")} value={value ?? ""} onChange={(next) => onChange(WORK_KINDS.find((kind) => kind === next))}>
        <option value="">{t("studio.filter.all")}</option>
        {WORK_KINDS.map((kind) => <option key={kind} value={kind}>{t(`common.tool.${kind}`)}</option>)}
      </SecimKutusu>
    </div>
  );
}

/** Akışın dört süzgeci (02): Hepsi, Süren, Onay bekleyen, Biten. */
export function FeedFilters({ value, onChange }: { value: FeedFilter; onChange: (filter: FeedFilter) => void }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t("studio.filter")} data-part="is-suzgeci" className="ml-auto flex flex-wrap gap-1 rounded-xl bg-kit-card p-1">
      {FEED_FILTERS.map((filter) => (
        <button key={filter} type="button" aria-pressed={value === filter} onClick={() => onChange(filter)} className={`kit-focus min-h-9 cursor-pointer rounded-[9px] px-3.5 ${value === filter ? "bg-kit-line text-white" : "text-kit-soft hover:text-kit-text"}`}>
          {t(`studio.filter.${filter}`)}
        </button>
      ))}
    </div>
  );
}

type Dialog = { type: "link" | "rename" | "delete"; item: FeedItem };

/** Silme sorusu: neyin gideceğini ve neyin kalacağını söyler. */
function deleteText(item: FeedItem, t: Translate): string {
  if (item.kind === "video") return t("studio.delete.video", { name: item.title });
  return [
    t("studio.delete.card", { name: item.title }),
    item.kind === "game-asset" ? t("jobs.view.delete.gameFiles") : "",
    item.kind === "character" ? t("studio.delete.character") : "",
    item.projectIds.length > 1 ? t("jobs.view.delete.shared") : "",
  ].filter(Boolean).join(" ");
}

async function send(url: string, method: string, body: unknown): Promise<Response> {
  return fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}

async function reason(response: Response): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as { error?: string };
  return body.error || String(response.status);
}

/** Akışın ızgarası ve kart eylemleri. Her eylem tıklama başına bir istek gönderir: kart, istek bitene kadar kilitlidir. */
export function Feed({ items, filter, type, project, projects, truncated, onChanged, serverNow }: {
  items: readonly FeedItem[];
  filter: FeedFilter;
  type?: WorkKindId;
  project?: string;
  projects: readonly StudioProject[];
  truncated: boolean;
  onChanged: () => void;
  /** Sunucunun çizdiği an: ilk çizim sunucudakiyle aynı süre ve saat yazısını verir (yoksa hidrasyon uyuşmaz). */
  serverNow?: number;
}) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(() => serverNow ?? Date.now());
  // Sayfa açılınca saat tarayıcınınkine geçer.
  useEffect(() => setNow(Date.now()), []);
  useEffect(() => {
    // Süre yazısı ("40 saniyedir sürüyor") yerinde ilerler.
    if (!items.some((item) => item.card === "running")) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [items]);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const locks = useRef(new Set<string>());
  const [toast, setToast] = useState<{ text: string; id: number }>();
  const say = (text: string) => setToast((old) => ({ text, id: (old?.id ?? 0) + 1 }));
  const [dialog, setDialog] = useState<Dialog>();
  const [name, setName] = useState("");

  async function run(item: FeedItem, action: string, work: () => Promise<string | undefined>) {
    if (locks.current.has(item.id)) return;
    locks.current.add(item.id);
    setBusy((current) => ({ ...current, [item.id]: action }));
    try {
      const done = await work();
      if (done) say(done);
    } catch (error) {
      say(t("studio.action.failed", { reason: (error as Error).message }));
    } finally {
      locks.current.delete(item.id);
      setBusy(({ [item.id]: _, ...rest }) => rest);
      onChanged();
    }
  }

  const act = (item: FeedItem, action: string) => run(item, action, async () => {
    if (action === "stop") {
      const response = await send("/api/jobs/cancel", "POST", { episodeId: item.episodeId ?? item.id });
      if (!response.ok) throw new Error(await reason(response));
      const body = (await response.json()) as { cancelled?: boolean };
      return body.cancelled ? undefined : t("studio.action.notHere");
    }
    // Devam et ve Tekrar dene aynı işi aynı girdiyle sürdürür; video bölümün kendi eylemiyle sürer.
    const response = item.kind === "video" && item.episodeId
      ? await send(`/api/episodes/${encodeURIComponent(item.episodeId)}/action`, "POST", { type: "resume" })
      : await send(`/api/projects/${encodeURIComponent(item.projectId!)}/works`, "POST", { workId: item.id, ...(item.kind === "game-asset" && item.retryItems?.length ? { retryItems: item.retryItems } : {}) });
    if (!response.ok) throw new Error(await reason(response));
    return undefined;
  });

  const approveCost = (item: FeedItem, request: CostRequest) => new Promise<void>((resolve, reject) => {
    void run(item, "approve-cost", async () => {
      try {
        await approveWorkCostRequest(item.projectId!, item.id, request);
        resolve();
      } catch (error) {
        reject(error);
      }
      return undefined;
    });
  });

  const handlers: CardHandlers = {
    project,
    onLink: (item) => setDialog({ type: "link", item }),
    onUnlink: (item) => void run(item, "unlink", async () => {
      const response = await send("/api/links", "POST", { targets: [{ type: "work", id: item.id }], remove: [project] });
      if (!response.ok) throw new Error(await reason(response));
      return t("studio.unlink.done");
    }),
    onRename: (item) => { setName(item.title); setDialog({ type: "rename", item }); },
    onDelete: (item) => setDialog({ type: "delete", item }),
  };

  const linkTo = (item: FeedItem, target: StudioProject) => {
    setDialog(undefined);
    void run(item, "link", async () => {
      const response = await send("/api/links", "POST", { targets: [{ type: "work", id: item.id }], add: [target.id] });
      if (!response.ok) throw new Error(await reason(response));
      return t("studio.link.done", { project: target.name });
    });
  };
  const rename = (item: FeedItem) => {
    setDialog(undefined);
    void run(item, "rename", async () => {
      const response = await send(`/api/gallery/${encodeURIComponent(item.outputs[0]!.id)}`, "PATCH", { title: name });
      if (!response.ok) throw new Error(await reason(response));
      return t("studio.rename.done");
    });
  };
  const remove = (item: FeedItem) => {
    setDialog(undefined);
    void run(item, "delete", async () => {
      const response = await send("/api/jobs/hub", "DELETE", { items: [{ id: item.id, ...(item.projectId ? { projectId: item.projectId } : {}) }], done: true, ...(item.card === "waiting" ? { waiting: true } : {}) });
      if (!response.ok) throw new Error(await reason(response));
      const { results } = (await response.json()) as { results: { ok: boolean; error?: string }[] };
      if (!results[0]?.ok) throw new Error(results[0]?.error);
      return t("studio.delete.done");
    });
  };

  const pickMain = (item: FeedItem, itemId: string) => run(item, "select-main", async () => {
    const response = await send(`/api/projects/${encodeURIComponent(item.projectId!)}/works/${encodeURIComponent(item.id)}`, "POST", { action: "select-main", itemId });
    if (!response.ok) throw new Error(await reason(response));
    return undefined;
  });

  const free = dialog?.type === "link" ? projects.filter((p) => !dialog.item.projectIds.includes(p.id)) : [];
  return (
    <>
      {items.length === 0 ? (
        <BosDurum text={type ? t(filter === "all" ? "studio.feed.empty.type" : "studio.feed.empty.typeStatus", { kind: t(`common.tool.${type}`) }) : t(`studio.feed.empty.${filter}`)} part="is-kartlari" />
      ) : (
        <section aria-label={t("studio.feed")} data-part="is-kartlari" className="grid grid-cols-[repeat(auto-fill,minmax(270px,1fr))] items-stretch gap-4">
          {items.map((item) => {
            const card = cardOf(item, t, locale, now, handlers);
            const request = item.costRequest;
            const extra = request && item.projectId
              ? <CostApprovalCard request={request} disabled={Boolean(busy[item.id])} onApprove={() => approveCost(item, request)} />
              : item.mains && item.projectId
                ? (
                  <div role="group" aria-label={t("studio.main.pick")} className="flex flex-col gap-2">
                    <span className="text-kit-small text-kit-soft">{t("studio.main.pick")}</span>
                    <div className="flex gap-2">
                      {item.mains.map((main, index) => (
                        <button key={main.id} type="button" disabled={Boolean(busy[item.id])} aria-label={t("studio.main.option", { n: index + 1 })} onClick={() => void pickMain(item, main.id)} className="kit-focus cursor-pointer rounded-xl border border-kit-line hover:border-kit-accent disabled:opacity-40">
                          <img src={`/api/assets/${main.key}`} alt="" className="size-20 rounded-xl object-cover object-top" />
                        </button>
                      ))}
                    </div>
                  </div>
                )
                : undefined;
            return (
              <IsKarti
                key={`${item.projectId ?? ""}/${item.id}`}
                part="is-karti"
                busy={busy[item.id]}
                onAction={(action) => void act(item, action)}
                card={extra ? { ...card, extra } : card}
              />
            );
          })}
        </section>
      )}
      {truncated && (
        <p className="text-kit-small text-kit-soft">
          {t("studio.feed.truncated", { n: items.length })} <a href="/library" className="kit-focus rounded text-kit-accent hover:underline">{t("studio.feed.openLibrary")}</a>
        </p>
      )}
      <Pencere open={dialog?.type === "link"} title={t("studio.menu.link")} sub={dialog ? t("studio.link.sub", { name: dialog.item.title }) : undefined} onClose={() => setDialog(undefined)}>
        {free.length === 0 ? <p className="text-kit-soft">{t("studio.link.none")}</p> : (
          <ul className="flex flex-col gap-1">
            {free.map((target) => (
              <li key={target.id}><Dugme full look="secondary" onClick={() => linkTo(dialog!.item, target)}>{target.name}</Dugme></li>
            ))}
          </ul>
        )}
      </Pencere>
      <Pencere open={dialog?.type === "rename"} title={t("studio.menu.rename")} onClose={() => setDialog(undefined)}>
        <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); rename(dialog!.item); }}>
          <label htmlFor="yeni-ad" className="font-medium">{t("studio.rename.label")}</label>
          <input id="yeni-ad" data-autofocus value={name} maxLength={120} onChange={(event) => setName(event.target.value)} className="kit-focus min-h-11 rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text" />
          <div className="flex justify-end gap-2">
            <Dugme onClick={() => setDialog(undefined)}>{t("common.cancel")}</Dugme>
            <Dugme type="submit" look="primary" disabled={!name.trim()}>{t("common.save")}</Dugme>
          </div>
        </form>
      </Pencere>
      <Pencere open={dialog?.type === "delete"} title={t("studio.delete.title")} onClose={() => setDialog(undefined)}>
        <p>{dialog ? deleteText(dialog.item, t) : ""}</p>
        <div className="flex justify-end gap-2">
          <Dugme onClick={() => setDialog(undefined)}>{t("common.cancel")}</Dugme>
          <Dugme look="primary" onClick={() => remove(dialog!.item)}>{t("studio.menu.delete")}</Dugme>
        </div>
      </Pencere>
      <Bildirim text={toast?.text} id={toast?.id} onClose={() => setToast(undefined)} />
    </>
  );
}
