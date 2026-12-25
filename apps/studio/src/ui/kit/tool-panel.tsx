"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../app/locale-provider";
import { buttonClass, Dugme } from "./button";
import { costText, type Estimate } from "./cost-line";
import { HataSatiri, type Failure, type FailureAction } from "./failure-line";
import { KapatSimgesi } from "./icons";
import { YuklemeBildirimi } from "./reference-drop";

export interface AracPaneliProps {
  /** Panelin başlığı ve bölgenin adı: "Fotoğraf üret". */
  title: string;
  /** Ana düğme: "Fotoğrafı üret". */
  submitLabel: string;
  /**
   * Ana düğme. Promise döner; panel o bitene kadar kendini kilitler, arada gelen tıklar (çift tıklama) yok sayılır, iki
   * iş başlamaz. Promise reddedilirse kilit kalkar (hata satırını çağıran `failure` ile verir). Tür zorunludur:
   * `() => void submit()` verilemez, verilse kilit tutmazdı.
   */
  onSubmit: () => Promise<unknown>;
  /** Gönderim sürüyor: alanlar ve düğme kilitli. */
  busy?: boolean;
  /** Ana düğme kapalı (ör. eksik alan); nedeni `blocked` satırında yazılır. */
  disabled?: boolean;
  blocked?: ReactNode;
  /** Düğmenin altındaki açıklama: "Önce senaryoyu okur, onaylarsın". */
  note?: string;
  /** Düğmenin altındaki tutar ve süre (§7.10, §10.6). */
  cost?: Estimate;
  /** Tutarın dökümü: verilirse tutar satırına basınca açılır (§6.11). */
  costDetail?: readonly { label: string; value: string }[];
  /** Gönderim hata verdiyse tek cümle ve tek düğme (§10.4). */
  failure?: Failure;
  onFailureAction?: (action: Exclude<FailureAction, "wait" | "connections" | "models">) => void;
  /** Taslak bu tarayıcıda saklanamıyor (useDraft `unsaved`): panel bunu bir satırla söyler. */
  draftUnsaved?: boolean;
  /** Taslak başka sekmede değişti (useDraft `stale`): uyarı ve "Oradakini getir". */
  staleDraft?: { onReload: () => void };
  /** Dar ekranda panel tam ekrandır, üstte "Kapat" (§8.4). Verilmezse panel kapanmaz. */
  onClose?: () => void;
  children: ReactNode;
}

/**
 * Araç paneli (§8.2, 02 ve 04): başlık, kayan gövde, altta sabit ana düğme, tutar satırı, gönderim sırasında kilit, hata
 * satırı. Geniş ekranda 368 px (en az 300); 1100 px altında `onClose` verilmişse tam ekran açılır. Panel yüksekliği
 * ebeveynden gelir: gövde kayar, düğme yerinde kalır. Alanları kilitlemek için içerik `fieldset` içindedir; Enter bir
 * girdide formu göndermez (yanlışlıkla iş başlamasın), gönderim yalnız düğmeyle olur.
 */
