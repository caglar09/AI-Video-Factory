"use client";

import { useState } from "react";
import { PhotoWorkInput } from "@ys/core";
import { useRouter } from "next/navigation";
import { ModelPicker } from "../../../../../ui/model-picker";
import { useI18n } from "../../../../locale-provider";

export function PhotoAlternateModel({ projectId, input }: { projectId: string; input: unknown }) {
  const { t } = useI18n();
  const router = useRouter();
  const parsed = PhotoWorkInput.safeParse(input);
  const [providerId, setProviderId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!parsed.success) return null;
  const capability = parsed.data.characterIds.length || parsed.data.characterId || parsed.data.referenceItemIds.length ? "i2i_multiref" : "t2i";
  async function tryOtherModel() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/works`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: { ...parsed.data, providerId: providerId || undefined } }) });
      const result = await response.json() as { work?: { id: string }; error?: string };
      if (!response.ok || !result.work) throw new Error(result.error ?? t("photo.jobFailed"));
      router.push(`/projects/${encodeURIComponent(projectId)}/works/${encodeURIComponent(result.work.id)}`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("photo.jobFailed")); setBusy(false); }
  }
  return <section className="card grid gap-3"><h2 className="font-semibold">{t("modelPicker.alternateTitle")}</h2><p className="text-sm text-muted">{t("modelPicker.alternateHint")}</p><ModelPicker capability={capability} providerId={providerId} onProviderChange={setProviderId} />{error && <p role="alert" className="text-sm text-bad">{error}</p>}<button type="button" className="btn-primary w-fit px-4 py-2" disabled={busy} onClick={() => void tryOtherModel()}>{busy ? t("photo.working") : t("modelPicker.alternateAction")}</button></section>;
}
