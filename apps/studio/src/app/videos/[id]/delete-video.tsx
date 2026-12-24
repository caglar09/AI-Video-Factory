"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { studioHref } from "../../../lib/routes";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";

/** Bitmemiş videoyu kendi sayfasından siler: sorar, onaylanınca bölümü (bağlı iş kaydıyla) siler ve Stüdyo'ya döner. */
export function DeleteVideo({ id, title }: { id: string; title: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const close = () => { setOpen(false); setError(undefined); };

  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/episodes/${encodeURIComponent(id)}`, { method: "DELETE", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) {
        setError(((await response.json().catch(() => ({}))) as { error?: string }).error ?? t("common.actionFailed"));
        return;
      }
      router.push(studioHref());
      router.refresh();
    } catch {
      setError(t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-[1360px] justify-end px-6 pt-4 max-[1100px]:px-4">
      <Dugme look="ghost" size={40} onClick={() => setOpen(true)}>{t("video-stops.delete")}</Dugme>
      <Pencere open={open} title={t("studio.delete.title")} onClose={close}>
        <p>{t("studio.delete.video", { name: title })}</p>
        {error && <p role="alert" className="text-kit-red">{error}</p>}
        <div className="flex justify-end gap-2">
          <Dugme onClick={close}>{t("common.cancel")}</Dugme>
          <Dugme look="primary" busy={busy} onClick={() => void remove()}>{t("studio.menu.delete")}</Dugme>
        </div>
      </Pencere>
    </div>
  );
}