export function AracPaneli({ title, submitLabel, onSubmit, busy: busyProp = false, disabled = false, blocked, note, cost, costDetail, failure, onFailureAction, draftUnsaved, staleDraft, onClose, children }: AracPaneliProps) {
  const { t, locale } = useI18n();
  const closable = Boolean(onClose);
  // Kendi gönderim kilidi: çağıran `busy`'yi bir beklemeden (tahmin, tutar onayı) sonra açsa da ikinci tık geçmez.
  const sending = useRef(false);
  const [locked, setLocked] = useState(false);
  const [settled, setSettled] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const busy = busyProp || locked;
  // Süren resim yüklemesi: bitmeden gönderilen iş resimsiz başlardı.
  const [uploads, setUploads] = useState(0);
  const uploading = uploads > 0;
  const track = useCallback(() => {
    setUploads((n) => n + 1);
    return () => setUploads((n) => n - 1);
  }, []);

  const submit = () => {
    // Düğme kilitliyken tık gelmez; aynı karede gelen ikinci tık (çift tıklama) burada durur.
    if (sending.current || uploading) return;
    const result = onSubmit();
    sending.current = true;
    setLocked(true);
    const release = () => {
      sending.current = false;
      setLocked(false);
      setSettled((n) => n + 1);
    };
    result.then(release, release);
  };

  // Kilitli düğme odağı bırakır; gönderim bitince (hata satırı geldiyse de) odak düğmeye döner, sayfanın başına düşmez.
  useEffect(() => {
    if (settled && !busy && (!document.activeElement || document.activeElement === document.body)) button.current?.focus();
  }, [settled, busy]);

  // Eylemi verilmeyen hata yine görünür; düğmesiz satır olarak (Bağlantılar ve Görev modelleri bağlantıdır, onlar kalır).
  const shownFailure = failure && (onFailureAction || failure.action === "connections" || failure.action === "models" ? failure : { ...failure, action: "wait" as const });
  return (
    <section
      aria-label={title}
      aria-busy={busy || undefined}
      data-part="arac-paneli"
      className={`flex h-full min-h-0 min-w-[300px] flex-[0_1_368px] flex-col border-r border-kit-line bg-kit-card ${closable ? "max-[1100px]:fixed max-[1100px]:inset-0 max-[1100px]:z-40 max-[1100px]:w-full max-[1100px]:min-w-0 max-[1100px]:border-r-0" : ""}`}
    >
      <div data-part="panel-alanlari" className="flex min-h-0 flex-1 flex-col gap-[22px] no-scrollbar overflow-y-auto overscroll-contain p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 data-part="panel-basligi" className="min-w-0 flex-1 text-kit-panel font-semibold">{title}</h2>
          {closable && (
            <button type="button" aria-label={t("tools.panel.close")} onClick={onClose} className="kit-focus -my-2 flex size-11 flex-none cursor-pointer items-center justify-center rounded-xl text-kit-soft hover:text-kit-text min-[1101px]:hidden">
              <KapatSimgesi />
            </button>
          )}
        </div>
        {staleDraft && (
          <div role="status" className="flex flex-col items-start gap-2 rounded-xl border border-kit-line bg-kit-field p-3 text-kit-small text-kit-soft">
            <p>{t("tools.draft.stale")}</p>
            <Dugme size={36} onClick={staleDraft.onReload}>{t("tools.draft.reload")}</Dugme>
          </div>
        )}
        <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-[22px] border-0 p-0">
          <YuklemeBildirimi.Provider value={track}>{children}</YuklemeBildirimi.Provider>
        </fieldset>
      </div>
      <div data-part="panel-alti" className="flex flex-col gap-2 border-t border-kit-line px-5 pt-4 pb-5">
        {draftUnsaved && <p className="text-kit-tiny text-kit-soft">{t("tools.draft.unsaved")}</p>}
        {shownFailure && <HataSatiri failure={shownFailure} busy={busy || uploading} onAction={onFailureAction as NonNullable<typeof onFailureAction>} />}
        <button ref={button} type="button" onClick={submit} disabled={busy || disabled || uploading} aria-busy={busy || undefined} className={`${buttonClass("primary", 48, true)} text-[15px]!`}>
          {submitLabel}
        </button>
        {(uploading || (blocked && disabled)) && <p className="text-center text-kit-tiny text-kit-soft">{uploading ? t("tools.panel.uploading") : blocked}</p>}
        {note && <p className="text-center text-kit-tiny text-kit-soft">{note}</p>}
        {cost && !costDetail?.length && <p className="text-center text-kit-tiny text-kit-soft">{costText(cost, t, locale)}</p>}
        {cost && Boolean(costDetail?.length) && (
          <details className="text-center text-kit-tiny text-kit-soft">
            <summary className="kit-focus cursor-pointer rounded py-1">{costText(cost, t, locale)}</summary>
            <dl className="mt-1.5 flex no-scrollbar max-h-40 flex-col gap-1 overflow-y-auto text-left">
              {costDetail!.map(({ label, value }, at) => <div key={at} className="flex justify-between gap-3"><dt>{label}</dt><dd className="text-right">{value}</dd></div>)}
            </dl>
          </details>
        )}
      </div>
    </section>
  );
}
