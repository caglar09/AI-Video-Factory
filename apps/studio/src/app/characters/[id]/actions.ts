"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useI18n } from "../../locale-provider";
import { postJson } from "../../studio/panel-common";

/** Karakter sayfalarının istekleri: iş açma, sürdürme ve iş eylemleri (§7.4). */

export interface WorkRef { projectId: string; id: string }

async function post<T>(url: string, body: unknown): Promise<T> {
  const sent = await postJson<T>(url, body);
  if (!sent.ok) throw new Error(sent.body.error ?? String(sent.status));
  return sent.body;
}

const works = (project: string) => `/api/projects/${encodeURIComponent(project)}/works`;

export const createWork = async (project: string, input: Record<string, unknown>): Promise<WorkRef> =>
  (await post<{ work: WorkRef }>(works(project), { kind: "character", input })).work;
export const resumeWork = (work: WorkRef): Promise<unknown> => post(works(work.projectId), { workId: work.id });
export const workAction = <T = unknown>(work: WorkRef, body: Record<string, unknown>): Promise<T> =>
  post<T>(`${works(work.projectId)}/${encodeURIComponent(work.id)}`, body);
export const postTo = <T = unknown>(url: string, body: unknown): Promise<T> => post<T>(url, body);
export async function deleteTo(url: string): Promise<void> {
  // Vekil yazma isteklerinde JSON türü ister.
  const response = await fetch(url, { method: "DELETE", headers: { "content-type": "application/json" } });
  if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? String(response.status));
}

/** Aynı anda tek eylem; bitince sayfa verisi yenilenir, hata tek cümleyle gösterilir. */
export function useActions() {
  const router = useRouter();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef(false);
  async function run(task: () => Promise<unknown>): Promise<boolean> {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
      router.refresh();
      return true;
    } catch (cause) {
      setError(t("character-build.page.actionFailed", { reason: (cause as Error).message }));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { busy, error, run };
}
