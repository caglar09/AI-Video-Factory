/**
 * studio mesajları (bkz. ./index.ts): Stüdyo API yanıtlarındaki hatalar. İsteğin dilinde (çerez `ys-lang`, yoksa
 * Accept-Language) döner. Türkçeleri önceki yanıtlarla aynıdır (istemcinin eski hata eşlemesi bunlara bakar).
 */
export const STUDIO_MESSAGES = {
  "api.videoChanged": { tr: "Çıktı sürümü değişti; güncel kanıtı yeniden yükleyin.", en: "The export version changed; reload the current evidence." },
  "api.style.reference": { tr: "Geçerli bir PNG, JPEG veya WebP görseli seç (en çok 4 MB).", en: "Choose a valid PNG, JPEG or WebP image (up to 4 MB)." },
  "api.style.recipe": { tr: "Stil alanlarını ve en az üç #RRGGBB rengini kontrol et.", en: "Check the style fields and at least three #RRGGBB colours." },
  "api.style.missing": { tr: "Kaydedilmiş stil bulunamadı.", en: "Saved style not found." },
  "api.cards.vector": { tr: "Gerçekçi görünümlü karakterler yalnız gerçekçi (görsel) modlarda kullanılır; vektör modunda karakter bankasını seçin.", en: "Characters with a realistic look work only in the realistic (image) modes; pick characters from the bank in vector mode." },
  "api.cards.max": { tr: "En çok 4 gerçekçi görünümlü karakter seçilebilir.", en: "At most 4 characters with a realistic look can be selected." },
  "api.style.bank": { tr: "Özel stil ile hazır stilin karakter bankası birlikte seçilemez.", en: "A custom style cannot be combined with characters from a ready-made style." },
  "api.youtube.rights": { tr: "Videonun sahibi olduğunu ya da kullanma hakkın olduğunu onayla", en: "Confirm that you own the video or have the right to use it" },
  "api.youtube.candidates": { tr: "En az bir Short adayı seç", en: "Pick at least one Short candidate" },
  "api.badJson": { tr: "Geçersiz istek gövdesi (JSON nesnesi gerekli)", en: "Invalid request body (a JSON object is required)" },
  "api.provider.unavailable": { tr: "Seçilen medya modeli bu üretim için kullanılamıyor: {provider}", en: "The selected media model is unavailable for this generation: {provider}" },
  "api.agentModel.invalid": { tr: "Seçilen ajan modeli katalogda yok veya bu rol için kullanılamıyor: {agent}", en: "The selected agent model is not in the catalog or is unavailable for this role: {agent}" },
  "api.badEpisode": { tr: "Geçersiz bölüm", en: "Invalid episode" },
  "api.busy": { tr: "Önce çalışan iş bitmeli", en: "Wait for the running job to finish first" },
  "api.badMotion": { tr: "Geçersiz hareket modu", en: "Invalid motion mode" },
  "api.badAction": { tr: "Bilinmeyen eylem: {type}", en: "Unknown action: {type}" },
  "api.topic": { tr: "Konu gerekli", en: "A topic is required" },
  "api.video.preset": { tr: "Geçerli bir video platformu ön ayarı seç", en: "Choose a valid video platform preset" },
  "api.bank.fields": { tr: "Ad ve tarif gerekli (çizgi biçimi geçerli olmalı)", en: "A name and a description are required (and a valid line shape)" },
  "api.character.confirmRequired": { tr: "Çizgi görünümü üretmek için açık onay gerekli", en: "Explicit approval is required to create a drawn look" },
  "api.minutes": { tr: "Süre 0,5–30 dk olmalı", en: "Length must be 0.5–30 min" },
  "api.budget": { tr: "Bütçe pozitif olmalı", en: "Budget must be positive" },
  "api.budget.exceedsMax": {
    tr: "Bütçe sınırı izin verilen tavanı aşıyor (en fazla ${max} USD)",
    en: "Budget exceeds the allowed ceiling (max ${max} USD)",
  },
  "api.budget.required": {
    tr: "Bu sunucuda her işe harcama sınırı yazmak gerekir (en fazla ${max} USD)",
    en: "This server requires a spending limit on every job (max ${max} USD)",
  },
  "api.budget.limitRequired": {
    tr: "Bu iş için harcama sınırı yazmak gerekir (bu arayüzde onay sorulamaz)",
    en: "A spending limit is required for this job (nobody can be asked to approve here)",
  },
  "api.jobRunning": { tr: "Zaten çalışan bir iş var: {label}", en: "A job is already running: {label}" },
  "api.noTimeline": { tr: "Zaman çizelgesi yok (önce çekimler ve sesler hazırlanmalı)", en: "No timeline yet (shots and audio must be prepared first)" },
  "api.noVideo": { tr: "Video yok", en: "No video" },
  "api.zip.empty": { tr: "İndirilecek bir şey seçilmedi", en: "Nothing was picked to download" },
  "api.zip.tooMany": { tr: "Tek seferde en çok {max} dosya indirilebilir", en: "You can download at most {max} files at once" },
  "api.zip.missing": { tr: "Seçilenlerden biri artık yok: {id}", en: "One of the picked items is gone: {id}" },
  "api.zip.tooLarge": { tr: "İndirme çok büyük: en çok 2 GB. Daha az şey seç", en: "The download is too big: 2 GB at most. Pick fewer items" },
  "api.noVideoFile": { tr: "Video dosyası yok", en: "Video file missing" },
  "api.noShort": { tr: "Short yok (yatay bölümde short aşamasıyla üretilir)", en: "No Short (made by the short stage of a horizontal episode)" },
  "api.noThumbnail": { tr: "Küçük resim yok (bölümü yeniden render et)", en: "No thumbnail (render the episode again)" },
  "api.noSubtitles": { tr: "Altyazı dosyası yok (bölümü yeniden render et)", en: "No subtitle file (render the episode again)" },
  "api.forbidden": { tr: "Yasak", en: "Forbidden" },
  "api.notFound": { tr: "Yok", en: "Not found" },
  "api.footage.type": { tr: "Desteklenmeyen ya da bozuk dosya: {name} (mp4, mov, webm, mkv, m4v, jpg, png, webp)", en: "Unsupported or damaged file: {name} (mp4, mov, webm, mkv, m4v, jpg, png, webp)" },
  "api.footage.tooLarge": { tr: "Dosya çok büyük: {name} (en çok {mb} MB; YS_FOOTAGE_MAX_MB ile değişir)", en: "File too large: {name} (up to {mb} MB; set YS_FOOTAGE_MAX_MB to change)" },
  "api.upload.type": { tr: "Bu dosya resim değil ya da bozuk: {name} (PNG, JPEG, WebP)", en: "This file is not a picture or is damaged: {name} (PNG, JPEG, WebP)" },
  "api.upload.tooLarge": { tr: "Resim çok büyük: {name} (en çok {mb} MB)", en: "The picture is too large: {name} (up to {mb} MB)" },
  "api.upload.parentMissing": { tr: "Kaynak çıktı bulunamadı: {id}", en: "Source output not found: {id}" },
  "api.footage.truncated": { tr: "Yükleme eksik geldi: {name} ({got}/{sent} bayt); yeniden yükle", en: "The upload arrived incomplete: {name} ({got}/{sent} bytes); upload it again" },
  "api.footage.uploads": { tr: "1–20 yüklenmiş dosya gerekli (önce dosyaları yükle)", en: "1–20 uploaded files are required (upload the files first)" },
  "api.motion.uploads": { tr: "Görseller yüklenemedi ya da desteklenmiyor (jpg, png, webp; en çok 12)", en: "The images could not be uploaded or are not supported (jpg, png, webp; up to 12)" },
  "api.motion.sec": { tr: "Film süresi 10–180 sn olmalı", en: "A film must last 10–180 s" },
  "api.footage.sec": { tr: "Short süresi 15–180 sn olmalı", en: "A Short must last 15–180 s" },
  "api.config.unknownKey": { tr: "Bilinmeyen ayar anahtarı: {key}", en: "Unknown setting key: {key}" },
  "api.config.secretInConfig": { tr: "Gizli anahtar genel ayarlara yazılamaz: {key}", en: "A secret key cannot be saved to general settings: {key}" },
  "api.config.forbiddenKey": { tr: "Bu ayar sunucu ortamından yönetilir ve panelden değiştirilemez: {key}", en: "This setting is managed by the server environment and cannot be changed from the panel: {key}" },
  "api.config.invalidUrl": { tr: "Geçerli bir http/https adresi girin (kimlik bilgisi olmadan): {key}", en: "Enter a valid http/https URL (without credentials): {key}" },
  "api.config.remoteUrlDisabled": { tr: "Güvenlik nedeniyle yalnızca yerel (localhost / 127.0.0.1) adreslere izin verilir; uzak adres için YS_ALLOW_REMOTE_URLS=1 gerekir: {key}", en: "Only local loopback addresses (localhost / 127.0.0.1) are allowed; set YS_ALLOW_REMOTE_URLS=1 on the server for remote URLs: {key}" },
  "api.config.execPathLocked": { tr: "Çalıştırılabilir dosya yolları yalnızca sunucunun tespit ettiği adaylardan seçilebilir (serbest yol için YS_ALLOW_EXEC_PATHS=1 gerekir): {key}", en: "Executable paths can only be selected from server-detected candidates (set YS_ALLOW_EXEC_PATHS=1 for custom paths): {key}" },
  "api.config.invalidExecPath": { tr: "Geçersiz veya tehlikeli dosya yolu: {key}", en: "Invalid or unsafe file path: {key}" },
  "api.config.invalidValue": { tr: "Geçersiz ayar değeri: {key}", en: "Invalid setting value: {key}" },
  "api.config.secretsDisabled": { tr: "Panel üzerinden API anahtarı kaydı sunucu tarafından kapatılmış (YS_STUDIO_ALLOW_SECRETS=0).", en: "Saving API keys from the panel is disabled by the server (YS_STUDIO_ALLOW_SECRETS=0)." },
  "api.config.comfyBadJson": { tr: "Geçerli bir ComfyUI API workflow JSON nesnesi seçin.", en: "Select a valid ComfyUI API workflow JSON object." },
  "api.config.comfyTooLarge": { tr: "Workflow JSON dosyası çok büyük (en çok 2 MB).", en: "Workflow JSON file is too large (up to 2 MB)." },
  "api.config.comfyUnknownSlot": { tr: "Bilinmeyen ComfyUI workflow yuvası: {id}", en: "Unknown ComfyUI workflow slot: {id}" },
  "api.config.openaiInvalidId": {
    tr: "Geçersiz sağlayıcı kimliği: {id} (küçük harf, rakam ve tire kullanın, 1-32 karakter)",
    en: "Invalid provider id: {id} (use lowercase letters, digits and hyphens, 1-32 chars)",
  },
  "api.config.openaiDuplicateId": {
    tr: "Yinelenen sağlayıcı kimliği: {id}",
    en: "Duplicate provider id: {id}",
  },
  "api.config.openaiTooMany": {
    tr: "En fazla {max} OpenAI uyumlu sağlayıcı eklenebilir.",
    en: "At most {max} OpenAI-compatible providers can be configured.",
  },
  "api.config.openaiInvalidLabel": {
    tr: "Sağlayıcı adı 1-80 karakter arasında olmalı: {id}",
    en: "Provider label must be 1-80 characters: {id}",
  },
  "api.config.openaiInvalidUrl": {
    tr: "Geçerli bir http/https temel adresi girin (kimlik bilgisi, sorgu veya parça olmadan): {host}",
    en: "Enter a valid http/https base URL (without credentials, query, or fragment): {host}",
  },
  "api.config.openaiRemoteHttpsRequired": {
    tr: "Uzak OpenAI uyumlu adresler için HTTPS zorunludur: {host}",
    en: "HTTPS is required for remote OpenAI-compatible endpoints: {host}",
  },
  "api.config.openaiRemotePortNotAllowed": {
    tr: "Uzak OpenAI uyumlu adreslerde yalnızca varsayılan HTTPS portu (443) kullanılabilir: {host}",
    en: "Remote OpenAI-compatible endpoints are only allowed on the default HTTPS port (443): {host}",
  },
  "api.config.openaiRemoteHostNotAllowed": {
    tr: "Bu uzak sunucu izinli listede değil ({host}). Yerleşik anahtarlar (api.openai.com, openrouter.ai, api.groq.com, api.together.xyz) veya sunucuda YS_ALLOWED_REMOTE_HOSTS / YS_ALLOW_REMOTE_URLS=1 gerekir.",
    en: "Remote host is not on the allowlist ({host}). Built-in hosts (api.openai.com, openrouter.ai, api.groq.com, api.together.xyz) or YS_ALLOWED_REMOTE_HOSTS / YS_ALLOW_REMOTE_URLS=1 on the server is required.",
  },
  "api.config.openaiBlockedIp": {
    tr: "Güvenlik nedeniyle özel, yerel veya metadata IP adresine çözümlenen uzak uç engellendi ({host}).",
    en: "Blocked remote endpoint resolving to a private, loopback, link-local, or metadata IP ({host}).",
  },
  "api.config.openaiDnsFailed": {
    tr: "Uzak sunucu alan adı çözümlenemedi ({host}).",
    en: "Could not resolve remote host ({host}).",
  },
  "api.config.openaiRedirectBlocked": {
    tr: "Güvenlik nedeniyle HTTP yönlendirmesi engellendi.",
    en: "HTTP redirect was blocked for security.",
  },
  "api.config.openaiRequestTimeout": {
    tr: "Sağlayıcı isteği zaman aşımına uğradı ({host}, {ms} ms).",
    en: "Provider request timed out ({host}, {ms} ms).",
  },
  "api.config.openaiResponseTooLarge": {
    tr: "Sağlayıcı yanıtı izin verilen boyut sınırını aştı ({host}, en fazla {maxBytes} bayt).",
    en: "Provider response exceeded the maximum allowed size ({host}, max {maxBytes} bytes).",
  },
  "api.config.openaiInvalidModel": {
    tr: "Geçersiz model veya ses adı: {model}",
    en: "Invalid model or voice identifier: {model}",
  },
  "api.config.openaiMissingChatModels": {
    tr: "Sohbet (chat) yeteneği açıkken en az bir model belirtilmelidir: {id}",
    en: "At least one model is required when chat capability is enabled: {id}",
  },
  "api.config.openaiMissingT2iModel": {
    tr: "Görsel üretimi (t2i) yeteneği açıkken bir model adı belirtilmelidir: {id}",
    en: "A model name is required when t2i capability is enabled: {id}",
  },
  "api.config.openaiI2iNeedsT2i": {
    tr: "Referanslı görsel (i2i) için görsel üretimi (t2i) yeteneği de açık olmalıdır: {id}",
    en: "Reference-image (i2i) capability also requires t2i to be enabled: {id}",
  },
  "api.config.openaiMissingVideoModel": {
    tr: "Video üretimi yeteneği açıkken bir model adı belirtilmelidir: {id}",
    en: "A model name is required when video capability is enabled: {id}",
  },
  "api.config.openaiMissingTtsModel": {
    tr: "Seslendirme (tts) yeteneği açıkken bir model adı belirtilmelidir: {id}",
    en: "A model name is required when tts capability is enabled: {id}",
  },
  "api.config.openaiMissingPaidPrice": {
    tr: "Ücretli (paid) modda etkin her yetenek için tam sayı mikro-dolar birim fiyatı girilmelidir (fiyatı bilmiyorsanız “Fiyat bildirmiyor” seçin): {id}",
    en: "Paid billing requires an integer micro-dollar unit price for every enabled capability (choose “Price not reported” if you do not know it): {id}",
  },
  "api.config.openaiNeedsPrice": {
    tr: "Kapalı: “ücretli” seçili ama fiyat yazılmamış. Bağlantılar ekranında fiyatını yaz ya da “Fiyat bildirmiyor” seç: {id}",
    en: "Off: billing is “paid” but no price is set. Enter the price or choose “Price not reported” on the Connections screen: {id}",
  },
  "api.config.openaiInvalidBilling": {
    tr: "Geçersiz ücretlendirme veya mikro-dolar fiyat değeri: {id}",
    en: "Invalid billing configuration or micro-dollar price: {id}",
  },
  "api.config.openaiInvalidQuality": {
    tr: "Kalite önceliği (qualityPrior) 0 ile 1 arasında olmalı: {id}",
    en: "qualityPrior must be between 0 and 1: {id}",
  },
  "api.config.openaiShellLocked": {
    tr: "OpenAI uyumlu sağlayıcı listesi kabuk ortamında (YS_OPENAI_PROVIDERS) tanımlı; panelden değiştirilemez.",
    en: "OpenAI-compatible providers are defined via YS_OPENAI_PROVIDERS in the shell and are read-only in the panel.",
  },
  "api.config.openaiUnknownInstance": {
    tr: "Kayıtlı OpenAI uyumlu sağlayıcı bulunamadı: {id}",
    en: "Configured OpenAI-compatible provider instance not found: {id}",
  },
  "api.badStage": { tr: "Geçersiz aşama: {stage}", en: "Invalid stage: {stage}" },
  "api.badGate": { tr: "Geçersiz onay kapısı: {gate}", en: "Invalid approval gate: {gate}" },
  "api.preview.draftBelow": {
    tr: "Kalite barajını geçemeyen sahneler var ({scenes}); yine de onaylamak için force: true gönderin",
    en: "Scenes below the quality bar ({scenes}); pass force: true to approve anyway",
  },
  "api.approve.missingTarget": {
    tr: "Onay kapısı (gate) veya aday seçimi (entityId ve index) gerekli",
    en: "An approval gate or candidate selection (entityId and index) is required",
  },
  "api.approve.missingIndex": {
    tr: "Aday seçimi için geçerli bir sıra numarası (index) gerekli",
    en: "A valid candidate index is required for candidate selection",
  },
} as const;
