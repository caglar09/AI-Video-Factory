import "server-only";
import type { AssetCheck } from "@ys/core";
import { CHARACTER_BANK_ID, drawingKey, readDrawing, type RejectedDrawing } from "@ys/pipeline/light";
import { characterHref } from "./routes";
import { getJob, store } from "./server";

/** `/api/assets` yanıtı değişmez diye önbelleklenir: yeniden çizim aynı anahtarda durduğu için adrese sürümü eklenir. */
export const drawingPicture = (drawing: Pick<RejectedDrawing, "id" | "svgKey" | "at" | "accepted">): string =>
  `/api/assets/${drawing.accepted ? drawingKey(drawing.id) : drawing.svgKey}?v=${encodeURIComponent(drawing.at ?? "0")}`;

export interface DrawingView {
  id: string;
  name: string;
  description: string;
  picture: string;
  accepted: boolean;
  characterHref: string;
  /** Kayıt yoksa (eski çizim) null. */
  check: AssetCheck | null;
  notes: string[];
  /** Bu çizimin düzeltmesi sürüyor. */
  fixing: boolean;
  /** Bu çizimin son düzeltmesi hata verdi. */
  fixFailed: boolean;
}

export async function loadDrawing(id: string): Promise<DrawingView | null> {
  const drawing = await readDrawing(store(), id);
  if (!drawing) return null;
  const job = getJob(CHARACTER_BANK_ID);
  const mine = job?.bankForm?.drawing === id ? job : undefined;
  return {
    id,
    name: drawing.name,
    description: drawing.description,
    picture: drawingPicture(drawing),
    accepted: drawing.accepted,
    characterHref: characterHref(drawing.request?.characterId ?? id),
    check: drawing.check ?? null,
    notes: drawing.request?.notes ?? [],
    fixing: mine?.status === "running",
    fixFailed: mine?.status === "error" && !mine.cancelled,
  };
}

/** Bu çizimin düzeltmesi sürerken kabul edilmez ve silinmez: iş bitince üstüne yazar. */
export function drawingBusy(id: string): boolean {
  const job = getJob(CHARACTER_BANK_ID);
  return job?.status === "running" && job.bankForm?.drawing === id;
}
