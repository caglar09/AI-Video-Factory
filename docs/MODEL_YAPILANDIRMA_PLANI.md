# Model yapılandırmasını yeniden tasarlama planı

Durum: **taslak, Caglar'ın onayını bekliyor** (kod yazılmadı, PR açılmadı).
Mockup: `model-routing-mockup.png` (aynı klasör).

## 1. Verdiğin analiz koda ne kadar uyuyor?

Genel yön (sağlayıcı → model → yetenek → görev yönlendirme) doğru ve bizim mimariye uyuyor. Ama analiz sadece tek bir ekrana bakarak yazılmış (kendisi de öyle diyor), bu yüzden birkaç şey zaten var, birkaç şey de bizde farklı çalışıyor.

### Zaten var (yeniden yazmaya gerek yok)

| Analizdeki öneri | Bizdeki karşılığı |
|---|---|
| Capability katalogu | `Capability` enum'u (`packages/core/src/schemas.ts`): t2i, i2i_multiref, i2v, tts, stt, music, llm… |
| ProviderRegistry + Adapters | `createProvidersFromEnv` + `ProviderAdapter` (`packages/media-gateway/src/registry.ts`, `providers/*`) |
| Aynı sağlayıcıdan birden fazla instance | OpenAI uyumlu "örnekler" (`core/src/openai-providers.ts`): chat/t2i/tts/video, fiyat, model listesi, `/v1/models` yoklaması |
| ModelRouter + fallback | `rankProviders` + `HealthTracker` + `gateway.generate` aday listesini sırayla dener (`media-gateway/src/router.ts`, `gateway.ts`) |
| CredentialManager | `settings` + yerel `secrets.json`, write-only, `shell > panel > .env > varsayılan` önceliği (`core/src/config.ts`) |
| Ücretsiz bağlantı testi | `/api/settings/test`, `/probe` |
| UsageTracker | maliyet defteri (ledger) + Maliyetler sayfası |
| İş bazlı override | `providerId` + `agentModels` (work/photo/3D/oyun varlığı/video preset) ve `ModelPicker` |
| Proje bazlı seçim için zemin | işler zaten bir projeye bağlı (`projects/[id]/works`) |
| Üretim profilleri | `BudgetTier` (ultra/economy/standard/premium) + `Quality` zaten var; "Ekonomik/Dengeli/Premium" bunun üstüne oturur, yeni kavram gerekmez |

### Analizin yakaladığı gerçek sorunlar (bizde de var)

1. **Aynı şey 2-3 kez kayıtlı.** Özellikle OmniRoute:
   - `OMNIROUTE_URL / _KEY / _IMAGE_MODEL / _I2I_ENABLED` env alanları → `OmniRouteImageAdapter` (id `omniroute:<model>`),
   - ayrıca "OpenAI uyumlu örnek" şablonu `omniroute` (chat + t2i + tts + video) → `OpenAiCompat*Adapter`,
   - üstüne ACP ajanı (agy/codex).
   Anahtar da iki yerde: `OMNIROUTE_KEY` ve `OPENAI_COMPAT_KEY__OMNIROUTE`. Bu senin "duplication provider girişi" şikayetinin kaynağı.
2. **Gemini / ElevenLabs / fal sabit kodlu.** Gemini'de 3 görsel modeli için 3 ayrı env alanı ve her biri koda gömülü fiyatla ayrı adapter; ElevenLabs'te 4 model alanı. İkinci bir Gemini hesabı veya yeni model eklemek kod değişikliği gerektiriyor.
3. **İki ayrı model sistemi, tek ekranda değil.**
   - LLM/ajanlar: rol → model metni (`settings/models.json`, `core/models.ts`; `claude-*`, `acp:*`, `openai:*`).
   - Görsel/ses/video: gateway'in kalite/maliyet skoruyla otomatik seçimi, istenirse tek `providerId` sabitleme.
   Yapılandırma ekranı da buna göre bölünmüş: env alanları görsel/video/ses sekmelerinde, rol modelleri ayrı bir liste.
4. **"Hangi adımda hangi model?" sorusunun cevabı hiçbir yerde yok.** Roller iç adlarla görünüyor (`vector-designer:prop`, `asset-gate`). Araç formlarındaki `ModelPicker` sadece o işin geçersiz kılmasını gösteriyor; "Otomatik" dediğinde gerçekte ne seçileceği (özellikle medya tarafında, skora göre) görünmüyor ve iş bittikten sonra da hangi modelin kullanıldığı düzgün özetlenmiyor.

