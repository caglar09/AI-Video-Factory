/**
 * MCP araçlarından para harcatabilenler: ücretli üretim yapabilen bir iş başlatan araçlar (`startRun` ile olanlar dâhil).
 * Araçların düz adları sözlükte (`mcp.tool.<ad>`); yeni araç eklenince test ikisini de ister.
 */
export const SPENDING_TOOLS: ReadonlySet<string> = new Set([
  "dialogue_assist",
  "episode_create",
  "episode_create_footage",
  "episode_create_motion",
  "episode_create_youtube",
  "episode_make_shorts",
  "episode_run",
  "episode_approve",
  "episode_replan",
  "episode_set_voice",
  "episode_redraw",
  "episode_redraw_cast",
  "episode_add_cast",
  "episode_rewrite_script",
  "episode_set_lang",
  "bank_add",
  "work_create",
  "work_run",
  "work_approve",
]);
