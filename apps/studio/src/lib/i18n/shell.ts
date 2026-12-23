// Ayarlar çatısının menüsü (17): app/settings/settings-menu.tsx ve üst menüdeki nokta. Düzen: common.ts başı.
export const shellTr = {
  "shell.settings.connections": "Bağlantılar",
  "shell.settings.models": "Görev modelleri",
  "shell.settings.mcp": "MCP",
  "shell.settings.advanced": "Gelişmiş",
  "shell.version": "Sürüm {version}",
  "shell.update": "Yeni sürüm: {version}",
  "shell.update.how": "Güncellemek için Stüdyo'yu durdur, terminalde şunu çalıştır:",
  "shell.update.notes": "Neler değişti",
  "shell.update.dot": "Ayarlar, yeni sürüm var",
} as const;

export const shellEn: Record<keyof typeof shellTr, string> = {
  "shell.settings.connections": "Connections",
  "shell.settings.models": "Task models",
  "shell.settings.mcp": "MCP",
  "shell.settings.advanced": "Advanced",
  "shell.version": "Version {version}",
  "shell.update": "New version: {version}",
  "shell.update.how": "To update, stop Studio and run this in the terminal:",
  "shell.update.notes": "What changed",
  "shell.update.dot": "Settings, a new version is out",
};
