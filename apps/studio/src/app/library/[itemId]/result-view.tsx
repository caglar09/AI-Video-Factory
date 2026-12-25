"use client";

import { Download, RefreshCw, UserRound, Video, Box, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../locale-provider";
import type { Translate } from "../../../lib/i18n";
import { money } from "../../../lib/money";
import { withReturn } from "../../../lib/return-to";
import { characterHref, jobHref, newCharacterHref, projectHref, resultHref, studioHref, toolHref, videoHref, videoStopHref } from "../../../lib/routes";
import { buttonClass, Dugme } from "../../../ui/kit/button";
import { Menu, type MenuItem } from "../../../ui/kit/menu";
import type { Model3dGrab } from "../../projects/[id]/works/[workId]/model3d-viewer";
import { GameReviewGrid } from "./game-review";
import { clock } from "../../videos/[id]/done-player";
import { LibraryModel3dPreview } from "./model3d-preview";
import type { ResultData, ResultThumb } from "./result-types";
import { UsagePanel } from "./usage-panel";

const asset = (key: string) => `/api/assets/${key}`;

/** Dosya türünün kısa adı: "image/png" → PNG, "model/gltf-binary" → GLB. */
export function fileType(mimeType: string): string {
  if (mimeType === "model/gltf-binary") return "GLB";
  if (mimeType === "image/jpeg") return "JPG";
  return (mimeType.split("/")[1] ?? mimeType).replace(/^x-/, "").replace(/\+xml$/, "").toUpperCase();
}

/** İndirilen dosyanın önerilen adı: başlıktan, uzantı anahtardan. */
export function fileName(title: string | undefined, key: string): string {
  const base = (title ?? "").normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "cikti";
  return `${base.slice(0, 60)}.${key.split(".").pop()}`;
}

function when(iso: string, now: number, locale: string, t: Translate, kind: string): string {
  const at = new Date(iso);
  const numbers = locale === "tr" ? "tr-TR" : "en-US";
  return new Date(now).toDateString() === at.toDateString()
    ? t("studio.card.doneToday", { kind, time: at.toLocaleTimeString(numbers, { hour: "2-digit", minute: "2-digit" }) })
    : t("studio.card.doneOn", { kind, date: at.toLocaleDateString(numbers, { day: "numeric", month: "long" }) });
}

/** Sağ kolonun eylem satırı (60 px): simge, başlık ve tek satırlık açıklama. Bağlantı ya da düğme. */
function ActionRow({ icon: Icon, title, sub, href, download, onClick, busy }: { icon: LucideIcon; title: string; sub: string; href?: string; download?: string; onClick?: () => void; busy?: boolean }) {
  const className = "kit-focus flex min-h-[60px] w-full cursor-pointer items-center gap-3.5 rounded-[14px] border border-kit-line bg-kit-card px-3.5 py-2 text-left text-kit text-kit-text hover:border-kit-dashed disabled:cursor-not-allowed disabled:opacity-40";
  const body = <><Icon size={18} aria-hidden className="shrink-0 text-kit-soft" /><span><span className="block font-medium">{title}</span><span className="block text-kit-small text-kit-soft">{sub}</span></span></>;
  if (download !== undefined) return <a href={href} download={download} className={className}>{body}</a>;
  if (href) return <Link href={href} className={className}>{body}</Link>;
  return <button type="button" onClick={onClick} disabled={busy} aria-busy={busy || undefined} className={className}>{body}</button>;
}

/** "Videoda neyi kullanalım?" kutusunun bir seçeneği: resim ve iki satır. */
function AskCard({ title, sub, image, zoom, href, onClick, busy, part }: { title: string; sub: string; image?: string; zoom?: boolean; href?: string; onClick?: () => void; busy?: boolean; part?: string }) {
  const className = "kit-focus flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-[14px] border border-kit-line bg-kit-field text-left text-kit text-kit-text hover:border-kit-dashed disabled:cursor-wait disabled:opacity-60";
  const body = <>
    {image ? <span className="block h-[124px] overflow-hidden"><img src={image} alt="" className={`block h-[124px] w-full object-cover ${zoom ? "origin-[48%_30%] scale-[1.9] object-[46%_26%]" : "object-[50%_40%]"}`} /></span> : <span className="flex h-[124px] items-center justify-center text-kit-soft"><Video size={28} aria-hidden /></span>}
    <span className="block p-3"><span className="block font-semibold">{title}</span><span className="block text-kit-small text-kit-soft">{sub}</span></span>
  </>;
  if (href) return <Link href={href} data-part={part} className={className}>{body}</Link>;
  return <button type="button" onClick={onClick} disabled={busy} aria-busy={busy || undefined} data-part={part} className={className}>{body}</button>;
}

/** Soru kutusu: sarı çerçeve, başlık ve bir ya da iki seçenek. `?ask=video` ile gelince odak buraya taşınır. */
function AskBox({ title, focus, children, single }: { title: string; focus: boolean; children: ReactNode; single?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focus) return;
    ref.current!.scrollIntoView({ block: "nearest" });
    ref.current!.focus({ preventScroll: true });
  }, [focus]);
  return (
    <section ref={ref} tabIndex={-1} aria-labelledby="result-ask" data-part="videoda-kullan" className="kit-focus flex flex-col gap-3.5 rounded-2xl border border-kit-accent bg-kit-card p-4">
      <h2 id="result-ask" className="flex items-center gap-3 text-[16px] leading-[23px] font-semibold"><Video size={18} aria-hidden className="text-kit-accent" />{title}</h2>
      <div className={`grid gap-2.5 ${single ? "grid-cols-1" : "grid-cols-2"}`}>{children}</div>
    </section>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-4 border-b border-kit-line py-[9px]"><dt className="text-kit-soft">{label}</dt><dd className="min-w-0 text-right break-words [overflow-wrap:anywhere]">{children}</dd></div>;
}

