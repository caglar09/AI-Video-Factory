import type { EpisodeState, Gate } from "@ys/pipeline/light";
import { scenesBelow } from "@ys/core/rules";

/**
 * Onay kuralları. "use client" dosyasında durursa sunucu sayfası (video durağı kararı) çağıramaz; bu yüzden düz modül.
 * Taslak denetiminde barajı geçemeyen sahneler: pipeline'daki draftBelow'un istemci kopyası.
 */
export const draftBelow = (state: EpisodeState) => (state.input.qa === false || !state.shots ? [] : scenesBelow(state.shots, state.draftReview));

/**
 * Onay kapısı geçildi mi (CLI'dan otomatik onaylı bölümler dahil). Pipeline'daki isApproved'ın istemci kopyası:
 * istemci paketi @ys/pipeline/light'ın çalışma kodunu (node:fs kullanan modüller) içeremez. Barajı geçemeyen sahne varken
 * önizleme kapısı yalnız açık onayla geçilir.
 */
export const approved = (state: EpisodeState, gate: Gate) =>
  Boolean(state.input.youtube) || (gate === "preview" && draftBelow(state).length ? Boolean(state.approvals?.preview) : Boolean(state.input.autoApprove || state.approvals?.[gate]));
