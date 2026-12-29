"use client";

import { TASK_GROUPS, freeToFallback, type ModelTask, type RoutingSettings, type TaskGroup } from "@ys/core/model-tasks";
import { AGENT_ROLES, DEFAULT_TIER_MODEL, isClaudeModel, parseAcpChoice, type AgentRole, type ModelSetting, type ModelSettings } from "@ys/core/models";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useId, useState } from "react";
import type { MessageKey } from "../../../lib/i18n";
import {
  assignGroup,
  groupOptions,
  markOf,
  MAX_MODELS,
  modelLabel,
  optionsOf,
  paidChanges,
  paidState,
  setAllPaid,
  setOrder,
  SETTINGS_REVISION_HEADER,
  taskId,
  TASKS,
  withMain,
  type ModelMark,
  type ModelOption,
  type RoutingSummary,
} from "../../../lib/routing-draft";
import { CONNECTIONS_HREF } from "../../../lib/routes";
import { GelismisBolum } from "../../../ui/kit/advanced";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { Anahtar } from "../../../ui/kit/switch";
import { Bildirim } from "../../../ui/kit/toast";
import { useI18n } from "../../locale-provider";
import { CatalogPanel } from "../../models/catalog-panel";
import { ModelRefresh } from "../../models/model-refresh";

interface Change {
  routing?: RoutingSettings;
  roleModels?: ModelSettings;
  /** Değişikliğin dayandığı sürümler; verilmezse ekrandakiler. Geri alma, geri aldığı yazımın sürümünü taşır. */
  at?: Revisions;
}

interface Revisions {
  routing: string;
  roles: string;
}

/** `stale`: ayar başka yerde değişmiş, hiçbir şey yazılmadı; `stalePartial`: yalnız sıra yazıldıktan sonra. */
type SaveResult = "saved" | "partial" | "failed" | "stale" | "stalePartial";

const NO_PICK = "?";

class SendError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function send<T>(url: string, write?: { body: unknown; revision: string }): Promise<{ json: T; res: Response }> {
  const res = await fetch(url, write && { method: "PUT", headers: { "content-type": "application/json", [SETTINGS_REVISION_HEADER]: write.revision }, body: JSON.stringify(write.body) });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new SendError(json.error ?? String(res.status), res.status);
  return { json, res };
}

/** Ad, not ve seçenek metinleri: tablo, satır ayrıntısı ve toplu atama aynısını kullanır. */
function useTexts(data: RoutingSummary) {
  const { t, fmt } = useI18n();
  const own = { "local:say": t("connections.name.say"), "local:whisper": t("connections.name.whisper") };
  const label = (task: ModelTask, id: string) => modelLabel(data, task, id, own);
  const billing = (o: ModelOption) => `${t(`billing.${o.billing}` as MessageKey)}${o.usd ? ` (${fmt.usd(o.usd)})` : ""}`;
  return { t, label, billing };
}

function Mark({ mark }: { mark: ModelMark | undefined }) {
  const { t } = useI18n();
  if (!mark) return null;
  return <span data-part="not" className={`text-[12px]/[17px] ${mark === "offline" || mark === "blocked" || mark === "unknownBlocked" ? "text-kit-red" : "text-kit-soft"}`}>{` · ${t(`routing.mark.${mark}`)}`}</span>;
}

/** Seçenekler servis başlıkları altında. */
function Options({ options, text }: { options: ModelOption[]; text: (o: ModelOption) => string }) {
  return [...new Set(options.map((o) => o.group))].map((group) => (
    <optgroup key={group} label={group}>
      {options.filter((o) => o.group === group).map((o) => <option key={o.id} value={o.id}>{text(o)}</option>)}
    </optgroup>
  ));
}

type Remembered = Record<string, string[]>;

/**
 * Sıradan çıkarılan bağlı olmayan yedek seçeneklerde yoktur; geri eklenebilsin diye bu tarayıcıda anılır (yalnız kolaylık:
 * sunucuya yeni bir kayıt biçimi eklenmez, depo kapalıysa ekran yine çalışır).
 */
const REMEMBERED_KEY = "ys.routing.models";