### Analizin bizde olduğu gibi uymadığı yerler

- **Birincil/fallback kullanıcı tarafından atanmıyor, skorla otomatik.** Analizdeki "birincil + fallback" modeli bizim `rankProviders` mantığından farklı. Önerim: ikisini birleştirmek. Kullanıcı bir görev için sıralı liste verirse router o sırayı kullanır; verilmezse bugünkü otomatik skor devam eder.
- **"Ücretli fallback izni" bizde yok** (şu an sadece USD tavanı var). Eklenecek, varsayılan kapalı.
- **Ajan profili / system prompt / max iterations / araç izinleri:** ajan talimatları kodda ve kalite kapılarına sıkı bağlı. Kullanıcıya düzenletmek hem riskli hem faydası az; **kapsam dışı** öneriyorum. Ajanlar için ekranda sadece "hangi model, hangi çalışma ortamı (Claude / ACP / OpenAI uyumlu)" yeterli.
- **Dinamik ComfyUI workflow kaydı** ve **özel header / retry politikası**: workflow yükleme zaten var (Faz 2); header/retry ihtiyaç doğarsa sonraya.
- **Video için OpenAI uyumlu endpoint** analizde "sağlayıcıya özgü" deniyor; bizde `/v1/videos/generations` (OmniRoute) adaptörü zaten var, sadece katalogda görünür olması gerek.
- Yorum: `docs/YAPILANDIRMA_PLANI.md` (Faz 1-4) env'i panelden yönetilebilir yaptı ama veri modelini değiştirmedi; bu plan onun üstüne, **veri modelini** düzeltir.

## 2. Hedef mimari (koda dayalı)

Mevcut parçaları yeniden kullanıp iki yeni kayıt ekliyoruz.

```
settings/connections.json   Bağlantı: {id, tür(openai-compat|gemini|fal|elevenlabs|comfyui|cli|acp|local),
                            baseUrl, secretRef, enabled, billing, modeller[]}
   modeller[]               {id, ad, capabilities[], fiyat?, qualityPrior?, enabled, kaynak: keşif|elle}
settings/routing.json       Görev → {sıralı modeller[], ücretliYedek:bool}; profil(tier) ve proje override'ı
```

- **Tek bağlantı kaydı.** OmniRoute bir kez tanımlanır; env alanları ve OpenAI-uyumlu şablon aynı kayda çözülür (okuma anında "shim", eski env çalışmaya devam eder). Gemini/fal/ElevenLabs de bağlantı olur, modeller kaydın içinde listelenir; adaptörler hâlâ aynı sınıflar, sadece listeyi koddan değil katalogdan kurarlar.
- **Model kataloğu.** `/v1/models` ve Gemini model listesi keşfi (ücretsiz yoklama) → katalog; keşif yoksa elle ekleme; capability'ler modele bağlı (bir Gemini modeli hem metin hem görsel analiz için tek kayıt).
- **Görev yönlendirme.** Kullanıcıya iç rol adı yerine görev adı: "Senaryo yazımı" = `story-architect + screenwriter + script-doctor`, "Metinden görsel" = `t2i`, "Seslendirme" = `tts_timestamps`… Görev→rol/capability eşlemesi kodda sabit tablo (yeni `core/src/model-tasks.ts`), böylece yeni ajan eklenince tabloya da eklenir.
- **Çözüm önceliği:** bu iş → proje → profil (tier) → genel → otomatik skor. LLM tarafında `modelFor` zincire genişler; medya tarafında gateway `policy.allow` + sıralama olarak uygulanır. Hepsi tek fonksiyonda: `resolveTaskModels(kind, ctx)`; hem UI hem pipeline aynısını çağırır, böylece **ekranda gösterilen = gerçekte kullanılan**.
- **Gösterim.** Aynı fonksiyon her araç sayfasına "Bu üretim hangi modelleri kullanacak" tablosunu (adım, model, kaynak: genel/proje/bu iş, ücret rozeti, tahmini maliyet) ve iş sonunda "gerçekte ne kullanıldı" (yedeğe düşme dahil, ledger/aktivite kayıtlarından) verir. Mevcut `/api/model-options` bunun için genişletilir.

