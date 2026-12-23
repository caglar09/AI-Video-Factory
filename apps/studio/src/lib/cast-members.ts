import { isCastProp } from "@ys/core/cast";
import type { AssetCheck } from "@ys/core";
import type { AssetRef, EpisodeState } from "@ys/pipeline/light";

/** ok: resmi var; accepted: kontrolden geçmediği hâlde yapımcı kabul etti; choose: adaylardan biri seçilecek; later: sahneler kurulurken çizilecek. */
export type CastStatus = "ok" | "accepted" | "failed" | "choose" | "missing" | "later";

export interface CastMember {
  id: string;
  name: string;
  type: "person" | "place" | "thing" | "animal";
  /** Senaryoda ilk geçtiği sahnenin sırası (1'den). */
  scene?: number;
  origin?: "card" | "library" | "added";
  status: CastStatus;
  image?: { key: string; vector: boolean };
  check?: AssetCheck;
  /** `accept-asset` / `reject-asset` bu anahtarı ister. */
  checkKey?: string;
  candidates: AssetRef[];
}

/** Bir varlığın en son kalite kaydı; geçmeyen kayıtlarda seçili görsel yoktur. */
function failedCheck(state: EpisodeState, id: string): [string, AssetCheck] | undefined {
  return Object.entries(state.assetChecks ?? {}).filter(([, check]) => check.entityId === id && !check.passed).at(-1);
}

/** Kadro durağındaki kartlar: kişiler, mekânlar ve (çizgide) kadrodan gelen eşyalar, bu sırayla. */
export function castMembers(state: EpisodeState): CastMember[] {
  const vector = state.input.motionMode === "vector";
  const scenes = state.script?.scenes.map((scene) => scene.id) ?? [];
  const added = new Map((state.added ?? []).map((entry) => [entry.id, entry]));
  const sceneNumber = (ids: readonly string[] | undefined) => {
    const found = scenes.findIndex((id) => ids?.includes(id));
    return found < 0 ? undefined : found + 1;
  };
  const image = (ref: AssetRef) => ({ key: state.figurePreviews?.[ref.key] ?? ref.key, vector: Boolean(state.figurePreviews?.[ref.key]) || ref.mimeType === "image/svg+xml" });

  const entry = (id: string, name: string, type: CastMember["type"], sceneIds: readonly string[] | undefined, library: boolean): CastMember => {
    const candidates = state.concept?.candidates[id] ?? [];
    const selected = state.concept?.selected[id];
    const extra = added.get(id);
    const origin: CastMember["origin"] = !vector && state.cardCast?.[id] ? "card" : extra ? "added" : library ? "library" : undefined;
    const scene = sceneNumber(extra ? [extra.sceneId] : sceneIds);
    const base = { id, name, type, candidates, ...(scene ? { scene } : {}), ...(origin ? { origin } : {}) } as const;
    if (selected) {
      const check = state.assetChecks?.[selected.key];
      return { ...base, status: check?.override?.decision === "accepted" ? "accepted" : "ok", image: image(selected), ...(check ? { check, checkKey: selected.key } : {}) };
    }
    if (vector) {
      const failed = failedCheck(state, id);
      if (failed) {
        const [checkKey, check] = failed;
        return { ...base, status: "failed", image: { key: check.rejectedKey ?? checkKey, vector: true }, check, checkKey };
      }
    }
    return { ...base, status: candidates.length ? "choose" : "missing" };
  };

  const prop = (id: string): CastMember => {
    const value = state.vectorProps![id]!;
    const extra = added.get(id);
    const scene = sceneNumber(extra ? [extra.sceneId] : undefined);
    const base = { id, name: value.name ?? extra?.name ?? value.description, type: "thing" as const, candidates: [], ...(scene ? { scene } : {}), ...(extra ? { origin: "added" as const } : {}) };
    if (value.key) {
      const check = state.assetChecks?.[value.key];
      return { ...base, status: check?.override?.decision === "accepted" ? "accepted" : "ok", image: { key: value.key, vector: true }, ...(check ? { check, checkKey: value.key } : {}) };
    }
    const failed = failedCheck(state, id);
    if (!failed) return { ...base, status: value.rejected ? "missing" : "later" };
    const [checkKey, check] = failed;
    return { ...base, status: "failed", image: { key: check.rejectedKey ?? checkKey, vector: true }, check, checkKey };
  };

  const people = (state.cast?.characters ?? []).map((c) => entry(c.id, c.name, c.kind === "person" ? "person" : c.kind === "animal" ? "animal" : "thing", c.scenes, Boolean(c.reuse)));
  const places = (state.cast?.locations ?? []).map((l) => entry(l.id, l.name, "place", l.scenes, false));
  const taken = new Set([...people, ...places].map((member) => member.id));
  const props = vector ? Object.keys(state.vectorProps ?? {}).filter((id) => !taken.has(id) && isCastProp(state, id)).map(prop) : [];
  return [...people, ...places, ...props];
}

/** Onayı kilitleyen kartlar: resmi olmayan kişi ve mekânlar. Çizilemeyen eşya videoyu durdurmaz. */
export const blockingMembers = (members: readonly CastMember[], state: EpisodeState): CastMember[] => {
  const cast = new Set([...(state.cast?.characters ?? []), ...(state.cast?.locations ?? [])].map((e) => e.id));
  return members.filter((member) => cast.has(member.id) && (member.status === "failed" || member.status === "choose" || member.status === "missing"));
};

/** Kadro üyesine ait olmayan (arka plan, fazladan nesne) ve geçmeyen çizimler: "Diğer çizimler" altında. */
export function otherChecks(state: EpisodeState, members: readonly CastMember[]): [string, AssetCheck][] {
  const ids = new Set(members.map((member) => member.id));
  return Object.entries(state.assetChecks ?? {}).filter(([, check]) => !check.passed && !(check.entityId && ids.has(check.entityId)));
}
