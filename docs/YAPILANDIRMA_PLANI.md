# Studio Yapılandırma Merkezi — Mimari ve Uygulama Planı

> Durum: **Onaylandı (2026-12-05) — Faz 1→4 Uygulama** · Branch: `feat/studio-config-center`
> Hedef: Studio içindeki "Ajanlar ve modeller" (`/settings/agents`) sayfasını, `.env` dosyasını elle düzenleme ihtiyacını ortadan kaldıracak şekilde; sağlayıcılar, abonelik/yerel CLI araçları, ACP ajanları, ComfyUI workflow'ları, varsayılan modeller ve çalışma zamanı ayarlarının tek bir yerden yönetildiği kapsamlı bir **Yapılandırma Merkezi**ne dönüştürmek.

---

## 0. Tasarım İlkeleri

1. **Ücretsiz / Abonelik Yolları Birinci Sınıf Vatandaş:** Kullanıcıların büyük çoğunluğu ücretli API anahtarı olmadan (`acp:agy`, `acp:codex`, `acp:opencode`, `cli-image:codex`, `local:say`, `local:whisper`, `omniroute`, yerel `comfyui`) çalışır. Panel bu yolları gizli ek seçenekler değil, ana kurulum ve tek tıkla etkinleştirme akışı olarak sunar.
2. **Sıfır Ücretli Test Çağrısı:** Paneldeki hiçbir "Bağlantıyı Test Et" veya "Keşfet" işlemi LLM prompt'u, görsel, video veya ses üretimi tetiklemez; yalnızca binary varlığı/sürümü, yerel dosya erişimi veya ücretsiz metadata/sağlık uç noktaları sorgulanır.
3. **Tek Doğruluk Kaynağı & Çoğaltma Yok:** Global yapılandırma (`settings/config.json`, `settings/models.json`, `settings/acp.json`) tüm CLI ve Studio işlerinin varsayılanını belirler. Faz 10'daki iş başına seçici (`apps/studio/src/ui/model-picker.tsx`) yalnızca "Otomatik (global varsayılan)" üzerine tek seferlik geçersiz kılma (override) uygular.
4. **Güvenlik Sınırları Korunur:** `YS_ACP_COMMANDS` sunucu tarafı izin listesi panelden değiştirilemez; yerel ComfyUI/OmniRoute adresleri SSRF'e karşı doğrulanır; varsa API anahtarları hiçbir GET yanıtına, günlüğe veya hataya sızmaz.
5. **Türkçe ve İngilizce Eşitliği + %100 Test Kapsamı:** Tüm Studio ve hata metinleri TR+EN tanımlanır; tüm testler sahte `fetch` / `spawn` / geçici dizinlerle çalışır.

---

## 1. Mevcut Ortam Değişkeni ve Ayar Envanteri

Aşağıdaki envanter kod tabanında gerçekten okunan tüm değişkenleri ve dosya ayarlarını kapsar.

### 1.1 Medya Sağlayıcıları (`packages/media-gateway/src/registry.ts` ve `providers/*`)

| Değişken / Ayar | Okunduğu Yer | Varsayılan | Gizli mi? | Çalışma Zamanı Etkisi |
|---|---|---|---|---|
| `YS_IMAGE_CLI` | `registry.ts:62,219` (`codex` değeri) | Kapalı | Hayır | Sonraki `createProvidersFromEnv` / iş (`startJob`) |
| `CODEX_HOME` | `codex-cli-image.ts:114`, `acp-settings.ts:10` | `~/.codex` | Hayır | Anında (dosya yolu okunurken) |
| `COMFYUI_URL` | `registry.ts:66,74`, `doctor.ts:79,83` | Yok (`.env.example`: `http://127.0.0.1:8188`) | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `FAL_KEY` | `registry.ts:81,84`, `doctor.ts:71` | Yok | **Evet** | Sonraki `createProvidersFromEnv` / iş |
| `FAL_ENABLE_UNVERIFIED` | `registry.ts:82` (`"1"` ise açık) | `"0"` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_API_KEY` | `registry.ts:92-93`, `doctor.ts:72` | Yok | **Evet** | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_IMAGE_MODEL` | `registry.ts:97` | `gemini-3-pro-image` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_IMAGE_FAST_MODEL` | `registry.ts:117` | `gemini-3.1-flash-image` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_IMAGE_CHEAP_MODEL` | `registry.ts:105` | `gemini-nano-banana-2.1` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_TTS_MODEL` | `registry.ts:125` | `gemini-3.8-flash-tts` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_OMNI_VIDEO` | `registry.ts:139` (`"1"` ise açık) | Kapalı | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_OMNI_MODEL` | `registry.ts:143` | `gemini-omni-1.1-flash` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `GEMINI_VEO_MODEL` | `registry.ts:155-161` | Kapalı | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `ELEVENLABS_API_KEY` | `registry.ts:181-186`, `doctor.ts:73` | Yok | **Evet** | Sonraki `createProvidersFromEnv` / iş |
| `ELEVENLABS_TTS_MODEL` | `registry.ts:183` | `eleven_v3` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `ELEVENLABS_MUSIC_MODEL` | `registry.ts:185` | `music_v1` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `ELEVENLABS_STT_MODEL` | `registry.ts:186` | `scribe_v1` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `OMNIROUTE_IMAGE_MODEL` | `registry.ts:193,197,205`, `doctor.ts:75` | Yok | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `OMNIROUTE_URL` | `registry.ts:196,204` | `http://localhost:20128` | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `OMNIROUTE_KEY` | `registry.ts:198,206` | Yok | **Evet** | Sonraki `createProvidersFromEnv` / iş |
| `OMNIROUTE_I2I_ENABLED` | `registry.ts:201` (`"1"` ise açık) | Kapalı | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `YS_WHISPER` | `registry.ts:216` (`whisper-cli` yolu) | Yok | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `YS_WHISPER_MODEL` | `registry.ts:216` (ggml `.bin` yolu) | Yok | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `YS_TTS_LOCAL` | `registry.ts:222-226` (`say` değeri) | Kapalı | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `YS_SAY_VOICE` | `registry.ts:226`, `say-tts.ts:26` | `Samantha` (en) / `Yelda` (tr) | Hayır | Sonraki `createProvidersFromEnv` / iş |
| `YS_SAY_RATE` | `registry.ts:226`, `say-tts.ts:28` | Sistem varsayılanı (80–400 wpm) | Hayır | Sonraki `createProvidersFromEnv` / iş |

