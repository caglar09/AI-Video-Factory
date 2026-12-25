"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ResearchClaim, ResearchMutation, ResearchSource } from "@ys/core/research";
import { Dugme } from "../../../ui/kit/button";
import { Kart } from "../../../ui/kit/card";
import { SecimKutusu } from "../../../ui/kit/select-box";
import { MetinKutusu } from "../../../ui/kit/text-field";
import { useI18n } from "../../locale-provider";

type Status = "unreviewed" | "stale" | "supported" | "disputed" | "needs-source" | "excluded";
export interface Claim extends ResearchClaim { fingerprint: string; status: Status; anchorCurrent: boolean; dependentShots: string[] }
export interface Research { revision: number; sources: ResearchSource[]; claims: Claim[] }
type Scene = { id: string; narration: string };
type Save = (mutation: ResearchMutation) => Promise<boolean>;

const KINDS = ["fact", "estimate", "quotation", "interpretation", "reconstruction"] as const;
const RELATIONS = ["supports", "contradicts", "context"] as const;
const DECISIONS = ["supported", "disputed", "needs-source", "excluded"] as const;

/** Videonun dayanak defteri. version (sahne metinleri) değişince yeniden okunur: "cümle değişti" uyarısı tazelenir. */
export function useResearch(id: string, version: string, busy: boolean) {
  const { t } = useI18n();
  const [view, setView] = useState<Research>();
  const [turn, setTurn] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    if (busy) return;
    let active = true;
    void fetch(`/api/episodes/${id}/research`, { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<Research>) : undefined))
      .then((data) => { if (active && data?.claims) setView(data); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [id, version, busy, turn]);
  const save: Save = useCallback(async (mutation) => {
    setError("");
    try {
      const res = await fetch(`/api/episodes/${id}/research`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ expectedRevision: view!.revision, mutation }) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? t("video-stops.sources.failed"));
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      // Sürüm çakışmasında da yeniden okunur: ikinci deneme güncel defterle gider.
      setTurn((n) => n + 1);
    }
  }, [id, view, t]);
  return { view, save, error };
}

const claimsOf = (view: Research, sceneId: string) => view.claims.filter((claim) => claim.sceneId === sceneId);

/**
 * Kaynağı olmayan iddia: yorum değil, cümlesi metinde duruyor, editör karar vermemiş ve destekleyen bağlantısı yok. Yalnız bildirir.
 * anchorCurrent'a bakılmaz: sahnede başka bir cümle değişse de bu cümle kaynaksız kalır.
 */
const unsourced = (claim: Claim, narration: string) => claim.kind !== "interpretation" && narration.includes(claim.quote) && claim.status !== "supported" && claim.status !== "excluded" && !claim.links.some((link) => link.relation === "supports");

/** Sahne satırının sağı: kaç dayanak var (biri eskidiyse sarı uyarı) ve kaç iddianın kaynağı yok. */
export function sourceBadge(view: Research | undefined, { id, narration }: Scene): { count: number; stale: boolean; missing: number } {
  if (!view) return { count: 0, stale: false, missing: 0 };
  const claims = claimsOf(view, id), linked = claims.filter((claim) => claim.links.length);
  return { count: new Set(linked.flatMap((claim) => claim.links.map((link) => link.sourceId))).size, stale: linked.some((claim) => claim.status === "stale"), missing: claims.filter((claim) => unsourced(claim, narration)).length };
}

const domain = (url: string) => (URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : url);
const AREA = "kit-focus w-full rounded-xl border border-kit-line bg-kit-field px-3 py-2 text-kit-text disabled:opacity-40";
const SUMMARY = "kit-focus cursor-pointer rounded text-kit-small text-kit-soft";

function Uzun({ label, value, onChange, max }: { label: string; value: string; onChange: (value: string) => void; max: number }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-kit-small text-kit-soft">{label}</label>
      <textarea id={id} rows={3} maxLength={max} value={value} onChange={(event) => onChange(event.target.value)} className={AREA} />
    </div>
  );
}