**Araç akış haritası (yeni):** her aracın hangi adımda ne yaptığı ve hangi modeli kullandığı `ARAC-AKIS-HARITASI.md` içinde. Görev tablosu bu haritadan kurulur: her satırın sade adı, tek cümlelik açıklaması, kullanıldığı araçlar, türü (LLM / medya / yerel kod) ve gerekli yeteneği (ör. görsel okuma) olur. Arayüzde bu açıklamalar Görev Yönlendirme ekranında ve her aracın sayfasındaki adım şeridinde görünür.

## 3. Arayüz (mockup'a bakın)

Ayarlar › Modeller, tek sayfa altı sekme: **Genel Bakış · Bağlantılar · Model Kataloğu · Görev Yönlendirme · Ajanlar/ACP · Kullanım**. Görsel/video/ses sekmeleri kalkar; capability artık filtre. Gelişmiş env alanları ve altyapı "Gelişmiş" altında salt-okunur/ikincil kalır. Her araçta (video, fotoğraf, karakter, oyun varlığı, 3D) tek tip "Model kullanımı" bileşeni: şimdiki dağınık `ModelPicker` yerine.

## 4. Aşamalı plan (her aşama ayrı PR, hepsi `main`'e karşı, sırayla merge)

| # | PR | İçerik | Risk |
|---|---|---|---|
| 1 | Bağlantı + model kataloğu veri modeli | `connections.json` şeması, eski env/OpenAI-instance alanlarını okuma anında birleştiren shim (OmniRoute çiftlemesi biter, tek anahtar), testler. UI değişmez, davranış aynı. | Orta: sağlayıcı id'leri (`omniroute:<model>`) önbellek/ledger'da geçiyor; eski id'ler takma ad olarak çözülür |
| 2 | Katalog keşfi + adaptörlerin katalogdan kurulması | Gemini/ElevenLabs/fal model listeleri katalogdan, `/v1/models` keşfi, capability etiketleri, ikinci Gemini hesabı mümkün | Orta |
| 3 | Görev tablosu + `resolveTaskModels` + yönlendirme depolaması | `model-tasks.ts`, `routing.json`, öncelik zinciri, sıralı yedek, "ücretli yedek" izni, `modelFor` genişlemesi, gateway'e uygulanması | Orta-yüksek (çekirdek) |
| 4 | Yeni Ayarlar › Modeller arayüzü | Altı sekme, Bağlantılar/Katalog/Görev Yönlendirme ekranları, eski sekmelerin taşınması, TR+EN | Orta |
| 5 | Araç sayfalarında model kullanımı | `ModelUsage` bileşeni her aracın formunda, `/api/model-options` genişlemesi, iş sonu "gerçekte kullanılan" özeti, MCP `settings_*` araçlarının güncellenmesi | Düşük-orta |
| 6 | Temizlik + dokümantasyon | Eski env alanlarını "taşındı" olarak işaretleme, `README`/`README-TR`, `YAPILANDIRMA_PLANI.md` güncelleme, CHANGELOG | Düşük |

Tüm aşamalarda kurallar: TR+EN metin, %100 test kapsamı, gerçek sağlayıcı çağrısı yok, bağlantı testi ücretsiz, anahtarlar asla istemciye dönmez.

Göç yolu: eski `settings/config.json`, `models.json`, `acp.json` ve OpenAI-uyumlu örnekler ilk açılışta okunur ve yeni kayıtlara dönüştürülür; yazma yeni kayda gider, eski dosyalar bir sürüm boyunca okunur kalır (geri dönüş mümkün). `shell` env en yüksek öncelik olmaya devam eder.

## 5. Senden istenen kararlar

1. **Planın yönü (bağlantı + katalog + görev yönlendirme) tamam mı?**
2. **Ajan profili/system prompt düzenleme kapsam dışı** olsun mu (önerim: evet).
3. **"Ücretli yedeğe otomatik geç" varsayılanı kapalı** olsun mu (önerim: evet, görev bazında açılabilir).
4. Aşama 1'den başlayıp her PR'ı sırayla merge ederek ilerleyelim mi (önceki yığılmış PR'ların kaybolması yüzünden hepsi `main`'e karşı olacak)?
