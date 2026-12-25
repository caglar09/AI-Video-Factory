import { createHash } from "node:crypto";
import { shotInsert } from "@ys/pipeline/light";
import type { EpisodePanel, EpisodeResponse, JobView } from "./types.ts";

/** İstenen panel; "auto" ise bölümün durumuna göre (istemcinin açtığı sekmeyle aynı kural). YouTube analizinin ana paneli rapordur. */
export function selectedPanel(value: string | null, status: EpisodeResponse["status"], youtube = false): EpisodePanel {
  if (["overview", "script", "concept", "shots", "costs", "activity", "youtube", "details"].includes(value ?? "")) return value as EpisodePanel;
  return status.status === "waiting" ? status.stage === "render" ? "shots" : status.stage === "voice" ? "concept" : "script" : status.status === "running" ? "activity" : youtube ? "youtube" : "overview";
}
export function responseRevision(source: string, ledger: string, job: JobView | null, panel: EpisodePanel, voicePending: boolean) {
  return createHash("sha256").update(JSON.stringify([source, ledger, job, panel, voicePending ? Math.floor(Date.now() / 60_000) : null])).digest("hex");
}

/** Eski API tam yanıtı korur; yeni istemci yalnız etkin panelin ağır alanlarını ister. */
export function panelPayload(data: EpisodeResponse, panel: EpisodePanel): EpisodeResponse {
  const s = data.state;
  const base: EpisodeResponse["state"] = {
    id: s.id, createdAt: s.createdAt, input: s.input, done: s.done, stats: s.stats, heartbeatAt: s.heartbeatAt, stoppedAt: s.stoppedAt,
    lastError: s.lastError, approvals: s.approvals, waitingFor: s.waitingFor, costRequest: s.costRequest, agentCostUsd: s.agentCostUsd,
    renderPct: s.renderPct, keptDraft: s.keptDraft, story: s.story ? { ...s.story, beats: [] } : undefined,
    script: s.script ? { ...s.script, scenes: [] } : undefined, activity: s.activity?.slice(-6),
  };
  const fields: Record<EpisodePanel, (keyof typeof s)[]> = {
    overview: ["render", "short", "package", "review", "draftReview", "voice", "style", "shots", "keyframes", "stills", "voiceAudit", "styleReference", "scriptNotes", "voiceProviderId", "fonts"],
    // Footage kurgusu ve hareketli grafik filmi senaryo sekmesinde çizilir (22 Kas: bu alanlar gitmiyordu, sekme düz sahne listesine düşüyordu).
    script: ["script", "scriptNotes", "style", "voice", "pronunciations", "pronunciationOverrides", "pronunciationPlan", "narrationEdit", "voiceAudit", "footagePlan", "footageCuts", "footageScan", "footageCheck", "motionFilm", "motionLint"],
    concept: ["cast", "concept", "style", "assetChecks", "figurePreviews", "sideViews", "backgroundViews", "script", "vectorProps", "cardCast", "added", "castDraw"],
    shots: ["shots", "keyframes", "stills", "clips", "draftReview", "review", "style", "qa", "archives", "shotImages", "replans", "render", "short", "voice", "voiceAudit", "script", "cast", "vectorProps", "footageCuts", "footageScan", "fonts"],
    costs: [], activity: ["activity"], youtube: ["youtube"],
    // Ayrıntı ve log: aşamalar, maliyet, günlük, künye (stil, ses, dersler, senaryo notları, tipografi) ve çekimlerin teknik alanları.
    details: ["activity", "scriptNotes", "style", "voiceProviderId", "review", "render", "script", "shots", "refPlans", "fonts"],
  };
  for (const key of fields[panel]) if (key in s) Object.assign(base, { [key]: s[key] });
  // Film senaryosunun satırları üretilmiş önizleme karesini gösterir (onaydan sonra).
  if (panel === "script" && s.input.motion) base.stills = s.stills;
  // Koddan oynatma ayrı timeline ucunu kullanır; çekim tarifi kartlarda çizilmez.
  if (base.shots) base.shots = base.shots.map(({ vector: _vector, ...shot }) => shot);
  if (panel === "overview") base.shots = base.shots?.slice(0, 1);
  // Kelime zamanları ağırdır; bu iki ekran sesin yalnız dosyasını ve süresini kullanır (Önizleme'de "Dinle").
  if ((panel === "overview" || panel === "shots") && base.voice) base.voice = Object.fromEntries(Object.entries(base.voice).map(([id, voice]) => [id, { ...voice, words: [], text: undefined, spoken: undefined }]));
  const sceneShots = panel === "script" ? countBy(s.shots ?? []) : undefined;
  // Bitti: hareketli planlanıp resim olarak kalan çekimler (klip çizilemedi); "Yeniden dene" bu kimlikleri yollar.
  const stillClips = panel === "overview" && s.done.clips ? (s.shots ?? []).filter((shot) => shot.kind === "ai_clip" && !s.clips?.[shot.id] && s.keyframes?.[shot.id] && !shotInsert(s, shot.id)).map((shot) => shot.id) : [];
  return { ...data, panel, state: base, ...(stillClips.length ? { stillClips } : {}), ...(sceneShots ? { sceneShots } : {}), ...(s.render ? { hasVideo: true as const } : {}), library: panel === "concept" ? data.library : [], job: data.job ? { ...data.job, log: panel === "activity" || panel === "details" ? data.job.log : data.job.log.slice(-6) } : null };
}

function countBy(shots: readonly { sceneId: string }[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const shot of shots) counts[shot.sceneId] = (counts[shot.sceneId] ?? 0) + 1;
  return counts;
}
