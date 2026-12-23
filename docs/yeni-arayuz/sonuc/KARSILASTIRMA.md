# 18 ekranın tasarımla karşılaştırması

F28 parça E. 1440 px, Türkçe ve İngilizce. Her görüntüde solda tasarım, sağda uygulama var (`<ekran>-tr.jpg`, `<ekran>-en.jpg`). Uygulama üretim derlemesinden, yalnız `scripts/ui-fixture.ts` örnek verisiyle açıldı. Araç: `scripts/ui-compare.mjs`, parça listesi `../parcalar.json`; her ekran ayrı çalıştırıldı. 06, tasarımdaki adımıyla açıldı (`/characters/ornek-karakter-evliya/build?step=views`).

Tasarım Türkçe olduğu için İngilizce görüntülerde metin uzunluğundan gelen genişlik ve sol kenar farkları vardır (üst menü −9 px, proje seçici, iş süzgeci, başlık ve arama kutuları, durak çizgisi). Tabloda ayrıca yazılmadı.

| Ekran | Kalan fark | Nedeni |
|---|---|---|
| 01 Stüdyo, ilk açılış | yok | |
| 02 Stüdyo, işler sürerken | araç rayı ve paneli 11 px kısa | Ray ve panel ekran boyuna uzar (F10 notu) |
| 03 Sonuç | yok | |
| 04 Araç panelleri (5 araç) | panel ~12 px dar; panel altı +23 (videoda +71) | Uygulama 02'deki panel genişliğini kullanır (F09 notu); örnek kökte bağlı resim servisi yok, düğmenin altında neden satırları çıkar (F10 notu) |
| 05 Karakterler | yok | |
| 06 Karakter kur | görünüm seçimi +121 | F15'te beklenen |
| 07 Görünüm onayı | karakter özeti +33 | F15'te beklenen ("Tarifi düzenle") |
| 08 Video, senaryo | içerik −244, yan panel +112, sahne metni −26 | F16'da beklenen |
| 09 Video, kadro | durak çizgisi +56, kadro kartları −392, yan panel −68 | Örnek videonun adı daha uzun, kadrosu daha küçük |
| 10 Video, önizleme | içerik +36, yan panel −144, çekim şeridi +36 | Örnek videonun düzeltme listesi ve çekimleri farklı |
| 11 Video, bitti | içerik +52, yan panel +95, YouTube metinleri +64 | F20'de beklenen |
| 12 Projeler | kartlar +397 | Örnek kökte dört kart var, ikinci satıra geçer |
| 13 Proje detayı | başlık bloğu 9 px aşağıda, 21 px kısa | Küçük ölçü farkı; bu dilimde dokunulmadı |
| 14 Stil penceresi | "başlık" farkı | Aracın sınırı: sayfadaki ilk başlığı (projenin adını) ölçüyor; pencere aynı |
| 15 Kütüphane | seçim çubuğu yok; çıktı kartları yerinde değil | Seçim çubuğu yalnız seçim yapılınca çıkar; kartların farkı bundan ve örnek veriden |
| 16 İşler | liste ve ayrıntı 76 px aşağıda; deneme tablosu yok | Listenin üstünde proje süzgeci var (F25); örnek işte deneme kaydı yok, ekran "eski sürümde yapıldı" satırını gösteriyor |
| 17 Bağlantılar | ayar menüsü +82; uyarı yok, servis listesi kısa | Menüde MCP maddesi ve sürüm satırı var; örnek kökte tek servis (Claude) ve uyarı yok |
| 18 Görev modelleri | ayar menüsü +82; görev grubu ve tablosu +51 | Aynı menü farkı; "Diğer işler" satırı |

## Bu dilimde kapatılan farklar

- 16: İşler sayfası tasarımdan 48 px genişti (kenar boşluğu 40 px, tasarımda 64 px).
- Üst menü: Ayarlar düğmesi 1440 px'te tasarımdan 6 px genişti; etkin ve etkin olmayan hâli artık tasarımdaki ölçüde.
- 16 ve 17'nin parçaları `data-part` işaretleri olmadığı için "uygulamada yok" görünüyordu.

## 09 (F18, karakter/oyuncu durağı) yeniden bakıldı

Kart ızgarası ve sağ panel tasarımla aynı yerleşimde; onay bekleyen durum da açıldı. Kalan farklar örnek veriden ve F18'de belgelenen görünüm ve hareket kartından gelir. Örnek kökte stil örneği olmadığı için stil kartındaki küçük resim kutusu boştur.
