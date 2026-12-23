"use client";

import type { ArchiveSearch } from "@ys/core";
import { useEffect, useRef, useState } from "react";
import { Dugme, buttonClass } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { LibraryPicker } from "../../../ui/kit/reference-drop";
import { useI18n } from "../../locale-provider";

export type PictureChoice = { type: "use-archive"; candidateId: string } | { type: "use-image"; itemId: string };
type Tab = "archive" | "mine" | "upload";
const TABS: Tab[] = ["archive", "mine", "upload"];

/**
 * Çekim için başka görsel (plan §6.4): arşiv (kaynak ve lisans resmin altında), kütüphane ya da yükleme. Seçim üst bileşene
 * bildirilir; eylem başarılı olursa o pencereyi kapatır. Arama kutusu çekimin tarifinden dolu gelir.
 */
export function PictureWindow({ number, description, project, busy, onUse, onClose }: { number: number; description: string; project?: string; busy: boolean; onUse: (choice: PictureChoice) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("archive");
  const [query, setQuery] = useState(description.slice(0, 180));
  const [results, setResults] = useState<ArchiveSearch>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const search = async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    setResults(undefined);
    try {
      const response = await fetch(`/api/archive?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? t("common.actionFailed"));
      if (!controller.signal.aborted) setResults(data as ArchiveSearch);
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    setError("");
    try {
      const search = project ? `?${new URLSearchParams({ project })}` : "";
      const res = await fetch(`/api/gallery/upload${search}`, { method: "POST", body: file, headers: { "content-type": file.type, "x-file-name": encodeURIComponent(file.name) } });
      const body = (await res.json().catch(() => ({}))) as { item?: { id: string }; error?: string };
      if (!res.ok || !body.item) throw new Error(body.error ?? t("common.actionFailed"));
      onUse({ type: "use-image", itemId: body.item.id });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Pencere open size="large" title={t("preview.picker.title", { n: number })} onClose={onClose}>
      <div role="tablist" className="flex flex-wrap gap-x-[22px] gap-y-1 border-b border-kit-line">
        {TABS.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { setTab(id); setError(""); }}
            className={`kit-focus min-h-11 cursor-pointer border-b-2 ${tab === id ? "border-kit-accent text-kit-text" : "border-transparent text-kit-soft"}`}>
            {t(`preview.picker.${id}`)}
          </button>
        ))}
      </div>
      {tab === "archive" && (
        <>
          <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void search(); }}>
            <input aria-label={t("preview.picker.query")} placeholder={t("preview.picker.query")} value={query} maxLength={180}
              onChange={(event) => { request.current?.abort(); setLoading(false); setResults(undefined); setQuery(event.target.value); }}
              className="kit-focus min-h-11 min-w-0 flex-1 rounded-xl border border-kit-line bg-kit-field px-3" />
            <Dugme type="submit" disabled={query.trim().length < 2} busy={loading}>{t(loading ? "preview.picker.searching" : "preview.picker.search")}</Dugme>
          </form>
          {results?.errors.length ? <p className="text-kit-accent">{t("preview.picker.partial", { names: results.errors.map((e) => e.provider).join(", ") })}</p> : null}
          {results && !results.items.length && !results.errors.length && <p className="text-kit-soft">{t("preview.picker.empty")}</p>}
          {results && (
            <ul className="grid grid-cols-3 gap-3 max-[700px]:grid-cols-1">
              {results.items.map((item) => (
                <li key={item.id} className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-kit-line p-3">
                  <img src={`/api/archive/${item.id}/image`} alt={item.title} loading="lazy" className="h-36 w-full bg-black object-contain" />
                  <p className="font-medium break-words">{item.title}</p>
                  <p className="text-[12px]/[17px] break-words text-kit-soft">{[item.creator, item.date, item.provider].filter(Boolean).join(" · ")}</p>
                  <a href={item.sourceUrl} target="_blank" rel="noreferrer" className="text-kit-small text-kit-accent underline">{t("preview.picker.source")}</a>
                  <Dugme size={40} look="primary" disabled={busy} label={t("preview.picker.useNamed", { name: item.title })} onClick={() => onUse({ type: "use-archive", candidateId: item.id })}>{t("preview.picker.use")}</Dugme>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {tab === "mine" && <LibraryPicker project={project} room={1} taken={[]} addLabel={t("preview.picker.use")} onAdd={(items) => onUse({ type: "use-image", itemId: items[0]!.id })} />}
      {tab === "upload" && (
        <label className={`${buttonClass("secondary", 48, true)} ${uploading || busy ? "pointer-events-none opacity-40" : ""}`}>
          {t(uploading ? "preview.picker.uploading" : "preview.picker.file")}
          <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading || busy}
            onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void upload(file); }} />
        </label>
      )}
      {error && <p role="alert" className="text-kit-red">{error}</p>}
    </Pencere>
  );
}
