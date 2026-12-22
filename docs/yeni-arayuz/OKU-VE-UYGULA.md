# Görev: AI Video Factory arayüzünü bu ekranlara çevir

Bu pakette 18 ekran var. **Hedef, `ekranlar/` klasöründeki görüntülerdir.** `html/` klasöründe her ekranın çalışan HTML'i duruyor; ölçü, boşluk, renk ve metinleri oradan al. Mevcut ekranları süsleme, yerleşimi baştan kur.

## Çalışma şekli

1. Sırayla git: aşağıdaki tabloda bir ekranı bitirmeden ötekine geçme.
2. Her ekran için önce PNG'yi aç, sonra aynı adlı HTML'i oku, sonra kodla.
3. Bitince uygulamanın ekran görüntüsünü al (1440 px genişlik) ve PNG ile yan yana karşılaştır. Yerleşim aynı değilse düzelt.
4. Tekrar eden parçaları bir kez yaz: üst menü, araç rayı, araç paneli, iş kartı, durak çizgisi, stil seçici, karakter kutusu.
5. Ekranda gördüğün örnek verileri (Evliya Çelebi, Mira) koda gömme. Gerçek veriyi bağla.

## Dokunma

- Renkler, Inter yazı tipi, 14 aşamalı üretim hattı, üç onay noktası (senaryo, konsept, önizleme).
- `.data/` içeriği, eski projeler ve videolar. Veri biçimi değişecekse önce yedek al ve eskiyi okumaya devam et.
- Kısa Short, YouTube ve hareketli grafik üretimlerinin arka tarafı.

## Ekranlar

| Sıra | Dosya | Şu anki karşılığı | Ne değişiyor |
|---|---|---|---|
| 1 | 01-studyo-ilk-acilis | `/` | Boş sayfa yerine hazır örnekler. Örneğe basınca panel dolar |
| 2 | 02-studyo-calisirken | `/create/*` | Solda araç, yanında panel, ortada çıktılar. İşler kart olarak canlı görünür |
| 3 | 03-sonuc | `/library/<id>`, iş sayfası | "Videoda kullan" iki seçenek sorar: kişiyi mi, resmi mi |
| 4 | 04-arac-panelleri | 5 ayrı form | Beş araç aynı düzende. Model ayarları Gelişmiş altında kapalı |
| 5 | 05-karakterler | `/characters` | Yalnız kütüphane. Oluşturma formu bu sayfadan çıkar |
| 6 | 06-karakter-kur | `/create/character` | Yön, ifade ve poz kutucukla seçilir |
| 7 | 07-karakter-onay | `/characters/<id>` | Görünümler tek tek yeniden çizilir, onay düğmesi üstte |
| 8 | 08 ile 11 arası video | `/episodes/<id>` | 14 aşama yerine dört durak: Senaryo, Kadro, Önizleme, Bitti |
| 9 | 12-projeler | `/projects` | Üstte kaldığın proje, altta diğerleri |
| 10 | 13-proje-detayi, 14-stil-secici | `/projects/<id>` | Varsayılanlar resimli yan panel oldu, kendiliğinden kaydeder |
| 11 | 15-kutuphane | `/library` | Seçip projeye bağlama. Projesizler de burada |
| 12 | 16-isler | `/jobs` | Düz neden, deneme tablosu, teknik log |
| 13 | 17-baglantilar, 18-gorev-modelleri | `/settings/*` | Önde bağlantılar, geri kalanı Gelişmiş altında |

## Üst menü

Stüdyo, Projeler, Karakterler, Kütüphane, İşler, sağda Ayarlar. Ana sayfa, Videolar ve Oluştur menüden kalkar. Eski adresler yeni ekranlara yönlensin.

## Arka tarafta yeni gerekenler

Bunlar bugün yok ya da eksik. Ekranı çizip düğmeyi boş bırakma; yapılamayanı söyle.

- **Projesiz üretim.** Her iş projeden bağımsız başlayabilmeli.
- **Bağlama.** Bir çıktı birden çok projede görünebilmeli. Projeden çıkarmak dosyayı silmez.
- **Karakterde sağ ve sol ayrı.** Bugün tek yan görünüm var, set 11 resim. Yeni set 12 resim. Eski 11 resimlik kartlar geçerli kalsın.
- **Seçmeli görünüm.** Kullanıcı yalnız istediği kutuları üretebilmeli, tek görünümü yeniden çizdirebilmeli, kendi görünümünü yazabilmeli.
- **Fotoğraftaki kişiyi karakter yapma.** Fotoğraf yeni karakterin örneği olur, akış karakter kurma ekranında sürer.
- **Proje varsayılanları.** Stil, karakter, dil, ses, biçim. Stüdyoda proje seçilince panele dolar. Panelde yapılan değişiklik yalnız o üretimi etkiler.
- **Kart durumları.** Sürüyor, onay bekliyor, durdu, hata, bitti. Bir iş her an bunlardan birinde olmalı.

## Hata kuralı

- Kartta tek düz cümle ve tek düğme: "Resim servisi cevap vermedi", "Tekrar dene".
- İşler ekranında her deneme için adım, model, servis, HTTP kodu, sağlayıcının ham mesajı ve süre. Log kopyalanabilir ve indirilebilir.
- Ücretsiz ve abonelikli yedek kendiliğinden denenir. Ücretli yedek, ayar açık değilse denenmez.
- "Ayrıntı yok" yazma. Sağlayıcıdan gelen durum kodunu ve metni kaydet; anahtar ve gizli bilgileri logdan çıkar.

## Fiyat kuralı

OmniRoute gerçek fiyat bildirmiyor. Bilinmeyen fiyat için sayı gösterme, "$0" da yazma; "OmniRoute fiyat bildirmiyor" yaz. Fiyatı bilinen ücretli serviste tutarı göster ve bir kez sor. Maliyet takibi ayrı bir iş olarak ele alınacak.

## Dil

Kısa ve düz Türkçe. Ekranda `asset-guess`, `t2i`, `i2i_multiref`, `workflow` gibi iç adlar görünmez; yalnız teknik logda ve Gelişmiş altında görünür. İngilizce arayüz için aynı metinlerin çevirisi eklenir.