function readRemembered(): Remembered {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(REMEMBERED_KEY) ?? "{}");
    return Object.fromEntries(
      Object.entries(raw ?? {}).flatMap(([id, models]) => (Array.isArray(models) ? [[id, models.filter((m): m is string => typeof m === "string")]] : [])),
    );
  } catch {
    return {};
  }
}

function remember(routing: RoutingSettings): Remembered {
  const out = readRemembered();
  for (const [id, route] of Object.entries(routing.tasks)) out[id] = [...new Set([...(out[id] ?? []), ...route!.models])].slice(-20);
  try {
    window.localStorage.setItem(REMEMBERED_KEY, JSON.stringify(out));
  } catch {
    // depo kapalı ya da dolu
  }
  return out;
}

const fixHref = (id: string) => `${CONNECTIONS_HREF}?service=${encodeURIComponent(id)}`;

function TaskDetail({ data, task, busy, onSave, remembered }: { data: RoutingSummary; task: ModelTask; busy: boolean; onSave: (change: Change) => void; remembered: readonly string[] }) {
  const { t, label, billing } = useTexts(data);
  const id = taskId(task);
  const route = data.routing.tasks[id];
  const models = route?.models ?? [];
  const allow = Boolean(route?.allowPaidFallback);
  const options = optionsOf(data, task);
  const listed = (model: string) => options.some((o) => o.id === model);
  const rest = options.filter((o) => !models.includes(o.id) && (allow || freeToFallback(o.billing)));
  /** Yalnız ücretli yedek kapalı diye listelenmeyen seçenek. */
  const hidden = !allow && options.some((o) => !models.includes(o.id) && !freeToFallback(o.billing));
  const offlineRest = remembered.filter((m) => !models.includes(m) && !listed(m) && (allow || (task.kind === "llm" && (isClaudeModel(m) || !!parseAcpChoice(m)))));
  const picks = task.kind === "llm" ? task.roles.filter((r) => data.roleModels[r]).length : 0;
  const order = (next: string[]) => onSave({ routing: setOrder(data.routing, task, next) });
  const pickRole = (role: AgentRole, value: string) => {
    const roleModels = { ...data.roleModels };
    if (value) roleModels[role] = value as ModelSetting;
    else delete roleModels[role];
    onSave({ roleModels });
  };
  /** Claude modeli tablodaki gibi kimliğiyle yazılır. */
  const optionText = (o: ModelOption) => `${isClaudeModel(o.id) ? o.id : o.name} · ${billing(o)}`;
  /** Listede olmayan kayıtlı seçim de görünür kalır. */
  const saved = (model: string | undefined) => {
    if (!model || listed(model)) return null;
    const mark = markOf(data, task, model, true);
    return <option value={model}>{`${label(task, model)}${mark ? ` · ${t(`routing.mark.${mark}`)}` : ""}`}</option>;
  };
  const offline = (model: string) => markOf(data, task, model, true) === "offline";
  return (
    <div className="flex flex-col gap-3">
      <p className="text-kit-soft">{t(`task.${id}.what` as MessageKey)}</p>
      <SecimKutusu label={t("routing.main")} value={models[0] ?? ""} disabled={busy} onChange={(v) => order(withMain(models, v))}>
        <option value="">{t("routing.auto")}</option>
        {saved(models[0])}
        <Options options={options} text={optionText} />
      </SecimKutusu>
      {models[0] && offline(models[0]) && (
        <p className="text-kit-small text-kit-red">
          {t("routing.mark.offline")}. <Link className="kit-focus underline" href={fixHref(models[0])}>{t("routing.fix")}</Link>
        </p>
      )}
      {models.length > 1 && (
        <ol className="flex flex-col gap-1">
          {models.slice(1).map((model, i) => (
            <li key={model} className="flex min-h-11 flex-wrap items-center gap-x-2 rounded-xl border border-kit-line px-3">
              <span className="text-kit-soft">{t("routing.fallback", { n: i + 1 })}</span>
              <span className="min-w-0 break-words">{label(task, model)}<Mark mark={markOf(data, task, model, allow, models.slice(0, i + 1))} /></span>
              {offline(model) && <Link className="kit-focus text-kit-small text-kit-accent underline" href={fixHref(model)}>{t("routing.fix")}</Link>}
              <button
                type="button"
                disabled={busy}
                aria-label={t("routing.remove", { n: i + 1, name: label(task, model) })}
                onClick={() => order(models.filter((m) => m !== model))}
                className="kit-focus ml-auto flex size-9 flex-none cursor-pointer items-center justify-center rounded-lg text-kit-soft hover:text-kit-text disabled:opacity-40"
              >
                ✕
              </button>
            </li>
          ))}
        </ol>
      )}
      {models.length > 0 && models.length < MAX_MODELS && (rest.length > 0 || offlineRest.length > 0) && (
        <SecimKutusu label={t("routing.add")} value="" disabled={busy} onChange={(v) => order([...models, v])}>
          <option value="" disabled>{t("routing.pick")}</option>
          {offlineRest.map((model) => <option key={model} value={model}>{label(task, model)} · {t("routing.mark.offline")}</option>)}
          <Options options={rest} text={optionText} />
        </SecimKutusu>
      )}
      {hidden && models.length > 0 && models.length < MAX_MODELS && <p className="text-kit-small text-kit-soft">{t("routing.add.hidden", { switch: t("routing.paid") })}</p>}
      {task.kind === "media" && !options.length && !models.length ? (
        <p className="text-kit-small text-kit-red">
          {t("routing.none")} <Link className="kit-focus underline" href={CONNECTIONS_HREF}>{t("cat.goProviders")}</Link>
        </p>
      ) : (
        <p className="text-kit-small text-kit-soft">
          {models.length ? t("routing.ordered") : t(task.kind === "llm" ? "routing.unordered.llm" : "routing.unordered.media")}
          {models.length > 0 && picks > 0 && ` ${t("routing.ordered.roles")}`}
        </p>
      )}
      {task.kind === "llm" && (
        <GelismisBolum label={t("routing.expert")} summary={picks ? t("routing.expert.picked", { n: picks }) : undefined}>
          {task.roles.map((role) => (
            <SecimKutusu key={role} label={t(`models.role.${role}` as MessageKey)} value={data.roleModels[role] ?? ""} disabled={busy} onChange={(v) => pickRole(role, v)}>
              <option value="">{models.length ? t("routing.role.task") : t("routing.role.default", { model: DEFAULT_TIER_MODEL[AGENT_ROLES[role]] })}</option>
              {saved(data.roleModels[role])}
              <Options options={options} text={optionText} />
            </SecimKutusu>
          ))}
        </GelismisBolum>
      )}
    </div>
  );
}

