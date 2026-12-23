/**
 * Tek "Düzeltilecekler" listesi (plan §6.5): kalite görünümü (render ölçümü, stil, hareket denetimi, niyet, araştırma,
 * ses), taslak ve render sonrası kare incelemesi, kare denetimi ve 8 barajı çekime göre birleştirilir. Aynı çekim bir kez
 * görünür. Eski `quality` uçları değişmez; bu yalnız okur ve barajı etkilemez.
 */
import { baseBackgroundId, presentAdded } from "@ys/core";
import { shotPasses } from "@ys/core/rules";
import type { AssetStore } from "@ys/storage";
import { estimateEpisode, type EstimateContext } from "./estimate.ts";
import { qualityView, type QualityIssue } from "./quality.ts";
import { CLAIM_FIX, draftBelow, motionModeOf, shotInsert, VIDEO_FIX, type EpisodeState, type PlannedShotState } from "./state.ts";
import { sceneOffsets } from "./timing.ts";
import { readVoiceAudit } from "./voice-audit.ts";

export type FixSeverity = "major" | "minor";
/** Satırın düğmesi: çekimi yeniden çiz, sesi dinle/yenile, senaryoya git, ya da yalnız "böyle kalsın". */
export type FixAction = "redraw" | "voice" | "script" | "none";
export interface FixReason {
  /** Ekrandaki cümlenin anahtarı (`checks.<code>`). */
  code: string;
  source: QualityIssue["source"] | "frame" | "bar";
  /** Denetçinin ham notu (Ayrıntı ve düzeltme notu için; ekranda düz cümle yazılır). */
  detail: string;
}
export interface Fix {
  /** "Böyle kalsın" kimliği: çekim, sahne ya da video geneli ("video"). */
  id: string;
  shotId?: string;
  sceneId?: string;
  atMs: number;
  severity: FixSeverity;
  reasons: FixReason[];
  score?: number;
  identity?: number;
  action: FixAction;
}
export interface FixesView {
  fixes: Fix[];
  /** "Böyle kalsın" denip listeden düşen satır sayısı. */
  accepted: number;
  /** Ses denetimi: hiç yapılmamış, eskimiş, güncel ya da yapılamamış; sessiz videoda "none". */
  voiceAudit: "none" | "missing" | "stale" | "current" | "failed";
}
export interface MotionShot {
  moving: boolean;
  /** Değiştirilemiyorsa nedeni: hazır resim/arşiv görseli ya da kare henüz çizilmemiş. */
  blocked?: "picture" | "noFrame";
  /** Hareketliye çevirmenin tahmini tutarı; fiyat bilinmiyorsa yok. */
  usd?: number;
}
export interface MotionView {
  /** Yönetmenin hareket notunu nasıl anladığı (video dilinde, tek cümle). */
  reason?: string;
  shots: Record<string, MotionShot>;
}

