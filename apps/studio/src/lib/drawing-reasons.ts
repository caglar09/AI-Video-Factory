import { QUALITY_GATE } from "@ys/core/rules";
import type { AssetCheck } from "@ys/core";
import type { Translate } from "./i18n";

export interface DrawingScore { kind: "recognizable" | "fidelity" | "limbs"; score: number; min: number }

/** Kaydedilen puanlar, eşikleriyle (yalnız puanlanan ölçüler). */
export function drawingScores(check: Pick<AssetCheck, "kind" | "recognizable" | "fidelity" | "limbs">): DrawingScore[] {
  const all: (Omit<DrawingScore, "score"> & { score: number | undefined })[] = [
    { kind: "recognizable" as const, score: check.recognizable, min: QUALITY_GATE.recognizableMin[check.kind] },
    { kind: "fidelity" as const, score: check.fidelity, min: QUALITY_GATE.fidelityMin },
    { kind: "limbs" as const, score: check.limbs, min: QUALITY_GATE.limbsMin },
  ];
  return all.filter((entry): entry is DrawingScore => entry.score !== undefined);
}

/** Kartta yazan tek cümle: hangi ölçüler eşiğin altında kaldı. */
export function drawingSentence(t: Translate, check: AssetCheck | undefined): string {
  const low = check ? drawingScores(check).filter((entry) => entry.score < entry.min) : [];
  return low.length ? t("drawing.hub.reasons", { reasons: low.map((entry) => t(`drawing.reason.${entry.kind}`)).join(", ") }) : t("drawing.hub.rejected");
}
