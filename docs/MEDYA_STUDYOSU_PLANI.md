# Medya Stüdyosu: Kapsamlı Plan

Durum: taslak plan (3 Aralık 2026). Kod henüz yazılmadı.

AI Video Factory'yi, kullanıcının seçtiği ajanlarla (Claude, Codex, Antigravity, OpenCode) fotoğraf, karakter, video, oyun varlığı ve 3D model üreten, açık kaynak bir medya stüdyosuna dönüştürüyoruz. Hepsini tek bir karakter ve stil kaydı birbirine bağlar.

Arayüz taslağı: [`assets/medya-studyosu-taslak.png`](assets/medya-studyosu-taslak.png) (tasarım taslağıdır, çalışan bir ekran değildir).

## Vizyon ve ilkeler

- **Açık kaynak:** Repo ersinkoc/AI-Video-Factory'nin fork'u ve herkese açık olacak. Para kazanma veya barındırma hedefi yok; kurulum kolay ve yerel çalışmalı.
- **GPU ve ücretli servis yok:** Üretim abonelikli ajanlar (Claude, Codex, Antigravity, OpenCode) ve OmniRoute üzerinden yapılır. 3D model, ajanların skill'ler aracılığıyla kod yazarak üretmesiyle elde edilir; kalite sonra iyileştirilir.
- **Ajan ile sağlayıcı ayrı:** Ajan istemi ve planı yazar, görseli bir sağlayıcı üretir. Arayüzde iki seçim ayrı durur.
- **Her şey tek karakter ve stil kaydına bağlı:** Araçlar birbirinden kopuk değil, aynı varlıkları kullanır.
- **Mevcut videoyu bozmayız:** Video sistemi çalışmaya devam ederken yeni katman onun yanına eklenir.
- **Mevcut kurallar aynı kalır:** Maliyet önce, TR/EN arayüz sözlüğü, %100 test kapsaması, her değişiklikte `pnpm typecheck && pnpm test` (bkz. `CLAUDE.md`).

## Mimari

Ortak çekirdek varlıkları, ajanları ve sağlayıcıları yönetir; her araç yalnızca kendi aşamalarını ve çıktı tiplerini tanımlayan ince bir modüldür.

| Katman | İçerik | Durum |
| --- | --- | --- |
| Ajan katmanı | Claude (Agent SDK), Codex ve OpenCode (ACP), Antigravity; model seçici | Var |
| Medya gateway'i | t2i, ses, STT; yönlendirme, maliyet defteri. Eklenecek: referans görselli üretim (i2i), 3D yetenekleri | Kısmen var |
| Varlık kütüphanesi | Stil paketleri (64), karakter bankası, ortak galeri, içerik adresli depolama | Var, genelleştirilecek |
| Proje ve iş türü | Her iş `video`, `photo`, `character`, `game-asset`, `model3d` gibi bir tür ve kendi aşama listesiyle çalışır | Yeni (kısmen örneği var: footage, YouTube, motion-film) |
| Araç modülleri | Aşamalar, onay kapıları, Studio ekranı, CLI komutu | Araç başına yeni |
| Skill'ler | Araca bağlı, kullanıcının ekleyebildiği ajan yetenekleri (ör. 3D kod üretimi, istem iyileştirme) | Yeni |
| Studio kabuğu | Sol menü, ortak galeri, ajan ve sağlayıcı seçicileri, dışa aktarma | Mevcut kabuk genişler |

Geçiş stratejisi: Mevcut video aşamaları ilk fazlarda olduğu gibi kalır. Yeni iş türü katmanı yanına eklenir; video en sonda yeni katmana taşınır. Böylece %100 test kapsamasını ve çalışan videoyu bozma riski küçülür.

## Karakter tutarlılığı

Karakter bir kez tanımlanır; fotoğraf, video, oyun varlığı ve 3D araçları aynı kayıttan okur.

**Karakter kaydı:** ad, açıklama, ayırt edici özellikler (saç, kıyafet, renkler, aksesuar), referans görseller, stil paketi, bağlı SVG çizimi (video için) ve ölçüler. Mevcut karakter bankası (`pipeline/src/library.ts`) bu kaydın temeli olur.

**Karakter kimlik kartı:** Karakter aracı tek görsel değil bir set üretir: ön, yan ve arka görünüm, birkaç ifade ve poz. Sonraki her araç bu seti referans alır.

Fotoğrafta tutarlılık için üç yöntem birlikte kullanılır:

1. **Referans görsel:** Kimlik kartı her üretime eklenir. Sağlayıcının referans görselli üretimi (i2i) desteklemesi gerekir; OmniRoute üzerinden doğrulanmadı ve Faz 1'de ilk iş olarak denenecek.
2. **Metin kimliği:** Sabit tarif her isteme eklenir. Her sağlayıcıda çalışır ama yüzü tam tutmaz.
3. **Kalite kapısı:** Bir ajan çıktıyı kimlik kartıyla karşılaştırıp puanlar, düşükse yeniden dener. Mevcut kalite kapısı deseni uyarlanır.

Beklenti: Referans desteği yoksa tutarlılık orta kalır; destek varsa 1 ve 3 birlikte en iyi sonucu verir. Videoda (SVG) tutarlılık zaten yüksektir; 3D'de renk ve oran uyumu hedeflenir, tam yüz benzerliği değil.

## Araçlar