function TaskRow({ data, task, open, busy, onToggle, onSave, remembered }: { data: RoutingSummary; task: ModelTask; open: boolean; busy: boolean; onToggle: () => void; onSave: (change: Change) => void; remembered: readonly string[] }) {
  const { t, label } = useTexts(data);
  const panel = useId();
  const id = taskId(task);
  const route = data.routing.tasks[id];
  const models = route?.models ?? [];
  const picks = task.kind === "llm" ? task.roles.filter((r) => data.roleModels[r]).length : 0;
  const name = t(`task.${id}.name` as MessageKey);
  const entry = (model: string, index: number) => (
    <>{label(task, model)}<Mark mark={markOf(data, task, model, Boolean(route?.allowPaidFallback), models.slice(0, index))} /></>
  );
  return (
    <Fragment>
      <tr data-part="gorev" data-task={id} className="border-b border-kit-line last:border-0">
        <th scope="row" className="px-3.5 py-3 text-left align-top font-medium">
          {name}
          {picks > 0 && <span className="block text-[12px]/[17px] font-normal text-kit-soft">{t("routing.rolePicks", { n: picks })}</span>}
        </th>
        <td data-label={t("routing.col.main")} className="px-3.5 py-3 align-top break-words">{models[0] ? entry(models[0], 0) : t("routing.auto")}</td>
        <td data-label={t("routing.col.else")} className="px-3.5 py-3 align-top break-words text-kit-soft">
          {models.length > 1
            ? models.slice(1).map((model, i) => <Fragment key={model}>{i > 0 && ", "}{entry(model, i + 1)}</Fragment>)
            : !models.length && task.kind === "media" ? t("routing.auto") : t("routing.noFallback")}
        </td>
        <td className="px-3.5 py-1 text-right align-top">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            aria-label={t(open ? "routing.close.label" : "routing.change.label", { task: name })}
            onClick={onToggle}
            className="kit-focus min-h-9 cursor-pointer rounded-lg px-2 text-kit-accent hover:brightness-110"
          >
            {t(open ? "routing.close" : "routing.change")}
          </button>
        </td>
      </tr>
      <tr id={panel} hidden={!open} className="border-b border-kit-line last:border-0">
        <td colSpan={4} className="px-3.5 py-3.5">
          {/* Orta genişlikte tablo yana kayabilir; ayrıntı görünür genişlikte kalır. */}
          {open && <div className="sticky left-3.5 max-w-[min(100%,calc(100vw-72px))]"><TaskDetail data={data} task={task} busy={busy} onSave={onSave} remembered={remembered} /></div>}
        </td>
      </tr>
    </Fragment>
  );
}