/** Tarif ve iyileştirilmiş tarifi, "Kopyala" ile. */
function PromptBox({ prompt }: { prompt: NonNullable<ResultData["prompt"]> }) {
  const { t } = useI18n();
  const [note, setNote] = useState("");
  const all = [prompt.text, prompt.improved].filter(Boolean).join("\n\n");
  const copy = async () => {
    try { await navigator.clipboard.writeText(all); setNote(t("result.prompt.copied")); }
    catch { setNote(t("result.prompt.copyFailed")); }
  };
  return (
    <div id="result-prompt" className="flex flex-col gap-3 rounded-[14px] border border-kit-line bg-kit-card p-4 text-kit">
      <div><h3 className="font-medium">{t("result.prompt.title")}</h3><p className="whitespace-pre-wrap break-words text-kit-soft [overflow-wrap:anywhere]">{prompt.text}</p></div>
      {prompt.improved && <div><h3 className="font-medium">{t("result.prompt.improved")}</h3><p className="whitespace-pre-wrap break-words text-kit-soft [overflow-wrap:anywhere]">{prompt.improved}</p></div>}
      <div className="flex items-center gap-3"><Dugme size={36} onClick={() => void copy()}>{t("result.prompt.copy")}</Dugme><span role="status" className="text-kit-small text-kit-soft">{note}</span></div>
    </div>
  );
}

