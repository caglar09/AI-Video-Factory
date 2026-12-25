"use client";

import { createContext, useContext, useEffect, useRef, useState, type DragEvent } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";
import { Pencere } from "./dialog";
import { KapatSimgesi, TikSimgesi } from "./icons";

/** Panelin örnek resmi: galeri kaydı. `image` yalnız galeri dosyasının adresidir (`/api/assets/gallery/blobs/…`). */
export interface RefItem { id: string; image: string; title?: string }

/** Çıktı kartı sürüklenirken taşınan veri türü; başka uygulamadan gelen sürüklemeyle karışmaz. */
export const GALLERY_DRAG_TYPE = "application/x-ys-gallery-item";
export const REF_ACCEPT = ["image/png", "image/jpeg", "image/webp"] as const;
const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMAGE = /^\/api\/assets\/gallery\/blobs\/[a-f0-9]{64}\.[a-z0-9]+$/;
/** Sunucunun sınırı (`GALLERY_UPLOAD_MAX_MB`, pipeline `gallery-upload.ts`; bir sunucu testi ikisini karşılaştırır). Büyük
 * dosya göndermeden reddedilir: Next gövdeyi uca gelmeden belleğe kopyalar, 300 MB'lık bir dosya önce sunucuya taşınırdı. */
export const REF_MAX_MB = 20;
const EXT: Record<string, (typeof REF_ACCEPT)[number]> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

/** Sürüklenen ya da kayıttan gelen öğe geçerli mi: kimlik galeri kimliği, resim galerinin kendi dosyası. */
export function refItemOf(value: unknown): RefItem | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { id, image, title } = value as Partial<RefItem>;
  if (typeof id !== "string" || !ITEM_ID.test(id) || typeof image !== "string" || !IMAGE.test(image)) return undefined;
  return { id, image, ...(typeof title === "string" && title ? { title: title.slice(0, 120) } : {}) };
}

/** Çıktı kartını sürüklenebilir yapan veri (CiktiKarti `drag`). */
export function setGalleryDrag(event: Pick<DragEvent, "dataTransfer">, item: RefItem): void {
  event.dataTransfer.effectAllowed = "copy";
  event.dataTransfer.setData(GALLERY_DRAG_TYPE, JSON.stringify(item));
}

/** Süren yüklemeyi bildirir, dönen işlevle bitirilir. Araç paneli bununla gönderimi bekletir; panel dışında etkisizdir. */
export const YuklemeBildirimi = createContext<() => () => void>(() => () => {});

interface GalleryRow { id: string; key: string; media: string; title?: string; prompt?: string }

/** Dosya türü: tarayıcı türü yoksa uzantıdan. */
const typeOf = (file: File) => file.type || EXT[file.name.split(".").pop()!.toLowerCase()] || "";

/**
 * Örnek resim alanı (§8.2 ReferansAlani, 02 ve 04): resim bırak, dosya seç, sağdaki çıktı kartını sürükle ya da
 * klavyeyle "Kütüphaneden seç". Yüklenen dosya hemen galeriye yazılır (`POST /api/gallery/upload`); değerde yalnız
 * galeri kaydı durur, taslak kimlikleri saklar. Sürükle bırakmanın her zaman düğmeli karşılığı vardır.
 */