export async function fixesView(state: EpisodeState, store: AssetStore): Promise<FixesView> {
  const shots = state.shots ?? [];
  const byId = new Map(shots.map((s) => [s.id, s]));
  const offsets = sceneOffsets(state.script?.scenes.map((s) => s.id) ?? [], state.voice ?? {});
  const sceneStart = (sceneId: string) => shots.find((s) => s.sceneId === sceneId)?.startMs ?? offsets[sceneId] ?? 0;
  const groups = new Map<string, Fix>();
  const group = (id: string, seed: () => Omit<Fix, "reasons" | "severity">) => {
    let fix = groups.get(id);
    if (!fix) groups.set(id, (fix = { ...seed(), severity: "minor", reasons: [] }));
    return fix;
  };
  const add = (fix: Fix, reason: FixReason, severity: FixSeverity) => {
    if (severity === "major") fix.severity = "major";
    if (!fix.reasons.some((r) => r.code === reason.code)) fix.reasons.push(reason);
  };
  const shotGroup = (shot: PlannedShotState) => group(shot.id, () => ({ id: shot.id, shotId: shot.id, sceneId: shot.sceneId, atMs: shot.startMs, action: "redraw" }));

  // --- kare incelemesi ve baraj: geçemeyen ya da (barajda) hiç bakılmamış çekim listededir
  const below = new Set(draftBelow(state).map((s) => s.sceneId));
  for (const shot of shots) {
    // Kendi resmini gösteren çekimde taslak kaydı eski kareyi anlatır: yalnız bitmiş videonun incelemesi sayılır.
    const inserted = Boolean(shotInsert(state, shot.id));
    const draft = inserted ? undefined : state.draftReview?.shots[shot.id];
    const record = inserted && !state.done.review ? undefined : (state.review?.shots[shot.id] ?? draft);
    const failsBar = !inserted && below.has(shot.sceneId) && !shotPasses(draft);
    const failing = record && !shotPasses(record) ? record : failsBar ? draft : undefined;
    const shown = failing ?? record;
    const reasons = (shown?.checks ? Object.entries(shown.checks).filter(([, c]) => c.verdict === "fail").map(([code, c]) => ({ code, detail: c.evidence })) : (shown?.issues ?? []).map((i) => ({ code: i.type, detail: i.detail })));
    const bad = Boolean(failing) || failsBar;
    if (!bad && !reasons.length) continue;
    const fix = shotGroup(shot);
    if (shown) fix.score = shown.score;
    if (failsBar && !draft) add(fix, { code: "unreviewed", source: "bar", detail: "" }, "major");
    for (const r of reasons) add(fix, { ...r, source: state.review?.shots[shot.id] === shown ? "review" : "draft" }, bad ? "major" : "minor");
    if (bad && !fix.reasons.length) add(fix, { code: "other", source: "bar", detail: "" }, "major");
  }

  // --- çizilen karenin denetimi (animasyon ve gerçekçi): geçemeyen kare
  for (const shot of shots) {
    const qa = shotInsert(state, shot.id) ? undefined : state.qa?.[shot.id];
    if (!qa) continue;
    const present = qa.identity?.filter((i) => i.present) ?? [];
    if (!qa.passed && !qa.skipped) {
      const fix = shotGroup(shot);
      fix.score ??= qa.score;
      for (const i of qa.issues) add(fix, { code: i.type, source: "frame", detail: i.detail }, "major");
      if (!qa.issues.length) add(fix, { code: "other", source: "frame", detail: qa.fix ?? "" }, "major");
    }
    const fix = groups.get(shot.id);
    if (fix && present.length) fix.identity = Math.min(...present.map((i) => i.score));
  }

  // --- kalite görünümü: kare incelemesi yukarıda işlendi, düzeltilmiş hareket bulguları sorun değildir
  const fixedByCode = new Set((state.lint?.issues ?? []).filter((i) => !i.replan).map((i) => `${i.shotId}:${i.code}`));
  for (const issue of (await qualityView(state, store)).issues) {
    if (issue.source === "draft" || issue.source === "review") continue;
    if (issue.status === "accepted" || issue.status === "reviewed") continue;
    if (issue.source === "lint" && fixedByCode.has(`${issue.shotId}:${issue.kind}`)) continue;
    const reason = { code: issue.kind, source: issue.source, detail: issue.detail };
    if (issue.source === "voice" || issue.source === "research") {
      // Ses ve araştırma bulguları sahneye aittir (kalite görünümünde `shotId` sahne kimliğidir).
      const sceneId = issue.shotId!;
      const voice = issue.source === "voice";
      const id = voice ? sceneId : `${CLAIM_FIX}${sceneId}`;
      const fix = group(id, () => ({ id, sceneId, atMs: sceneStart(sceneId), action: voice ? "voice" : "script" }));
      add(fix, reason, voice || issue.kind === "claim_disputed" || issue.kind === "claim_needs-source" ? "major" : "minor");
      continue;
    }
    const at = issue.target === "main" && issue.seconds !== undefined ? issue.seconds * 1000 : undefined;
    // Sahne dışı her bulgunun bir kimliği vardır; render ölçümünde çekim kimliği olmayabilir (ör. "freeze-0").
    const shot = byId.get(issue.shotId!) ?? (at === undefined ? undefined : shots.find((s) => s.startMs <= at && s.endMs > at));
    const fix = shot ? shotGroup(shot) : group(VIDEO_FIX, () => ({ id: VIDEO_FIX, atMs: at ?? 0, action: "none" }));
    add(fix, reason, issue.source === "lint" ? "major" : "minor");
  }

  // --- yapımcının kadroya eklediği ama hiçbir çekimde görünmeyen üyeler
  for (const entry of shots.length ? presentAdded(state) : []) {
    const seen = shots.some((s) =>
      s.vector
        ? baseBackgroundId(s.vector.background ?? "") === entry.id || s.vector.layers.some((l) => l.asset === entry.id)
        : s.characterIds?.includes(entry.id) || s.locationId === entry.id,
    );
    if (seen) continue;
    const id = `added:${entry.id}`;
    add(group(id, () => ({ id, atMs: 0, action: "none" })), { code: "never_seen", source: "bar", detail: entry.name }, "minor");
  }

  const accepted = new Set(state.acceptedWeak);
  const all = [...groups.values()];
  const fixes = all.filter((f) => !accepted.has(f.id))
    .sort((a, b) => Number(a.severity === "minor") - Number(b.severity === "minor") || a.atMs - b.atMs || a.id.localeCompare(b.id));
  return { fixes, accepted: all.length - fixes.length, voiceAudit: await voiceAuditState(state, store) };
}

async function voiceAuditState(state: EpisodeState, store: AssetStore): Promise<FixesView["voiceAudit"]> {
  if (!Object.keys(state.voice ?? {}).length) return "none";
  if (!state.voiceAudit) return "missing";
  if (state.voiceAudit.status === "failed") return "failed";
  try {
    const report = await readVoiceAudit(store, state);
    return !report ? "missing" : report.current ? "current" : "stale";
  } catch {
    // Rapor silinmiş ya da bozulmuş: yeniden ölçmek düzeltir.
    return "stale";
  }
}

/**
 * Önizleme'deki "Hareketli"/"Sabit" işaretleri (plan §7.18): yalnız animasyon ve gerçekçi videoda. Sabit çekimi
 * hareketliye çevirmenin tutarı, o çekimin klibi tek başına tahmin edilerek bulunur (sağlayıcı çağrılmaz).
 */
export function motionView(state: EpisodeState, ctx: EstimateContext): MotionView | undefined {
  if (state.input.footage || state.input.motion || state.input.youtube || motionModeOf(state.input) === "vector" || !state.shots) return undefined;
  const shots: MotionView["shots"] = {};
  for (const shot of state.shots) {
    const moving = shot.kind === "ai_clip";
    const blocked = shotInsert(state, shot.id) ? "picture" : state.keyframes?.[shot.id] ? undefined : "noFrame";
    let usd: number | undefined;
    if (!moving && !blocked) {
      const row = estimateEpisode({ ...state, shots: [{ ...shot, kind: "ai_clip" }], clips: {} }, ctx).rows.find((r) => r.stage === "clips")!;
      if (row.priceKnown !== false) usd = row.costUsd;
    }
    shots[shot.id] = { moving, ...(blocked ? { blocked } : {}), ...(usd === undefined ? {} : { usd }) };
  }
  const reason = state.shotPlan?.motionReason;
  return { ...(reason ? { reason } : {}), shots };
}