/** Başarıda boş döner; reddedilirse sunucunun cümlesi (yoksa boş metin). */
async function post(work: { projectId: string; id: string }, body: { action: "approve"; fileKey: string } | { action: "rebuild" }): Promise<string | undefined> {
  const response = await fetch(`/api/projects/${encodeURIComponent(work.projectId)}/works/${encodeURIComponent(work.id)}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  if (response.ok) return undefined;
  return ((await response.json().catch(() => ({}))) as { error?: string }).error ?? "";
}

/**
 * Sonuç ekranı (03) ve öteki türleri (§6.17). Solda büyük görüntü ve aynı işin öteki sonuçları; sağda soru, eylemler ve
 * bilgi satırları. Video paneli henüz Stüdyo'da değil (F12): "Kişiyi" bugünkü video formuna, "Resmi" ve 3D açısı
 * kendi çekimlerinden Short formuna gider.
 */
export function ResultView({ data, now, ask }: { data: ResultData; now: number; ask: boolean }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const grab = useMemo<Model3dGrab>(() => ({ current: undefined }), []);
  const [busy, setBusy] = useState<"" | "approve" | "rebuild" | "angle">("");
  const [note, setNote] = useState("");
  const [showPrompt, setShowPrompt] = useState(false);

  const title = data.title ?? t("result.untitled");
  const kindLabel = t(`work.kind.${data.sourceKind}.title`);
  const image = asset(data.key);
  const home = data.home;
  const character = data.characters[0];
  const names = new Intl.ListFormat(locale, { type: "conjunction" }).format(data.characters.map((entry) => entry.name));
  const photoCharacter = withReturn(newCharacterHref({ photo: data.id }), { target: { kind: "tool", tool: "video" }, project: home });
  const scene = toolHref("video", { project: home, ref: data.id });
  const download = data.width && data.height ? t("result.action.downloadSize", { type: fileType(data.mimeType), width: data.width, height: data.height }) : t("result.action.downloadSub", { type: fileType(data.mimeType) });
  const reason = data.upload ? (data.video ? "" : t("result.noWork.upload")) : !data.work ? t("result.noWork.gone") : "";

  const run = async (action: "approve" | "rebuild") => {
    setBusy(action);
    setNote("");
    // Onay ekranda görülen GLB'yi adıyla söyler: model değiştiyse sunucu reddeder.
    const failure = await post(data.work!, action === "approve" ? { action, fileKey: data.key } : { action }).catch(() => "");
    setBusy("");
    // Reddedilse de sayfa yenilenir: eskimiş onay düğmesi kalmaz.
    if (failure !== undefined) { setNote(failure || t("result.action.failed")); router.refresh(); return; }
    setNote(t(action === "approve" ? "result.model.approved" : "result.action.rebuilding"));
    router.refresh();
  };

  // 3D açısı: gösterideki görüntü PNG olarak galeriye yüklenir, kaynağı bu model olur; sonra video panelinde sahne olur.
  const useAngle = async () => {
    const shot = grab.current?.();
    if (!shot) { setNote(t("result.ask.angleFailed")); return; }
    setBusy("angle");
    setNote("");
    try {
      const blob = await (await fetch(shot)).blob();
      const query = new URLSearchParams({ project: home, from: data.id });
      const response = await fetch(`/api/gallery/upload?${query}`, { method: "POST", headers: { "content-type": "image/png", "x-file-name": encodeURIComponent(fileName(`${title} aci`, "x.png")) }, body: blob });
      if (!response.ok) throw new Error(String(response.status));
      const { item } = (await response.json()) as { item: { id: string } };
      router.push(toolHref("video", { project: home, ref: item.id }));
    } catch {
      setNote(t("result.ask.angleFailed"));
      setBusy("");
    }
  };

  const reuse: MenuItem[] = data.media === "image" ? [
    { label: t("result.reuse.photo"), href: toolHref("photo", { project: home, ref: data.id }) },
    { label: t("result.reuse.model3d"), href: toolHref("model3d", { project: home, ref: data.id }) },
    ...(data.kind === "character" && data.characters.length ? [{ label: t("result.reuse.game"), href: toolHref("game-asset", new URLSearchParams([["project", home], ...data.characters.map((entry) => ["characterId", entry.id])])) }] : []),
  ] : [];

  const thumbs = (
    <nav aria-label={t(data.recent ? "result.recent" : "result.thumbs")} className="flex flex-wrap items-center gap-2.5">
      {data.thumbs.map((thumb: ResultThumb) => (
        <Link key={thumb.id} href={resultHref(thumb.id)} aria-label={thumb.title} aria-current={thumb.id === data.id ? "page" : undefined} className="kit-focus rounded-xl">
          <img src={asset(thumb.key)} alt="" className={`block size-[72px] rounded-xl object-cover object-[50%_20%] ${thumb.id === data.id ? "border-2 border-kit-accent" : "border border-kit-line"}`} />
        </Link>
      ))}
    </nav>
  );

  const middle = data.kind === "model3d" ? (
    <div className="flex w-full flex-col gap-4">
      {data.model3d?.waiting && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-kit-accent bg-kit-field p-4">
          <div><p className="font-semibold">{t("result.model.ready")}</p><p className="text-kit-small text-kit-soft">{t("result.model.readySub")}</p></div>
          <Dugme look="primary" busy={busy === "approve"} disabled={data.model3d.running} onClick={() => void run("approve")}>{t("result.model.approve")}</Dugme>
        </div>
      )}
      <LibraryModel3dPreview url={image} title={title} grab={grab} />
    </div>
  ) : data.kind === "game-asset" && data.work && data.game!.review ? (
    <GameReviewGrid work={data.work} review={data.game!.review} running={data.game!.running} />
  ) : data.kind === "game-asset" ? (
    <section aria-labelledby="result-items" className="w-full">
      {data.game!.failure && <p role="alert" className="mb-3 rounded-xl border border-kit-red/40 bg-kit-red/5 p-3 text-kit-small text-kit-red">{t("result.game.failed", { reason: data.game!.failure })}</p>}
      <h2 id="result-items" className="mb-3 font-semibold">{t("result.game.items")}</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {data.game!.tiles.map((tile) => (
          <li key={tile.id} className={`flex flex-col gap-2 rounded-2xl border bg-kit-field p-3 ${tile.id === data.id ? "border-kit-accent" : "border-kit-line"}`}>
            <span className="flex aspect-square items-center justify-center rounded-xl bg-[repeating-conic-gradient(#2c2c31_0%_25%,#1f1f23_0%_50%)] bg-[length:16px_16px] p-2"><img src={asset(tile.key)} alt={tile.title} className="max-h-full max-w-full object-contain" /></span>
            <span className="truncate font-medium" title={tile.title}>{tile.title}</span>
            {tile.review && <span className="text-kit-small text-kit-red">{t("result.game.review")}</span>}
            <a href={asset(tile.key)} download={fileName(tile.title, tile.key)} aria-label={t("result.game.tile", { name: tile.title })} className="kit-focus inline-flex min-h-9 items-center gap-2 text-kit-small text-kit-soft hover:text-kit-text"><Download size={14} aria-hidden />{t("result.game.download")}</a>
          </li>
        ))}
      </ul>
    </section>
  ) : data.media === "video" ? (
    <video className="max-h-[740px] w-full rounded-[10px]" src={image} controls preload="metadata" aria-label={data.title ?? t("result.videoAlt")} />
  ) : data.media === "audio" ? (
    <audio className="w-full" src={image} controls aria-label={data.title ?? t("result.audioAlt")} />
  ) : (
    <img src={image} alt={data.title ?? t("result.imageAlt")} className="block h-auto max-h-[740px] w-auto max-w-full rounded-[10px] object-contain min-[1100px]:h-[740px]" />
  );

  const gameMenu: MenuItem[] = data.kind === "game-asset" ? [
    ...(data.game!.sheet && data.work ? [
      { label: t("result.game.sheet"), href: `/api/projects/${encodeURIComponent(data.work.projectId)}/works/${encodeURIComponent(data.work.id)}/atlas/sheet`, download: "sheet.png" },
      { label: t("result.game.engine"), href: `/api/projects/${encodeURIComponent(data.work.projectId)}/works/${encodeURIComponent(data.work.id)}/atlas/manifest`, download: "manifest.json" },
    ] : []),
    ...(data.game!.preview && data.work ? [{ label: t("gameAsset.downloadPreview"), href: `/api/projects/${encodeURIComponent(data.work.projectId)}/works/${encodeURIComponent(data.work.id)}/atlas/preview`, download: "preview.png" }] : []),
    ...(data.game!.zip?.length ? [{ label: t("result.game.zip"), href: `/api/gallery/zip?ids=${encodeURIComponent(data.game!.zip.join(","))}`, download: "" }] : []),
    { label: t("result.game.this"), href: image, download: fileName(data.title, data.key) },
  ] : [];

  const question = data.kind === "photo" ? (
    <AskBox title={t("result.ask.video")} focus={ask}>
      {character
        ? <AskCard title={t("result.ask.person")} sub={t("result.ask.personSub", { name: names })} image={image} zoom href={toolHref("video", { project: home, characterId: character.id })} />
        : <AskCard title={t("result.ask.personFirst")} sub={t("result.ask.personFirstSub")} image={image} zoom href={photoCharacter} />}
      <AskCard title={t("result.ask.image")} sub={t("result.ask.imageSub")} image={image} href={scene} />
    </AskBox>
  ) : data.kind === "character" && character ? (
    <AskBox title={t("result.ask.video")} focus={ask} single>
      <AskCard title={t("result.ask.character")} sub={t("result.ask.characterSub", { name: names })} image={image} zoom href={toolHref("video", { project: home, characterId: character.id })} />
    </AskBox>
  ) : data.kind === "model3d" ? (
    <AskBox title={t("result.ask.video")} focus={ask} single>
      <AskCard title={t("result.ask.angle")} sub={busy === "angle" ? t("result.ask.angleBusy") : t("result.ask.angleSub")} onClick={() => void useAngle()} busy={busy === "angle"} />
    </AskBox>
  ) : null;

  // "Buna benzer üret": panel önceki işin girdisiyle dolar.
  const again = data.work && (data.kind === "photo" ? toolHref("photo", { project: data.work.projectId, again: data.work.id }) : data.kind === "game-asset" ? toolHref("game-asset", { project: data.work.projectId, fromWork: data.work.id }) : undefined);

  return (
    <div className="flex flex-wrap">
      <div data-part="sonuc-resmi" className="flex min-w-0 flex-[999_1_560px] flex-col gap-4 px-6 pt-5 pb-6">
        <div className="flex flex-wrap items-center gap-3">
          <Dugme look="ghost" href={studioHref()}>{t("result.back")}</Dugme>
          {data.position && <span className="ml-auto text-kit-soft">{t("result.position", { n: data.position.n, total: data.position.total })}</span>}
        </div>
        <div className="flex flex-1 justify-center rounded-[18px] bg-kit-card p-5">{middle}</div>
        {data.thumbs.length > 0 && thumbs}
      </div>
      <aside data-part="yan-panel" className="flex w-full flex-col gap-5 border-t border-kit-line p-6 min-[1100px]:w-auto min-[1100px]:max-w-[460px] min-[1100px]:flex-[1_1_400px] min-[1100px]:border-t-0 min-[1100px]:border-l">
        <div className="flex flex-col gap-0.5">
          <h1 data-part="baslik" className="text-[22px] leading-8 font-semibold tracking-[-0.02em] break-words [overflow-wrap:anywhere]">{title}</h1>
          <p className="text-kit-small text-kit-soft">{when(data.createdAt, now, locale, t, kindLabel)}</p>
        </div>
        {question}
        <div className="flex flex-col gap-2">
          {again && <ActionRow icon={RefreshCw} title={t("result.action.again")} sub={t("result.action.againSub")} href={again} />}
          {data.kind === "photo" && <ActionRow icon={UserRound} title={t("result.action.character")} sub={t("result.action.characterSub")} href={newCharacterHref({ photo: data.id })} />}
          {data.kind === "character" && character && <ActionRow icon={UserRound} title={t("result.action.openCharacter")} sub={t("result.action.openCharacterSub")} href={characterHref(character.id)} />}
          {data.kind === "model3d" && data.work && <ActionRow icon={Box} title={t("result.action.rebuild")} sub={t("result.action.rebuildSub")} onClick={() => void run("rebuild")} busy={busy === "rebuild" || Boolean(data.model3d?.running)} />}
          {data.kind === "game-asset"
            ? <div className="flex"><Menu label={t("result.game.download")} trigger={{ text: t("result.game.download") }} items={gameMenu} /></div>
            : <ActionRow icon={Download} title={data.kind === "model3d" ? t("result.action.glb") : t("result.action.download")} sub={data.kind === "model3d" ? t("result.action.glbSub") : download} href={image} download={fileName(data.title, data.key)} />}
        </div>
        {note && <p role="status" className="text-kit-small text-kit-soft">{note}</p>}
        <dl className="text-kit">
          <InfoRow label={t("result.info.project")}>
            {data.projects.length
              ? data.projects.map((project, index) => <span key={project.id}>{index > 0 && ", "}<Link href={projectHref(project.id)} className="hover:underline">{project.name}</Link></span>)
              : t("result.info.projectless")}
          </InfoRow>
          {data.style && <InfoRow label={t("result.info.style")}>{data.styleName?.[locale] ?? data.style}</InfoRow>}
          {data.model && <InfoRow label={t("result.info.model")}><span title={data.model.id}>{data.model.label}</span></InfoRow>}
          {data.cost && <InfoRow label={t("result.info.cost")}>{data.cost.kind === "unknown" ? t("result.info.costUnknown", { service: data.cost.service }) : data.cost.micros > 0 ? money(data.cost.micros / 1_000_000, locale) : t(data.cost.paidBy ? `common.cost.${data.cost.paidBy}` : "common.cost.none")}</InfoRow>}
          {data.video && <InfoRow label={t("done.source.video")}><Link href={videoStopHref(data.video.episodeId, "done", { at: String(data.video.atSec), output: data.video.output })} className="hover:underline">{data.video.output === "short" ? `${t("done.short")} · ` : ""}{t("done.source.at", { time: clock(data.video.atSec) })}</Link></InfoRow>}
          {data.parentId && <InfoRow label={t("result.info.parent")}><Link href={resultHref(data.parentId)} className="hover:underline">{t("result.info.parentLink")}</Link></InfoRow>}
          <UsagePanel itemId={data.id} row />
        </dl>
        {reason && <p className="text-kit-small text-kit-soft">{reason}</p>}
        <div className="flex flex-wrap items-center gap-1">
          {data.prompt && <button type="button" aria-expanded={showPrompt} aria-controls="result-prompt" onClick={() => setShowPrompt((open) => !open)} className={buttonClass("ghost", 44)}>{t(showPrompt ? "result.prompt.hide" : "result.prompt.show")}</button>}
          {data.work && <Dugme look="ghost" href={jobHref({ job: data.work.id })}>{t("result.log")}</Dugme>}
          {reuse.length > 0 && <Menu label={t("result.reuse")} items={reuse} />}
        </div>
        {showPrompt && data.prompt && <PromptBox prompt={data.prompt} />}
      </aside>
    </div>
  );
}
