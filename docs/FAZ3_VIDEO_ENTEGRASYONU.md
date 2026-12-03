# Medya Stüdyosu Faz 3: Video entegrasyonu

Durum: uygulama kararı (3 Aralık 2026).

Üst plan: [`MEDYA_STUDYOSU_PLANI.md`](MEDYA_STUDYOSU_PLANI.md). İş katmanı: [`IS_TURU_KATMANI.md`](IS_TURU_KATMANI.md). Ortak kayıt: [`FAZ1_FOTOGRAF_KARAKTER.md`](FAZ1_FOTOGRAF_KARAKTER.md).

## Kararlar

- Video için yeni bir üretim motoru kurulmaz. Mevcut episode pipeline yürütme ve render motoru olarak kalır; `video` işi episode kimliğini ve seçilen ön ayarı kaydeden ince bir bağlayıcıdır.
- Episode oluşturulurken Studio, `listLibraryCharacters` üzerinden yalnız onaylı ortak karakter bankasını sunar. Seçim, bankanın mevcut yeniden kullanma yoluyla bölüm cast'ine eklenir; karakter kimliği, stil paketi ve çizgi stili episode'un mevcut `style` ve `cast` girdilerinde taşınır. Paylaşılan kayıt değiştirilmez.
- Ön ayarlar mevcut episode alanlarına varsayılan sağlar: YouTube `16:9`, 1920×1080 ve mevcut yatay→Short çıktısı; YouTube Shorts, Instagram Reels ve TikTok `9:16`, 1080×1920 ve ek Short çıktısı kapalı. Hepsi altyazıyı açar. Süre kullanıcı tarafından seçilir; istek gövdesinde açıkça gönderilen dikeylik, altyazı ve Short seçenekleri ön ayarı geçersiz kılar. Episode şemasına zorunlu alan eklenmez.
- `video` work kind, `WorkState.input` içinde `episodeId`, `preset` ve paylaşılan karakter kimliklerini tutar. Her yeni video için konu ve bölüm kimliğinin kısa ekiyle ayrı bir proje oluşturulur; episode mevcut API ile yaratılır ve work kaydı episode'a bağlanır. İş kaydı episode durumunu kopyalamaz ve episode pipeline aşamalarını yeniden uygulamaz.
- Taşıma veya veri dönüşümü gerekmez: yeni kayıtlar yalnız yeni work katmanındadır. Eski episode JSON'ları ve render anahtarları aynı kalır; geriye uyumluluk testi eski biçimli state'in yüklenip mevcut episode/render yoluna verilebildiğini doğrular.
- Instagram 4:5 kapsam dışıdır; mevcut episode render boyutları ve Studio ön ayar kalıbı için ek uyarlama gerektirdiğinden ayrı iş olarak kalır.

## Bitiş ölçütü

Aynı onaylı karakter fotoğraf işinde ve video bölüm cast'inde seçilebilir; Studio yeni video işi için platform ön ayarı sunar; `video` işi episode kimliğine bağlanır; eski episode state'i yüklenir. Testler sahte store/ajanlarla çalışır, gerçek sağlayıcı veya Remotion/ffmpeg çağırmaz.