function GroupSection({ data, group, open, busy, onToggle, onSave, onAssign, remembered }: {
  data: RoutingSummary;
  group: TaskGroup;
  open: ReadonlySet<string>;
  busy: boolean;
  onToggle: (id: string) => void;
  onSave: (change: Change) => void;
  onAssign: () => void;
  remembered: Readonly<Record<string, readonly string[]>>;
}) {
  const { t } = useI18n();
  const heading = useId();
  const [more, setMore] = useState(false);
  const tasks = TASKS.filter((task) => task.group === group);
  const front = tasks.filter((task) => task.front);
  const rest = tasks.filter((task) => !task.front);
  const picks = rest.reduce((n, task) => n + (task.kind === "llm" ? task.roles.filter((r) => data.roleModels[r]).length : 0), 0);
  const name = t(`routing.group.${group}`);
  const row = (task: ModelTask) => <TaskRow key={task.id} data={data} task={task} open={open.has(task.id)} busy={busy} onToggle={() => onToggle(task.id)} onSave={onSave} remembered={remembered[task.id] ?? []} />;
  return (
    <section aria-labelledby={heading} data-part="gorev-grubu" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-[1_1_280px]">
          <h2 id={heading} className="text-[17px]/[25px] font-semibold">{name}</h2>
          <p className="text-kit-soft">{t(`routing.group.${group}.sub`)}</p>
        </div>
        <Dugme size={40} disabled={busy} label={t("routing.assign.label", { group: name })} onClick={onAssign}>{t("routing.assign")}</Dugme>
      </div>
      <div className="relative overflow-x-auto rounded-2xl border border-kit-line bg-kit-card">
        <table aria-labelledby={heading} data-part="gorev-tablosu" className="kit-cards w-full min-w-[640px] table-fixed border-collapse">
          <thead>
            <tr className="border-b border-kit-line text-left text-kit-small text-kit-soft">
              <th scope="col" className="w-[28%] px-3.5 py-3 font-medium">{t("routing.col.task")}</th>
              <th scope="col" className="w-[30%] px-3.5 py-3 font-medium">{t("routing.col.main")}</th>
              <th scope="col" className="w-[30%] px-3.5 py-3 font-medium">{t("routing.col.else")}</th>
              <th scope="col" className="w-[12%] px-3.5 py-3"><span className="sr-only">{t("routing.col.action")}</span></th>
            </tr>
          </thead>
          <tbody>
            {front.map(row)}
            {rest.length > 0 && (
              <tr className="border-b border-kit-line last:border-0">
                <td colSpan={4} className="px-1.5 py-1">
                  <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="kit-focus min-h-11 w-full cursor-pointer rounded-lg px-2 text-left text-kit-soft hover:text-kit-text">
                    {more ? "▾" : "▸"} {t("routing.more", { n: rest.length })}
                    {picks > 0 && ` · ${t("routing.rolePicks", { n: picks })}`}
                  </button>
                </td>
              </tr>
            )}
            {more && rest.map(row)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** "Hepsine aynı modeli ver": önce neyin değişeceği sayılır, sonra uygulanır. */
function AssignForm({ data, group, busy, onClose, onApply }: { data: RoutingSummary; group: TaskGroup; busy: boolean; onClose: () => void; onApply: (change: Change, tasks: number) => void }) {
  const { t, label, billing } = useTexts(data);
  const [pick, setPick] = useState(NO_PICK);
  const result = pick === NO_PICK ? undefined : assignGroup(data, group, pick);
  return (
    <>
      <SecimKutusu label={t("routing.assign.model")} value={pick} onChange={setPick}>
        <option value={NO_PICK} disabled>{t("routing.pick")}</option>
        <option value="">{t("routing.assign.auto")}</option>
        {groupOptions(data, group).map(({ task, option }) => <option key={option.id} value={option.id}>{`${label(task, option.id)} · ${billing(option)}`}</option>)}
      </SecimKutusu>
      {result && (
        <ul className="flex flex-col gap-1 text-kit-small text-kit-soft">
          <li>{t("routing.assign.orders", { n: result.orders })}</li>
          <li>{t("routing.assign.roles", { n: result.roles })}</li>
          {result.skipped.length > 0 && <li>{t("routing.assign.skipped", { list: result.skipped.map((id) => t(`task.${id}.name` as MessageKey)).join(", ") })}</li>}
        </ul>
      )}
      <div className="flex justify-end gap-3">
        <Dugme onClick={onClose}>{t("routing.cancel")}</Dugme>
        <Dugme look="primary" busy={busy} disabled={!result} onClick={() => onApply({ routing: result!.routing, roleModels: result!.roleModels }, result!.applied.length)}>{t("routing.assign.apply")}</Dugme>
      </div>
    </>
  );
}

/** Görev modelleri (18): üç bölüm, tek ücretli yedek anahtarı, yerinde değiştirme; her değişiklik hemen kaydedilir. */
export function RoutingView({ initial }: { initial?: RoutingSummary }) {
  const { t } = useI18n();
  const [data, setData] = useState(initial);
  const [remembered, setRemembered] = useState<Remembered>({});
  // Tarayıcı deposu sunucuda yoktur: ilk çizimden sonra okunur.
  useEffect(() => setRemembered(readRemembered()), []);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [assign, setAssign] = useState<TaskGroup>();
  const [catalog, setCatalog] = useState(false);
  const [version, setVersion] = useState(0);
  const [toast, setToast] = useState<{ id: number; text: string; undo?: Change }>();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setData((await send<RoutingSummary>("/api/settings/routing")).json);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, []);
  useEffect(() => {
    if (!initial) void load();
  }, [initial, load]);

  const say = (text: string, undo?: Change) => setToast((old) => ({ id: (old?.id ?? 0) + 1, text, undo }));

  /**
   * Önce sıra, sonra alt iş seçimleri yazılır; ekrandaki her zaman sunucunun döndürdüğüdür. Her yazım dayandığı sürümü
   * taşır: başka yerde değişen ayarın üstüne yazılmaz, güncel ayar yüklenir ve kullanıcıya söylenir.
   * `at` sonuçta yazımların ulaştığı sürümlerdir (geri alma bunlarla yapılır).
   */
  const save = async (change: Change): Promise<{ result: SaveResult; at: Revisions }> => {
    setRemembered(remember(data!.routing));
    setBusy(true);
    setError("");
    setToast(undefined);
    const at = { ...(change.at ?? { routing: data!.revision, roles: data!.roleRevision }) };
    let wrote = false;
    try {
      if (change.routing) {
        const { json } = await send<RoutingSummary>("/api/settings/routing", { body: change.routing, revision: at.routing });
        setData(json);
        at.routing = json.revision;
        wrote = true;
      }
      if (change.roleModels) {
        const { json: roleModels, res } = await send<ModelSettings>("/api/settings/models", { body: change.roleModels, revision: at.roles });
        at.roles = res.headers.get(SETTINGS_REVISION_HEADER)!;
        setData((cur) => ({ ...cur!, roleModels, roleRevision: at.roles }));
      }
      return { result: "saved", at };
    } catch (e) {
      if ((e as SendError).status === 409) {
        const loaded = await load();
        setError(t(!loaded ? "routing.stale.unloaded" : wrote ? "routing.stale.partial" : "routing.stale"));
        return { result: wrote ? "stalePartial" : "stale", at };
      }
      setError(t("routing.saveFailed", { error: (e as Error).message }));
      return { result: wrote ? "partial" : "failed", at };
    } finally {
      setBusy(false);
    }
  };

  const one = async (change: Change) => {
    if ((await save(change)).result === "saved") say(t("routing.saved"));
  };

  /** Toplu yazma elle verilmiş ayrıntıyı ezebilir: eskisi saklanır ve geri alınabilir. */
  const bulk = async (change: Change, text: string) => {
    const before: Change = { routing: data!.routing, ...(change.roleModels ? { roleModels: data!.roleModels } : {}) };
    const { result, at } = await save(change);
    if (result === "saved") say(text, { ...before, at });
    else if (result === "partial") say(t("routing.partial"), { ...before, at });
    // Alt iş seçimlerini başkası değiştirmiş: yalnız bizim yazdığımız sıra geri alınabilir.
    else if (result === "stalePartial") say(t("routing.partial"), { routing: before.routing, at });
  };

  /** Geri alma yazılamazsa eski hâl elde kalır ve yeniden denenebilir; ayar başka yerde değiştiyse geri alınmaz. */
  const undo = async (before: Change) => {
    const { result, at } = await save(before);
    if (result === "saved") say(t("routing.undone"));
    else if (result === "partial" || result === "failed") say(t("routing.undoFailed"), { ...before, at });
  };

  const toggle = (id: string) =>
    setOpen((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const paid = data ? paidState(data.routing) : "off";
  const setPaid = () => {
    const on = paid === "off";
    void bulk({ routing: setAllPaid(data!.routing, on) }, t(on ? "routing.paid.done.on" : "routing.paid.done.off", { n: paidChanges(data!.routing, on) }));
  };

  return (
    <div data-part="gorev-modelleri" className="flex flex-col gap-[22px] text-kit text-kit-text">
      <div>
        <h1 data-part="baslik" className="text-kit-title font-semibold tracking-[-.02em]">{t("shell.settings.models")}</h1>
        <p className="text-[15px]/[22px] text-kit-soft">{t("routing.sub")}</p>
      </div>
      {!data && !failed && <p role="status" className="text-kit-soft">{t("common.loading")}</p>}
      {failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-kit-red">
          {t("routing.loadFailed")}
          <Dugme size={40} onClick={() => void load()}>{t("common.retry")}</Dugme>
        </div>
      )}
      {data && (
        <>
          <div className="rounded-2xl border border-kit-line bg-kit-card px-5 py-2">
            <Anahtar part="ucretli-yedek" checked={paid === "on"} label={t("routing.paid")} hint={t(paid === "mixed" ? "routing.paid.mixed" : "routing.paid.hint")} disabled={busy} onChange={setPaid} />
          </div>
          {error && <p role="alert" className="text-kit-small text-kit-red">{error}</p>}
          {TASK_GROUPS.map((group) => (
            <GroupSection key={group} data={data} remembered={remembered} group={group} open={open} busy={busy} onToggle={toggle} onSave={(change) => void one(change)} onAssign={() => setAssign(group)} />
          ))}
          <div>
            <Dugme look="ghost" onClick={() => setCatalog(true)}>{t("routing.all")}</Dugme>
          </div>
          <Pencere open={assign !== undefined} size="small" title={assign ? t("routing.assign.label", { group: t(`routing.group.${assign}`) }) : ""} onClose={() => setAssign(undefined)}>
            {assign && (
              <AssignForm
                data={data}
                group={assign}
                busy={busy}
                onClose={() => setAssign(undefined)}
                onApply={(change, tasks) => {
                  setAssign(undefined);
                  void bulk(change, t("routing.assign.done", { n: tasks }));
                }}
              />
            )}
          </Pencere>
          <Pencere open={catalog} size="large" title={t("routing.all.title")} onClose={() => setCatalog(false)}>
            <ModelRefresh
              claude={data.claude}
              backends={data.backends}
              onRefreshed={() => {
                setVersion((v) => v + 1);
                void load();
              }}
            />
            <CatalogPanel key={version} />
          </Pencere>
        </>
      )}
      <Bildirim
        text={toast?.text}
        id={toast?.id}
        action={toast?.undo && { label: t("routing.undo"), onClick: () => void undo(toast.undo!) }}
        onClose={() => setToast(undefined)}
      />
    </div>
  );
}
