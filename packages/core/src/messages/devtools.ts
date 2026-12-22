/** `pnpm ys skills`: kodlama oturumları için dış 3D skill'leri ve MCP sunucusu. */
export const DEVTOOLS_MESSAGES = {
  "devtools.heading": {
    tr: "Kodlama oturumları için 3D araçları (Claude Code). Kullanıcı hesabına, tüm projelere kurulur (~/.claude); pipeline bunları kullanmaz. Ayrıntı: docs/3D_REFERENCES.md",
    en: "3D tools for coding sessions (Claude Code). Installed for the user account, in every project (~/.claude); the pipeline does not use them. Details: docs/3D_REFERENCES.md",
  },
  "devtools.ready": { tr: "kurulu", en: "installed" },
  "devtools.missing": { tr: "kurulu değil", en: "not installed" },
  "devtools.partial": { tr: "eksik ({installed}/{total})", en: "partial ({installed}/{total})" },
  "devtools.unknown": { tr: "Bilinmeyen araç: {id}. Seçenekler: {ids}", en: "Unknown tool: {id}. Options: {ids}" },
  "devtools.skip": { tr: "{id} zaten kurulu, atlandı.", en: "{id} is already installed, skipped." },
  "devtools.installing": { tr: "{id} kuruluyor: {command}", en: "Installing {id}: {command}" },
  "devtools.done": { tr: "{id} kuruldu.", en: "{id} installed." },
  "devtools.failed": { tr: "{id} kurulamadı (çıkış: {code}).", en: "{id} could not be installed (exit: {code})." },
  "devtools.timeout": { tr: "{minutes} dakikada bitmedi, durduruldu.", en: "Did not finish in {minutes} minutes, stopped." },
  "devtools.restart": { tr: "Yeni skill'ler ve MCP sunucusu, Claude Code yeniden başlatılınca görünür.", en: "New skills and the MCP server appear after Claude Code restarts." },
  "avfSkills.heading": {
    tr: "AI Video Factory skill'leri (skills/ klasörü). Hedef ajanı --agent claude,codex,opencode,antigravity veya all ile seçin; --project proje klasörüne kurar, --dir başka bir klasöre.",
    en: "AI Video Factory skills (the skills/ folder). Choose targets with --agent claude,codex,opencode,antigravity or all; --project installs into the project folder, --dir into another folder.",
  },
  "avfSkills.unknownAgent": { tr: "Bilinmeyen ajan: {id}. Seçenekler: {ids}", en: "Unknown agent: {id}. Options: {ids}" },
  "avfSkills.noSource": { tr: "skills/ klasörü bulunamadı ({path}); komutu depo kökünde çalıştırın.", en: "The skills/ folder was not found ({path}); run the command from the repository root." },
  "avfSkills.status": { tr: "{agent}: {target} [{state}]", en: "{agent}: {target} [{state}]" },
  "avfSkills.noAgent": { tr: "Kurmak için bir hedef seçin, örn. pnpm ys skills avf install --agent claude,codex", en: "Choose a target to install, e.g. pnpm ys skills avf install --agent claude,codex" },
  "avfSkills.installed": { tr: "{agent}: {count} skill {target} klasörüne kuruldu.", en: "{agent}: {count} skills installed into {target}." },
  "avfSkills.restart": { tr: "Yeni skill'ler ajan yeniden başlatılınca görünür.", en: "New skills appear after the agent restarts." },
} as const;
