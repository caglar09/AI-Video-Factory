/**
 * Stüdyo ayağa kalkarken her CLI'ın güncel modellerini arka planda bir kez çeker (Claude Code, Codex, Antigravity…).
 * Sürekli yoklama yok: sonraki yenilemeler Ayarlar → Ajanlar'daki düğmeyle. `YS_MODEL_REFRESH=0` kapatır.
 * Başarısızlık Stüdyo'yu etkilemez; kayıtlı son liste kalır.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.YS_MODEL_REFRESH === "0") return;
  const { refreshOnStartup } = await import("./lib/startup-refresh");
  refreshOnStartup();
}