export function ReferansAlani({ value: given, max, onChange, project, accept = REF_ACCEPT, label, optional = true, part }: {
  value: readonly RefItem[];
  max: number;
  onChange: (next: RefItem[]) => void;
  /** Yükleme bu projeye yazılır, kütüphane bu projeden listelenir; yoksa projesiz yazılır, bütün kütüphane listelenir. */
  project?: string;
  accept?: readonly string[];
  label?: string;
  optional?: boolean;
  part?: string;
}) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [uploading, setUploading] = useState<string>();
  const [errors, setErrors] = useState<string[]>([]);
  const [library, setLibrary] = useState(false);
  // Değer taslaktan gelebilir: yalnız geçerli galeri kayıtları gösterilir ve geri yazılır.
  const value = given.flatMap((item) => refItemOf(item) ?? []);
  // Yükleme sürerken değer değişebilir (resim çıkarıldı, kütüphaneden eklendi): bitince son değerin üstüne yazılır.
  const latest = useRef(value);
  latest.current = value;
  const room = max - value.length;
  const track = useContext(YuklemeBildirimi);

  /** Sürüklenen ya da kütüphaneden seçilen öğeler: ekli olan yeniden eklenmez. Kütüphane yer kadar seçtirir, bırakma alanı yer yokken gizlidir. */
  const add = (items: RefItem[]) => {
    const fresh = items.filter((item) => !value.some((v) => v.id === item.id));
    setErrors([]);
    if (fresh.length) onChange([...value, ...fresh]);
  };

  async function upload(files: File[]) {
    // Yeni bırakma eski hataları siler; aynı anda süren iki yüklemenin hataları birbirini silmez, birleşir.
    setErrors([]);
    const problems: string[] = [];
    const ok = files.filter((file) => {
      const fits = accept.includes(typeOf(file));
      if (!fits) problems.push(t("tools.ref.notImage", { name: file.name }));
      else if (file.size > REF_MAX_MB * 1024 * 1024) problems.push(t("tools.ref.tooLarge", { name: file.name, mb: REF_MAX_MB }));
      return fits && file.size <= REF_MAX_MB * 1024 * 1024;
    });
    if (ok.length > room) problems.push(t("tools.ref.max", { max }));
    const added: RefItem[] = [];
    const done = track();
    for (const file of ok.slice(0, Math.max(0, room))) {
      setUploading(file.name);
      try {
        const query = project ? `?${new URLSearchParams({ project })}` : "";
        const res = await fetch(`/api/gallery/upload${query}`, { method: "POST", body: file, headers: { "content-type": typeOf(file), "x-file-name": encodeURIComponent(file.name) } });
        const body = (await res.json().catch(() => ({}))) as { item?: { id: string; key: string; title?: string }; error?: string };
        if (!res.ok || !body.item) throw new Error(body.error ?? String(res.status));
        added.push({ id: body.item.id, image: `/api/assets/${body.item.key}`, title: body.item.title ?? file.name });
      } catch (error) {
        problems.push(t("tools.ref.failed", { name: file.name, reason: (error as Error).message }));
      }
    }
    setUploading(undefined);
    if (problems.length) setErrors((shown) => [...new Set([...shown, ...problems])]);
    // Örnek resim değere girmeden kilit kalkmaz: ikisi aynı çizimde işlenir.
    if (added.length) onChange([...latest.current, ...added].slice(0, max));
    done();
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    const files = [...event.dataTransfer.files];
    if (files.length) return void upload(files);
    try {
      const item = refItemOf(JSON.parse(event.dataTransfer.getData(GALLERY_DRAG_TYPE)));
      if (item) add([item]);
    } catch {
      // Tanınmayan sürükleme (başka bir sayfadan yazı ya da bağlantı) yok sayılır.
    }
  };
  const canDrop = (event: DragEvent) => event.dataTransfer.types.includes("Files") || event.dataTransfer.types.includes(GALLERY_DRAG_TYPE);

  return (
    <div data-part={part} className="flex flex-col gap-2.5">
      <div className="flex justify-between gap-2">
        <span className="font-medium">{label ?? t("tools.ref.label")}</span>
        <span className="text-kit-soft">{value.length ? t("tools.ref.count", { n: value.length, max }) : optional ? t("tools.ref.optional") : ""}</span>
      </div>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {value.map((item) => {
            const name = item.title || t("tools.ref.untitled");
            return (
              <li key={item.id} className="relative size-16">
                <RefThumb item={item} name={name} />
                <button type="button" aria-label={t("tools.ref.remove", { name })} onClick={() => onChange(value.filter((v) => v.id !== item.id))} className="kit-focus absolute -top-2 -right-2 flex size-7 cursor-pointer items-center justify-center rounded-full border border-kit-line bg-kit-card text-kit-soft hover:text-kit-text">
                  <KapatSimgesi />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {room > 0 && (
        <button
          type="button"
          disabled={Boolean(uploading)}
          onClick={() => input.current?.click()}
          onDragOver={(event) => { if (canDrop(event)) { event.preventDefault(); setOver(true); } }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          className={`kit-focus min-h-16 cursor-pointer rounded-xl border border-dashed px-3 py-2.5 text-left disabled:cursor-wait ${over ? "border-kit-accent bg-kit-selected text-kit-accent" : "border-kit-dashed text-kit-soft hover:text-kit-text"}`}
        >
          {uploading ? t("tools.ref.uploading", { name: uploading }) : over ? t("tools.ref.dropHere") : t("tools.ref.drop")}
        </button>
      )}
      <input ref={input} type="file" multiple accept={accept.join(",")} hidden tabIndex={-1} onChange={(event) => { const files = [...event.target.files!]; event.target.value = ""; void upload(files); }} />
      {room > 0 && <span><Dugme look="ghost" size={36} onClick={() => setLibrary(true)}>{t("tools.ref.library")}</Dugme></span>}
      {errors.length > 0 && <div role="alert" className="flex flex-col gap-1 text-kit-small text-kit-red">{errors.map((error) => <p key={error}>{error}</p>)}</div>}
      <Pencere open={library} size="large" title={t("tools.ref.libraryTitle")} onClose={() => setLibrary(false)}>
        <LibraryPicker project={project} room={room} taken={value} onAdd={(items) => { setLibrary(false); add(items); }} />
      </Pencere>
    </div>
  );
}

function RefThumb({ item, name }: { item: RefItem; name: string }) {
  const { t } = useI18n();
  const [missing, setMissing] = useState(false);
  if (missing) return <span className="flex size-16 items-center justify-center rounded-2xl border border-kit-line bg-kit-field p-1 text-center text-kit-tiny text-kit-dim">{t("tools.ref.missing")}</span>;
  return <img src={item.image} alt={name} onError={() => setMissing(true)} className="size-16 rounded-2xl border border-kit-line object-cover" />;
}

const PAGE = 48;

/** Kütüphaneden resim seçme penceresinin içi: ızgarada seç, "Seçilenleri ekle". Klavyeyle Tab ve Boşluk. */
export function LibraryPicker({ project, room, taken, onAdd, addLabel }: { project?: string; room: number; taken: readonly RefItem[]; onAdd: (items: RefItem[]) => void; addLabel?: string }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<RefItem[]>();
  const [next, setNext] = useState<number | null>(0);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const loading = useRef(false);

  async function more() {
    if (loading.current) return;
    loading.current = true;
    try {
      const query = new URLSearchParams({ kind: "all", limit: String(PAGE), offset: String(next), ...(project ? { project } : {}) });
      const res = await fetch(`/api/gallery?${query}`);
      if (!res.ok) throw new Error(String(res.status));
      const page = (await res.json()) as { items: GalleryRow[]; nextOffset: number | null };
      const images = page.items.filter((row) => row.media === "image").map((row) => ({ id: row.id, image: `/api/assets/${row.key}`, title: row.title ?? row.prompt?.slice(0, 80) }));
      setRows((current) => [...(current ?? []), ...images]);
      setNext(page.nextOffset);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
    }
  }
  // İlk sayfa pencere açılınca bir kez okunur.
  useEffect(() => { void more(); }, []);

  if (failed && !rows) return <p role="alert" className="text-kit-red">{t("tools.ref.libraryFailed")}</p>;
  if (!rows) return <div aria-busy="true" className="h-40 rounded-xl bg-kit-field" />;
  const free = rows.filter((row) => !taken.some((v) => v.id === row.id));
  return (
    <>
      {free.length === 0 && next === null ? <p className="text-kit-soft">{t("tools.ref.libraryEmpty")}</p> : (
        <ul className="no-scrollbar grid max-h-[min(480px,calc(100dvh-260px))] grid-cols-4 gap-3 overflow-y-auto p-[3px] max-[700px]:grid-cols-2">
          {free.map((row) => {
            const on = picked.includes(row.id);
            const name = row.title || t("tools.ref.untitled");
            return (
              <li key={row.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={t("tools.ref.libraryPick", { name })}
                  disabled={!on && picked.length >= room}
                  onClick={() => setPicked(on ? picked.filter((id) => id !== row.id) : [...picked, row.id])}
                  className={`kit-focus relative block w-full cursor-pointer overflow-hidden rounded-[14px] border disabled:cursor-not-allowed disabled:opacity-40 ${on ? "border-kit-accent" : "border-kit-line"}`}
                >
                  <img src={row.image} alt="" loading="lazy" className="aspect-square w-full object-cover" />
                  {on && <span className="absolute top-2 right-2 flex size-7 items-center justify-center rounded-full bg-kit-accent text-kit-on-accent"><TikSimgesi /></span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {failed && <p role="alert" className="text-kit-red">{t("tools.ref.libraryFailed")}</p>}
      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-kit-line pt-[18px]">
        {next !== null && <Dugme look="ghost" onClick={() => void more()}>{t("tools.ref.libraryMore")}</Dugme>}
        <Dugme look="primary" size={48} disabled={picked.length === 0} onClick={() => onAdd(free.filter((row) => picked.includes(row.id)))}>{addLabel ?? t("tools.ref.libraryAdd")}</Dugme>
      </div>
    </>
  );
}