### 1.2 Ajanlar, LLM ve ACP (`packages/agents/src/*`, `packages/pipeline/src/settings.ts`)

| Değişken / Ayar | Okunduğu Yer | Varsayılan | Gizli mi? | Çalışma Zamanı Etkisi |
|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | Claude Agent SDK (alt süreç) + `doctor.ts:74` | Yok (Claude Code Max aboneliği) | **Evet** | Sonraki ajan çağrısı / iş |
| `YS_MODEL_CREATIVE` | `agents/runner.ts:12` | `claude-opus-5-5` | Hayır | Anında (`models()` her çağrıda okur) |
| `YS_MODEL_FAST` | `agents/runner.ts:13` | `claude-sonnet-5-5` | Hayır | Anında (`models()` her çağrıda okur) |
| `YS_MODEL_CHEAP` | `agents/runner.ts:14` | `claude-haiku-5-5` | Hayır | Anında (`models()` her çağrıda okur) |
| `YS_AGENT_TIMEOUT_MS` | `agents/runner.ts:83` | `600000` (min `10000`) | Hayır | Anında (fonksiyon çağrı anında okur) |
| `YS_CLAUDE_CONCURRENCY` | `agents/runner.ts:148` | `4` (min `1`) | Hayır | Süreç başlangıcında sabit (`const MAX_CLAUDE`) — yeni iş (`startJob`) veya Studio yeniden başlatma |
| `YS_ACP_COMMANDS` | `pipeline/settings.ts:12` | `""` | Hayır (Güven sınırı) | Her `allowedAcpCommands()` çağrısı (yalnızca sunucu env'i!) |
| `settings/models.json` | `pipeline/settings.ts:4` | `{}` | Hayır | Sonraki pipeline/iş çalıştırması |
| `settings/acp.json` | `pipeline/settings.ts:5` | `{ backends: [] }` | Hayır | Sonraki keşif veya ajan çağrısı |

### 1.3 Render, Video ve Yerel Araçlar (`packages/video/src/render.ts`, `packages/pipeline/src/*`, `apps/studio/*`)

| Değişken / Ayar | Okunduğu Yer | Varsayılan | Gizli mi? | Çalışma Zamanı Etkisi |
|---|---|---|---|---|
| `YS_RENDER_GL` | `video/render.ts:76` | `angle` (`angle`, `swangle`, `egl`, `swiftshader`, `vulkan`, `angle-egl`) | Hayır | Sonraki render / iş |
| `YS_BROWSER_EXECUTABLE` | `video/render.ts:86`, `doctor.ts:45` | Remotion `headless-shell` | Hayır | Sonraki render / iş |
| `YS_RENDER_LOCK` | `video/render-lock.ts` | `<tmpdir>/ys-render.lock` | Hayır | Süreç başlangıcı (`const RENDER_LOCK`) — yeni iş / yeniden başlatma |
| `YS_MANIM` | `pipeline/manim.ts:170`, `doctor.ts:59` | `.data/tools/manim-venv/...` | Hayır | Sonraki Manim board render |
| `YS_LATEX_BIN` | `pipeline/manim.ts:177`, `doctor.ts:62` | Windows MiKTeX veya `PATH` | Hayır | Sonraki Manim board render |
| `YS_YTDLP` | `pipeline/youtube-media.ts:21` | `yt-dlp` | Hayır | Sonraki YouTube indirme |
| `YS_YOUTUBE_MAX_MIN` | `pipeline/youtube.ts:50` | `YOUTUBE.maxMin` | Hayır | Anında (fonksiyon çağrı anında okur) |
| `YS_FOOTAGE_MAX_MB` | `studio/next.config.ts:8`, `api/footage/route.ts:8` | `1024` | Hayır | API route anında; `next.config.ts` server restart gerektirir |

### 1.4 Depo, Defter, Altyapı ve Stüdyo Güvenliği (Bootstrap — Panelden Değiştirilmez)

> [!IMPORTANT]
> Bu grup **bootstrap** ayarlarıdır: Studio ve CLI, `AssetStore` ve `CostLedger`'ı açmadan önce bunlara ihtiyaç duyar. Panelden düzenlenemezler; yalnızca mevcut durum ve kaynak olarak salt-okunur gösterilirler.

| Değişken | Okunduğu Yer | Varsayılan | Gizli mi? | Not |
|---|---|---|---|---|
| `YS_ROOT` | `studio/lib/server.ts:24` | `<cwd>/../..` | Hayır | Stüdyo yeniden başlatma gerekir |
| `YS_WORK_DIR` | `worker/context.ts:34` | `.data/episodes` | Hayır | Worker yeniden başlatma gerekir |
| `STORE` | `storage/index.ts:269` | `fs` (`.data/assets`) | Hayır | Yeniden başlatma gerekir |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | `storage/index.ts:273-277` | Yerel RustFS | **Evet** (`S3_SECRET_*`) | Yeniden başlatma gerekir |
| `LEDGER`, `DATABASE_URL` | `studio/lib/server.ts:53`, `cli/index.ts:131`, `worker/context.ts:23` | `jsonl` (`.data/ledger.jsonl`) | **Evet** (`DATABASE_URL` parola içerebilir) | Yeniden başlatma gerekir |
| `REDIS_URL`, `TRIGGER_PROJECT_REF` | `.env.example`, `worker/trigger.config.ts:7` | — | Kısmen | Worker altyapısı |
| `YS_STUDIO_HOSTS` | `studio/src/proxy.ts:26` | Yalnızca loopback | Hayır (Güvenlik) | Her istekte okunur ama güvenlik gereği yalnızca sunucu env'inde kalır |
| `YS_UPDATE_CHECK` | `studio/lib/update.ts:34` | `"1"` (etkin; `"0"` kapatır) | Hayır | Panelden `config.json` ile yönetilebilir (bkz. §2) |

### 1.5 Mevcut Mimarideki Önemli Tespit: Studio `catalog()` Önbelleği

`apps/studio/src/lib/server.ts` içinde `init()` fonksiyonu `globalThis.__ys` tekil nesnesini (singleton) bir kez kurar ve `providers` ile `skipped` listelerini bellekte dondurur. Bu nedenle panelden bir sağlayıcı açıldığında `/api/model-options`, `/settings/pricing` ve yeni iş doğrulamalarının güncel sağlayıcıları görebilmesi için **`reloadCatalog()`** mekanizması eklenmelidir (Studio içindeki `jobs` ve `store` bozulmadan sadece `providers`, `skipped` ve `quotas` yenilenir).

---

## 2. Sayfa Tasarımı: Birleşik Yapılandırma Merkezi

### 2.1 Rotalar ve Navigasyon

- Mevcut `/settings/agents` sayfası (ve menüdeki `nav.models` bağlantısı) korunur; başlık **"Yapılandırma Merkezi"** (veya **"Ajanlar ve Sağlayıcılar"**) olarak genişletilir. Eski `/settings` yönlendirmesi (`/settings` → `/settings/agents`) bozulmaz.
- Sayfa üstünde **iki özet katmanı** bulunur:
  1. **Sistem Hazırlık Özeti & Hızlı Başlangıç:** Eksik veya kapalı sağlayıcı uyarılarının canlı özeti (mevcut `skipped` nedenleri), "Ücretsiz/Abonelik Yollarıyla Başla" hızlı eylem çubuğu (`codex` görsel, macOS `say`, `acp:agy`/`acp:codex` tek tıkla açma).
  2. **Yetenek / Alan Bazlı Sekmeler** (URL hash veya `?tab=` destekli, tek istemci bileşeni içinde hızlı geçiş):
     - **Görsel** (`t2i`, `i2i_multiref`, `upscale_image`, `depth`)
     - **Video** (`i2v`, `t2v`, `first_last_frame`, `ref2v`, `extend`)
     - **Ses & Konuşma (TTS / STT / Müzik / SFX)** (`tts`, `tts_timestamps`, `stt`, `music`, `sfx`)
     - **Ajanlar, LLM & ACP** (katman varsayılanları, limitler, ACP ajanları, rol bazlı model atamaları)
     - **Yerel Araçlar, ComfyUI Workflow'ları & Render** (`comfyui` workflow slotları, `manim`, `latex`, `yt-dlp`, `render GL`, `browser`, `footage/youtube` limitleri)
     - **Altyapı (Salt-Okunur)** (`STORE`, `LEDGER`, `YS_ROOT`, `YS_STUDIO_HOSTS` durumu)

### 2.2 Standart Sağlayıcı Kartı Tasarımı

Her sağlayıcı kartı tek tip bilgi ve eylem sunar:

1. **Kimlik & Ücret Tipi Rozeti:**
   - `Yerel · Ücretsiz` (`comfyui`, `local:say`, `local:whisper`)
   - `Abonelik Kotası` (`cli-image:codex`, `omniroute`, `acp:*`, Claude Code Max)
   - `Ücretli API` (`fal`, `gemini`, `elevenlabs`, `ANTHROPIC_API_KEY`)
2. **Canlı Durum Rozeti:**
   - `Hazır` (yeşil) — aktif ve kurulu adaptörler listelenir (örn. `cli-image:codex`, `elevenlabs:tts`…)
   - `Eksik Yapılandırma` (sarı) — tam olarak neyin eksik olduğu (`workflow dosyası yok: flux2-dev-t2i.json`, `YS_WHISPER_MODEL yok`, `FAL_KEY yok`)
   - `Kapalı` (nötr) — tek tıkla açılabilir
3. **Kontroller:**
   - **Tek Tıkla Aç/Kapa (Toggle):** `YS_IMAGE_CLI=codex`, `YS_TTS_LOCAL=say`, `FAL_ENABLE_UNVERIFIED`, `GEMINI_OMNI_VIDEO`, `OMNIROUTE_I2I_ENABLED`, `YS_UPDATE_CHECK`.
   - **Yapılandırma Alanları:** URL, model seçimi/adı, dosya yolu (`YS_WHISPER`, `YS_WHISPER_MODEL`, `YS_SAY_VOICE`, `YS_SAY_RATE`, `GEMINI_*_MODEL`, `ELEVENLABS_*_MODEL` vb.) ve alan bazlı **"Varsayılana / .env'ye Sıfırla"** düğmesi.
   - **Sıfır Maliyetli "Test Et / Yokla" (Probe) Düğmesi:**

| Sağlayıcı / Araç | Ücretsiz Probe Mekanizması | Ücretli Çağrı Riski |
|---|---|---|
| `cli-image:codex` | `execFile("codex", ["--version"])` + `$CODEX_HOME` kontrolü | **Yok** |
| `local:say` | `platform === "darwin"` + `execFile("say", ["-v", "?"])` ile yüklü ses listesi | **Yok** |
| `local:whisper` | `stat` + `access(X_OK)` (`YS_WHISPER`), `stat` (`YS_WHISPER_MODEL`), `execFile(bin, ["--help"])` | **Yok** |
| `comfyui` | `GET {COMFYUI_URL}/system_stats` (loopback denetimi ile) + workflow JSON varlığı | **Yok** |
| `omniroute` | `GET {OMNIROUTE_URL}/v1/models` (varsa `Authorization` başlığıyla) | **Yok** |
| `elevenlabs` | `GET https://api.elevenlabs.io/v1/user/subscription` (zaten mevcut `quota` ucu) | **Yok** |
| `gemini` | `GET https://generativelanguage.googleapis.com/v1beta/models` (`x-goog-api-key` ile liste) | **Yok** |
| `fal` | Ücretsiz bakiye/doğrulama ucu yoktur → yalnızca key formatı ve yerel kayıt durumu doğrulanır; kullanıcıya açıkça *"fal ücretsiz test ucu sunmaz; üretim çağrısı yapılmadı"* gösterilir | **Yok** |
| `anthropic` | Key yoksa `claude --version`; key varsa yalnızca format kontrolü (mesaj endpoint'i çağrılmaz!) | **Yok** |
| `acp:*` | Mevcut `discoverAcpBackend` (`initialize` + `session/new`, istem gönderilmez) | **Yok** |
| `browser` / `manim` / `latex` / `yt-dlp` | `doctor.ts` ile paylaşılan `stat`/`access`/`--version` kontrolü | **Yok** |

### 2.3 Mevcut Modeller Sayfası ve Faz 10 İş Başına Seçici (`ModelPicker`) ile İlişki

Kod incelemesinde mevcut Faz 10 seçicisi (`apps/studio/src/ui/model-picker.tsx`) ile ilgili iki uyumsuzluk tespit edilmiştir:
1. `apps/studio/src/app/api/model-options/route.ts` sadece `catalog()`'tan sağlayıcıları döner, ancak `settings/models.json` ve `settings/acp.json` değerlerini dönmez; dolayısıyla iş oluşturma formlarında `"Otomatik"` yazarken gerçekte hangi modelin (`acp:agy:...` mı `claude-sonnet-5-5` mı) çalışacağı kullanıcıya görünmez.
2. `apps/studio/src/app/api/projects/[id]/works/route.ts:31` içindeki `AgentModelOverrides` (`packages/core/src/models.ts:166`) yalnızca `MODEL_CHOICES` kabul ederken, `EpisodePipeline.agentOverridesFor` (`packages/pipeline/src/pipeline.ts:402`) hem `MODEL_CHOICES` hem de `acp:...` kabul etmektedir.

**Çözüm (Tekrar Yok):**
- **Yapılandırma Merkezi (`/settings/agents`)** → *Global varsayılanları* (`settings/config.json`, `settings/models.json`, `settings/acp.json`) yönetir.
- **Faz 10 İş Başına Seçici (`apps/studio/src/ui/model-picker.tsx`)** → Değişmeden *tek iş/bölüm geçersiz kılması* (per-run override) olarak kalır; ancak:
  - `/api/model-options` yanıtına o rollerin **etkin global varsayılanı** (`effectiveDefaults: Record<role, model>`) ve keşfedilmiş ACP modelleri eklenir.
  - Seçicide `"Otomatik (global: acp:agy:gemini-4-neon)"` gibi net etiket gösterilir; kullanıcı boş bıraktığında Yapılandırma Merkezi'ndeki seçim kullanılır.
  - Yapılandırma Merkezi'nde yapılan değişiklik anında `reloadCatalog()` tetiklediği için yeni açılan iş formları sayfayı veya sunucuyu yeniden başlatmadan güncel sağlayıcıları görür.

---

## 3. Depolama ve Öncelik Sırası (Storage & Precedence)

### 3.1 Depo Dosyaları

`AssetStore` (`settings/*`) altında yapılandırma temiz şemalarla ayrılır:
- `settings/config.json` — Tüm gizli olmayan yapılandırma (sağlayıcı etkinleştirme bayrakları, modeller, URL'ler, CLI/araç yolları, concurrency/timeout/render ayarları, özel ComfyUI workflow dizini).
- `settings/models.json` — Mevcut ajan rolü → model eşlemeleri (değişmez, geriye uyumlu).
- `settings/acp.json` — Mevcut ACP backend tanımları (değişmez, geriye uyumlu).
- `ROOT/.data/comfy-workflows/` — Kullanıcı tarafından yüklenen veya kopyalanan ComfyUI workflow JSON dosyaları (bkz. §6).
- `ROOT/.data/secrets.json` (yalnızca §4 Seçenek A onaylanırsa) — Kesinlikle `AssetStore` dışında, S3'e yüklenmeyen yerel `0o600` dosya.

### 3.2 Öncelik Sırası (Precedence)

Kullanıcının `.env` dosyasını elle düzenlemeden panelden her şeyi yönetebilmesi, ancak terminal/CI üzerinden verilen tek seferlik komut satırı ortam değişkenlerinin de (`YS_IMAGE_CLI="" pnpm ys ...` gibi) çalışabilmesi gerekir.

Bu nedenle Node 24'ün yerleşik `util.parseEnv` API'si kullanılarak **4 katmanlı net öncelik sırası** önerilir:

1. **Kabuk / Süreç Ortam Değişkeni (`shellEnv`)** — Süreç başlatılmadan önce OS kabuğunda / CI'da açıkça tanımlanmış değişkenler (`.env` yüklenmeden önceki `process.env` anlık görüntüsü). **En yüksek öncelik.**
2. **Studio Panel Yapılandırması (`settings/config.json` + yerel `secrets.json`)** — Panelde açıkça tanımlanmış/değiştirilmiş alanlar. `.env` dosyasını ezer.
3. **`.env` Dosyası** — Başlangıçta `parseEnv` ile okunan proje `.env` değerleri. Panelde bir alan "Varsayılana / .env'ye döndür" ile temizlendiğinde bu katman yeniden etkinleşir.
4. **Kod İçi Varsayılanlar** — `registry.ts`, `runner.ts`, `render.ts` içindeki sabit varsayılanlar.

> [!NOTE]
> Mevcut `apps/studio/src/lib/server.ts:49` ve `apps/cli/src/index.ts:138` içindeki `process.loadEnvFile(envFile)` doğrudan `process.env`'yi mutasyona uğratıyordu. Yeni yapıda başlangıçta `shellKeys = new Set(Object.keys(process.env))` kaydedilip `.env` okunacak; böylece `.env`'den gelen bir değerle kabuktan gelen bir değer kesin olarak ayırt edilebilecektir.

### 3.3 CLI Alt Süreçleri ve Worker'ın Ayarları Alması

Studio tüm üretim işlerini `startJob()` (`apps/studio/src/lib/server.ts:133`) üzerinden ayrı bir Node/tsx CLI alt süreci (`apps/cli/src/index.ts`) olarak başlatır. Ayrıca Trigger.dev worker'ı (`apps/worker/src/context.ts`) aynı ortamı kullanır.

- **Önerilen Mekanizma:** Gizli anahtarları veya ayar JSON'unu alt sürece `spawn(..., { env })` veya CLI argümanı ile **geçirmiyoruz** (uzun argümanlar/env sızıntısı ve `ps` riskini önler).
- Bunun yerine paylaşılan `resolveEffectiveEnv({ store, baseEnv, shellKeys, rootDir })` fonksiyonu hem Studio (`catalog()`, `reloadCatalog()`), hem `apps/cli/src/index.ts`, hem `apps/cli/src/doctor.ts`, hem de `apps/worker/src/context.ts` tarafından çağrılır.
- **Bootstrap Sırası:**
  1. `shellEnv` + `.env` ile temel `env` kurulur.
  2. `createStoreFromEnv(env, ...)` ile `store` açılır (`STORE`, `S3_*`, `YS_ROOT` sadece buradan okunur).
  3. `effectiveEnv = await resolveEffectiveEnv({ store, env, shellKeys, rootDir })` çalıştırılır.
  4. `createProvidersFromEnv(effectiveEnv, comfyDir)` ve ajan/render/araç modülleri bu `effectiveEnv` nesnesini kullanır.
  5. `runner.ts` (`YS_MODEL_*`, `YS_AGENT_TIMEOUT_MS`, `YS_CLAUDE_CONCURRENCY`), `render.ts` (`YS_RENDER_GL`, `YS_BROWSER_EXECUTABLE`), `manim.ts` ve `youtube-media.ts` doğrudan `process.env` okumak yerine (geriye uyumlu varsayılanı `process.env` kalarak) `effectiveEnv` parametresi veya `applyRuntimeConfig(effectiveEnv)` üzerinden güncellenir. (Not: `codex-cli-image.ts` sadece belirli güvenli env anahtarlarını alt sürece aktarır; bu whitelist korunur).

---

## 4. Gizli Bilgiler / Secrets Yönetimi (Karar Gerektiren Bölüm)

Kapsanan anahtarlar: `FAL_KEY`, `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `ANTHROPIC_API_KEY`, `OMNIROUTE_KEY`.

### 4.1 Tehdit Modeli ve Riskler

1. **Studio'da Kullanıcı Girişi (Auth) Yok:** `apps/studio/src/proxy.ts` yalnızca `Host` kontrolü (`localhost`, `127.0.0.1`, `[::1]` veya `YS_STUDIO_HOSTS`) ve `Origin`/`sec-fetch-site` + `application/json` denetimi yapar. Parola veya oturum jetonu yoktur.
   - *Risk:* `YS_STUDIO_HOSTS` ile LAN'a açıldığında aynı ağdaki herhangi bir kişi, ya da kullanıcının makinesindeki yetkisiz bir yerel süreç Studio API'sini çağırabilir.
2. **Uzak Depolama (`STORE=s3`):** Eğer `STORE=s3` (Cloudflare R2 veya RustFS) etkinse, `AssetStore.putJson("settings/...", ...)` çağrısı veriyi uzak nesne deposuna gönderir! API anahtarları **asla** `AssetStore` (`S3`) üzerine yazılmamalıdır.
3. **Log / Hata / İstemci Sızıntısı:** Yanlışlıkla `GET` ile geri dönülen bir anahtar, veya bir hata mesajında geçen `x-api-key` / URL query tarayıcı belleğine ve disk loglarına düşebilir.

### 4.2 Seçenekler

| Seçenek | Nasıl Çalışır? | Artıları | Eksileri / Riskler |
|---|---|---|---|
| **Seçenek A (Önerilen): Yalnızca Yerel `secrets.json` (`0o600`, Write-Only API) + İsteğe Bağlı Devre Dışı Bırakma** | Anahtarlar `AssetStore` yerine doğrudan yerel diskte `ROOT/.data/secrets.json` dosyasına atomik ve `0o600` izinle yazılır (`.data/` zaten `.gitignore` içinde). `GET` API'si **asla** anahtar metnini (maskelenmiş son 4 hane dahil!) döndürmez; yalnızca `{ configured: boolean, source: "shell" \| "panel" \| "dotenv" \| "none" }` döner. `PUT` veya `DELETE` ile yazılır/silinir. `YS_STUDIO_ALLOW_SECRETS=0` ile tamamen kapatılabilir. | `.env` düzenlemeden tam panel deneyimi; S3'e asla sızmaz; GET ile okunamaz (XSS/yerel tarama riski düşer); `redactSecrets` ile uyumlu. | Yerel makinedeki aynı kullanıcı hesabıyla çalışan başka bir süreç `.data/secrets.json` dosyasını okuyabilir (`.env` ile aynı yerel tehdit modeli). |
| **Seçenek B: Panelde Anahtar Hiç Saklanmasın (Yalnızca `.env` / Kabuk)** | API anahtarı giriş kutuları panelde olmaz. Panel yalnızca her anahtar için `Tanımlı (kaynak: .env)` veya `Eksik` durumunu ve `.env`'ye eklenecek satır adını gösterir. Diğer tüm ayarlar (`codex`, `say`, `whisper`, `comfyui`, modeller) panelden yönetilir. | Sıfır ek gizli dosya; no-auth Studio üzerinden anahtar yazma/ezme yüzeyi sıfır. | Ücretli sağlayıcı anahtarlarını eklemek/değiştirmek için yine `.env` dosyasını metin editörüyle açmak gerekir. |
| **Seçenek C: `.env` Dosyasına Geri Yazma** | Panel `.env` dosyasını okuyup satır güncelleyerek diske yazar. | Tek dosya kalır. | Yorum satırlarını bozma, eşzamanlı yazma yarış durumu, git/editör çakışması ve anahtarları `.env` parser kenar durumlarına maruz bırakma riski yüksek. |

**Öneri:** **Seçenek A** (yerel `ROOT/.data/secrets.json`, `0o600`, tamamen write-only API — ne tam anahtar ne de son 4 karakter döner; ek olarak `YS_STUDIO_HOSTS` aktif/uzak erişim varsa uyarı banner'ı ve `YS_STUDIO_ALLOW_SECRETS=0` ile Seçenek B moduna düşebilme imkânı). Seçenek A'da mevcut `redactSecrets()` kurallarına (`packages/core/src/redact.ts`) ek olarak bellekte tutulan tüm aktif anahtar değerleri için çalışma anı gizleme (exact-value redaction) eklenebilir; böylece standart `sk-` öneki taşımayan anahtarlar bile (örn. bazı fal/OmniRoute anahtarları) log veya hata mesajlarına sızmaz.

---

## 5. ACP ve Komut Güvenliği

Mevcut `packages/core/src/models.ts` (`acpAllowed`) kritik bir güvenlik garantisi sağlar:
- Yalnızca `ACP_PRESETS` (`agy acp`, `npx -y @zed-industries/codex-acp@0.16.0`, `opencode acp`) veya sunucu ortamındaki `YS_ACP_COMMANDS` ile **komut+argüman olarak birebir eşleşen** komut satırları çalıştırılabilir. `BYPASS` bayrakları (`--yolo`, `--dangerously-skip-permissions`, vb.) her zaman reddedilir.

**Yapılandırma Merkezi Kuralı:**
1. **`YS_ACP_COMMANDS` Panelden Düzenlenemez:** `config.json` şeması `YS_ACP_COMMANDS` alanını kesinlikle **içermez** (`Zod` katmanında reddedilir/atılır). Bu sayede Studio API'sini çağıran hiç kimse yeni bir çalıştırılabilir komut (`sh -c ...` vb.) yetkilendiremez.
2. **Panelde Nasıl Kolaylaştırılır?**
   - Sunucu `YS_ACP_COMMANDS` listesini ayrıştırıp panelde **"Sunucu İzinli ACP Komutları"** olarak salt-okunur listeler; eğer biri henüz `settings/acp.json`'a eklenmemişse kullanıcı tek tıkla **"Ajan olarak ekle"** diyebilir (komut satırı sunucudaki izin listesinden alındığı için manipüle edilemez).
   - `ACP_PRESETS` listesi ihtiyaç duyuldukça kod içinde sürüm sabitlenerek (pinned) güncellenir (ör. resmi `claude-code-acp` varsa aynı şekilde `ACP_PRESETS`'e eklenir).
3. **Diğer İkili Yollar ve URL'ler İçin Güvenlik:**
   - **URL Alanları (`COMFYUI_URL`, `OMNIROUTE_URL`):** Yalnızca `http:` / `https:` şeması, kullanıcı/parola içermemesi ve varsayılan olarak **yalnızca loopback** (`localhost`, `127.0.0.1`, `[::1]`) kabul edilir (mevcut `doctor.ts:84` ile aynı). Ağdaki başka bir GPU makinesindeki ComfyUI için açıkça sunucu ortamında `YS_ALLOW_REMOTE_URLS=1` (veya `YS_STUDIO_HOSTS` benzeri allowlist) gerekir.
   - **Yerel İkili ve Dosya Yolları (`YS_WHISPER`, `YS_WHISPER_MODEL`, `YS_BROWSER_EXECUTABLE`, `YS_MANIM`, `YS_LATEX_BIN`, `YS_YTDLP`, `codex` vb.):**
     - Varsayılan olarak **serbest metin yolu API'den kabul edilmez** (ACP ile aynı garanti: Studio API keyfi bir çalıştırılabilir dosya kaydedemez).
     - Sunucu `PATH` taraması ve bilinen kurulum dizinlerini inceleyerek güvenli aday listesi (`id`, `label`, `path`, `version`) üretir; panel yalnızca bu tespit edilen adaylardan birinin `id`/indeksini seçebilir.
     - Serbest metin dosya yolu **yalnızca** sunucu ortamında açıkça `YS_ALLOW_EXEC_PATHS=1` tanımlandığında (kabuk meta-karakterlerini reddeden `SAFE_PATH` doğrulamasıyla) kabul edilir.
     - İlgili tüm alt süreçler **yalnızca `shell: false`** ve sabit argüman dizileriyle çalıştırılır.

---

## 6. ComfyUI Workflow Yönetimi

### 6.1 Mevcut Durum ve Kısıt
- `packages/media-gateway/comfy-workflows/manifest.json` 6 slot tanımlar:
  - `flux2-dev-t2i` (`flux2-dev-t2i.json`, `t2i`)
  - `flux2-dev-ref` (`flux2-dev-ref.json`, `i2i_multiref`, `maxRefs: 4`)
  - `ltx23-i2v` (`ltx23-i2v.json`, `i2v`, `fps: 24`)
  - `wan22-i2v` (`wan22-i2v.json`, `i2v`, `fps: 16`)
  - `depth` (`depth-anything.json`, `depth`)
  - `upscale-image` (`upscale-image.json`, `upscale_image`)
- Lisanslı/üçüncü parti model workflow'ları repoya dahil edilmediği için bu 6 dosya yok ve her açılışta `skipped` uyarısı üretiliyor.

### 6.2 Tasarım
1. **Ayrılmış Kullanıcı Workflow Klasörü:**
   - `manifest.json` paketin içinde (`DEFAULT_COMFY_DIR`) şablon kataloğu olarak kalır.
   - Kullanıcı workflow dosyaları ise `ROOT/.data/comfy-workflows/<spec.file>` (veya `config.json` içindeki `comfyWorkflowsDir`) altında saklanır; `createProvidersFromEnv` her `spec.file` için önce kullanıcı klasörüne, yoksa `DEFAULT_COMFY_DIR`'e bakar. Böylece `git status` kirlenmez ve `git pull` güncellemeleri kullanıcı dosyalarını ezmez.
2. **Panel Akışı (Lisanslı Dosya Dağıtmadan):**
   - ComfyUI kartının altında 6 slotun her biri tablo olarak gösterilir:
     - Slot ID, yetenek, beklenen dosya adı, gerekli `{{...}}` yer tutucuları (ör. `i2v` için `{{prompt}}`, `{{image_1}}`, `{{frames}}`), mevcut durum (`Kurulu` / `Dosya Eksik`).
     - **"JSON Yükle"** düğmesi: Kullanıcı ComfyUI'dan `Export (API)` ile aldığı `.json` dosyasını tarayıcıdan seçer → sunucu `POST /api/settings/comfy-workflows/[id]` üzerinden alır:
       - Boyut sınırı (ör. max `2 MB`), geçerli JSON nesnesi doğrulaması.
       - ComfyUI API graph doğrulaması: Her düğümün nesne olması, string `class_type` ve nesne `inputs` alanına sahip olması.
       - Yer tutucu analizi: `{{prompt}}`, `{{image_1}}`, `{{frames}}` gibi beklenen yer tutucular eksikse hata vermek yerine açık bir uyarı ("Bu workflow `{{prompt}}` içermiyor; metin yönlendirilemeyebilir") döndürür veya kullanıcıya onaylatır.
       - Dosya adı yalnızca `manifest.json`'daki izinli `spec.file` ile eşleşen güvenli dosya adına yazılır (path traversal imkânsız).
     - **"Yerel Kopyala / Klasör Göster"** veya **"Kaldır"** düğmeleri.
     - **Opsiyonel Ücretsiz Düğüm Kontrolü:** ComfyUI çalışıyorsa, "Test Et" sırasında `GET /object_info` içinden grafikteki `class_type`'ların ComfyUI sunucusunda yüklü olup olmadığı da ücretsiz kontrol edilebilir (eksik custom node'ları baştan yakalamak için).

---

## 7. Fazlandırma, Test Stratejisi ve i18n

### 7.1 Küçük PR'lara Bölünmüş Uygulama Planı

| Faz / PR | Kapsam | Etkilenen Paketler | Tahmini Risk |
|---|---|---|---|
| **Faz 1: Çekirdek Ayar Şeması & Öncelik Motoru** | `ConfigSettings` Zod şeması + redaksiyon yardımcıları; `settings/config.json` okuma/yazma; `resolveEffectiveEnv` (4 katmanlı öncelik); `cli/index.ts`, `cli/doctor.ts`, `worker/context.ts` ve `studio/lib/server.ts` (`reloadCatalog()`) entegrasyonu. Henüz UI ve secret dosyası yok. | `@ys/core`, `@ys/pipeline`, `apps/cli`, `apps/worker`, `apps/studio/src/lib/server.ts` | Düşük-Orta |
| **Faz 2: Secrets, Probe API'leri & ComfyUI Workflow Yükleyici** | `secrets.json` (`0o600`, write-only, S3 hariç) yönetimi (kullanıcı Seçenek A'yı onaylarsa); `/api/settings/config`, `/api/settings/test`, `/api/settings/comfy-workflows/[id]` uç noktaları; zero-cost probe sürücüleri; kullanıcı `comfy-workflows` dizini desteği. | `@ys/core`, `@ys/media-gateway`, `@ys/pipeline`, `apps/studio/src/app/api/settings/*` | Orta |
| **Faz 3: Birleşik Yapılandırma Merkezi UI & Faz 10 Seçici Uyumu** | `/settings/agents` sayfasının sekmeli Yapılandırma Merkezi'ne dönüştürülmesi (sağlayıcı kartları, tek tıkla aç/kapa, test düğmeleri, workflow yükleme, katman/limit ayarları + mevcut `ModelsForm` ve `AcpAgents`); `/api/model-options` + `ui/model-picker.tsx` global varsayılan gösterimi ve `AgentModelOverrides` ACP uyumu. | `apps/studio/src/app/*`, `apps/studio/src/ui/model-picker.tsx`, `apps/studio/src/lib/i18n.ts` | Orta |
| **Faz 4: `doctor` / `setup` Hizalaması & Dokümantasyon** | `pnpm ys doctor` ve `pnpm ys providers` komutlarının `config.json` + `secrets.json` ile tam hizalanması; `README.md` ve `README-TR.md` güncellemesi; `docs/PROJE_PLANI.md` ilgili bölüm güncellemesi. | `apps/cli`, `scripts/setup-checks.mjs`, `README.md`, `README-TR.md`, `docs/` | Düşük |

### 7.2 Test Stratejisi (%100 Kapsam, Sahte Nesneler)

- **Kural:** `pnpm typecheck && pnpm test` ve %100 kapsam korunur; hiçbir test gerçek ağ, gerçek LLM, gerçek ComfyUI/Codex/Whisper ikilisi çağırmaz.
- **Birim & Entegrasyon Testleri:**
  - `packages/core`: `ConfigSettings` validasyonu, `YS_ACP_COMMANDS` enjeksiyon/sızma reddi, `SAFE_PATH` ve loopback URL doğrulamaları, exact-value redaksiyon testleri.
  - `packages/pipeline`: `resolveEffectiveEnv` 4 katman öncelik matrisi (`shell > config/secrets > .env > default`), `secrets.json` `0o600` izin ve S3 store izolasyon testleri, `comfy-workflows` çift dizin çözümlemesi.
  - `apps/studio`: `/api/settings/config` GET'in asla secret sızdırmadığını doğrulayan güvenlik testleri; `/api/settings/test` sahte `fetch` ve sahte `execFile` ile her probe türü; `/api/settings/comfy-workflows/[id]` geçersiz JSON / path traversal / boyut sınırı / geçerli workflow testleri; `reloadCatalog()` yenileme testi; React Testing Library client bileşen testleri.
  - `apps/cli`: CLI alt sürecinin panelden kaydedilen ayarları `process.env` olmadan `store` üzerinden devraldığının doğrulanması.

### 7.3 i18n (TR + EN) ve Dokümantasyon

- Studio dizgilerinin tamamı `apps/studio/src/lib/i18n.ts` içine hem `tr` hem `en` anahtarlarıyla eklenir (sağlayıcı açıklamaları, durum rozetleri, sıfır maliyetli test açıklamaları, hata metinleri, workflow slot ipuçları).
- Çekirdek/Gateway hata ve durum mesajları `packages/core/src/messages/` altına `tr` + `en` olarak eklenir.
- `README.md` ve `README-TR.md` Faz 4'te eşzamanlı güncellenir.

---

## 8. Onaylanan Kararlar (2026-12-05)

Kullanıcı planı aşağıdaki kesin kararlarla onaylamıştır:

1. **API Anahtarlarının Saklanması (Seçenek A — Onaylandı):**
   - Anahtarlar yalnızca yerel `ROOT/.data/secrets.json` dosyasına atomik ve `0o600` izinle yazılır; asla `AssetStore`/S3'e gönderilmez.
   - API tamamen **write-only**'dir: `GET` yanıtları yalnızca `{ configured: boolean, source }` döner (maskelenmiş son 4 hane dahil hiçbir anahtar parçası dönmez).
   - Yüklenen tüm gizli değerler için çalışma anında **exact-value redaction** uygulanır; anahtarlar asla loglara, aktivite kayıtlarına veya hatalara girmez.
   - `YS_STUDIO_ALLOW_SECRETS=0` panel üzerinden secret yönetimini tamamen kapatır; `YS_STUDIO_HOSTS` ayarlıysa Studio sayfasında güvenlik uyarı banner'ı gösterilir.

2. **Öncelik Sırası (Onaylandı):**
   - `Kabuk (shell) env > Studio Paneli (config.json / secrets.json) > .env dosyası > Kod varsayılanları`.
   - Her alan için "Varsayılana / .env'ye döndür" sıfırlama işlemi desteklenir.

3. **Çalıştırılabilir Dosya ve Model Yolları (Değiştirildi — Güvenli Aday Seçimi):**
   - `YS_WHISPER`, `YS_WHISPER_MODEL`, `YS_BROWSER_EXECUTABLE`, `YS_MANIM`, `YS_LATEX_BIN`, `YS_YTDLP`, `codex` vb. için panel yalnızca **sunucu tarafında tespit edilen adaylar** (`PATH` taraması + bilinen kurulum dizinleri) arasından `id`/indeks seçimi yapabilir; API serbest metin yolu kabul etmez.
   - Serbest metin yolu girişi yalnızca sunucu ortamında açıkça `YS_ALLOW_EXEC_PATHS=1` verilmişse açılır.
   - Tüm alt süreç çağrılarında `shell: false` korunur.

4. **Tek Sayfa & Uzak URL Kısıtı (Onaylandı):**
   - Mevcut `/settings/agents` sayfası birleşik "Yapılandırma" merkezine dönüştürülür (eski URL çalışmaya devam eder).
   - `COMFYUI_URL` ve `OMNIROUTE_URL` panelden yalnızca loopback adresler (`localhost`, `127.0.0.1`, `[::1]`) kabul eder; uzak adresler için sunucu ortamında açık `YS_ALLOW_REMOTE_URLS=1` gerekir.

5. **ACP Komut Güvenliği (Onaylandı):**
   - `YS_ACP_COMMANDS` panelden düzenlenemez; sunucudan gelen izinli komutlar salt-okunur listelenir ve tek tıkla "Ajan olarak ekle" sunulur.

---

Görev bazlı yönlendirme (hangi adımda hangi model, sıralı yedekler, terim sözlüğü) için bkz. `docs/MODEL_YAPILANDIRMA_PLANI.md` ve `docs/ARAC_AKIS_HARITASI.md`.
