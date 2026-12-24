"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { STYLE_AUTO, STYLE_CUSTOM, STYLE_PACKS, stylePackOf } from "@ys/core/styles";
import { libraryParams } from "../../lib/library-query";
import { LIBRARY_KINDS, LIBRARY_SORTS, NO_PROJECT, type LibraryData, type LibraryEntry, type LibraryKind, type LibraryOptions, type LibraryQuery } from "../../lib/library-types";
import { libraryHref, studioHref, toolHref } from "../../lib/routes";
import { Dugme } from "../../ui/kit/button";
import { Pencere } from "../../ui/kit/dialog";
import { BosDurum } from "../../ui/kit/empty";
import { AramaSimgesi, TikSimgesi } from "../../ui/kit/icons";
import { Menu } from "../../ui/kit/menu";
import { CiktiKarti } from "../../ui/kit/output-card";
import { SecimKutusu } from "../../ui/kit/select-box";
import { StilSatiri } from "../../ui/kit/style-picker";
import { Bildirim } from "../../ui/kit/toast";
import type { KitAction } from "../../ui/kit/button";
import { useI18n } from "../locale-provider";

/** Tek indirmede en çok seçim (adres uzunluğu sınırı; sunucu `ZIP_MAX_PICKS` ile aynı sınırı uygular). */
export const DOWNLOAD_PICKS = 200;
/** Arama kutusu yazmayı bu kadar bekleyip adresi değiştirir. */
const SEARCH_WAIT_MS = 300;

type LinkTarget = NonNullable<LibraryEntry["link"]>;
type Toast = { text: string; id: number; action?: KitAction };
type Choice = "on" | "off";

const reasonOf = async (response: Response): Promise<string> => {
  const text = await response.text();
  try {
    return (JSON.parse(text) as { error?: string }).error || String(response.status);
  } catch {
    return text || String(response.status);
  }
};

const send = (url: string, method: string, body: unknown) => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** Seçili öğelerin her projeye bağlılığı: hepsi, bir kısmı ya da hiçbiri. */
function coverage(entries: readonly LibraryEntry[], project: string): number {
  return entries.filter((entry) => entry.projects.includes(project)).length;
}

/** "Videoda kullan" adresi: karakterler panelde seçili, resimler videonun sahnesi olarak gelir. */
export function videoHrefFor(picked: readonly LibraryEntry[], project: string | undefined): string | undefined {
  const usable = picked.filter((entry) => entry.usable);
  if (!usable.length) return undefined;
  const people = usable.filter((entry) => entry.type === "character");
  const pictures = usable.filter((entry) => entry.type === "item");
  return toolHref("video", {
    project,
    ...(pictures.length ? { refs: pictures.map((entry) => entry.id).join(",") } : {}),
    ...(people.length ? { characters: people.map((entry) => entry.id).join(",") } : {}),
  });
}

/**
 * Kütüphane (15). Süzgeçler adreste durur (paylaşılabilir, geri tuşu çalışır); ilk sayfa sunucudan gelir, kaydırınca
 * sonraki sayfalar imleçle eklenir. Seçim sayfa içinde kalıcıdır: süzgeç değişse de seçilenler seçili kalır.
 */
