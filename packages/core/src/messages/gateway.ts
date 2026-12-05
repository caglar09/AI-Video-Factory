/**
 * gateway mesajları (bkz. ./index.ts): sağlayıcı ve ajan hataları, devre dışı sağlayıcı nedenleri.
 * Türkçeleri önceki düz hata metinleriyle birebir aynıdır (günlük, CLI ve hata eşlemesi bunlara bakar).
 */
export const GATEWAY_MESSAGES = {
  // Düz metni (eski çağrı, sağlayıcının kendi hata metni) çevrilebilir hataya sarar.
  "gw.codex.prompt": { tr: "Codex görsel üretimi için geçerli bir istem gerekli", en: "Codex image generation requires a valid prompt" },
  "gw.codex.refs": { tr: "Codex için 1 ila 4 referans görsel gerekli", en: "Codex requires 1 to 4 reference images" },
  "gw.codex.refSize": { tr: "Codex referans görsel boyutu geçersiz", en: "Codex reference image size is invalid" },
  "gw.codex.refFormat": { tr: "Codex referans görsel biçimi geçersiz", en: "Codex reference image format is invalid" },
  "gw.text": { tr: "{text}", en: "{text}" },
  // Liste birleştirme: iç içe mesajlar dil korunarak birleşsin diye.
  "gw.join.pipe": { tr: "{a} | {b}", en: "{a} | {b}" },
  "gw.join.semi": { tr: "{a}; {b}", en: "{a}; {b}" },
  "gw.failure": { tr: "{provider}: {error}", en: "{provider}: {error}" },
  "gw.allFailed": { tr: "Tüm sağlayıcılar başarısız: {list}", en: "All providers failed: {list}" },
  "gw.noProvider": {
    tr: '"{capability}" ({quality}, {tier}) için uygun sağlayıcı yok',
    en: 'No suitable provider for "{capability}" ({quality}, {tier})',
  },
  "gw.budget": {
    tr: "Bölüm {episode} bütçe tavanını aşacak; onay gerekli",
    en: "Episode {episode} would exceed its budget cap; approval needed",
  },
  "gw.budget.failed": {
    tr: "Bölüm {episode} bütçe tavanını aşacak; onay gerekli (başarısız: {list})",
    en: "Episode {episode} would exceed its budget cap; approval needed (failed: {list})",
  },
  "gw.noFiles": { tr: "Sağlayıcı dosya döndürmedi", en: "Provider returned no files" },
  "gw.http": { tr: "HTTP {status} {url}: {body}", en: "HTTP {status} {url}: {body}" },
  "gw.timeout.request": { tr: "İstek zaman aşımı ({ms} ms): {url}", en: "Request timed out ({ms} ms): {url}" },
  "gw.timeout.poll": { tr: "Zaman aşımı ({ms} ms)", en: "Timed out ({ms} ms)" },
  "gw.submitted": { tr: "gönderilmiş iş başarısız ({job}): {error}", en: "submitted job failed ({job}): {error}" },
  "gw.fal.nsfw": {
    tr: "fal güvenlik filtresi {n} görseli işaretledi (siyah görsel)",
    en: "fal safety filter flagged {n} image(s) (black image)",
  },
  "gw.fal.failed": { tr: "fal {type}: {error}", en: "fal {type}: {error}" },
  "gw.fal.errorType": { tr: "hata", en: "error" },
  "gw.fal.contentRejected": { tr: "fal içerik reddi: {body}", en: "fal content rejection: {body}" },
  "gw.noDetails": { tr: "ayrıntı yok", en: "no details" },
  "gw.noReason": { tr: "neden yok", en: "no reason" },
  "gw.unknown": { tr: "bilinmiyor", en: "unknown" },
  "gw.gemini.blocked": { tr: "Gemini engelledi: {reason}", en: "Gemini blocked: {reason}" },
  "gw.gemini.noImage": { tr: "Gemini görsel döndürmedi ({reason})", en: "Gemini returned no image ({reason})" },
  "gw.gemini.noImageText": {
    tr: "Gemini görsel döndürmedi ({reason}): {text}",
    en: "Gemini returned no image ({reason}): {text}",
  },
  "gw.gemini.noAudio": { tr: "Gemini TTS ses döndürmedi", en: "Gemini TTS returned no audio" },
  "gw.veo.error": { tr: "Veo: {error}", en: "Veo: {error}" },
  "gw.veo.noVideo": { tr: "Veo video döndürmedi: {reasons}", en: "Veo returned no video: {reasons}" },
  "gw.comfy.error": { tr: "ComfyUI hata: {detail}", en: "ComfyUI error: {detail}" },
  "gw.eleven.missing": { tr: "ElevenLabs TTS için voiceId ve text gerekli", en: "ElevenLabs TTS requires voiceId and text" },
  "gw.stt.missing": { tr: "Konuşmadan metin için ses dosyası (source_audio) gerekli", en: "Speech to text requires an audio file (source_audio)" },
  "gw.say.nonDarwin": {
    tr: "macOS say TTS yalnızca macOS (darwin) üzerinde çalışır (mevcut: {platform})",
    en: "macOS say TTS only runs on macOS (darwin) (current: {platform})",
  },
  "gw.say.missingText": { tr: "macOS say TTS için metin gerekli", en: "macOS say TTS requires text" },
  "gw.say.badVoice": { tr: "Geçersiz macOS say ses adı: {voice}", en: "Invalid macOS say voice name: {voice}" },
  "gw.say.badRate": {
    tr: "Geçersiz YS_SAY_RATE değeri ({rate}); {min}-{max} arası olmalı",
    en: "Invalid YS_SAY_RATE value ({rate}); must be between {min} and {max}",
  },
  "gw.say.notFound": { tr: "macOS say komutu bulunamadı", en: "macOS say command not found" },
  "gw.say.unknownVoice": { tr: "Bilinmeyen macOS say sesi: {voice}", en: "Unknown macOS say voice: {voice}" },
  "gw.say.failed": { tr: "macOS say başarısız: {detail}", en: "macOS say failed: {detail}" },
  "gw.say.ffmpegMissing": {
    tr: "ffmpeg bulunamadı: ses dönüşümü için FFmpeg'i kurun ve PATH'e ekleyin",
    en: "ffmpeg not found: install FFmpeg and add it to PATH for audio conversion",
  },
  "gw.say.ffmpegFailed": { tr: "macOS say ses dönüşümü başarısız: {detail}", en: "macOS say audio conversion failed: {detail}" },
  "gw.say.aborted": { tr: "macOS say ses üretimi iptal edildi", en: "macOS say speech generation aborted" },
  "gw.say.timeout": { tr: "macOS say ses üretimi zaman aşımına uğradı", en: "macOS say speech generation timed out" },

  // Kurulmayan sağlayıcılar (Fiyatlar sayfası, CLI).
  "gw.skip.comfyFile": { tr: "comfy:{id} (workflow dosyası yok: {file})", en: "comfy:{id} (workflow file missing: {file})" },
  "gw.skip.comfy": { tr: "comfy:* (COMFYUI_URL veya manifest.json yok)", en: "comfy:* (no COMFYUI_URL or manifest.json)" },
  "gw.skip.whisper": { tr: "local:whisper (YS_WHISPER veya YS_WHISPER_MODEL yok)", en: "local:whisper (no YS_WHISPER or YS_WHISPER_MODEL)" },
  "gw.skip.unverified": {
    tr: "{id} (doğrulanmadı; FAL_ENABLE_UNVERIFIED=1 ile aç)",
    en: "{id} (unverified; enable with FAL_ENABLE_UNVERIFIED=1)",
  },
  "gw.omniroute.noImage": { tr: "OmniRoute görsel döndürmedi ({reason})", en: "OmniRoute returned no image ({reason})" },
  "gw.skip.omniroute": {
    tr: "omniroute:* (OMNIROUTE_IMAGE_MODEL yok)",
    en: "omniroute:* (no OMNIROUTE_IMAGE_MODEL)",
  },
  "gw.skip.omnirouteI2I": { tr: "OmniRoute i2i doğrulanmadı ve kapalı (OMNIROUTE_I2I_ENABLED=1 ile yalnızca açıkça etkinleştirilir)", en: "OmniRoute i2i is unverified and disabled (enable explicitly with OMNIROUTE_I2I_ENABLED=1)" },
  "gw.skip.codexImage": { tr: "cli-image:codex (kapalı; YS_IMAGE_CLI=codex ile aç)", en: "cli-image:codex (disabled; enable with YS_IMAGE_CLI=codex)" },
  "gw.skip.say": { tr: "local:say (kapalı; YS_TTS_LOCAL=say ile aç)", en: "local:say (disabled; enable with YS_TTS_LOCAL=say)" },
  "gw.skip.sayUnknown": {
    tr: "local:say (bilinmeyen YS_TTS_LOCAL değeri: {value}; desteklenen: say)",
    en: "local:say (unknown YS_TTS_LOCAL value: {value}; supported: say)",
  },
  "gw.skip.sayDarwin": {
    tr: "local:say (yalnızca macOS üzerinde çalışır; mevcut: {platform})",
    en: "local:say (macOS only; current: {platform})",
  },
  "gw.skip.noKey": { tr: "{scope} ({key} yok)", en: "{scope} (no {key})" },
  "gw.omni.error": { tr: "Gemini Omni hatası: {error}", en: "Gemini Omni error: {error}" },
  "gw.omni.noVideo": { tr: "Gemini Omni video döndürmedi (durum: {status})", en: "Gemini Omni returned no video (status: {status})" },
  "gw.omni.badUri": { tr: "Gemini Omni dosya adresi tanınmadı: {uri}", en: "Unrecognised Gemini Omni file URI: {uri}" },
  "gw.omni.fileFailed": { tr: "Gemini Omni videosu işlenemedi ({name})", en: "Gemini Omni video failed to process ({name})" },
  "gw.skip.omni": {
    tr: "gemini:omni-video (doğrulanmadı; GEMINI_OMNI_VIDEO=1 ile aç)",
    en: "gemini:omni-video (unverified; enable with GEMINI_OMNI_VIDEO=1)",
  },
  "gw.skip.veoShutDown": {
    tr: "gemini:veo ({model} Gemini API'de kapatıldı; yerine gemini-omni-1.1-flash öneriliyor)",
    en: "gemini:veo ({model} was shut down on the Gemini API; gemini-omni-1.1-flash is the suggested replacement)",
  },
  "gw.skip.veo": {
    tr: "gemini:veo (veo-3.1-generate-preview kapandı; GEMINI_VEO_MODEL ile aç, doğrulanmadı)",
    en: "gemini:veo (veo-3.1-generate-preview was shut down; enable with GEMINI_VEO_MODEL, unverified)",
  },

  // Ajan (Claude) hataları.
  "agent.timeout": { tr: "{agent}: {sec} sn içinde bitmedi", en: "{agent}: did not finish within {sec} s" },
  "agent.noResult": { tr: "{agent}: sonuç mesajı gelmedi", en: "{agent}: no result message received" },
  "agent.failed": { tr: "{agent}: {subtype}{detail} (maliyet ${cost})", en: "{agent}: {subtype}{detail} (cost ${cost})" },
  "agent.apiError": { tr: "{agent}: API hatası{status}: {result}", en: "{agent}: API error{status}: {result}" },
  "agent.schema": { tr: "{agent}: şemaya uymayan çıktı: {detail}", en: "{agent}: output does not match the schema: {detail}" },
  "agent.acpMissing": { tr: "{agent}: ACP ajanı \"{backend}\" tanımlı değil (Modeller sayfası)", en: "{agent}: ACP agent \"{backend}\" is not set up (Models page)" },
  "agent.acpNoImages": { tr: "{agent}: {backend} görsel kabul etmiyor; bu ajan için görsel alan bir model seçin", en: "{agent}: {backend} does not accept images; pick a model that does for this agent" },
  "agent.modelOverrideInvalid": { tr: "{agent}: seçilen ajan modeli katalogda izinli değil", en: "{agent}: selected agent model is not allowed by the catalog" },
  "agent.acpStop": { tr: "{agent}: ACP turu bitmeden durdu ({reason})", en: "{agent}: the ACP turn stopped early ({reason})" },
  "agent.acpError": { tr: "{agent} ({backend}/{model}): ACP hatası: {detail}", en: "{agent} ({backend}/{model}): ACP error: {detail}" },
  "agent.acpTool": { tr: "{agent}: ACP ajanı araç kullanmaya kalktı ({title}), çağrı kesildi", en: "{agent}: the ACP agent started using a tool ({title}), the call was stopped" },

  // Sıfır maliyetli sağlayıcı/araç yoklama (probe) mesajları.
  "probe.unknown": { tr: "Bilinmeyen test hedefi: {target}", en: "Unknown probe target: {target}" },
  "probe.versionOk": { tr: "Hazır (sürüm {version})", en: "Ready (version {version})" },
  "probe.toolMissing": { tr: "Komut bulunamadı veya çalıştırılamadı", en: "Command not found or could not run" },
  "probe.sayVoices": { tr: "macOS say hazır ({count} ses bulundu)", en: "macOS say ready ({count} voices found)" },
  "probe.whisperReady": { tr: "whisper.cpp ikilisi ve model dosyası hazır", en: "whisper.cpp binary and model file ready" },
  "probe.whisperBadPath": { tr: "whisper ikilisi veya model dosyası okunamıyor", en: "whisper binary or model file is not readable" },
  "probe.httpOk": { tr: "Bağlantı başarılı (HTTP {status})", en: "Connected successfully (HTTP {status})" },
  "probe.httpFail": { tr: "Bağlanılamadı ({detail})", en: "Connection failed ({detail})" },
  "probe.elevenlabsOk": { tr: "ElevenLabs hazır ({plan}, kalan {remaining} karakter)", en: "ElevenLabs ready ({plan}, {remaining} chars remaining)" },
  "probe.geminiOk": { tr: "Gemini API hazır ({count} model listelendi)", en: "Gemini API ready ({count} models listed)" },
  "probe.falLocal": { tr: "FAL_KEY kayıtlı. fal ücretsiz test ucu sunmadığından canlı istek atılmadı.", en: "FAL_KEY is set. fal has no free verification endpoint, so no live request was sent." },
  "probe.anthropicKey": { tr: "ANTHROPIC_API_KEY kayıtlı (ücretli çağrı yapılmadı).", en: "ANTHROPIC_API_KEY is set (no paid request sent)." },
  "probe.browserOk": { tr: "Tarayıcı çalıştırılabilir dosyası hazır", en: "Browser executable is ready" },
  "probe.browserDefault": { tr: "Özel yol yok; Remotion yerleşik headless tarayıcısı kullanılacak.", en: "No custom path set; Remotion bundled headless browser will be used." },
  "agent.acpSpawn": { tr: "{agent}: ACP ajanı başlatılamadı, komut bulunamadı: {command}", en: "{agent}: could not start the ACP agent, command not found: {command}" },
  "err.ledger.changed": { tr: "Maliyet defteri okuma sırasında değişti; yeniden deneyin", en: "Cost ledger changed during reading; try again" },
} as const;
