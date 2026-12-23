"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Dugme } from "../../../ui/kit/button";
import { Pencere } from "../../../ui/kit/dialog";
import { useI18n } from "../../locale-provider";
import { Alan } from "../../studio/panel-common";

/** Adı ve tarifi düzenleme penceresi ("Tarif et" adımı). */
export function EditDialog({ open, onClose, character }: { open: boolean; onClose: () => void; character: { id: string; name: string; description: string } }) {
  return open ? <Form onClose={onClose} character={character} /> : null;
}

function Form({ onClose, character }: { onClose: () => void; character: { id: string; name: string; description: string } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState(character.name);
  const [description, setDescription] = useState(character.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/characters/studio/${encodeURIComponent(character.id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, description }),
    }).catch(() => undefined);
    setBusy(false);
    if (!response?.ok) {
      const body = (await response?.json().catch(() => ({}))) as { error?: string } | undefined;
      setError(t("character-build.page.actionFailed", { reason: body?.error ?? String(response?.status ?? "") }));
      return;
    }
    router.refresh();
    onClose();
  }

  return (
    <Pencere open onClose={onClose} title={t("character-build.edit.title")} sub={t("character-build.edit.hint")} part="tarif-penceresi">
      <Alan label={t("character-build.edit.name")} value={name} onChange={setName} maxLength={80} />
      <Alan label={t("character-build.edit.description")} value={description} onChange={setDescription} rows={5} maxLength={2000} />
      {error && <p role="alert" className="text-kit-red">{error}</p>}
      <div className="flex justify-end gap-2">
        <Dugme look="ghost" onClick={onClose}>{t("character-build.edit.cancel")}</Dugme>
        <Dugme look="primary" busy={busy} disabled={!name.trim()} onClick={() => void save()}>{t("character-build.edit.save")}</Dugme>
      </div>
    </Pencere>
  );
}