/** Kayıtlı bir kaynağın alanları (eski panelin kaynak formu). */
function SourceEdit({ source, disabled, save }: { source: ResearchSource; disabled: boolean; save: Save }) {
  const { t } = useI18n();
  // base: düzenlemeye başlanan kayıt. Kayıt başka yerden değiştiyse taslak düşer, yeni alanların üstüne eskisi yazılmaz.
  const base = JSON.stringify(source);
  const [draft, setDraft] = useState<{ base: string; value: ResearchSource }>();
  const value = draft?.base === base ? draft.value : source;
  const set = (key: "title" | "url" | "excerpt" | "locator" | "publisher" | "date") => (next: string) => setDraft({ base, value: { ...value, [key]: next } });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await save({ type: "put-source", source: value })) setDraft(undefined);
  };
  return (
    <details>
      <summary className={SUMMARY}>{t("research.edit")}: {source.title}</summary>
      <form className="mt-2 flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
        <MetinKutusu label={t("research.sourceTitle")} value={value.title} onChange={set("title")} />
        <MetinKutusu label={t("research.url")} value={value.url} onChange={set("url")} />
        <Uzun label={t("research.excerpt")} value={value.excerpt} onChange={set("excerpt")} max={3000} />
        <MetinKutusu label={t("research.date")} value={value.date} onChange={set("date")} />
        <MetinKutusu label={t("research.publisher")} value={value.publisher} onChange={set("publisher")} />
        <MetinKutusu label={t("research.locator")} value={value.locator} onChange={set("locator")} />
        <div><Dugme size={40} type="submit" disabled={disabled}>{t("research.saveSource")}</Dugme></div>
      </form>
    </details>
  );
}

function SourceLine({ source, mark }: { source: ResearchSource; mark: string }) {
  return (
    <p className="break-words">
      <span className="text-kit-soft">{mark} </span>
      <a href={source.url} target="_blank" rel="noreferrer" title={source.title} className="kit-focus rounded underline underline-offset-4">{domain(source.url)}</a>
    </p>
  );
}

/** Bir iddia: cümlesi, kaynakları, uyarısı; "Ayrıntı" altında ifade, tür, ilişki, inceleme kararı ve kaynak alanları. */
function ClaimBlock({ claim, view, sceneId, narration = "", quote, disabled, save }: { claim: Claim; view: Research; sceneId: string; narration?: string; quote: string; disabled: boolean; save: Save }) {
  const { t } = useI18n();
  // İddiaya başka yerden bağ eklendiyse (parmak izi değişir) taslak düşer: kaydedince o bağ silinmez.
  const [draft, setEdit] = useState<{ base: string; value: Pick<Claim, "statement" | "kind" | "links"> }>();
  const value = draft?.base === claim.fingerprint ? draft.value : claim;
  const setDraft = (next?: Pick<Claim, "statement" | "kind" | "links">) => setEdit(next && { base: claim.fingerprint, value: next });
  const sourceOf = (sourceId: string) => view.sources.find((source) => source.id === sourceId);
  const put = (patch: Partial<ResearchClaim>) => save({ type: "put-claim", claim: { id: claim.id, sceneId: claim.sceneId, quote: claim.quote, statement: value.statement, kind: value.kind, links: value.links, ...patch } });
  const stale = claim.status === "stale";
  return (
    <div className="flex flex-col gap-1.5 border-t border-kit-line pt-3">
      <blockquote className="break-words">“{claim.quote}”</blockquote>
      {unsourced(claim, narration) && <p data-unsourced className="text-kit-small text-kit-accent">{t("video-stops.sources.unsourced")}</p>}
      {claim.links.map((link) => {
        const source = sourceOf(link.sourceId);
        return source && <SourceLine key={link.sourceId} source={source} mark={link.relation === "supports" ? "✓" : `${t(`research.relation.${link.relation}`)}:`} />;
      })}
      {stale && (
        <>
          <p className="text-kit-small text-kit-accent">{t(claim.anchorCurrent ? "video-stops.sources.reviewChanged" : "video-stops.sources.changed")}</p>
          {!claim.anchorCurrent && (
            <div>
              <Dugme size={36} disabled={disabled} onClick={() => void put({ sceneId, quote, statement: claim.statement === claim.quote ? quote : claim.statement })}>{t("video-stops.sources.bind")}</Dugme>
            </div>
          )}
        </>
      )}
      <details>
        <summary className={SUMMARY}>{t("video-stops.sources.more")} · {t(`research.status.${claim.status}`)}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <Uzun label={t("research.statement")} value={value.statement} onChange={(statement) => setDraft({ ...value, statement })} max={1500} />
          <SecimKutusu label={t("research.kind")} value={value.kind} onChange={(kind) => setDraft({ ...value, kind: kind as ResearchClaim["kind"] })}>
            {KINDS.map((kind) => <option key={kind} value={kind}>{t(`research.kind.${kind}`)}</option>)}
          </SecimKutusu>
          {value.links.map((link) => (
            <div key={link.sourceId} className="flex flex-col items-start gap-1">
              <div className="w-full">
                <SecimKutusu label={`${t("research.relation")}: ${sourceOf(link.sourceId)?.title ?? link.sourceId}`} value={link.relation} onChange={(relation) => setDraft({ ...value, links: value.links.map((l) => (l.sourceId === link.sourceId ? { ...l, relation: relation as typeof l.relation } : l)) })}>
                  {RELATIONS.map((relation) => <option key={relation} value={relation}>{t(`research.relation.${relation}`)}</option>)}
                </SecimKutusu>
              </div>
              <Dugme look="ghost" size={36} disabled={disabled} onClick={() => void put({ links: value.links.filter((l) => l.sourceId !== link.sourceId) }).then((ok) => { if (ok) setDraft(undefined); })}>{t("video-stops.sources.unlink")}</Dugme>
            </div>
          ))}
          <div><Dugme size={40} disabled={disabled || !value.statement.trim()} onClick={() => void put({}).then((ok) => { if (ok) setDraft(undefined); })}>{t("research.saveClaim")}</Dugme></div>
          <div className="flex flex-wrap gap-1.5">
            {DECISIONS.map((status) => (
              <Dugme key={status} size={36} disabled={disabled || !claim.anchorCurrent || (status === "excluded" && claim.kind !== "interpretation" && claim.kind !== "reconstruction")} onClick={() => void save({ type: "review-claim", claimId: claim.id, fingerprint: claim.fingerprint, status })}>
                {t(`research.status.${status}`)}
              </Dugme>
            ))}
          </div>
          <p className="text-kit-small break-words text-kit-soft">{t("research.dependents", { shots: claim.dependentShots.join(", ") || "—" })}</p>
          {claim.links.map((link) => {
            const source = sourceOf(link.sourceId);
            return source && <SourceEdit key={link.sourceId} source={source} disabled={disabled} save={save} />;
          })}
        </div>
      </details>
    </div>
  );
}

