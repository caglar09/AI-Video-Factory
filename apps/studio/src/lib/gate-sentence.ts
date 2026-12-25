import { QUALITY_GATE } from "@ys/core/rules";
import type { AssetCheck } from "@ys/core";
import type { Translate } from "./i18n";

/** Kalite kapısından geçemeyen çizimin kartta yazan tek nedeni (plan §6.6). Kusur cümleleri denetçinin yazdığı gibidir. */
export function gateSentence(t: Translate, check: AssetCheck): string {
  if (check.override?.decision === "rejected") return check.override.note || t("cast.reason.rejected");
  if (check.recognizable < QUALITY_GATE.recognizableMin[check.kind] && check.guess) return t("cast.reason.guess", { guess: check.guess });
  if (check.limbs !== undefined && check.limbs < QUALITY_GATE.limbsMin) return t("cast.reason.limbs");
  if (check.floorReads === false) return t("cast.reason.floor");
  return check.defects[0] ?? t("cast.reason.other");
}
