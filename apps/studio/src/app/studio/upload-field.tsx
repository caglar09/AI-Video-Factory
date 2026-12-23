"use client";

import { useEffect, useId, useRef, useState, type DragEvent } from "react";
import { uploadFootage } from "../../lib/footage-upload";
import { Dugme } from "../../ui/kit/button";
import { Pencere } from "../../ui/kit/dialog";
import { KapatSimgesi } from "../../ui/kit/icons";
import { LibraryPicker, type RefItem } from "../../ui/kit/reference-drop";
import { useI18n } from "../locale-provider";
import type { UploadedFile } from "./types";

/** `/api/assets/gallery/blobs/<özet>.png` → "png" */
const extensionOf = (name: string) => name.split(".").pop()!.toLowerCase();

/**
 * Videoya girecek dosyalar: bırak, seç ya da Kütüphane'den al. Dosya hemen bekleme alanına yüklenir, taslakta yalnız
 * anahtarı durur. Yüklemeler sırayla gider: büyük videolar aynı anda sunucunun belleğini şişirmesin.
 */
export function DosyaAlani({ label, drop, hint, accept, max, files, onChange, onBusy, project, library = false, incoming, onIncomingTaken, part }: {
  label: string;
  drop: string;
  hint: string;
  /** Uzantılar, noktasıyla (".mp4"). */
  accept: readonly string[];
  max: number;
  files: readonly UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
  /** Yükleme başlayınca +1, bitince -1. */
  onBusy: (change: 1 | -1) => void;
  project?: string;
  library?: boolean;
  /** Adresle gelen Kütüphane resimleri; bir kez yüklenir, `onIncomingTaken` ile bildirilir. */
  incoming?: readonly RefItem[];
  onIncomingTaken?: () => void;
  part?: string;
}) {
  const { t } = useI18n();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [waiting, setWaiting] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  // Yükleme sürerken liste değişebilir (dosya çıkarıldı): biten dosya son listenin sonuna eklenir.
  const latest = useRef(files);
  latest.current = files;
  const room = max - files.length - waiting.length;

  const change = (next: UploadedFile[]) => {
    latest.current = next;
    onChange(next);
  };

  /** Sırayla yükler. `load`, dosyayı verir (Kütüphane'deki resim önce indirilir). */
  async function add(items: { name: string; gallery?: string; load: () => Promise<File> }[]) {
    if (!items.length) return;
    setErrors(items.length > room ? [t("video-panel.files.max", { max })] : []);
    const taken = items.slice(0, Math.max(0, room));
    setWaiting((list) => [...list, ...taken.map((item) => item.name)]);
    onBusy(1);
    for (const { name, gallery, load } of taken) {
      const file = await load().catch(() => undefined);
      const result = file ? await uploadFootage(file) : { error: t("video-panel.files.libraryFailed") };
      setWaiting((list) => list.toSpliced(list.indexOf(name), 1));
      if ("key" in result) change([...latest.current, { key: result.key, name, ...(gallery ? { gallery } : {}) }]);
      else setErrors((list) => [...list, `${name}: ${result.error}`]);
    }
    onBusy(-1);
  }

  const addFiles = (list: File[]) => {
    const fits = list.filter((file) => accept.includes(`.${extensionOf(file.name)}`));
    void add(fits.map((file) => ({ name: file.name, load: async () => file })));
    const refused = list.filter((file) => !fits.includes(file));
    if (refused.length) setErrors((shown) => [...shown, ...refused.map((file) => t("video-panel.files.type", { name: file.name }))]);
  };

  // Aynı Kütüphane resmi iki kez eklenmez; listeden çıkarılan yeniden eklenebilir.
  const addLibrary = (items: readonly RefItem[]) => add(items.filter((item) => !latest.current.some((file) => file.gallery === item.id)).map((item) => {
    const name = `${(item.title ?? item.id).replace(/\.[a-z\d]+$/i, "")}.${extensionOf(item.image)}`;
    return {
      name,
      gallery: item.id,
      load: async () => {
        const response = await fetch(item.image);
        if (!response.ok) throw new Error(String(response.status));
        const blob = await response.blob();
        return new File([blob], name, { type: blob.type });
      },
    };
  }));

  useEffect(() => {
    if (!incoming?.length) return;
    onIncomingTaken?.();
    void addLibrary(incoming);
  }, [incoming]);

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    addFiles([...event.dataTransfer.files]);
  };

  return (
    <div data-part={part} className="flex flex-col gap-2.5">
      <div className="flex justify-between gap-2">
        <span id={id} className="font-medium">{label}</span>
        {files.length > 0 && <span className="text-kit-soft">{t("tools.ref.count", { n: files.length, max })}</span>}
      </div>
      {files.length + waiting.length > 0 && (
        <ul aria-labelledby={id} className="flex flex-col gap-1.5">
          {files.map((file, at) => (
            <li key={`${file.key}-${at}`} className="flex min-h-11 items-center gap-2 rounded-xl border border-kit-line bg-kit-field pl-3 text-kit-small">
              <span className="min-w-0 flex-1 truncate">{file.name}</span>
              <span className="text-kit-soft">{t("video-panel.files.done")}</span>
              <button type="button" aria-label={t("video-panel.files.remove", { name: file.name })} onClick={() => change(files.filter((_, i) => i !== at))} className="kit-focus flex size-11 flex-none cursor-pointer items-center justify-center rounded-xl text-kit-soft hover:text-kit-text">
                <KapatSimgesi />
              </button>
            </li>
          ))}
          {waiting.map((name, at) => (
            <li key={`${name}-${at}`} aria-busy="true" className="flex min-h-11 items-center gap-2 rounded-xl border border-kit-line bg-kit-field px-3 text-kit-small text-kit-soft">
              <span className="min-w-0 flex-1 truncate">{name}</span>
              <span>{t("video-panel.files.uploading")}</span>
            </li>
          ))}
        </ul>
      )}
      {room > 0 && (
        <button
          type="button"
          aria-describedby={`${id}-hint`}
          onClick={() => input.current!.click()}
          onDragOver={(event) => { event.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`kit-focus min-h-16 cursor-pointer rounded-xl border border-dashed px-3 py-2.5 text-left ${over ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-dashed text-kit-soft hover:text-kit-text"}`}
        >
          {drop}
        </button>
      )}
      <input ref={input} type="file" multiple accept={accept.join(",")} hidden tabIndex={-1} onChange={(event) => { const list = [...event.target.files!]; event.target.value = ""; addFiles(list); }} />
      <p id={`${id}-hint`} className="text-kit-tiny text-kit-soft">{hint}</p>
      {library && room > 0 && <span><Dugme look="ghost" size={36} onClick={() => setPicking(true)}>{t("video-panel.files.library")}</Dugme></span>}
      {errors.length > 0 && <div role="alert" className="flex flex-col gap-1 text-kit-small text-kit-red">{errors.map((error, at) => <p key={at}>{error}</p>)}</div>}
      <Pencere open={picking} size="large" title={t("tools.ref.libraryTitle")} onClose={() => setPicking(false)}>
        <LibraryPicker project={project} room={room} taken={files.flatMap((file) => (file.gallery ? [{ id: file.gallery, image: "" }] : []))} onAdd={(items) => { setPicking(false); void addLibrary(items); }} />
      </Pencere>
    </div>
  );
}