const NEW = { url: "", excerpt: "", date: "", title: "", publisher: "", locator: "", kind: "fact", relation: "supports" };

/** Adres yapıştır, Ekle. Başlık ve yayıncı adresten gelir; alıntı ve tarih "Ayrıntı ekle" altındadır. */
function AddLink({ sceneId, quote, disabled, save }: { sceneId: string; quote: string; disabled: boolean; save: Save }) {
  const { t } = useI18n();
  const [form, setForm] = useState(NEW);
  const [saving, setSaving] = useState(false);
  const set = (key: keyof typeof NEW) => (value: string) => setForm((previous) => ({ ...previous, [key]: value }));
  const send = async (mutation: ResearchMutation) => {
    setSaving(true);
    const ok = await save(mutation);
    setSaving(false);
    if (ok) setForm(NEW);
  };
  // Kaynağı olmayan iddia: yorum ve canlandırma cümleleri adres olmadan da kayda geçer.
  const bare = () => send({ type: "put-claim", claim: { sceneId, quote, statement: quote, kind: form.kind as ResearchClaim["kind"], links: [] } });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { url, kind, relation, ...details } = form;
    await send({ type: "add-link", sceneId, quote, url: url.trim(), ...details, kind: kind as ResearchClaim["kind"], relation: relation as (typeof RELATIONS)[number] });
  };
  return (
    <form data-add className="flex flex-col gap-2 border-t border-kit-line pt-3" onSubmit={(event) => void submit(event)}>
      <p className="text-kit-small break-words text-kit-soft">{t("video-stops.sources.quote")} “{quote}”</p>
      <MetinKutusu label={t("video-stops.sources.url")} value={form.url} onChange={set("url")} />
      <div><Dugme look="primary" size={40} type="submit" busy={saving} disabled={disabled || !form.url.trim()}>{t("video-stops.sources.submit")}</Dugme></div>
      <details>
        <summary className={SUMMARY}>{t("video-stops.sources.details")}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <Uzun label={t("research.excerpt")} value={form.excerpt} onChange={set("excerpt")} max={3000} />
          <MetinKutusu label={t("research.date")} value={form.date} onChange={set("date")} />
          <MetinKutusu label={t("research.sourceTitle")} value={form.title} onChange={set("title")} />
          <MetinKutusu label={t("research.publisher")} value={form.publisher} onChange={set("publisher")} />
          <MetinKutusu label={t("research.locator")} value={form.locator} onChange={set("locator")} />
          <SecimKutusu label={t("research.kind")} value={form.kind} onChange={set("kind")}>
            {KINDS.map((kind) => <option key={kind} value={kind}>{t(`research.kind.${kind}`)}</option>)}
          </SecimKutusu>
          <SecimKutusu label={t("research.relation")} value={form.relation} onChange={set("relation")}>
            {RELATIONS.map((relation) => <option key={relation} value={relation}>{t(`research.relation.${relation}`)}</option>)}
          </SecimKutusu>
          <div><Dugme look="ghost" size={36} disabled={disabled || saving} onClick={() => void bare()}>{t("video-stops.sources.bare")}</Dugme></div>
        </div>
      </details>
    </form>
  );
}

