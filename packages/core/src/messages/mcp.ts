/** MCP sunucusu ve paylaşılan yerel dosya/görsel araçları için yerelleştirilmiş mesajlar (bkz. ./index.ts). */
export const MCP_MESSAGES = {
  "mcp.files.noAllowedDirs": {
    tr: "Yerel dosya yolları için kabuk ortamında YS_MCP_ALLOWED_DIRS ayarlı değil.",
    en: "YS_MCP_ALLOWED_DIRS is not configured in the shell environment for local file paths.",
  },
  "mcp.files.outsideAllowedDirs": {
    tr: "Dosya yolu izin verilen klasörlerin dışında: {path}",
    en: "File path is outside allowed directories: {path}",
  },
  "mcp.files.notFound": {
    tr: "Yerel dosya bulunamadı veya okunamıyor: {path}",
    en: "Local file was not found or is not readable: {path}",
  },
  "mcp.image.missingTarget": {
    tr: "Görsel anahtarı (key) veya görsel türü (kind) belirtilmelidir.",
    en: "Either an image store key (key) or image kind (kind) must be provided.",
  },
  "mcp.image.badKey": {
    tr: "Geçersiz görsel anahtarı veya bu bölüme ait değil: {key}",
    en: "Invalid image key or key does not belong to this episode: {key}",
  },
  "mcp.image.notFound": {
    tr: "Bölüm görseli bulunamadı: {key}",
    en: "Episode image not found: {key}",
  },
  "mcp.image.notImage": {
    tr: "Dosya geçerli bir PNG veya JPEG görseli değil: {key}",
    en: "File is not a valid PNG or JPEG image: {key}",
  },
  "mcp.image.tooLarge": {
    tr: "Görsel MCP boyut sınırını aşıyor (en çok {maxMb} MB): {key}",
    en: "Image exceeds the MCP size limit (max {maxMb} MB): {key}",
  },
  "mcp.options.empty": {
    tr: "En az bir seçenek belirtilmelidir (captions, sfx, music, short, world).",
    en: "At least one option must be provided (captions, sfx, music, short, world).",
  },
  "mcp.action.badShots": {
    tr: "En az bir çekim kimliği (shotIds) gereklidir.",
    en: "At least one shot ID (shotIds) is required.",
  },
  "mcp.action.noteAndMoving": {
    tr: "note ve moving birlikte verilemez.",
    en: "note and moving cannot be combined.",
  },
  "mcp.progress.running": {
    tr: "Çalışıyor ({stage})",
    en: "Running ({stage})",
  },
  "mcp.progress.done": {
    tr: "Tamamlandı",
    en: "Completed",
  },
  "mcp.progress.error": {
    tr: "Hata ile durdu",
    en: "Stopped with error",
  },
  "mcp.gallery.missingTarget": {
    tr: "Galeri öğesi kimliği (itemId) veya depo anahtarı (key) belirtilmelidir.",
    en: "Either a gallery itemId or store key must be provided.",
  },
  "mcp.gallery.badKey": {
    tr: "Geçersiz galeri görsel anahtarı veya kayıtlı bir galeri öğesine ait değil: {key}",
    en: "Invalid gallery image key or key does not belong to a gallery item: {key}",
  },
  "mcp.work.notFound": {
    tr: "Üretim işi bulunamadı: {id}",
    en: "Work not found: {id}",
  },
  "mcp.work.missingKind": {
    tr: "İş türü (kind: photo, character, model3d, game-asset) gereklidir.",
    en: "Work kind (photo, character, model3d, game-asset) is required.",
  },
  "mcp.work.approveMissing": {
    tr: "Onay veya yeniden kurma eylemi (action veya approve) belirtilmelidir.",
    en: "An approval or rebuild action (action or approve) must be provided.",
  },
  "mcp.files.notDirectory": {
    tr: "Hedef klasör yolu geçerli bir klasör değil veya sembolik bağ içeriyor: {path}",
    en: "Target path is not a valid directory or traverses a symbolic link: {path}",
  },
  "mcp.files.exists": {
    tr: "Hedef dosya zaten var (üzerine yazmak için overwrite: true verin): {path}",
    en: "Target file already exists (pass overwrite: true to overwrite): {path}",
  },
  "mcp.http.missingToken": {
    tr: "Streamable HTTP aktarımı için kabuk ortamında YS_MCP_HTTP_TOKEN ayarlı olmalıdır.",
    en: "YS_MCP_HTTP_TOKEN must be configured in the shell environment to start Streamable HTTP transport.",
  },
  "mcp.http.badPort": {
    tr: "Geçersiz YS_MCP_HTTP_PORT değeri: {port}",
    en: "Invalid YS_MCP_HTTP_PORT value: {port}",
  },
  "mcp.http.unauthorized": {
    tr: "Yetkisiz istek: geçerli Bearer belirteci gerekli.",
    en: "Unauthorized request: a valid Bearer token is required.",
  },
  "mcp.http.forbiddenHost": {
    tr: "İzin verilmeyen Host başlığı: {host}",
    en: "Host header is not allowed: {host}",
  },
  "mcp.http.forbiddenOrigin": {
    tr: "İzin verilmeyen Origin veya çapraz köken isteği.",
    en: "Origin header is not allowed or cross-origin request was rejected.",
  },
  "mcp.http.badSession": {
    tr: "Geçersiz veya süresi dolmuş MCP oturumu.",
    en: "Invalid or expired MCP session.",
  },
  "mcp.http.tooManySessions": {
    tr: "Çok fazla eşzamanlı MCP HTTP oturumu açık.",
    en: "Too many concurrent MCP HTTP sessions are open.",
  },
  "mcp.test.running": {
    tr: "Bir deneme zaten sürüyor. Bitmesini bekle.",
    en: "A test is already running. Wait for it to finish.",
  },
} as const;