| Araç | Ne üretir | Yeni olan | Zorluk |
| --- | --- | --- | --- |
| Fotoğraf | Tek görsel, varyasyon, toplu üretim, düzenleme | İstem iyileştirme, stil kilidi, galeri, oran ve boyut ön ayarları | Düşük |
| Karakter | Kimlik kartı (ön/yan/arka, ifadeler, pozlar) | Referans seti, kayıt ekranı, kalite kapısı | Orta |
| Video | Mevcut hat; Instagram, TikTok, Shorts, YouTube | Platform ön ayarları, ortak karakter kaydına bağlama | Orta (taşıma riski) |
| Oyun varlıkları | İkon, eşya, tile, UI, şeffaf PNG, sprite sheet | Şeffaflık temizliği, atlas paketleyici, motor dışa aktarma | Orta |
| 3D model | Ajanın kodla ürettiği GLB (Three.js veya prosedürel mesh) | 3D skill'leri, önizleme, GLB dışa aktarma | Yüksek, kalite belirsiz |
| Ses ve müzik | Anlatım, müzik | Sonraki faz | Orta |

Oyun motoru ve oyun türü henüz belirsiz. Şeffaf PNG ve sprite sheet motor bağımsız yapılır; motora özel dışa aktarma motor seçilince eklenir.

## Fazlar

Süre tahminleri kabadır. Çekirdek (Faz 0 ve 1) önce gelir.

| Faz | Kapsam | Bitiş ölçütü | Süre |
| --- | --- | --- | --- |
| 0. Zemin | Proje ve iş türü katmanı, ortak galeri şeması, Araçlar menüsü; mevcut videoya dokunmadan | Boş bir iş türü Studio'da görünür, testler yeşil, video aynı çalışır | 1–2 hafta |
| 1. Fotoğraf ve karakter kaydı | Fotoğraf aracı; ortak karakter kaydı; OmniRoute'ta referans görsel denemesi; kimlik kartı; kalite kapısı | Aynı karakter 10 farklı fotoğraf isteminde kalite kapısını geçer | 2–3 hafta |
| 2. Oyun varlıkları | Şeffaf PNG, toplu üretim, atlas ve sprite sheet, önizleme | 30 ikonluk bir set tek komutla, tutarlı stilde, atlas olarak dışa aktarılır | 1–2 hafta |
| 3. Video entegrasyonu | Video ortak karakter ve stil kaydını kullanır; platform ön ayarları; videoyu yeni katmana taşıma | Foto ve videoda aynı karakter; eski bölümler açılır ve render olur | 2–3 hafta |
| 4. 3D model (prototip) | 3D skill'leri, GLB çıktısı, tarayıcı önizlemesi; dar hedef: tek nesne, tek prompt | Basit bir nesne (sandık, sandalye) GLB olarak açılır | 3–6 hafta, belirsiz |
| 5. Süreç ve açık kaynak | README (EN/TR), kurulum betikleri, örnek projeler, katkı kılavuzu, lisans gözden geçirme | Başka biri temiz bir makinede kurup fotoğraf üretebilir | 1 hafta |

Toplam: tek kişi tempoyla yaklaşık 10–17 hafta; 3D ve video taşıma en belirsiz kalemler. Her fazda çalışan bir dilim teslim edilir.

## Riskler ve önlemler

| Risk | Etki | Önlem |
| --- | --- | --- |
| Referans görselli üretim OmniRoute'ta yok | Fotoğraflarda karakter tutarlılığı orta kalır | Faz 1'in ilk işi olarak dene; yoksa metin kimliği ve kalite kapısı; başka sağlayıcı ekle |
| Ajan yazımı 3D modelin kalitesi düşük | 3D çıktılar çok basit kalır | Dar hedefle prototip; kalite sonra skill ve şablonlarla iyileştirilir; beklenti baştan dürüst yazılır |
| Çekirdeği ayırmak videoyu bozar | Çalışan sistem kaybedilir | Yeni katman yanına eklenir, video en sonda taşınır, her adımda tam test |
| Şeffaf arka plan kalitesi (OpenAI tarzı API'ler gerçek alfa vermez) | Oyun varlıklarında kenar kirli | Düz renk zemin ve chroma-key, kenar temizleme, önizleme |
| Kapsam şişmesi | Hiçbir araç bitmez | Faz başına tek teslimat ve bitiş ölçütü, 3D'yi ayrı tut |
| Ajan abonelik kotası ve sürüm değişiklikleri | Üretim yavaşlar veya durur | Sınırlı eşzamanlılık, yeniden deneme, sağlayıcılar arası geçiş |
| %100 test kapsaması kuralı | Her yeni koda yüzde 30–40 ek efor | Süreye dahil edilmiştir; sahte sağlayıcı ve ajan fixture'ları hazır |

## Açık sorular ve ilk adım

- [ ] Oyun motoru ve oyun türü nedir (Unity, Godot, Phaser; pixel art mı, el çizimi mi)? Faz 2 dışa aktarma biçimini belirler.
- [ ] 3D için ajan yazımı modelde hangi çıktı yeterli sayılır (basit nesneler, döndürülebilir önizleme)? Faz 4'ün bitirme ölçütünü belirler.
- [ ] Lisans: fork'un lisansı ve üçüncü taraf varlıkları (stil paketleri, dokümanlar) açık kaynak yayınına uygun mu? Faz 5'te gözden geçirilir.

**İlk adım:** Faz 0 için küçük bir tasarım notu (`docs/` altında, Türkçe) ve OmniRoute'ta referans görselli üretimin hızlı bir denemesi.

## Yapılacaklar (Backlog)

- **Yerel TTS:** Kalite yolu olarak yerel Kokoro (`kokoro-onnx`) TTS adaptörü eklenecek; ardından [jamiepine/voicebox](https://github.com/jamiepine/voicebox) entegrasyonu araştırılacak.