/**
 * Yan kolondaki "Dayanak · sahne N" kartı (plan §6.2). Sahnenin cümleleri ve adresleri; altında hiçbir sahneye bağlı olmayan
 * eski kayıtlar. Adreslerin içeriği okunmaz.
 */
export function DayanakKarti({ scene, index, sceneIds, selection, view, error, busy, asked, onAsked, save, onClose }: { scene: Scene; index: number; sceneIds: string[]; selection: string; view: Research; error: string; busy: boolean; asked?: "add" | "show"; onAsked: () => void; save: Save; onClose: () => void }) {
  const { t } = useI18n();
  const card = useRef<HTMLDivElement>(null);
  // Dar ekranda kart listenin altındadır: satırdan istenince görünür yere gelir. İstek bir kez işlenir, yoksa başka
  // sahneye geçince odak yine adres kutusuna atlar.
  useEffect(() => {
    if (!asked) return;
    const box = asked === "add" ? card.current!.querySelector("[data-add]")! : card.current!;
    if (asked === "add") box.querySelector("input")!.focus();
    box.scrollIntoView?.({ block: "nearest" });
    onAsked();
  }, [asked]);
  const claims = claimsOf(view, scene.id);
  const quote = (selection || scene.narration).trim().slice(0, 1500);
  const linked = new Set(view.claims.flatMap((claim) => claim.links.map((link) => link.sourceId)));
  const loose = view.sources.filter((source) => !linked.has(source.id));
  const orphans = view.claims.filter((claim) => !sceneIds.includes(claim.sceneId));
  return (
    <div ref={card}>
      <Kart part="dayanak-karti" tone={claims.some((claim) => claim.status === "stale") ? "attention" : "plain"}>
        <div className="flex items-start justify-between gap-2">
          <h2 className="text-[16px]/[23px] font-semibold">{t("video-stops.sources.title", { n: index + 1 })}</h2>
          <Dugme look="ghost" size={36} onClick={onClose}>{t("common.close")}</Dugme>
        </div>
        {claims.length === 0 && <p className="text-kit-small text-kit-soft">{t("video-stops.sources.none")}</p>}
        {claims.map((claim) => <ClaimBlock key={claim.id} claim={claim} view={view} sceneId={scene.id} narration={scene.narration} quote={quote} disabled={busy} save={save} />)}
        {quote && <AddLink key={scene.id} sceneId={scene.id} quote={quote} disabled={busy} save={save} />}
        {error && <p role="alert" className="text-kit-small break-words text-kit-red">{error}</p>}
        {(loose.length > 0 || orphans.length > 0) && (
          <details>
            <summary className={SUMMARY}>{t("video-stops.sources.others")}</summary>
            <div className="mt-2 flex flex-col gap-3">
              {orphans.map((claim) => <ClaimBlock key={claim.id} claim={claim} view={view} sceneId={scene.id} quote={quote} disabled={busy} save={save} />)}
              {loose.map((source) => (
                <div key={source.id} className="flex flex-col gap-1.5">
                  <SourceLine source={source} mark="·" />
                  <SourceEdit source={source} disabled={busy} save={save} />
                </div>
              ))}
            </div>
          </details>
        )}
      </Kart>
    </div>
  );
}