export function LibraryView({ data, query }: { data: LibraryData; query: LibraryQuery }) {
  const { t } = useI18n();
  const router = useRouter();
  const [entries, setEntries] = useState(data.entries);
  const [next, setNext] = useState(data.next);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<LibraryOptions>(data.options);
  const [selected, setSelected] = useState(() => new Map<string, LibraryEntry>());
  const anchor = useRef<string | undefined>(undefined);
  const [search, setSearch] = useState(query.q ?? "");
  const [dialog, setDialog] = useState<"link" | "filter" | "video" | { remove: LibraryEntry }>();
  const [toast, setToast] = useState<Toast>();
  const [busy, setBusy] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  // Sunucudan yeni ilk sayfa gelince (süzgeç değişti) liste baştan kurulur; seçim kalır.
  useEffect(() => {
    setEntries(data.entries);
    setNext(data.next);
    setOptions(data.options);
  }, [data]);

  const say = (text: string, action?: KitAction) => setToast((old) => ({ text, id: (old?.id ?? 0) + 1, ...(action ? { action } : {}) }));
  const go = (changes: Partial<LibraryQuery>) => router.push(libraryHref(libraryParams({ ...query, ...changes })), { scroll: false });

  // Arama yazmayı bekler, sonra adresi değiştirir (geçmişe her harf yazılmaz).
  useEffect(() => {
    const value = search.trim();
    if (value === (query.q ?? "")) return;
    const timer = setTimeout(() => router.replace(libraryHref(libraryParams({ ...query, q: value || undefined })), { scroll: false }), SEARCH_WAIT_MS);
    return () => clearTimeout(timer);
  }, [search, query, router]);

  // Aynı anda tek istek: gözlemci art arda tetiklese de imleç bir kez kullanılır.
  const fetching = useRef(false);
  async function more() {
    if (fetching.current) return;
    fetching.current = true;
    setLoading(true);
    try {
      const params = libraryParams(query);
      params.set("view", "library");
      params.set("cursor", next!);
      const response = await fetch(`/api/gallery?${params}`);
      if (!response.ok) throw new Error(await reasonOf(response));
      const page = (await response.json()) as LibraryData;
      setEntries((old) => [...old, ...page.entries.filter((entry) => !old.some((seen) => seen.uid === entry.uid))]);
      setNext(page.next);
    } catch (error) {
      say(t("library-view.loadFailed", { reason: (error as Error).message }));
    } finally {
      fetching.current = false;
      setLoading(false);
    }
  }

  // Liste sonuna gelince sonraki sayfa yüklenir; "Daha fazla göster" düğmesi aynı işi klavyeyle yapar.
  const latestMore = useRef(more);
  useEffect(() => { latestMore.current = more; });
  useEffect(() => {
    const target = sentinel.current;
    if (!target || !next) return;
    const observer = new IntersectionObserver((seen) => { if (seen.some((entry) => entry.isIntersecting)) void latestMore.current(); }, { rootMargin: "400px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [next]);

  function pick(uid: string, extend: boolean) {
    const last = anchor.current;
    setSelected((old) => {
      const map = new Map(old);
      const entry = entries.find((item) => item.uid === uid)!;
      const from = extend && last ? entries.findIndex((item) => item.uid === last) : -1;
      if (from >= 0) {
        // Shift: son tıklanandan bu karta kadar hepsi, son tıklananın durumuna göre seçilir.
        const to = entries.indexOf(entry);
        const on = old.has(last!);
        for (const item of entries.slice(Math.min(from, to), Math.max(from, to) + 1)) {
          if (on) map.set(item.uid, item);
          else map.delete(item.uid);
        }
      } else if (map.has(uid)) {
        map.delete(uid);
      } else {
        map.set(uid, entry);
      }
      return map;
    });
    anchor.current = uid;
  }

  const picked = useMemo(() => [...selected.values()], [selected]);
  const projectName = (id: string) => options.projects.find((project) => project.id === id)?.name;
  const subOf = (entry: LibraryEntry) => {
    const kind = t(`library-view.kind.${entry.kind}` as never);
    const names = entry.projects.flatMap((id) => projectName(id) ?? []);
    return names.length === 0 ? t("library-view.sub.none", { kind }) : names.length === 1 ? t("library-view.sub.one", { kind, project: names[0]! }) : t("library-view.sub.many", { kind, n: names.length });
  };

  // Bağlardan sonra kartların proje satırı yerinde güncellenir (liste yeniden yüklenmez, kaydırma yeri kalır).
  function patchProjects(results: { type: string; id: string; projects: string[] }[]) {
    const patch = (entry: LibraryEntry) => {
      const found = entry.link && results.find((result) => result.type === entry.link!.type && result.id === entry.link!.id);
      return found ? { ...entry, projects: found.projects } : entry;
    };
    setEntries((old) => old.map(patch));
    setSelected((old) => new Map([...old].map(([uid, entry]) => [uid, patch(entry)])));
  }

  async function saveLinks(changes: Map<string, Choice>) {
    const linkable = picked.filter((entry) => entry.link);
    const add = [...changes].filter(([, choice]) => choice === "on").map(([id]) => id);
    const remove = [...changes].filter(([, choice]) => choice === "off").map(([id]) => id);
    // Geri almak için her öğenin önceki bağları: eklenen projeden önce yoksa çıkarılır, çıkarılandan önce varsa geri eklenir.
    const undo = new Map<string, { add: string[]; remove: string[]; targets: LinkTarget[] }>();
    for (const entry of linkable) {
      const back = { add: remove.filter((id) => entry.projects.includes(id)), remove: add.filter((id) => !entry.projects.includes(id)) };
      if (!back.add.length && !back.remove.length) continue;
      const key = JSON.stringify(back);
      undo.set(key, { ...back, targets: [...(undo.get(key)?.targets ?? []), entry.link!] });
    }
    setBusy(true);
    try {
      const response = await send("/api/links", "POST", { targets: linkable.map((entry) => entry.link), ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) });
      if (!response.ok) throw new Error(await reasonOf(response));
      patchProjects(((await response.json()) as { projects: { type: string; id: string; projects: string[] }[] }).projects);
      setDialog(undefined);
      // Kaydedilen her değişiklik en az bir öğenin bağını değiştirir; geri alma adımı hep vardır.
      say(t("library-view.link.done"), { label: t("library-view.link.undo"), onClick: () => void undoLinks([...undo.values()]) });
    } catch (error) {
      say(t("library-view.link.failed", { reason: (error as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  async function undoLinks(steps: { add: string[]; remove: string[]; targets: LinkTarget[] }[]) {
    setToast(undefined);
    try {
      for (const step of steps) {
        const response = await send("/api/links", "POST", { targets: step.targets, ...(step.add.length ? { add: step.add } : {}), ...(step.remove.length ? { remove: step.remove } : {}) });
        if (!response.ok) throw new Error(await reasonOf(response));
        patchProjects(((await response.json()) as { projects: { type: string; id: string; projects: string[] }[] }).projects);
      }
      say(t("library-view.link.undone"));
    } catch (error) {
      say(t("library-view.link.failed", { reason: (error as Error).message }));
    }
  }

  async function download() {
    if (picked.length > DOWNLOAD_PICKS) return say(t("library-view.download.tooMany", { n: DOWNLOAD_PICKS }));
    const single = picked.length === 1 ? picked[0]!.download : undefined;
    let href = single?.href;
    if (!single) {
      const ids = picked.map((entry) => entry.uid).join(",");
      // Önce boy ve varlık denetlenir: hata, indirme yerine düz cümle olarak bildirimde görünür.
      const response = await fetch(`/api/gallery/zip?ids=${encodeURIComponent(ids)}&check=1`);
      if (!response.ok) return say(t("library-view.download.failed", { reason: await reasonOf(response) }));
      href = `/api/gallery/zip?ids=${encodeURIComponent(ids)}`;
    }
    const link = document.createElement("a");
    link.href = href!;
    link.download = single?.name ?? "";
    document.body.append(link);
    link.click();
    link.remove();
  }

  function useInVideo() {
    if (!video) return say(t("library-view.video.none"));
    if (picked.some((entry) => !entry.usable)) return setDialog("video");
    router.push(video);
  }

  async function remove(entry: LibraryEntry) {
    setBusy(true);
    try {
      const response = await send("/api/jobs/hub", "DELETE", { items: [entry.remove], done: true });
      if (!response.ok) throw new Error(await reasonOf(response));
      const { results } = (await response.json()) as { results: { ok: boolean; error?: string }[] };
      if (!results[0]?.ok) throw new Error(results[0]?.error);
      setEntries((old) => old.filter((item) => item.uid !== entry.uid));
      setSelected((old) => { const map = new Map(old); map.delete(entry.uid); return map; });
      setDialog(undefined);
      say(t("library-view.delete.done"));
    } catch (error) {
      say(t("library-view.delete.failed", { reason: (error as Error).message }));
    } finally {
      setBusy(false);
    }
  }

  const filters = [query.character, query.style, query.series, query.from, query.to, query.uploads, query.views].filter(Boolean).length;
  const searching = Boolean(query.q || query.project || filters || query.kind !== "all");
  const video = videoHrefFor(picked, query.project && query.project !== NO_PROJECT ? query.project : undefined);

  return (
    <div data-part="kutuphane" className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 text-kit text-kit-text sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex-[1_1_300px]">
          <h1 data-part="baslik" className="text-kit-title font-semibold tracking-[-0.02em]">{t("library-view.title")}</h1>
          <p className="text-[15px]/[22px] text-kit-soft">{t("library-view.sub")}</p>
        </div>
        <div className="relative min-w-[200px] flex-[0_1_320px]">
          <span className="pointer-events-none absolute top-[13px] left-3 text-kit-soft"><AramaSimgesi /></span>
          <input data-part="arama" type="search" aria-label={t("library-view.search")} placeholder={t("library-view.search")} value={search} onChange={(event) => setSearch(event.target.value)} className="kit-focus box-border min-h-11 w-full rounded-xl border border-kit-line bg-kit-card pr-3 pl-10 text-kit-text placeholder:text-kit-dim" />
        </div>
      </div>

      <div data-part="suzgec" className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("library-view.kinds")} className="flex flex-wrap gap-2">
          {LIBRARY_KINDS.map((kind) => (
            <button key={kind} type="button" aria-pressed={query.kind === kind} onClick={() => go({ kind: kind as LibraryKind })}
              className={`kit-focus min-h-10 cursor-pointer rounded-[10px] border px-3.5 whitespace-nowrap ${query.kind === kind ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-line bg-kit-card text-kit-soft hover:text-kit-text"}`}>
              {t(`library-view.kind.${kind}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-[640px]:ml-0 max-[640px]:w-full">
          <div className="w-[190px] max-[640px]:flex-1">
            <SecimKutusu label={t("library-view.project")} value={query.project ?? ""} onChange={(value) => go({ project: value || undefined })} part="proje-secimi">
              <option value="">{t("library-view.project.all")}</option>
              <option value={NO_PROJECT}>{t("library-view.project.none")}</option>
              {options.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </SecimKutusu>
          </div>
          <div className="w-[150px] max-[640px]:flex-1">
            <SecimKutusu label={t("library-view.sort")} value={query.sort} onChange={(value) => go({ sort: value as LibraryQuery["sort"] })} part="sirala">
              {LIBRARY_SORTS.map((sort) => <option key={sort} value={sort}>{t(`library-view.sort.${sort}`)}</option>)}
            </SecimKutusu>
          </div>
          <Dugme size={48} onClick={() => setDialog("filter")} part="suz">{filters ? t("library-view.filterCount", { n: filters }) : t("library-view.filter")}</Dugme>
        </div>
      </div>

      {picked.length > 0 && (
        <div data-part="secim-cubugu" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-kit-line-strong bg-kit-field px-4 py-3">
          <span aria-live="polite" className="flex-[1_1_120px] font-semibold">{t("library-view.selected", { n: picked.length })}</span>
          <Dugme look="primary" onClick={() => setDialog("link")}>{t("library-view.link")}</Dugme>
          <Dugme onClick={useInVideo}>{t("library-view.useInVideo")}</Dugme>
          <Dugme onClick={() => void download()}>{t("library-view.download")}</Dugme>
          <Dugme look="ghost" onClick={() => { setSelected(new Map()); anchor.current = undefined; }}>{t("library-view.cancel")}</Dugme>
        </div>
      )}

      {entries.length === 0 ? (
        searching
          ? <BosDurum text={t("library-view.noMatch")} action={{ label: t("library-view.filter.clear"), href: libraryHref() }} part="cikti-kartlari" />
          : <BosDurum text={t("library-view.empty")} action={{ label: t("library-view.emptyAction"), href: studioHref() }} part="cikti-kartlari" />
      ) : (
        <div data-part="cikti-kartlari" aria-label={t("library-view.count", { n: data.total })} role="region" className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {entries.map((entry) => {
            const title = entry.title || t("library-view.untitled");
            return (
              <CiktiKarti
                key={entry.uid}
                item={{ id: entry.uid, title, sub: subOf(entry), href: entry.href, image: entry.image, contain: entry.contain, placeholder: entry.kind === "model3d" ? t("library-view.model3d") : t("library-view.noPreview") }}
                selectable
                selected={selected.has(entry.uid)}
                onSelect={pick}
                menu={entry.type === "video" ? [
                  { label: t("library-view.download"), href: entry.download!.href, download: entry.download!.name },
                  { label: t("library-view.delete"), danger: true, onSelect: () => setDialog({ remove: entry }) },
                ] : undefined}
              />
            );
          })}
        </div>
      )}
      {next && (
        <div ref={sentinel} className="flex justify-center">
          <Dugme onClick={() => void more()} busy={loading}>{loading ? t("library-view.loading") : t("library-view.more")}</Dugme>
        </div>
      )}

      {dialog === "link" && <LinkDialog picked={picked} projects={options.projects} busy={busy} onClose={() => setDialog(undefined)} onSave={(changes) => void saveLinks(changes)}
        onCreated={(project) => setOptions((old) => ({ ...old, projects: [...old.projects, project] }))} onError={(reason) => say(t("library-view.link.createFailed", { reason }))} />}
      {dialog === "filter" && <FilterDialog query={query} options={options} onClose={() => setDialog(undefined)} onApply={(changes) => { setDialog(undefined); go(changes); }} />}
      <Pencere open={dialog === "video"} title={t("library-view.useInVideo")} sub={t("library-view.video.skipped", { n: picked.filter((entry) => !entry.usable).length })} onClose={() => setDialog(undefined)}>
        <div className="flex justify-end gap-2">
          <Dugme look="ghost" onClick={() => setDialog(undefined)}>{t("library-view.cancel")}</Dugme>
          <Dugme look="primary" onClick={() => router.push(video!)}>{t("library-view.video.go")}</Dugme>
        </div>
      </Pencere>
      {typeof dialog === "object" && (
        <Pencere open title={t("library-view.delete.title")} sub={t("library-view.delete.sub", { name: dialog.remove.title || t("library-view.untitled") })} onClose={() => setDialog(undefined)}>
          <div className="flex justify-end gap-2">
            <Dugme look="ghost" onClick={() => setDialog(undefined)}>{t("library-view.cancel")}</Dugme>
            <Dugme look="primary" busy={busy} onClick={() => void remove(dialog.remove)}>{t("library-view.delete.confirm")}</Dugme>
          </div>
        </Pencere>
      )}
      <Bildirim text={toast?.text} id={toast?.id} action={toast?.action} onClose={() => setToast(undefined)} />
    </div>
  );
}

/**
 * Projeye bağla penceresi. Her proje seçili öğelerin hepsinde, bir kısmında ya da hiçbirinde olabilir; kısmî olan
 * "karışık" görünür ve dokunulmazsa olduğu gibi kalır. Kaydet yalnız değişenleri gönderir.
 */
function LinkDialog({ picked, projects, busy, onClose, onSave, onCreated, onError }: {
  picked: readonly LibraryEntry[];
  projects: LibraryOptions["projects"];
  busy: boolean;
  onClose: () => void;
  onSave: (changes: Map<string, Choice>) => void;
  onCreated: (project: { id: string; name: string }) => void;
  onError: (reason: string) => void;
}) {
  const { t } = useI18n();
  const linkable = picked.filter((entry) => entry.link);
  const [changes, setChanges] = useState(() => new Map<string, Choice>());
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const total = linkable.length;

  const toggle = (id: string) => setChanges((old) => {
    const map = new Map(old);
    const count = coverage(linkable, id);
    const now = map.get(id) ?? (count === total && total > 0 ? "on" : count === 0 ? "off" : undefined);
    const wanted: Choice = now === "on" ? "off" : "on";
    // Başlangıç durumuna dönen seçim değişiklik sayılmaz.
    const initial = count === total && total > 0 ? "on" : count === 0 ? "off" : undefined;
    if (wanted === initial) map.delete(id);
    else map.set(id, wanted);
    return map;
  });

  async function create() {
    const value = name.trim();
    if (!value) return;
    setCreating(true);
    try {
      const response = await send("/api/projects", "POST", { name: value });
      if (!response.ok) throw new Error(await reasonOf(response));
      const { project } = (await response.json()) as { project: { id: string; name: string } };
      onCreated({ id: project.id, name: project.name });
      setChanges((old) => new Map(old).set(project.id, "on"));
      setName("");
    } catch (error) {
      onError((error as Error).message);
    } finally {
      setCreating(false);
    }
  }

  return (
    <Pencere open title={t("library-view.link.title")} sub={t("library-view.link.sub", { n: picked.length })} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {picked.length > total && <p className="text-kit-small text-kit-soft">{t("library-view.link.cannot", { n: picked.length - total })}</p>}
        {projects.length === 0 ? <p className="text-kit-soft">{t("library-view.link.none")}</p> : (
          <ul className="flex max-h-[50vh] flex-col gap-1 no-scrollbar overflow-y-auto">
            {projects.map((project) => {
              const count = coverage(linkable, project.id);
              const choice = changes.get(project.id);
              const state = choice === "on" || (!choice && count === total && total > 0) ? "true" : choice === "off" || (!choice && count === 0) ? "false" : "mixed";
              return (
                <li key={project.id}>
                  <button type="button" role="checkbox" aria-checked={state} disabled={total === 0} onClick={() => toggle(project.id)}
                    className="kit-focus flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left hover:bg-kit-field disabled:cursor-not-allowed disabled:opacity-40">
                    <span aria-hidden="true" className={`flex size-[22px] shrink-0 items-center justify-center rounded-md border ${state === "false" ? "border-kit-text" : "border-kit-accent bg-kit-accent text-kit-on-accent"}`}>
                      {state === "true" ? <TikSimgesi /> : state === "mixed" ? <span className="h-0.5 w-2.5 rounded bg-kit-on-accent" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    {state === "mixed" && <span className="text-kit-small text-kit-soft">{t("library-view.link.partial", { k: count, n: total })}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex gap-2">
          <input type="text" aria-label={t("library-view.link.newName")} placeholder={t("library-view.link.newName")} value={name} maxLength={100} onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void create(); } }}
            className="kit-focus min-h-11 min-w-0 flex-1 rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text placeholder:text-kit-dim" />
          <Dugme onClick={() => void create()} busy={creating} disabled={!name.trim()}>{t("library-view.link.create")}</Dugme>
        </div>
        <div className="flex justify-end gap-2">
          <Dugme look="ghost" onClick={onClose}>{t("library-view.cancel")}</Dugme>
          <Dugme look="primary" busy={busy} disabled={changes.size === 0 || total === 0} onClick={() => onSave(changes)}>{t("library-view.link.save")}</Dugme>
        </div>
      </div>
    </Pencere>
  );
}

/** "Süz" penceresi: karakter, stil, seri, tarih, yüklenenler ve karakter görünümleri. Uygulanınca adres değişir. */
function FilterDialog({ query, options, onClose, onApply }: { query: LibraryQuery; options: LibraryOptions; onClose: () => void; onApply: (changes: Partial<LibraryQuery>) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Partial<LibraryQuery>>({ character: query.character, style: query.style, series: query.series, from: query.from, to: query.to, uploads: query.uploads, views: query.views });
  const set = (changes: Partial<LibraryQuery>) => setDraft((old) => ({ ...old, ...changes }));
  // Adresten gelen, artık listede olmayan stil de pencerede görünür.
  const styles = [...new Set([...options.styles, ...(query.style ? [query.style] : [])])];
  const clean = (value: string) => value || undefined;
  const date = "kit-focus min-h-12 w-full rounded-xl border border-kit-line bg-kit-field px-3 text-kit-text [color-scheme:dark]";
  return (
    <Pencere open title={t("library-view.filter.title")} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <SecimKutusu label={t("library-view.filter.character")} value={draft.character ?? ""} onChange={(value) => set({ character: clean(value) })}>
          <option value="">{t("library-view.filter.any")}</option>
          {options.characters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
        </SecimKutusu>
        <div role="group" aria-label={t("library-view.filter.style")} className="flex flex-col gap-1">
          <span className="text-kit-small text-kit-soft">{t("library-view.filter.style")}</span>
          {/* Pencerede yalnız Kütüphane'de geçen stiller var; paket olmayan kayıtlı değerler de seçilebilir. */}
          <StilSatiri
            value={{ stylePack: draft.style ?? "" }}
            onChange={(pick) => set({ style: clean(pick.stylePack) })}
            packs={STYLE_PACKS.filter((pack) => styles.includes(pack.id))}
            others={styles.filter((style) => !stylePackOf(style)).map((style) => ({ stylePack: style, name: style === STYLE_AUTO ? t("common.auto") : style === STYLE_CUSTOM ? t("tools.style.custom") : style }))}
            canCreate={false}
            allowNone
            noneKind="any"
          />
        </div>
        {(options.series.length > 0 || draft.series) && (
          <SecimKutusu label={t("library-view.filter.series")} value={draft.series ?? ""} onChange={(value) => set({ series: clean(value) })}>
            <option value="">{t("library-view.filter.any")}</option>
            <option value="-">{t("library-view.filter.noSeries")}</option>
            {options.series.map((series) => <option key={series} value={series}>{series}</option>)}
          </SecimKutusu>
        )}
        <div className="grid grid-cols-2 gap-3 max-[420px]:grid-cols-1">
          <label className="flex flex-col gap-1 text-kit-small text-kit-soft">{t("library-view.filter.from")}<input type="date" value={draft.from ?? ""} onChange={(event) => set({ from: clean(event.target.value) })} className={date} /></label>
          <label className="flex flex-col gap-1 text-kit-small text-kit-soft">{t("library-view.filter.to")}<input type="date" value={draft.to ?? ""} onChange={(event) => set({ to: clean(event.target.value) })} className={date} /></label>
        </div>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={Boolean(draft.uploads)} onChange={(event) => set({ uploads: event.target.checked || undefined })} className="kit-focus size-5 accent-kit-accent" />{t("library-view.filter.uploads")}</label>
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" checked={Boolean(draft.views)} onChange={(event) => set({ views: event.target.checked || undefined })} className="kit-focus size-5 accent-kit-accent" />{t("library-view.filter.views")}</label>
        <div className="flex justify-end gap-2">
          <Dugme look="ghost" onClick={() => onApply({ character: undefined, style: undefined, series: undefined, from: undefined, to: undefined, uploads: undefined, views: undefined })}>{t("library-view.filter.clear")}</Dugme>
          <Dugme look="primary" onClick={() => onApply(draft)}>{t("library-view.filter.apply")}</Dugme>
        </div>
      </div>
    </Pencere>
  );
}
