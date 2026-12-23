# Yeni Arayüz Planı

Durum: onay bekleyen plan, 22 Aralık 2026. Kod yazılmadı. Bu belge [`yeni-arayuz/OKU-VE-UYGULA.md`](yeni-arayuz/OKU-VE-UYGULA.md) yönergesini, 18 hedef ekranı ve kullanıcının Q1–Q7, K1–K4 ve K13 kararlarını faz faz uygulanacak işe çevirir. Fazlar `feat/yeni-arayuz` dalında toplanır; `main`'e hepsi bitince girer.

## 0. Bu belge nasıl okunur

| Kim | Neyi okusun |
| --- | --- |
| Kullanıcı | §1, §2, §6 ve §12. Karar bekleyen konular §12'de |
| Bir fazı uygulayacak ajan | §2, §8, §10, kendi fazı (§11), fazın andığı §3–§7 satırları ve önceki fazın devir notu |
| Kontrol eden | §14 izlenebilirlik tablosu ve fazın kabul ölçütleri |

- `yol:satır` göndermeleri bu planın yazıldığı andaki koddur (taban `8a014fb0`). Fazlar ilerledikçe satırlar kayar; o zaman dosyada adı ara.
- Hedef görünüm her zaman `docs/yeni-arayuz/ekranlar/*.png` dosyalarıdır. Ölçü, renk ve metin `docs/yeni-arayuz/html/*.html` içinden alınır. Bu belgedeki metin çizimleri yalnız tasarımda olmayan parçalar içindir (§6).
- "Bölüm" sözü bu belgede dizi bölümü anlamındadır. Kodun `episode` dediği kayda "video" denir.

## 1. Amaç, kapsam ve dokunulmayacaklar

### 1.1 Amaç

Stüdyo bugün ayrı ayrı formlardan ve uzun teknik ekranlardan oluşuyor. Hedef tek çalışma alanı: solda araç, yanında panel, ortada canlı çıktılar. Kullanıcı bir şey ister, sonucunu görür, tek düğmeyle sıradaki işe geçer. Bir şey bozulursa tek düz cümleyle nedenini ve ne yapacağını okur.

### 1.2 Kapsam

- 18 ekranın hepsi ve bu ekranlardaki her düğme (Q2).
- Bu düğmelerin çalışması için eksik olan veri, API, CLI ve MCP işi.
- Tasarımda görünmeyen bugünkü özelliklerin yeni dile göre yeniden tasarımı (Q1, §6).
- Türkçe ve İngilizce metinler.
- `skills/`, `README.md`, `README-TR.md` ve ilgili belgelerin güncellenmesi.

### 1.3 Kapsam dışı

- Ayrı mobil tasarım. Dar ekranda sade uyarlama yapılır (Q6, §8.4).
- Maliyet takibinin yeniden tasarımı. Yönerge bunu ayrı iş sayıyor. Maliyetler sayfası yalnız yeni kabuğa taşınır.
- Yeni hazır gerçekçi stil. "Belgesel gerçekçi" ve "Eski film" paketleri bu iş bittikten sonra ayrı iş olarak yapılır (K3). F7 zemini öyle kurar ki bu paketler yalnız tanım eklenerek gelir (§7.7).
- Yeni üretim yeteneği: 3D modelin kendisini video sahnesine koymak, fotoğraftan gerçek 3D çıkarmak, videoya sonradan dublaj eklemek.
- Kullanıcı hesabı ve uzaktan erişim. Stüdyo yerel kalır.

### 1.4 Dokunulmayacaklar

| Ne | Kural |
| --- | --- |
| Renkler ve Inter | Belirteçler `apps/studio/src/app/globals.css` içindedir. Tasarımla farklı olan üç ton F1'de düzeltilir (§2.3, çelişki 1) |
| 14 aşama | `packages/pipeline/src/state.ts:22` aynen kalır. Dört durak yalnız gösterimdir |
| Üç onay noktası | `packages/pipeline/src/state.ts:44` (senaryo, konsept, önizleme) aynen kalır |
| `.data/` | Kayıtlar yerinde değiştirilmez, taşınmaz. Yeni bilgi yeni dosyalara ya da isteğe bağlı alanlara yazılır. Her veri fazı önce yedek alır (§7.12) |
| Footage Short, YouTube ve grafik film arka tarafı | `packages/pipeline/src/footage-stages.ts`, `packages/pipeline/src/youtube-stages.ts`, `packages/pipeline/src/motion-stages.ts` değişmez. Yalnız ekranları yenilenir |
| Kalite barajı ve eşikler | `packages/core/src/rules.ts:9`, `packages/core/src/rules.ts:54` değişmez |
| Ücretli API | Testlerde ve denemelerde çağrılmaz |

## 2. Kararlar

### 2.1 Verilen kararlar

Bunlar kullanıcının kesin kararlarıdır; fazlarda yeniden tartışılmaz.

| No | Karar | Etkilenen fazlar |
| --- | --- | --- |
| Q1 | Tasarımda görünmeyen özellikler yalnızca bir kenara taşınmaz. Kullanıcının sözü: "Bu tarz özellikler yeni arayüze göre tekrar revize edilsin. Daha kullanışlı hale getirilsin." Her biri yeni dile göre yeniden tasarlanır, mümkünse işin geçtiği durağa konur. Hiçbir işlev sessizce kaybolmaz. "Gelişmiş" yalnız uzman ayarı içindir. 18 ekranın görünümü bozulmaz | F9–F28; tasarımları §6 |
| Q2 | Ekranlardaki her düğme kapsamdadır. Yapılamayan ya da çok pahalı olan, nedeniyle yazılır (§4.19) | Bütün ekran fazları |
| Q3 | Duraklar türe göredir. Konulu video: Senaryo, Kadro, Önizleme, Bitti. Kendi çekimlerinden Short: Kurgu, Önizleme, Bitti. Grafik film: Senaryo, Önizleme, Bitti. YouTube: Analiz, Short'ları seç | F16, F21 |
| Q4 | "Animasyon" varsayılan olarak karışıktır (`mixed`). Gerçekçi video birinci sınıf ve görünür özelliktir, Gelişmiş altına gizlenmez. `still` ve `world` Gelişmiş'te kalabilir | F7, F12, F20, F23; tanımı §7.6 |
| Q5 | Karakter eksik setle, uyarıyla kullanılır ve onaylanır; yalnız önden görünüm zorunludur. Uyarıda "Görünümleri tamamla" yolu vardır. Kullanıcı gider, tamamlar, bıraktığı yere döner. Panelde girdiği hiçbir bilgi kaybolmaz ve güncel karakter seçili gelir. Aynı düzen "Yeni karakter" ve "Bundan karakter kur" için de geçerlidir. Eski 11 resimlik kartlar geçerlidir, yeni tam set 12 resimdir | F5, F6, F9, F10, F12, F13, F15; akış §7.8 |
| Q6 | 1440 px masaüstü tasarımla birebir. Dar ekranda sade uyarlama: araçlar altta, panel tam ekran | F1, F9 ve bütün ekran fazları; F28 denetler |
| K1 | Yedek sırasını kullanıcı belirler: Ayarlar > Görev modelleri'ndeki Yedek 1, Yedek 2. O sırada OmniRoute varsa yeniden sorulmadan denenir. Sıra elle ayarlıysa sırada olmayan servis kendiliğinden eklenmez. Fiyatı bilinen ücretli yedek, ayar açık değilse denenmez | F4, F27; ayrıntısı §7.10 |
| K2 | Proje silerken sessiz varsayılan yok. Pencere her seferinde sorar: "Üretimleri projesize taşı" ya da "Üretimleriyle birlikte sil". İki seçeneğin sayısı da yazılıdır, "Vazgeç" vardır. API'de `mode` zorunludur. Başka projeye de bağlı üretim iki seçenekte de silinmez, pencere bunu söyler | F2, F22, F23; ayrıntısı §7.2 |
| K3 | Bu işte yeni hazır gerçekçi stil eklenmez. "Gerçekçi" grubu ve işareti, sonradan yalnız paket tanımı eklenerek büyüyecek biçimde kurulur | F7; ayrıntısı §7.7, sonraki iş §1.3 |
| K4 | Gerçekçi videoda varsayılan "Hepsi"dir: her çekim hareketli (`animated`). "Önemli anlar" ikinci seçenektir. Kullanıcının sözü: "hepsi. kullanıcı belki istediğini söyleyebilir buna göre kurgu yapılabilir." Bu yüzden isteğe bağlı bir yazı alanı vardır: "Nasıl hareket etsin?" Çekim planı bu nota uyar. Tutar üretimden önce görünür. Animasyon'un varsayılanı değişmez (`mixed`) | F4, F7, F12, F18, F19; ayrıntısı §7.18 |
| K13 | Onaylanan tutarın tavanı tahminin 1,25 katıdır; aşılacaksa yeniden sorulur. Fiyat bilinmiyorsa tavan uygulanamaz ve ekran sayı uydurmaz | F4, F10, F12; ayrıntısı §7.10 |
| K17 | Hareket notu yazıldıysa ve klip servisi ücretliyse, klipler çizilmeden önce bir kez durulur ve kesin tutar sorulur: "12 çekim, 5 hareketli, yaklaşık $1,10. Devam edeyim mi?" Böylece yanlış anlaşılan not, parası ödenmeden düzeltilir | F7, F12, F19; ayrıntısı §7.18 |
| Q7 | Planı farklı ajanlar uygular. Plan bir modele bağlanmaz. Her faz tek oturumluktur, tek başına anlaşılır ve bir devir notu bırakır. Dal `feat/yeni-arayuz`, `main`'e hepsi bitince | Bütün fazlar; çalışma düzeni §11.1 |

### 2.2 Geçersiz kalan ya da değişen eski kararlar

Kaynak: [`STUDYO_ARAYUZ_PLANI.md`](STUDYO_ARAYUZ_PLANI.md) §10. O belge tarih kaydı olarak kalır; F28 başına "yerini bu plan aldı" notu ekler.

| Eski karar | Yeni durum |
| --- | --- |
| D1: her üretim bir projeye bağlı, "Genel" varsayılan proje | **Geçersiz.** Projesiz üretim var. "Genel" yeniden açılmaz; bugün varsa sıradan proje gibi kalır |
| D2: videonun gizlice açtığı otomatik proje | **Geçersiz.** Yeni otomatik proje açılmaz. Eskiler okunur ve "projesiz" sayılır (§7.1) |
| D3: "Video" terimi | Geçerli |
| D4: tek karakter kaydı, iki temsil | Geçerli. Ekrandaki adları "Foto, animasyon" ve "Çizgi video" |
| D5: taslak kart uyarıyla seçilir, oyun varlığı onaylı kart ister | **Genişledi.** Q5 her araçta geçerli; oyun varlığının onaylı kart şartı da kalkar |
| D6: menü adı "Ajanlar ve modeller" | **Geçersiz.** "Bağlantılar" ve "Görev modelleri" |
| D7: proje içinde ayrı galeri sekmesi | **Değişti.** Proje sayfasında tür sekmeleri var, ayrı galeri sayfası yok |
| D8: projeler arası taşıma yok | **Geçersiz.** Bir çıktı birden çok projede görünür |
| D9: proje silinince galeri kayıtları gider | **Geçersiz.** Silerken her seferinde sorulur: üretimler projesize taşınır ya da birlikte silinir (K2) |
| D10: defterde proje ve iş kimliği | Geçerli |
| D11: 3D için yalnız renk ve stil referansı | Geçerli |
| D12: `/episodes/[id]` kalıcı adres | **Değişti.** Yeni adres `/videos/[id]/[durak]`; eskisi kalıcı yönlenir (§9) |
| D13: "+ Oluştur" menüsü ve `/create` | **Geçersiz.** Araçlar Stüdyo'da |
| D14: proje varsayılanı stil ve karakter | **Genişledi.** Dil, ses, biçim ve görünüm eklendi |
| D15: ana sayfa gösterge paneli | **Geçersiz.** `/` Stüdyo'dur |
| D16–D18: iş başına model seçimi, katalog, `acpAllowed` | Geçerli; yeri "Gelişmiş" |
| D19: son 400 günlük satırı | Geçerli. Deneme kayıtları ayrı dosyada, kendi sınırıyla tutulur (§7.9) |
| D20: kullanıcıya redakte kısa neden | **Genişledi.** Kartta kısa neden, teknik logda redakte edilmiş ham mesaj |
| D21: takılan iş kendiliğinden başlatılmaz | Geçerli. Seçilen yedek sırası kendiliğinden denenir (K1); bu yeniden başlatma değildir |

### 2.3 Tasarımda ve yönergede bulunan çelişkiler

Bunlar gizlenmeden, seçilen çözümle birlikte yazılıdır.

| # | Çelişki | Çözüm |
| --- | --- | --- |
| 1 | Yönerge "renklere dokunma" diyor. HTML'deki kart zemini `#18181a`, mavi `#8fbcff`, yeşil `#6fd296`, kırmızı `#f58b7b`; kodda `#17171a`, `#5aa9ff`, `#4fbf7a`, `#f06d5a` (`apps/studio/src/app/globals.css:5`) | PNG hedeftir. Metin tonları HTML'dekiyle eklenir (`--color-*-text`), rozet zeminlerinde bugünkü tonlar kalır; tasarım da rozet zemininde bunları kullanıyor |
| 2 | 13. ekranda sekmede "Hepsi 4" yazıyor; 12'de proje kartı başka sayı ima ediyor; 16'da "İşler 6" var ama üst rozetler 1, 1, 2 | Örnek veri tutarsızlığı. Sayılar gerçek veriden gelir |
| 3 | 07'de karakter ızgarası 12 kutu, 05'te kart "eksik" diyor | Örnek veri. Durum gerçek karttan hesaplanır |
| 4 | 07'de "Soldan" resmi "Sağdan"ın aynası | Aynalama yapılmaz. Sağ ve sol ayrı çizilir; asimetrik çanta, yara izi, saç ayrımı ters dönmesin |
| 5 | 07'de "Yüz kadrajda yok" üç pozda işaretli; "Oturuyor" da kesik ama işaretli değil | İşareti denetim verir, resme göre elle konmaz |
| 6 | 02'deki Fotoğraf panelinde "Buna benzesin" ve stil satırı var; 04'teki Fotoğraf panelinde (Gelişmiş açık) ikisi de yok | 02 esas alınır. 04 paneli Gelişmiş açıkken üst kısmın kaydırıldığı hâl sayılır |
| 7 | 04'teki 3D panelinde stil satırı yok, kodda stil, karakter ve palet girdisi var (`packages/core/src/model3d.ts:70`) | Panel tasarımdaki gibi kalır; stil ve karakter Gelişmiş'e iner, projeden gelen stil kendiliğinden uygulanır |
| 8 | 04 oyun varlığı panelinde karakter, varyant, atlas ayarı yok | Gelişmiş'e iner (§6.13) |
| 9 | "Harcama sınırı: Sınır yok" yazıyor; kodda karakter, oyun varlığı, foto ve videoda sınır zorunlu (`packages/core/src/characters.ts:76`, `packages/core/src/work-kinds.ts:51`, `packages/pipeline/src/service.ts:244`) | Sınır isteğe bağlı olur. Yerine tek seferlik tutar onayı gelir (§7.10) |
| 10 | "65 stil içinde ara" | `STYLE_PACKS` bugün tam 65 kayıt (`packages/core/src/styles.ts:39`). Sayı koddan gelir, metne gömülmez |
| 11 | 14'te stil süzgeçleri var; kodda stil grubu alanı yok (`packages/core/src/styles.ts:14`) | F7 grup alanını ekler; dağılım §7.7 |
| 12 | 16'daki teknik logda "ayrıntı yok" satırları var; yönerge bunu yasaklıyor | Yönerge kazanır (§7.9) |
| 13 | 18'de sekiz görev var; kodda 19 (`packages/core/src/model-tasks.ts:18`) | Sekizi önde, kalanı aynı gruplarda "Diğer işler" açılırında (§6.16) |
| 14 | "Animasyon" kartının alt metni "Gerçekçi hareketli görüntü". Yeni "Gerçekçi" seçeneğiyle karışıyor | Alt metin değişir: "Hareketli resim, seçtiğin stilde" (§7.6) |
| 15 | 08'de "Dil" seçilebilir görünüyor. Dil değişince senaryonun yeniden yazılması gerekir | Seçimden sonra tek onay: "Senaryo yeni dilde baştan yazılacak" (§4.8) |
| 16 | 14'te "Stilsiz devam et". Videoda stilsiz üretim yok, her video bir stille çizilir | Fotoğraf ve oyun varlığında gerçekten stilsiz; videoda "Stili konuya göre sen seç" (`auto`) anlamına gelir ve düğme metni araca göre değişir |
| 17 | 04 video panelinde biçim seçimi yok, 13'te proje varsayılanında var | Panelde Gelişmiş'in ilk satırı "Biçim". Projede dikey seçiliyse panel "Biçim projeden geldi: Dikey" yazar |
| 18 | 04'te süreler 1, 3, 5, 10 dk; kod 0,5–30 dk kabul ediyor | Dört düğme kalır. Gelişmiş'te "Başka süre" alanı |
| 19 | Yönerge "14 aşama yerine dört durak" diyor; 08–11 dört durak gösteriyor ama türler farklı | Q3 tabloyu türe göre belirler (§7.5) |
| 20 | Üst menüde "Ana sayfa" kalkıyor; bugün ana sayfa ay maliyeti ve son çıktıları da gösteriyor | Bekleyenler İşler'e ve proje sayfasına, ay maliyeti Maliyetler'e gider (§5) |

## 3. Ekran ekran fark

Her satırda bugünkü rota ve bileşen, hedef, yeniden kullanılacak ve kaldırılacak kod vardır. "Kaldırılacak" kod yerini alan faz bitince değil, F28'de topluca silinir; arada iki sürüm yan yana çalışır.

### 3.1 Ekran 01: Stüdyo, ilk açılış

- **Bugün:** `/` gösterge paneli (`apps/studio/src/app/page.tsx:14`), verisi `apps/studio/src/lib/dashboard.ts:108`. Araç kartları ayrı sayfada (`apps/studio/src/app/create/page.tsx:6`).
- **Hedef:** `/` Stüdyo olur. Hiç iş yokken "Ne yapmak istiyorsun?" başlığı, beş hazır örnek ve "Elinde hazır video mu var?" satırı. Örneğe basınca ilgili araç açılır, panel örnekle dolar, hiçbir şey başlamaz.
- **Yeniden kullanılacak:** tür listesi `packages/core/src/work-kinds.ts:6`.
- **Kaldırılacak:** `apps/studio/src/app/page.tsx` içindeki panel, `apps/studio/src/ui/dashboard-attention-list.tsx`, `apps/studio/src/ui/dashboard-attention-panels.tsx`, `apps/studio/src/app/create/page.tsx`.
- **Faz:** F10.

### 3.2 Ekran 02: Stüdyo, işler sürerken

- **Bugün:** üretim `/create/<tür>` sayfalarında (`apps/studio/src/app/create/[kind]/page.tsx:29`), form gönderilince başka sayfaya geçiliyor. Foto formu `apps/studio/src/app/photo-form.tsx:24`, canlı iş paneli `apps/studio/src/ui/work-activity-panel.tsx:19`, yoklama `apps/studio/src/ui/use-work-poll.ts:27`, işler listesi `apps/studio/src/lib/jobs-hub.ts:17`.
- **Hedef:** üç bölge. 92 px araç rayı, 300–368 px panel, ortada canlı iş kartları ızgarası. Üretim başlayınca sayfa değişmez, ortada yeni kart belirir. Üstte proje seçici ve dört süzgeç.
- **Yeniden kullanılacak:** iş toplama ve durum (`packages/pipeline/src/works.ts:541`), iş başlatma ucu (`packages/pipeline/src/service-studio.ts:639`), hata açıklaması `apps/studio/src/lib/work-failure.ts:85`.
- **Kaldırılacak:** `apps/studio/src/app/create/`, `apps/studio/src/app/photo-form.tsx`, `apps/studio/src/app/active-jobs.tsx` bandı (işler artık kart olarak görünür).
- **Faz:** F9 (çatı), F10 (kartlar ve fotoğraf paneli).

### 3.3 Ekran 03: Sonuç ve "Videoda kullan"

- **Bugün:** `/library/<id>` (`apps/studio/src/app/library/[itemId]/page.tsx:15`), yeniden kullanım bağlantıları `apps/studio/src/ui/media-reuse-actions.tsx:6`, kullanıldığı yerler `apps/studio/src/app/library/[itemId]/usage-panel.tsx`. İş sayfası ayrı (`apps/studio/src/app/projects/[id]/works/[workId]/page.tsx:20`).
- **Hedef:** solda büyük resim ve aynı işin diğer sonuçları, sağda "Videoda neyi kullanalım?" sorusu, eylemler ve bilgi satırları.
- **Yeniden kullanılacak:** `usage-panel.tsx` verisi (`apps/studio/src/lib/usage.ts:27`), 3D gösterici `apps/studio/src/app/projects/[id]/works/[workId]/model3d-viewer.tsx`.
- **Kaldırılacak:** `media-reuse-actions.tsx`, iş sayfasındaki foto ve karakter çıktı ızgarası.
- **Faz:** F11.

### 3.4 Ekran 04: Araç panelleri

- **Bugün:** yedi ayrı form: `apps/studio/src/app/new-episode-form.tsx:95`, `apps/studio/src/app/footage-form.tsx:45`, `apps/studio/src/app/youtube-form.tsx:15`, `apps/studio/src/app/motion-form.tsx:30`, `photo-form.tsx`, `apps/studio/src/app/game-asset-form.tsx:29`, `apps/studio/src/app/model3d-form.tsx:22` ve karakter için `apps/studio/src/app/characters/character-create.tsx:14`.
- **Hedef:** beş araç aynı düzende: soru etiketi, girdi, seçim, stil satırı, kapalı "Gelişmiş", altta sabit ana düğme.
- **Yeniden kullanılacak:** gönderim gövdeleri ve sunucu doğrulaması olduğu gibi (`packages/pipeline/src/service.ts:129`, `packages/pipeline/src/service-studio.ts:586`), tahmin ucu `packages/pipeline/src/service.ts:571`, model listesi `apps/studio/src/ui/model-picker.tsx:18`.
- **Kaldırılacak:** yedi form dosyası; `apps/studio/src/ui/tool-flow.tsx`, `apps/studio/src/ui/steps-strip.tsx` ve `apps/studio/src/ui/project-picker.tsx`.
- **Faz:** F10 (fotoğraf), F12 (video), F13 (karakter, oyun varlığı, 3D).

### 3.5 Ekran 05: Karakterler

- **Bugün:** `/characters` (`apps/studio/src/app/characters/page.tsx:10`): kütüphane `apps/studio/src/app/characters/character-library.tsx:10`, banka formu `apps/studio/src/app/characters/character-bank.tsx:25` ve stüdyo formu `apps/studio/src/app/characters/character-studio.tsx:29` iç içe.
- **Hedef:** yalnız kütüphane. Her kartta iki durum satırı ("Foto, animasyon" ve "Çizgi video") ve duruma uygun tek ana eylem.
- **Yeniden kullanılacak:** banka ve ortak kayıt birleştirmesi (`apps/studio/src/app/api/characters/all/route.ts:5`), `CharacterRepository` (`packages/pipeline/src/characters.ts:29`).
- **Kaldırılacak:** sayfadaki iki form ve süzgeçler; `character-create.tsx`.
- **Faz:** F14.

### 3.6 Ekran 06: Karakter kur, görünüm seçimi

- **Bugün:** `/create/character`. On bir görünüm sabit sırayla ve hep birlikte çizilir (`packages/pipeline/src/character-work.ts:24`). Aday seçme adımı yok.
- **Hedef:** dört adım: Tarif et, Ana resmi seç, Görünümleri seç, Onayla. Kutucukla seçim, üç hazır set, kendi görünümünü yazma.
- **Yeniden kullanılacak:** çizim, puanlama ve referans sınırı kodu (`packages/pipeline/src/character-work.ts:40`, `packages/pipeline/src/character-work.ts:75`).
- **Kaldırılacak:** `character-studio.tsx` içindeki tek parça üretim formu.
- **Faz:** F6 (iş akışı), F15 (ekran).

### 3.7 Ekran 07: Karakter, görünüm onayı

- **Bugün:** `/characters/<id>` (`apps/studio/src/app/characters/[id]/character-detail.tsx:10`); onay yalnız 11 resim tamsa açılıyor (`apps/studio/src/app/characters/character-studio.tsx:176`). Tek görünüm yeniden çizilemiyor.
- **Hedef:** onay bandı üstte, on iki kutu, her kutuda yeniden çiz, kusurlu kutular kırmızı ve nedeniyle, altta "Bu karakterle video yap", "Fotoğraf üret", "Yeni görünüm ekle".
- **Yeniden kullanılacak:** çizgi çizim ucu (`apps/studio/src/app/api/characters/studio/[id]/vector/route.ts:6`), kullanım listesi (`apps/studio/src/app/api/characters/studio/[id]/usage/route.ts:14`).
- **Kaldırılacak:** `character-detail.tsx` yerleşimi.
- **Faz:** F6, F15.

### 3.8 Ekran 08: Video 1, senaryo

- **Bugün:** `/episodes/<id>#script`: `apps/studio/src/app/episodes/[id]/steps.tsx:31`, sayfa çatısı `apps/studio/src/app/episodes/[id]/episode-view.tsx:22`, 14 aşama çizgisi `apps/studio/src/app/episodes/[id]/episode-view.tsx:307`.
- **Hedef:** durak çizgisi, sahne satırları doğrudan yazılabilir, yan kolonda onay, not, ses ve dil.
- **Yeniden kullanılacak:** anlatım kaydetme ve geri alma (`apps/studio/src/app/api/episodes/[id]/edits/route.ts:6`, `packages/pipeline/src/editing.ts`), onay eylemi (`packages/pipeline/src/service.ts:921`).
- **Kaldırılacak:** `ScriptTab`, `PipelineRail`, `narration-editor.tsx` önizleme penceresi.
- **Faz:** F16, F17.

### 3.9 Ekran 09: Video 2, kadro

- **Bugün:** `apps/studio/src/app/episodes/[id]/steps.tsx:161`, kalite kartı `apps/studio/src/app/episodes/[id]/steps.tsx:392`, kütüphaneden alma `apps/studio/src/app/episodes/[id]/steps.tsx:368`.
- **Hedef:** kişi, yer ve eşya kartları; her kartta "Değiştir" ve "Notla yeniden çiz"; sorunlu kartta neden ve iki düğme; yanda onay ve "Eksik bir şey ekle".
- **Yeniden kullanılacak:** aday seçme (`select`), çizim kararı (`accept-asset`, `reject-asset`), `reuse-character` eylemleri (`packages/pipeline/src/service.ts:982`).
- **Kaldırılacak:** `ConceptTab` ve hareket modu, ses, gerçekçilik kutuları (yeni yerleri §5).
- **Faz:** F18.

### 3.10 Ekran 10: Video 3, önizleme

- **Bugün:** `apps/studio/src/app/episodes/[id]/steps.tsx:582`, çekim kartı `apps/studio/src/app/episodes/[id]/steps.tsx:785`, ayrıntı `apps/studio/src/app/episodes/[id]/steps.tsx:865`, oynatıcı `apps/studio/src/app/episodes/[id]/timeline-player.tsx:19`, inceleme alanı `apps/studio/src/app/episodes/[id]/review-workspace.tsx:12`.
- **Hedef:** büyük oynatıcı, altında çekim şeridi, yanda zayıf çekimler, seçili çekim için not, iki onay düğmesi.
- **Yeniden kullanılacak:** `timeline-player.tsx` olduğu gibi (tasarımdaki denetim çubuğu ile), baraj hesabı `packages/pipeline/src/state.ts:454`, notla yeniden kurma `packages/pipeline/src/actions.ts:307`.
- **Kaldırılacak:** `ShotsTab` ızgarası, `review-workspace.tsx`, `quality-issue-board.tsx` (yeni hâli §6.5).
- **Faz:** F19.

### 3.11 Ekran 11: Video 4, bitti

- **Bugün:** `apps/studio/src/app/episodes/[id]/overview.tsx:20` içinde oynatıcı, indirmeler, anahtarlar, paket kartı, denetimler, dersler tek uzun sayfada.
- **Hedef:** oynatıcı ve YouTube metinleri solda; indirmeler, "Küçük değişiklik" ve "Sırada ne var?" sağda.
- **Yeniden kullanılacak:** indirme ucu (`apps/studio/src/app/api/episodes/[id]/video/route.ts:29`), `set-captions`, `set-music`, `set-sfx`, `set-short` eylemleri.
- **Kaldırılacak:** `overview.tsx`.
- **Faz:** F20.

### 3.12 Ekran 12: Projeler

- **Bugün:** `apps/studio/src/app/projects/projects-board.tsx:11`, kart `apps/studio/src/app/projects/project-card.tsx:11`, taşıma aracı `apps/studio/src/app/projects/project-migration.tsx:11`.
- **Hedef:** üstte "Kaldığın yer" (resim kolajı ve bekleyenler), altta diğer projeler ve "Projesiz üretimler" kartı.
- **Yeniden kullanılacak:** özetler (`packages/pipeline/src/works.ts:721`), ad değiştirme ve silme (`apps/studio/src/app/api/projects/[id]/route.ts:32`).
- **Kaldırılacak:** `project-card.tsx`, "Videolar (otomatik)" grubu, `project-migration.tsx` (yeni yeri §5).
- **Faz:** F22.

### 3.13 Ekran 13: Proje detayı

- **Bugün:** `apps/studio/src/app/projects/[id]/page.tsx:25`, altı alt sayfa `apps/studio/src/app/projects/[id]/[tab]/page.tsx:18`, varsayılanlar `apps/studio/src/app/projects/[id]/project-defaults.tsx:9` (kaydet düğmeli, yalnız stil ve karakter).
- **Hedef:** bekleyenler, tür sekmeleri, tek ızgara, "Sıradaki adım" kartı; sağda kendiliğinden kaydeden varsayılanlar.
- **Yeniden kullanılacak:** proje detayı verisi `apps/studio/src/lib/projects.ts:136`.
- **Kaldırılacak:** `[tab]` sayfası, `project-defaults.tsx`, sayaç ve maliyet kutuları.
- **Faz:** F23.

### 3.14 Ekran 14: Stil seçici

- **Bugün:** yalnız yeni video formunda, sayfa içinde gömülü galeri (`apps/studio/src/app/style-gallery.tsx:60`); diğer araçlarda düz açılır liste.
- **Hedef:** her yerden açılan 1000 px pencere, arama, sekiz süzgeç, dört kolon, altta seçili stil.
- **Yeniden kullanılacak:** örnek ucu (`apps/studio/src/app/api/styles/[pack]/sample/route.ts:12`), hareketli önizleme listesi `apps/studio/src/lib/style-previews.ts:2`.
- **Kaldırılacak:** `style-gallery.tsx` yerleşimi.
- **Faz:** F7 (gruplar), F9 (pencere), F23 (özel stil ve ekran karşılaştırması).

### 3.15 Ekran 15: Kütüphane

- **Bugün:** `apps/studio/src/app/library/page.tsx:10`, ızgara ve dokuz alanlı süzgeç formu `apps/studio/src/ui/library-grid.tsx:22`. Videolar burada yok: bitmiş videolar galeri kaydı olarak yazılmıyor, ayrı `/videos` sayfasında (`apps/studio/src/app/videos/page.tsx:35`).
- **Hedef:** bütün çıktılar, videolar ve karakterler tek yerde; çoklu seçim; projeye bağlama.
- **Yeniden kullanılacak:** `packages/pipeline/src/works.ts:501`, video süzme `apps/studio/src/lib/library.ts:32`.
- **Kaldırılacak:** `library-grid.tsx`, `/videos` listesi.
- **Faz:** F24.

### 3.16 Ekran 16: İşler

- **Bugün:** `apps/studio/src/app/jobs/jobs-board.tsx:20`; son 12 günlük satırı var, deneme tablosu ve indirme yok.
- **Hedef:** solda üç grup (Sana iş düşenler, Sürenler, Bitenler), sağda düz neden, deneme tablosu, teknik log; ikinci sekmede bütün loglar.
- **Yeniden kullanılacak:** `collectHub`, silme (`apps/studio/src/lib/jobs-hub.ts:138`), durum rozetleri `apps/studio/src/app/jobs-indicator.tsx`.
- **Kaldırılacak:** `jobs-board.tsx` yerleşimi, `work-failure-summary.tsx`.
- **Faz:** F3 (veri), F25 (ekran).

### 3.17 Ekran 17: Bağlantılar

- **Bugün:** `/settings/agents` üç sekmesi (`apps/studio/src/app/models/routing-tabs.tsx:12`): sağlayıcılar `apps/studio/src/app/models/providers-panel.tsx:35`, uzun ayar kartları `apps/studio/src/app/models/config-center.tsx:96`, OpenAI uyumlu servisler `apps/studio/src/app/models/openai-providers.tsx:118`, ACP `apps/studio/src/app/models/acp-agents.tsx:33`.
- **Hedef:** tek liste: servis, durum, ücret türü, "Dene", "Düzenle"; üstte düzeltilebilir uyarı; solda ayar menüsü.
- **Yeniden kullanılacak:** kayıt ve deneme uçları (`apps/studio/src/app/api/settings/config/route.ts:14`, `apps/studio/src/app/api/settings/test/route.ts:7`), mevcut alan bileşenleri "Düzenle" penceresinin içinde.
- **Kaldırılacak:** üç sekmeli yapı.
- **Faz:** F26.

### 3.18 Ekran 18: Görev modelleri

- **Bugün:** `apps/studio/src/app/models/task-routing.tsx:49` ve rol başına seçim `apps/studio/src/app/models/models-form.tsx:39`.
- **Hedef:** üç grup tablo, tek "Ücretli yedeklere de geç" anahtarı, grup başına "Hepsine aynı modeli ver".
- **Yeniden kullanılacak:** `GET/PUT` yönlendirme ucu (`apps/studio/src/app/api/settings/routing/route.ts:48`), etkin görünüm `packages/core/src/model-tasks.ts:256`.
- **Kaldırılacak:** `models-form.tsx` ayrı sayfası; rol başına seçim satır ayrıntısına iner (§6.16).
- **Faz:** F27.

## 4. Düğme ve alan dökümü

Durum sütunu: **Var** = uç ya da servis bugün çalışıyor, yalnız bağlanır. **Genişler** = var olan uca alan ya da eylem eklenir. **Yeni** = bugün yok, fazda yazılır. **İstemci** = sunucu işi yok, yalnız ekran davranışı ya da bağlantı.

Uçlar kısa yazılmıştır: `iş eylemi` = `POST /api/projects/<p>/works/<w>` (`packages/pipeline/src/service-studio.ts:787`), `video eylemi` = `POST /api/episodes/<id>/action` (`packages/pipeline/src/service.ts:895`), `iş aç` = `POST /api/projects/<p>/works`.

### 4.0 Bütün ekranlarda ortak

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Marka adı | Stüdyo'ya döner | `/` | İstemci | F8 |
| Stüdyo, Projeler, Karakterler, Kütüphane, İşler, Ayarlar | Sayfa geçişi, etkin olan işaretli (`aria-current`) | §9 rotaları; bugünkü menü `apps/studio/src/app/nav-menu.tsx` | Genişler | F8 |
| İşler yanındaki üç rozet | Süren (mavi), onay bekleyen (sarı), hata (kırmızı) sayısı. Sayı 0 ise rozet yok. Rozet İşler'i o grupla açar | `GET /api/jobs/hub?summary=1` | Genişler (onay sayısı) | F8 |
| TR / EN | Arayüz dili | bugünkü dil çerezi (`apps/studio/src/app/locale-provider.tsx:23`) | Var | F8 |
| Araç rayı: Video, Fotoğraf, Karakter, Oyun varlığı, 3D model | Aynı sayfada paneli değiştirir. Yarım kalan panel taslağı korunur | `/?tool=<araç>` | İstemci | F9 |

### 4.1 Ekran 01: Stüdyo, ilk açılış

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Projesiz çalışıyorsun" (proje seçici) | Açılır liste: Projesiz, projeler, "Yeni proje" | `GET /api/projects`, `POST /api/projects` | Var; projesiz seçeneği **Yeni** | F2, F10 |
| "Bir konuyu videoya çevir" ve altındaki örnek | Video panelini örnek konuyla doldurur | `/?tool=video&example=topic` | İstemci | F10; panel F12 |
| "Fotoğraf üret" | Fotoğraf panelini örnek tarifle doldurur | `/?tool=photo&example=1` | İstemci | F10 |
| "Karakter kur" | Karakter panelini açar | `/?tool=character` | İstemci | F10; panel F13 |
| "Oyun ikonları üret" | Oyun varlığı panelini üç örnek öğeyle doldurur | `/?tool=game-asset&example=1` | İstemci | F10; panel F13 |
| "Bir nesneyi 3D yap" | 3D panelini örnekle doldurur | `/?tool=model3d&example=1` | İstemci | F10; panel F13 |
| "Kendi çekimlerimden Short yap" | Video paneli, kaynak "Kendi çekimlerim" | `/?tool=video&source=footage` | İstemci | F10; panel F12 |
| "YouTube videosundan Short çıkar" | Video paneli, kaynak "YouTube videosu" | `/?tool=video&source=youtube` | İstemci | F10; panel F12 |
| "Yazı ve grafikle film yap" | Video paneli, kaynak "Yazı ve grafik" | `/?tool=video&source=motion` | İstemci | F10; panel F12 |

Örnek metinler sözlüktedir; dil değişince örnek de değişir. F12 ve F13 bitene kadar video, karakter, oyun varlığı ve 3D örnekleri bugünkü `/create/<tür>` sayfasını açar.

### 4.2 Ekran 02: Stüdyo, işler sürerken

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Tarif alanı | Fotoğraf tarifi, uzunluk sınırı bugünkü gibi | `PhotoWorkInput.prompt` (`packages/core/src/photo.ts:11`) | Var | F10 |
| Karakter kutuları (Evliya, Mira) | Bir karakter seçer; ikinci basış kaldırır. Proje karakterleri önde, sonra son kullanılanlar, en çok dört kutu; fazlası "Hepsi" penceresinde | `GET /api/characters/all` | Genişler (kart durumu, sıralama) | F5, F10 |
| "+ Yeni" | Karakter paneline gider, dönüşte yeni karakter seçili gelir | §7.8 | Yeni | F9, F10 |
| "Resim bırak ya da sağdaki çıktılardan sürükle" | Sürükle bırak, dosya seç, çıktı kartını sürükle. Karakterlerle birlikte en çok dört örnek; kod sınırı bu (`packages/core/src/photo.ts:46`) | `POST /api/gallery/upload` | Yeni | F9 |
| Yatay, Dikey, Kare | Biçim | `aspectRatio` | Var | F10 |
| Stil satırı "Değiştir" | Stil penceresi | §8.2 `StilPenceresi` | Yeni pencere, veri Var | F9 |
| "Gelişmiş, Model otomatik" | Panelin içinde açılır (§4.4) | `GET /api/model-options` | Var | F9, F10 |
| "Fotoğrafı üret" | İşi açar ve başlatır; ortada yeni kart çıkar; panel dolu kalır | `iş aç` + `run` | Genişler (projesiz) | F2, F10 |
| "Çalıştığın proje" | Proje seçici. Seçince varsayılanlar panele dolar | `GET /api/projects` | Var; varsayılan alanlar Genişler | F7, F10 |
| "Projeyi aç" | Proje sayfası | `/projects/<id>` | İstemci | F10 |
| Hepsi, Süren, Onay bekleyen, Biten | Ortadaki kartları süzer. "Biten" yalnız bitenleri, hata ve duran işler "Hepsi" altında kalır | `GET /api/jobs/hub?project=` | Genişler | F3, F10 |
| "Durdur" | İşi durdurur; kart "Durdu" olur | `POST /api/jobs/cancel`, video için `cancel` eylemi | Genişler (kalıcı iz, §7.9) | F3, F10 |
| "Logu aç" | İşler ekranında o iş | `/jobs?job=<id>` | İstemci | F10 |
| "Senaryoyu oku" | Videonun bekleyen durağı | `/videos/<id>/script` | İstemci | F10; ekran F16 |
| Çıktı resmi | Sonuç sayfası | `/library/<id>` | Var | F10 |
| "Videoda kullan" | Sonuç sayfasındaki soruyu açar | `/library/<id>?ask=video` | İstemci | F10, F11 |
| "⋯" | İndir, Projeye bağla, Projeden çıkar, Buna benzer üret, Adını değiştir, Sil | `GET /api/assets/<anahtar>` ve bağlantıda `download` özniteliği (`apps/studio/src/app/api/assets/[...key]/route.ts:30`), `POST /api/links`, `DELETE /api/jobs/hub` | Bağlama ve ad **Yeni**, kalanı Var | F2, F10 |
| "Tekrar dene" | Aynı girdiyle yeniden | `iş eylemi` `resume` / video `resume` | Var | F10 |
| "Nedenini gör" | İşler ekranında o iş, hata bölümü | `/jobs?job=<id>` | İstemci | F10 |

### 4.3 Ekran 03: Sonuç

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Küçük resimler | Aynı işin diğer sonuçları; tek sonuç varsa son çıktılar | `GET /api/gallery?work=<id>` | Genişler (galeri indeksine `workId`) | F2, F11 |
| "Kişiyi: … videoda oynar" | Video paneli açılır, kişi kadroda seçili. Fotoğrafın kayıtlı bir karakteri yoksa düğme "Önce karakter olarak kur" der ve karakter akışına gider, sonra video paneline döner | `/?tool=video&characterId=` ya da §7.8 | Yeni | F11, F12 |
| "Resmi: Fotoğraf videoda bir sahne olur" | Video paneli açılır, resim "sahne olacak resimler" kutusunda | `input.sceneImages` (§7.11) | Yeni | F11, F12 |
| "Buna benzer üret" | Aynı iş girdisiyle panel dolar, yeni sonuç üretilir (önbellek atlanır) | `/?tool=photo&again=<workId>` | Yeni | F11 |
| "Bundan karakter kur" | Karakter paneli açılır, fotoğraf örnek olarak seçili, dönüş adresi yazılı | `/?tool=character&ref=<id>&return=` | Yeni | F6, F11 |
| "İndir" | Dosyayı tam boy indirir; tür ve ölçü yazar | `GET /api/assets/<anahtar>`, `download` özniteliği | Var | F11 |
| "Tarifi gör" | Satırın altında tam tarif ve varsa iyileştirilmiş tarif açılır, "Kopyala" | iş girdisi | Var | F11 |
| "Logu aç" | İşler ekranı | `/jobs?job=<id>` | İstemci | F11 |

Bu ekranın diğer türleri (video, 3D, oyun varlığı, karakter resmi) için hâller §6.17'dedir.

### 4.4 Ekran 04: Araç panelleri

**Video**

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Bir konu, Kendi çekimlerim, YouTube videosu, Yazı ve grafik | Kaynağı değiştirir; alttaki alanlar değişir, ortak alanlar korunur | `POST /api/episodes` gövdesi | Var | F12 |
| Konu alanı | Serbest metin, en az 3 karakter | `topic` | Var | F12 |
| 1, 3, 5, 10 dk | Süre | `minutes` | Var | F12 |
| Animasyon, Çizgi, **Gerçekçi** | Görünüm (§7.6). Üçüncü kutu tasarımda yok, Q4 kararıyla eklenir | `look` | Yeni | F7, F12 |
| "Hareketli çekim" | Hepsi, Önemli anlar, Hiçbiri (§6.11). Gerçekçi "Hepsi", Animasyon "Önemli anlar" ile açılır; Çizgi'de satır yok | `motionMode`: `animated`, `mixed`, `still` | Var | F7, F12 |
| "Nasıl hareket etsin?" | İsteğe bağlı not. Çekim planı nota uyar (§7.18). Gerçekçi'de açık durur, Animasyon'da "Hareketli çekim" satırına basınca çıkar | `motionBrief` | Yeni | F7, F12 |
| Karakter kutuları | Kadro; Animasyon ve Gerçekçi'de en çok dört kimlik kartı, Çizgi'de çizgi çizimi olan karakterler | `cardCharacters`, `presenter`, `bankCast` | Var; eksik kart Genişler | F5, F12 |
| "Senaryo seçsin" | Karakter zorunlu değil, kadroyu senaryo belirler | boş seçim | Var | F12 |
| "Yeni" | Karakter akışı, dönüşte seçili | §7.8 | Yeni | F9, F12 |
| Stil "Değiştir" | Stil penceresi | `stylePack`, `customStyleId` | Var | F12 |
| "Gelişmiş" | §5'teki uzman alanları | aşağıda | Var | F12 |
| "Senaryoyu yaz" | Videoyu açar, senaryoyu yazdırır, ortada kart çıkar | `POST /api/episodes` | Genişler (projesiz) | F2, F12 |

**Fotoğraf** (üst kısmı 4.2'de)

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Resmi çizen model" | Model listesi, "Otomatik" önde | `providerId` | Var | F10 |
| "Olmazsa denenecek" | Bu üretimin yedeği. "Otomatik" = görev modellerindeki Yedek 1, Yedek 2 sırası; başka servis eklenmez (§7.10) | `fallbackProviderIds` | Yeni (iş girdisine isteğe bağlı alan; `RoutePolicy.order`'a yazılır, `packages/media-gateway/src/router.ts:16`) | F4, F10 |
| "Tarifi iyileştiren model" | Yazı modeli | `agentModels["art-director"]` | Var | F10 |
| 1, 2, 3, 4 | Kaç farklı sonuç (8'e kadar olan sayı §6.12'de) | `count`, `mode: "variations"` | Var | F10 |
| "Tarifi önce iyileştir" | Anahtar | `improvePrompt` | Var | F10 |
| "Stile sıkı bağlı kal" | Anahtar; stil yoksa kapalı ve nedeni yazılı | `styleLock` | Var | F10 |
| "Harcama sınırı: Sınır yok" | Boş bırakılabilir | `budgetUsd` isteğe bağlı olur | Genişler | F4, F10 |

**Karakter**

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Adı ne?" | Zorunlu, en çok 80 karakter | `name` | Var | F13 |
| "Nasıl biri?" | Görünüş tarifi. Fotoğraf verilirse boş bırakılabilir, fotoğraftan doldurulur | `description`, `distinctive` | Genişler (fotoğraftan doldurma) | F6, F13 |
| "Fotoğraf ekle" | En çok altı örnek; yükle, sürükle ya da kütüphaneden seç | `POST /api/gallery/upload`, `referenceItemIds` | Yeni yükleme | F9, F13 |
| "Tam set, 12 resim … Seç" | Set seçimi; "Seç" 06'daki kutuları açar | `slots` | Yeni | F6, F13 |
| Stil "Değiştir" | Stil penceresi | `artStyle`, `stylePackId` | Var | F13 |
| "Gelişmiş" | Ayırt edici özellikler, resim modeli, kontrol modeli, yedek, harcama sınırı | `providerId`, `agentModels`, `budgetUsd` | Var | F13 |
| "Karakteri oluştur" | Kaydı ve işi açar, iki aday çizer, 06'ya geçer | `POST /api/characters/studio` + `iş aç` | Genişler | F6, F13 |

**Oyun varlığı**

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Öğe çipi, "… öğesini çıkar" | Listeden siler | `names[]` | Var | F13 |
| "Yeni öğe yaz" | Yazıp Enter; virgülle toplu ekleme | `names[]` | Var | F13 |
| İkon, Eşya, Zemin, Arayüz | Tür | `assetType` | Var | F13 |
| Piksel, Suluboya, Çizgi roman | Hızlı stil çipleri; sonda "Hepsi" stil penceresini açar | `styleLockId` | Var | F13 |
| "Gelişmiş" | §6.13 | | Var | F13 |
| "3 öğeyi üret" | Sayı öğe adedine göre değişir | `iş aç` + `run` | Genişler (projesiz, sınırsız) | F2, F4, F13 |

**3D model**

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Nesne tarifi | Serbest metin | `prompt` | Var | F13 |
| "Kütüphaneden fotoğraf seç" | Renk ve stil örneği. Alt satırda "Renkleri ve tarzı alınır, biçimi tariften çıkar" yazar | `referenceItemId` | Var | F13 |
| "Gelişmiş" | Stil, karakter renkleri, tasarlayan model | `stylePackId`, `characterId`, `agentModels` | Var | F13 |
| "Modeli üret" | İşi başlatır | `iş aç` + `run` | Genişler (projesiz) | F2, F13 |

### 4.5 Ekran 05: Karakterler

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Karakter ara" | Ad, rol ve seriye göre süzer | istemci süzmesi (`apps/studio/src/app/characters/character-library.tsx:21`) | Var | F14 |
| "Yeni karakter" ve son kart "Yeni karakter kur" | Karakter paneli | `/?tool=character` | İstemci | F14 |
| Kart resmi | Karakter sayfası | `/characters/<id>` | Var | F14 |
| "Devam et" | Yarım kalan işi kaldığı yerden sürdürür. İş bekliyorsa ilgili adımı açar | `iş eylemi` `run` | Genişler | F6, F14 |
| "Nedenini gör" | İşler ekranı | `/jobs?job=` | İstemci | F14 |
| "Kullan" | Küçük menü: Video yap, Fotoğraf üret, Oyun varlığı üret, 3D model | `/?tool=…&characterId=` | İstemci | F14 |
| "Görünüm ekle" | Yalnız çizgi çizimi olan karakter için foto görünümü akışı | `/characters/<id>/build` | Yeni | F14, F15 |

### 4.6 Ekran 06: Karakter kur

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Adım çizgisi (Tarif et, Ana resmi seç, Görünümleri seç, Onayla) | Biten adım tıklanır, geri dönülür | iş durumu | Yeni | F15 |
| Aday 1, Aday 2 | Ana resmi seçer | `select-main` | Yeni | F6, F15 |
| "Başka aday çiz" | İki yeni aday; önceki adaylar kalır, üç turdan sonra düğme "Tarifi değiştir" önerir | `redraw-main` | Yeni | F6, F15 |
| "Yalnız yönler", "Tam set", "Kendim seçeyim" | Hazır setler | istemci | Yeni | F15 |
| On iki kutu | Aç, kapa. "Önden" kapanmaz: ana resim odur | `slots[]` | Yeni | F6, F15 |
| "Örnek: at üstünde, profilden" + "Listeye ekle" | Kendi görünümünü yazar; en çok altı tane, silinebilir | `add-slot` | Yeni | F6, F15 |
| "Geri" | Ana resim adımı | istemci | İstemci | F15 |
| "12 görünümü üret" | Sayı seçime göre; başlatır ve 07'yi açar | `generate-slots` | Yeni | F6, F15 |

### 4.7 Ekran 07: Karakter, görünüm onayı

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Çizgi video için de çiz" | Aynı kişinin çizgi çizimini yaptırır | `POST /api/characters/studio/<id>/vector` | Var | F15 |
| "3 pozu yeniden çiz" | Sorunlu olanların hepsini | `redraw-slots` | Yeni | F6, F15 |
| "Karakteri onayla" | Kartı onaylar. Eksik görünüm varsa bir kez uyarır, engellemez | `POST /api/characters/studio/<id>/identity-card` | Genişler (Q5) | F5, F15 |
| Her kutuda yeniden çiz | Küçük pencere: isteğe bağlı not, "Yeniden çiz" | `redraw-slots` {slot, note} | Yeni | F6, F15 |
| Kutu resmi | Büyük resim, denetim nedeni, "Bunu kullan" (kusuru kabul et), indir | `accept-slot` | Yeni | F6, F15 |
| "Bu karakterle video yap" | Video paneli, karakter seçili | `/?tool=video&characterId=` | İstemci | F15 |
| "Fotoğraf üret" | Fotoğraf paneli | `/?tool=photo&characterId=` | İstemci | F15 |
| "Yeni görünüm ekle" | Yazma kutusu, aynı 06'daki | `add-slot` + `generate-slots` | Yeni | F6, F15 |

### 4.8 Ekran 08: Senaryo

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Durak çizgisi | Yapılmış ve sıradaki durak açılır; ötesi kapalı | `/videos/<id>/<durak>` | Yeni | F16 |
| "Ayrıntı ve log" | Ayrıntı sayfası (§6.18) | `/videos/<id>/details` | Yeni | F16 |
| Sahne metinleri | Doğrudan yazılır. Yazınca satırda "Kaydet" ve "Vazgeç" belirir (§6.3) | `POST /api/episodes/<id>/edits`, `edit-narration` | Var | F16 |
| "Senaryo tamam, kadroya geç" | Onaylar ve kadroyu çizdirir. Kaydedilmemiş metin varsa önce kaydeder | `approve-script` | Var | F16 |
| Not alanı + "Notla yeniden yaz" | Senaryoyu notla baştan yazar. Elle yapılan düzeltmeler kaybolacaksa önce söyler | `rewrite-script` {note} | Genişler | F16 |
| "Anlatan ses" | Ses listesi; örneği olan seste "Dinle"; kalan kota altta. Bugün ses örneği yok (`apps/studio/src/lib/voices.ts:4`): bu videoda o sesle okunmuş sahne varsa o çalar, yoksa düğme çıkmaz (§15) | `change-voice` | Var | F16 |
| "Dil" | Dil seçer. Onay sorusu: "Senaryo Almanca baştan yazılacak. Elle yaptığın 3 düzeltme gider." Düğmeler: "Baştan yaz", "Vazgeç" | `set-lang` | Yeni | F16 |

### 4.9 Ekran 09: Kadro

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Değiştir" | Küçük pencere: diğer adaylar, kütüphaneden seç | `select`, `reuse-character` | Var | F18 |
| "Notla yeniden çiz" | Not alanı kart içinde açılır | `redraw-cast` {castId, note}; çizgi çizimde `reject-asset` {note} | Genişler | F18 |
| "Yeniden çiz" (sorunlu kart) | Notsuz yeniden çizer | aynı | Genişler | F18 |
| "Yine de kullan" | Sorunu kabul eder, sarı işaret "Sen kabul ettin" olur | `accept-asset`; raster adayda `select` | Var | F18 |
| "Kadro tamam, videoyu üret" | Onaylar, önizlemeye kadar üretir. Bilinen ücretli tutar varsa önce bir kez sorar. Hareket notu yazıldıysa kliplerin tutarı çekim listesi çıkınca sorulur (§7.18) | `approve-concept` | Var; tutar onayı F4 | F18 |
| "Eksik bir şey ekle" | Pencere: kişi, yer ya da eşya; ad ve tarif; ya da kayıtlı karakter | `add-cast` | Yeni | F18 |

### 4.10 Ekran 10: Önizleme

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Oynat, zaman çubuğu | Render olmadan oynatır | `apps/studio/src/app/episodes/[id]/timeline-player.tsx:19` | Var | F19 |
| Çekim 1–8 | O çekime atlar ve seçer; zayıf çekim kırmızı çerçeveli | `GET /api/episodes/<id>/timeline` | Var | F19 |
| Zayıf çekim satırları | Çekimi seçer, nedeni yazar | §6.5 listesi | Genişler | F19 |
| Not + "Bu çekimi yeniden çiz" | Notla o çekimi yeniden kurar. Notsuz basılırsa bulgularla yeniden kurar; ikisi de yoksa kareyi yeniden çizer. `replan` bugün yalnız Çizgi'de çalışır (`packages/pipeline/src/actions.ts:308`); Animasyon ve Gerçekçi'de `redraw` isteğe bağlı `note` alır | `replan` (Çizgi), `redraw` {note} | Çizgi'de Var, ötekilerde Genişler | F19 |
| Çekimdeki "Hareketli" ya da "Sabit" işareti | Animasyon ve Gerçekçi'de seçili çekimi, ya da seçilen çekimleri değiştirir. Hareketliye çevirmenin tutarı basmadan önce yazılıdır; sabite çevirmek ücretsizdir (§7.18) | `set-shot-motion` {shotIds, moving} | Yeni | F19 |
| "Bu haliyle tamam, videoyu çıkar" | Onaylar ve videoyu çıkarır. Zayıf çekim varsa düğmenin üstünde sayısı yazılı | `approve-preview` | Var | F19 |
| "2 zayıf çekimi birden düzelt" | Bütün zayıfları bulgularıyla yeniden kurar | `replan` (not boş) | Var | F19 |

### 4.11 Ekran 11: Bitti

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Oynatıcı | Bitmiş video | `GET /api/episodes/<id>/video` | Var | F20 |
| Üç "Kopyala" (başlık, açıklama, etiketler) | Panoya kopyalar, düğme iki saniye "Kopyalandı" yazar | `state.package` | Var | F20 |
| "Videoyu indir" | MP4; altta süre ve boyut | aynı uç | Var | F20 |
| "Dikey Short" | Short indirir; yoksa "Short çıkar" olur | `?short`, `set-short` + `resume` | Var | F20 |
| "Kapak resmi", "Altyazı" | JPG ve SRT | `?thumb`, `?srt` | Var | F20 |
| "Paylaşım metni" | `.youtube.txt` indirir | `?package` | Yeni sorgu; dosya bugün yazılıyor | F20 |
| "Altyazı görünsün", "Arka plan müziği", "Efekt sesleri" | Anahtar. Değişince altta tek düğme: "Değişiklikleri uygula, yaklaşık 4 dakika" | `set-captions`, `set-music`, `set-sfx`, sonra `resume` | Var | F20 |
| "Aynı karakterle yeni video" | Video paneli: karakter, stil, dil, ses, seri dolu; konu boş | `/?tool=video&from=<id>` | Yeni | F12, F20 |
| "Videodan fotoğraf çıkar" | Oynatıcıdaki kareyi kütüphaneye kaydeder. Düğme basılınca "Bu anı al" çubuğu açılır | tarayıcıda kare alma + `POST /api/gallery/upload` | Yeni | F20 |

### 4.12 Ekran 12: Projeler

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Proje ara" | Ada göre süzer | istemci | Var | F22 |
| "Yeni proje" | Ad sorar, oluşturur, proje sayfasını açar | `POST /api/projects` | Var | F22 |
| "⋯" (kart) | Adını değiştir, Kapak resmini değiştir, Sil. "Sil" pencereyi açar | `PATCH` | Ad Genişler, kapak **Yeni** | F2, F22 |
| Silme penceresi | "Üretimleri projesize taşı", "Üretimleriyle birlikte sil", "Vazgeç". Hiçbiri önceden seçili değildir; iki seçeneğin sayısı da yazar (§7.2) | `GET /api/projects/<id>?impact=1`, `DELETE /api/projects/<id>?mode=` (zorunlu) | Genişler | F2, F22 |
| "Oku" | Bekleyen senaryo | `/videos/<id>/script` | İstemci | F22 |
| "Düzelt" | Hatalı iş | `/jobs?job=` | İstemci | F22 |
| "Projeye bak" | Proje sayfası | `/projects/<id>` | Var | F22 |
| "Projesiz üretimler" kartı, "projelere yerleştir" | Kütüphaneyi projesiz süzgeciyle, seçim açık getirir | `/library?project=none&select=1` | Yeni | F22, F24 |
| "Projesiz üretimler" kartının "⋯" düğmesi | Yalnız "Kütüphanede aç"; ad değişmez, silinmez | istemci | İstemci | F22 |

### 4.13 Ekran 13: Proje detayı

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Adını değiştir" | Başlık yerinde düzenlenir; Enter kaydeder, Esc vazgeçer | `PATCH` | Var | F23 |
| "⋯" | Kapak resmi, Kütüphanede aç, Harcamayı gör, Sil. "Sil" 4.12'deki pencereyi açar | `DELETE …?mode=` | Genişler | F22, F23 |
| "Senaryoyu oku", "Devam et" | Bekleyen ve duran işler | bağlantı, `iş eylemi` | Var | F23 |
| Altı tür sekmesi | Izgarayı süzer; sayı 0 olan sekme de basılır ve boş hâlinde üretim önerir | `GET /api/gallery?project=&kind=` | Genişler (üyelik) | F2, F23 |
| Çıktı kartları | Sonuç, video ya da karakter sayfası | bağlantı | Var | F23 |
| "Sıradaki adım" kartı | Kuralla seçilen tek öneri (§7.13); düğmesi ilgili paneli dolu açar | istemci + proje özeti | Yeni | F23 |
| "Stili değiştir" | Stil penceresi; seçim hemen kaydolur | `PATCH defaults.stylePackId` | Genişler | F7, F23 |
| Karakter satırları | Projenin karakterlerini seçer, bırakır | `PATCH defaults.characterIds` | Var | F23 |
| "Yeni karakter kur" | Karakter akışı, dönüş bu proje | §7.8 | Yeni | F9, F23 |
| Dil, Ses, Biçim, Görünüm | Satıra basınca liste; seçim hemen kaydolur, "Kaydedildi" yazısı bir an görünür | `PATCH defaults` | Yeni | F7, F23 |

### 4.14 Ekran 14: Stil penceresi

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Arama | Ad ve açıklamada arar, iki dilde | istemci, `STYLE_PACKS` | Var | F9 |
| "Kapat", Esc, dışına basma | Seçimi değiştirmeden kapatır; odak açan düğmeye döner | istemci | Yeni | F9 |
| Sekiz süzgeç | Gruba göre | `StylePack.group` | Yeni | F7, F9 |
| Stil kartları | Ön seçim; üzerine gelince hareketli örnek | örnek ucu | Var | F9 |
| "Stilsiz devam et" | Fotoğraf ve oyun varlığında stil yok; videoda metin "Stili konuya göre sen seç" | `stylePack: "auto"` | Var | F9 |
| "Bu stili kullan" | Seçer ve kapatır | istemci | Yeni | F9 |

### 4.15 Ekran 15: Kütüphane

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Ne arıyorsun?" | Başlık, tarif, karakter ve proje adında arar | `GET /api/gallery?q=` | Genişler (video, karakter) | F24 |
| Altı tür çipi | Süzer | `kind=` | Genişler | F24 |
| "Proje: Hepsi ve projesizler" | Hepsi, Projesiz, projeler | `project=` | Genişler | F2, F24 |
| "Sırala: En yeni" | En yeni, en eski, ada göre | `sort=` | Yeni | F24 |
| Kart kutusu | Seçer; Shift ile aralık | istemci | Yeni | F24 |
| Kart | Sonuç sayfası | bağlantı | Var | F24 |
| "Projeye bağla" | Proje listesi, birden çok seçilir; "Yeni proje" de var. Bağlı olduğu projeler işaretli gelir | `POST /api/links` | Yeni | F2, F24 |
| "Videoda kullan" | Seçili fotoğraf ve karakterlerle video paneli. Video, oyun varlığı ya da 3D seçiliyse kısaca söyler ve onları dışarıda bırakır | `/?tool=video&refs=` | Yeni | F12, F24 |
| "İndir" | Tek dosya ya da tek ZIP | `GET /api/gallery/zip?ids=` | Yeni | F24 |
| "Vazgeç" | Seçimi bırakır | istemci | İstemci | F24 |

### 4.16 Ekran 16: İşler

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "İşler", "Bütün loglar" sekmeleri | İkincisi bütün işlerin denemelerini tek akışta gösterir | `GET /api/jobs/hub`, `GET /api/jobs/logs` | İkincisi Yeni | F3, F25 |
| İş satırları | Sağda ayrıntı | `GET /api/jobs/hub` | Var | F25 |
| "Tekrar dene" | Kaldığı yerden | `resume` | Var | F25 |
| "Başka modelle dene" | Küçük liste, o işin görevi için çalışan modeller; seçince yeniden başlar | `resume` {providerId, agentModels} | Genişler (video için de) | F25 |
| "Bağlantılarda düzelt" | Hatalı servisin satırı açık ve vurgulu | `/settings/connections?service=` | Yeni hedef | F25, F26 |
| "Hepsi", "Yalnız hatalar" | Log süzgeci | `attempts` | Yeni | F3, F25 |
| "Kopyala" | Görünen logu panoya | istemci | Yeni | F25 |
| "Dosya indir" | `.log` metin dosyası | `GET /api/jobs/logs?job=&download=1` | Yeni | F3, F25 |

### 4.17 Ekran 17: Bağlantılar

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| Sol menü: Bağlantılar, Görev modelleri, Fiyatlar, Maliyetler, Kurallar, Dersler, Geliştirici araçları | Sayfa geçişi | §9 | Var | F26 |
| "Hepsini dene" | Bütün servisleri sırayla dener. Yalnız ücretsiz deneme çağrısı yapar | `POST /api/settings/test` | Var | F26 |
| "Servis ekle" | Pencere: hazır şablonlar, OpenAI uyumlu adres, komut satırı ajanı, ComfyUI | `PUT /api/settings/openai-providers`, `PUT /api/settings/acp`, `POST /api/settings/comfy-workflows/<id>` | Var | F26 |
| "Sınırı 1 yap" | Aynı anda kaç referans gideceğini servisin kabul ettiği sayıya çeker | `i2iMaxRefs` (`packages/core/src/openai-providers.ts:37`) | Genişler (öneriyi üreten kural) | F26 |
| Satırda "Dene" | Tek servis | `POST /api/settings/test`, `/probe` | Var | F26 |
| Satırda "Düzenle" | Servisin bütün alanları aynı düzende bir pencerede | `PUT /api/settings/config` | Var | F26 |

### 4.18 Ekran 18: Görev modelleri

| Öğe | Ne yapar | Bağlantı | Durum | Faz |
| --- | --- | --- | --- | --- |
| "Ücretli yedeklere de geç" | Tek anahtar. Açık: her görevde ücretli yedek serbest; kapalı: hiçbirinde değil. Fiyat bildirmeyen servis yedek olarak ücretli gibi süzülür (R-002). Görev başına farklı kayıt varsa anahtar "Karışık" yazar | `PUT /api/settings/routing` (`allowPaidFallback`, `packages/core/src/model-tasks.ts:104`) | Genişler (toplu yazma) | F27 |
| "Hepsine aynı modeli ver" (üç grup) | Gruptaki uygun görevlere tek model; uygun olmayanı söyler | `PUT /api/settings/routing` | Genişler | F27 |
| "Değiştir" | Satır açılır: asıl model, yedekler sırayla, rol ayrıntısı (§6.16). Yazılan sıra belirleyicidir: OmniRoute sıradaysa sorulmadan denenir, sırada olmayan servis denenmez (§7.10) | aynı uç | Genişler | F4, F27 |

### 4.19 Yapılamayan ya da çok pahalı olanlar

Hiçbir düğme boş bırakılmadı. Aşağıdakiler ekrandaki sözün bir kısmını karşılar; fark burada açıkça yazılıdır.

| Düğme | Ne yapılamıyor | Neden | Yerine |
| --- | --- | --- | --- |
| "Fotoğraf seç" (3D panel) | Fotoğraftaki nesnenin biçimini birebir çıkarmak | Model, yazıdan temel parçalarla kuruluyor (`packages/pipeline/src/model3d.ts:19`). Fotoğraftan 3D için yeni ve ücretli bir servis gerekir | Renk ve tarz alınır; panel bunu yazar |
| "Videoda kullan" (3D model için) | 3D modeli sahnede döndürmek | Video tarafı GLB okumuyor; yeni üretim yeteneği demek (kapsam dışı) | Seçilen açının resmi sahne olur |
| "Notla yeniden çiz" (tek çekim) | Yalnız bir çekimi değiştirmek | Çizgi videoda yönetmen sahneyi bütün planlıyor (`packages/pipeline/src/actions.ts:307`); komşu çekimler de değişebilir | Düğmenin altında "Bu sahnedeki 3 çekim birlikte yenilenir" yazar |
| "Anlatan ses" (video bittikten sonra) | Sesi anında değiştirmek | Ses değişince zamanlama, çekimler ve video yeniden çıkar; kod bugün hata veriyor (`packages/pipeline/src/actions.ts:337`) | Satır görünür kalır; "Videoyu yeni sesle kopyala" önerir: yeni video aynı senaryoyla açılır |
| "Durdur" | O an sağlayıcıda süren tek çağrıyı geri almak | Sağlayıcı isteği iptal etmiyor, tutar yazılabilir | İş hemen durur; kartta "Son istek sürüyordu, tutarı yazılabilir" notu yalnız ücretli serviste çıkar |
| "Nasıl hareket etsin?" (sabit çekimde kamera hızı) | "Yavaş yaklaşsın" sözündeki hız | Sabit çekimde kamera beş hazır hareketten biridir, hızı çekim süresinden çıkar (`packages/pipeline/src/timing.ts:91`) | Hız yalnız hareketli çekimde uygulanır; sabitte yön uygulanır |
| "Buna benzer üret" | Aynı kompozisyonu birebir korumak | Resim modelleri aynı tarife farklı sonuç verir | Aynı tarif ve referanslarla yeni sonuç |

## 5. Kaybolmayan özellikler

Bugünkü her özellik ve form alanı burada. "Yeni yeri" bir ekranla ve fazla bağlıdır. **Önde** = kapalı bölüme inmeden görünür. **Gelişmiş** = panelin kapalı bölümü. Yeniden tasarlananların ayrıntısı §6'dadır.

### 5.1 Konudan video formu (`new-episode-form.tsx`)

| Alan | Kod | Yeni yeri | Faz |
| --- | --- | --- | --- |
| Hazır konu örnekleri, konu | `apps/studio/src/app/new-episode-form.tsx:460` | Ekran 01 örnekleri; video paneli, önde | F10, F12 |
| Video ön ayarı (YouTube, YouTube Shorts, Reels, TikTok) | `apps/studio/src/app/new-episode-form.tsx:417` | Biçimle karşılanır: Yatay = `youtube`, Dikey = `youtube-shorts`. Reels ve TikTok aynı ayarı verir (`packages/core/src/video-presets.ts:9`); Gelişmiş'te "Nerede yayınlanacak?" listesinde kalır, MCP ve CLI değişmez | F12 |
| Seri | `apps/studio/src/app/new-episode-form.tsx:437` | §6.9 | F12, F20 |
| Dil, dakika | `apps/studio/src/app/new-episode-form.tsx:586` | Dakika önde; dil Gelişmiş'in ikinci satırı, projeden dolar | F12 |
| Kademe (ekonomi, standart, premium) | `apps/studio/src/app/new-episode-form.tsx:598` | Gelişmiş, "Kalite: Ekonomik, Dengeli, En iyi" | F12 |
| Hareket modu (animated, mixed, still, vector) | `apps/studio/src/app/new-episode-form.tsx:467` | Görünüm kutuları (§7.6). Altında "Hareketli çekim": Hepsi, Önemli anlar, Hiçbiri (= yalnız resim) ve hareket notu (§6.11). Oran sayısı Gelişmiş'te | F7, F12 |
| Ses | `apps/studio/src/app/new-episode-form.tsx:590` | Panelde Gelişmiş, projeden dolar; Senaryo durağında önde | F12, F16 |
| Bütçe | `apps/studio/src/app/new-episode-form.tsx:633` | Gelişmiş, "Harcama sınırı", isteğe bağlı (§7.10) | F4, F12 |
| Dikey | `apps/studio/src/app/new-episode-form.tsx:637` | Gelişmiş'in ilk satırı "Biçim: Yatay, Dikey" | F12 |
| Altyazı, efekt, müzik, Short | `apps/studio/src/app/new-episode-form.tsx:641` | Gelişmiş'te dört anahtar; Bitti durağında önde | F12, F20 |
| Kare incelemesi (`qa`) | `apps/studio/src/app/new-episode-form.tsx:642` | Gelişmiş, "Kareleri denetle". Gerçekçi ve karakter varsa açık kalır, nedeni yazılır | F12 |
| Gerçekçilik (`realism`) | `apps/studio/src/app/new-episode-form.tsx:643` | §6.8 | F12, F18 |
| Yan görünüm, ters açı, oda eşyası | `apps/studio/src/app/new-episode-form.tsx:644` | Gelişmiş, yalnız Çizgi'de: "Yürürken yandan çiz", "Aynı odayı iki yönden göster", "Odaları döşe" | F12 |
| 3D sahne (`world`) | `apps/studio/src/app/new-episode-form.tsx:648` | Gelişmiş, yalnız Çizgi'de "3D sahne"; Bitti durağında "Küçük değişiklik" altında (§6.8) | F12, F20 |
| Stil paketi, galeri | `apps/studio/src/app/new-episode-form.tsx:486` | Stil satırı ve penceresi | F9 |
| Özel stil | `apps/studio/src/app/custom-style-editor.tsx:86` | §6.10 | F23 |
| Stil ipucu, çizgi kalınlığı | `apps/studio/src/app/new-episode-form.tsx:509`, `apps/studio/src/app/new-episode-form.tsx:513` | §6.10 | F9, F23 |
| Banka karakteri, sunucu | `apps/studio/src/app/character-bank-picker.tsx` | Karakter kutuları; "Anlatan bu kişi" işareti (§6.7) | F12 |
| Kimlik kartlı karakterler | `apps/studio/src/app/new-episode-form.tsx:549` | Karakter kutuları | F12 |
| Klip modeli, yazı modelleri | `apps/studio/src/ui/model-picker.tsx:62` | Gelişmiş | F12 |
| Tahmini tutar ve süre | `apps/studio/src/app/new-episode-form.tsx:666` | §6.11 | F4, F12 |
| Taslak saklama ve geri yükleme | `apps/studio/src/app/new-episode-form.tsx:259` | Bütün araçlarda (§7.8) | F9 |

### 5.2 Öteki video kaynakları

| Alan | Kod | Yeni yeri | Faz |
| --- | --- | --- | --- |
| Çekimlerim: dosyalar, kütüphaneden seç | `apps/studio/src/app/footage-form.tsx:157` | Video paneli, kaynak "Kendi çekimlerim", önde. Resim ve sonuç sayfasından gelen öğe de buraya düşer | F12 |
| Çekimlerim: kısa tarif, ekrana yazılacaklar | `apps/studio/src/app/footage-form.tsx:197` | Tarif önde ("Ne anlatsın?"), yazılar Gelişmiş | F12 |
| Çekimlerim: süre, dil, ses, bütçe, anlatım, konuşmayı yazıya dökme, altyazı, müzik, efekt | `apps/studio/src/app/footage-form.tsx:202` | Süre önde (15, 30, 60 sn ve "Başka"); kalanı Gelişmiş | F12 |
| YouTube: adres, haklar kutusu | `apps/studio/src/app/youtube-form.tsx:134` | Önde; haklar kutusu işaretlenmeden düğme çalışmaz ve nedeni yazılır | F12 |
| YouTube: not, adet, en kısa, en uzun, dil, bütçe, altyazı, müzik, efekt, yazıya dökme | `apps/studio/src/app/youtube-form.tsx:81` | Adet önde; kalanı Gelişmiş | F12 |
| Grafik film: tarif, süre, biçim | `apps/studio/src/app/motion-form.tsx:106` | Önde | F12 |
| Grafik film: marka renkleri, logolar | `apps/studio/src/app/motion-form.tsx:140` | Önde "Renklerin" ve "Logon ya da ekran görüntün" | F12 |
| Grafik film: anlatım, ses, dil, bütçe, müzik, efekt, altyazı | `apps/studio/src/app/motion-form.tsx:185` | Gelişmiş | F12 |

### 5.3 Fotoğraf, karakter, oyun varlığı, 3D

| Alan | Kod | Yeni yeri | Faz |
| --- | --- | --- | --- |
| Foto: tek, çeşit, toplu | `apps/studio/src/app/photo-form.tsx:180` | §6.12 | F10 |
| Foto: boy (küçük, orta, büyük) | `apps/studio/src/app/photo-form.tsx:185` | Gelişmiş, "Boy" | F10 |
| Foto: örnek resimler, stil, stil kilidi, tarif iyileştirme | `apps/studio/src/app/photo-form.tsx:134` | Panel ve Gelişmiş, ekran 04 | F10 |
| Foto: tahmin | `apps/studio/src/app/photo-form.tsx:198` | §6.11 | F4, F10 |
| Karakter: ad, tarif, ayırt ediciler, fotoğraf, bütçe | `apps/studio/src/app/characters/character-studio.tsx:154` | Karakter paneli | F13 |
| Karakter: onaysız kullanım | `apps/studio/src/app/characters/character-studio.tsx:177` | Q5 düzeni | F5, F15 |
| Çizgi karakter ekleme (banka): ad, rol, tarif, stil, çizgi, gerçek kişi araması | `apps/studio/src/app/characters/character-bank.tsx:97` | §6.7 | F13, F15 |
| Maskot (seri) | `apps/studio/src/app/characters/character-bank.tsx:223` | §6.7 | F15 |
| Karakterin göründüğü videolar | `apps/studio/src/app/characters/character-bank.tsx:193` | Karakter sayfası, "Kullanıldığı yerler" | F15 |
| Karakter süzgeçleri | `apps/studio/src/app/characters/character-library.tsx:14` | Arama kutusu ve kart durum satırları; süzgeç kalkar, arama "foto", "çizgi", "eksik" sözlerini tanır | F14 |
| Oyun varlığı: stil modu, serbest stil tarifi, stil kilidi | `apps/studio/src/app/game-asset-form.tsx:195` | Stil çipleri; serbest tarif Gelişmiş | F13 |
| Oyun varlığı: tarif, karakter, arka plan, sayı, boyut, boşluk, bütçe | `apps/studio/src/app/game-asset-form.tsx:192` | §6.13 | F13 |
| Oyun varlığı: öğe denetimi, orijinal/temiz/beyaz/koyu görünüm, seçileni yeniden dene, onay | `apps/studio/src/app/game-asset-form.tsx:233` | §6.13 | F11, F13 |
| Oyun varlığı: sheet, manifest, önizleme indirme | `apps/studio/src/app/game-asset-form.tsx:216` | Sonuç sayfasında "İndir" menüsü | F11 |
| 3D: tarif, stil, karakter, palet örneği | `apps/studio/src/app/model3d-form.tsx:133` | Panel ve Gelişmiş | F13 |
| 3D: döndürülebilir önizleme, onay, yeniden kur, tarif, GLB | `apps/studio/src/app/projects/[id]/works/[workId]/model3d-work-view.tsx:182` | Sonuç sayfası, 3D hâli (§6.17) | F11 |

### 5.4 Video sayfası (`episodes/[id]`)

| Özellik | Kod | Yeni yeri | Faz |
| --- | --- | --- | --- |
| 14 aşama çizgisi | `apps/studio/src/app/episodes/[id]/episode-view.tsx:307` | Dört durak; 14 aşama "Ayrıntı ve log" sayfasında | F16 |
| Canlı ilerleme, kalan süre, son günlük | `apps/studio/src/app/episodes/[id]/episode-view.tsx:412` | Duraklar arası bekleme ekranı ve Stüdyo kartı | F16 |
| Seri düzenleme | `apps/studio/src/app/episodes/[id]/episode-view.tsx:261` | §6.9 | F20 |
| "Harcanan / tavan", ajan maliyeti, tahmin tablosu | `apps/studio/src/app/episodes/[id]/costs-panel.tsx:27` | Ayrıntı ve log | F16 |
| Hata: devam et, Gemini'ye geç | `apps/studio/src/app/episodes/[id]/episode-view.tsx:464` | Hata kartı: "Tekrar dene", "Başka sesle dene" | F16 |
| Senaryo özeti (logline, kanca, istatistik) | `apps/studio/src/app/episodes/[id]/steps.tsx:77` | Yan kolonda "Kısaca" satırı; istatistik Ayrıntı'da | F16 |
| Senaryo onayını geri alma | `apps/studio/src/app/episodes/[id]/steps.tsx:101` | Kadro durağında "Senaryoya dön" bağlantısı | F16, F18 |
| Anlatım düzenleme, etki önizlemesi, geri alma | `apps/studio/src/app/episodes/[id]/narration-editor.tsx:52` | §6.3 | F16 |
| Telaffuz | `apps/studio/src/app/episodes/[id]/pronunciation-panel.tsx:40` | §6.1 | F17 |
| Araştırma, kaynaklar, iddialar | `apps/studio/src/app/episodes/[id]/research-panel.tsx:39` | §6.2 | F17 |
| Kaynak özeti indirme | `apps/studio/src/app/episodes/[id]/overview.tsx:155` | Bitti, "Kaynaklar" indirmesi | F20 |
| Arşiv görseli | `apps/studio/src/app/episodes/[id]/archive-picker.tsx:32` | §6.4 | F19 |
| Kadro adayları, yeniden üretme, önizleme | `apps/studio/src/app/episodes/[id]/steps.tsx:234` | Kadro, "Değiştir" | F18 |
| Çizim kararı, puanlar, plan, kaynak resimler | `apps/studio/src/app/episodes/[id]/steps.tsx:431` | §6.6 | F18 |
| Kütüphaneden al | `apps/studio/src/app/episodes/[id]/steps.tsx:375` | Kadro, "Değiştir" | F18 |
| Hareket modunu ve klip oranını sonradan değiştirme | `apps/studio/src/app/episodes/[id]/steps.tsx:320` | Kadro durağında onay kartının altında "Görünüm" ve "Hareketli çekim" satırları, hareket notuyla. Kadro onayından sonra Önizleme'de çekim çekim (§7.18) | F18, F19 |
| Hareket modu deneme klibi (`preview`) | `apps/studio/src/app/episodes/[id]/steps.tsx:286` | Kadro, "Nasıl hareket edeceğini dene" (§6.8) | F18 |
| Ses kotası | `apps/studio/src/app/episodes/[id]/steps.tsx:145` | Ses satırının altında tek cümle; yetmiyorsa kırmızı | F16 |
| Çekim ızgarası, zayıfları seç, toplu yeniden kur | `apps/studio/src/app/episodes/[id]/steps.tsx:726` | Önizleme; her çekimde "Hareketli" ya da "Sabit" işareti | F19 |
| Çekim ayrıntısı: puan, kontrol listesi, kimlik puanı, referanslar, kamera, efekt | `apps/studio/src/app/episodes/[id]/steps.tsx:1033` | Önizleme'de çekim seçilince "Neden?" açılırı; teknik alanlar Ayrıntı'da | F19 |
| Çekim niyeti | `apps/studio/src/app/episodes/[id]/shot-intent.tsx:13` | "Neden?" açılırında tek cümle: "Bu çekim şunu göstermeli: …" | F19 |
| Kalite panosu | `apps/studio/src/app/episodes/[id]/quality-issue-board.tsx:51` | §6.5 | F19 |
| İnceleme çalışma alanı, sürüm seçimi | `apps/studio/src/app/episodes/[id]/review-workspace.tsx:55` | Önizleme oynatıcısı; ana video, Short ve önizleme arasında geçiş Bitti'de | F19, F20 |
| Ses denetimi | `apps/studio/src/app/episodes/[id]/voice-audit-card.tsx:23` | §6.5 | F19 |
| Render denetimi, stil karşılaştırma | `apps/studio/src/app/episodes/[id]/render-audit-card.tsx:36`, `apps/studio/src/app/episodes/[id]/style-comparison-card.tsx:11` | §6.14 | F20 |
| Paket metni, bölümler, etiketler, Short başlığı | `apps/studio/src/app/episodes/[id]/overview.tsx:192` | Bitti, YouTube metinleri | F20 |
| İndirmeler (MP4, SRT, kapak, Short) | `apps/studio/src/app/episodes/[id]/overview.tsx:69` | Bitti | F20 |
| Üretim özeti (süre, dakika başına, üretim süresi) | `apps/studio/src/app/episodes/[id]/overview.tsx:60` | Ayrıntı ve log | F20 |
| Editör dersleri, senaryo notları, künye | `apps/studio/src/app/episodes/[id]/overview.tsx:282` | Ayrıntı ve log; dersler ayrıca Ayarlar'da | F16, F20 |
| Footage kurgusu, film senaryosu, YouTube raporu | `apps/studio/src/app/episodes/[id]/footage-plan.tsx`, `apps/studio/src/app/episodes/[id]/film-treatment.tsx`, `apps/studio/src/app/episodes/[id]/youtube-report.tsx` | §6.15 | F21 |
| Günlük | `apps/studio/src/app/episodes/[id]/activity.tsx` | Ayrıntı ve log | F16 |
| Videoyu silme | `apps/studio/src/app/delete-episode.tsx` | Stüdyo kartı, Kütüphane ve proje "⋯" menüleri | F10, F24 |

### 5.5 Projeler, işler, kütüphane, ayarlar

| Özellik | Kod | Yeni yeri | Faz |
| --- | --- | --- | --- |
| Ana sayfa: bekleyenler, hatalar, bu ayın harcaması, son çıktılar | `apps/studio/src/lib/dashboard.ts:108` | Bekleyen ve hata: üst rozetler, İşler. Son çıktılar: Stüdyo. Ay harcaması: Maliyetler | F8, F10, F25 |
| Süren işler bandı | `apps/studio/src/app/active-jobs.tsx` | Stüdyo kartları | F10 |
| Proje sayaçları, maliyet kutusu | `apps/studio/src/app/projects/[id]/page.tsx:97` | "⋯" menüsünde "Harcamayı gör" | F23 |
| Proje: otomatikten normale çevirme (`promote`) | `apps/studio/src/app/projects/project-actions.tsx:142` | Gerek kalmaz: otomatik projeler projesiz sayılır, video "Projeye bağla" ile yerleştirilir. PATCH `promote` uçta kalır | F2 |
| Proje taşıma aracı (önizle, uygula, geri al) | `apps/studio/src/app/projects/project-migration.tsx:56` | §6.19 | F22 |
| İşler: toplu silme, süzme, 12 satır günlük | `apps/studio/src/app/jobs/jobs-board.tsx:129` | İşler, "Bitenler" grubunda "Seç" bağlantısı | F25 |
| Kütüphane: tarih, durum, karakter, stil süzgeci, sayfalama | `apps/studio/src/ui/library-grid.tsx:47` | "Süz" menüsü (Sırala'nın yanında küçük düğme): karakter, stil, tarih; sayfalama yerine kaydırınca yükleme | F24 |
| Çıktı ayrıntısı: kaynak iş, üst çıktı, kullanıldığı yerler | `apps/studio/src/app/library/[itemId]/usage-panel.tsx:32` | Sonuç sayfası bilgi satırları | F11 |
| Videolar sayfası: seri süzgeci, kuyruk (onay bekleyen), durum, stil | `apps/studio/src/app/videos/page.tsx:93` | Kütüphane "Video" çipi; seri "Süz" menüsünde; kuyruk İşler'deki "Sana iş düşenler" | F24, F25 |
| Sağlayıcı durumu, "Dene" | `apps/studio/src/app/models/providers-panel.tsx:97` | Bağlantılar | F26 |
| Ayar kartları (anahtar, adres, yol) | `apps/studio/src/app/models/config-center.tsx:418` | "Düzenle" penceresi (§6.20) | F26 |
| OpenAI uyumlu servisler, OmniRoute taşıma | `apps/studio/src/app/models/openai-providers.tsx:794` | "Servis ekle" ve "Düzenle"; taşıma uyarı satırı olur | F26 |
| Komut satırı ajanları (ACP) | `apps/studio/src/app/models/acp-agents.tsx:103` | "Servis ekle", §6.20 | F26 |
| ComfyUI iş akışları | `apps/studio/src/app/models/config-center.tsx:531` | ComfyUI satırının "Düzenle" penceresi | F26 |
| Altyapı (render, Studio adları, kök klasör) | `apps/studio/src/app/models/config-center.tsx:784` | Bağlantılar en altta "Bu bilgisayar" açılırı | F26 |
| Model kataloğu, keşfet | `apps/studio/src/app/models/catalog-panel.tsx:91` | §6.16 | F27 |
| Rol başına model, toplu seçim, sıfırla | `apps/studio/src/app/models/models-form.tsx:102` | §6.16 | F27 |
| Model listesi yenileme | `apps/studio/src/app/models/model-refresh.tsx:57` | Görev modelleri, "Model listesini yenile" bağlantısı | F27 |
| Fiyatlar, Maliyetler, Kurallar, Dersler, Geliştirici araçları | `apps/studio/src/app/settings/pricing/page.tsx`, `apps/studio/src/app/settings/costs/page.tsx`, `apps/studio/src/app/settings/rules/page.tsx`, `apps/studio/src/app/settings/lessons/page.tsx`, `apps/studio/src/app/settings/dev-tools/page.tsx` | Aynı içerik, yeni Ayarlar düzeninde | F26 |
| Sürüm bildirimi | `apps/studio/src/lib/update.ts` | Ayarlar menüsünün altında küçük "Sürüm x.y.z" satırı (hep), yeni sürüm çıkınca "Yeni sürüm: x.y.z" ve Ayarlar bağlantısında nokta | F26 |
| Yetenek dosyaları (`/skills/…`) | `apps/studio/src/app/skills` | Aynı adres; MCP sayfasından bağlantı | F26M |

## 6. Tasarımda olmayan özelliklerin yeni hali

Kural (Q1): özellik, kullanıcının ona ihtiyaç duyduğu yere konur ve bugünkünden az adımla biter. Yerleşim çizimleri tasarımdaki parçaları kullanır: kart zemini `#18181a`, radius 16, düğme 40 px, alan zemini `#1f1f23`. 18 ekrana eklenen girişler küçük bağlantı ya da satır altıdır. Yerleşimi değiştiren iki yer açıkça işaretlidir: **video panelindeki üçüncü görünüm kutusu** (§7.6) ve **Bitti'deki "Son kontrol" satırı** (§6.14).

Metin taslakları `TR / EN` olarak verilir.

### 6.1 Telaffuz: kelimeye bas, dinle, düzelt

- **Bugün:** `apps/studio/src/app/episodes/[id]/pronunciation-panel.tsx:40`, ucu `apps/studio/src/app/api/episodes/[id]/pronunciations/route.ts:13`, kuralları `packages/pipeline/src/pronounce.ts:18`. Senaryo sekmesinin altında ayrı bir panel. Kapsam, sürüm, "istenen/kaydedilen" gibi alanlar var. Kullanıcı kelimeyi elle yazıyor, hangi cümlede geçtiğini kendi buluyor.
- **Ne zaman gerekir:** Senaryoyu okurken yabancı ad görünce ("doğru okuyacak mı?") ya da sesi dinleyip yanlış duyunca.
- **Yeni yeri:** Senaryo durağında sahne metninin altındaki ince satır. Sistem farklı okuyacağı kelimeleri kendisi bulur; bulunan yoksa satır hiç çıkmaz.
- **Akış:** satırdaki kelimeye bas → küçük pencere → "Dinle" → istersen okunuşu yaz → "Kaydet". Metinde başka bir kelime seçilince aynı pencere "Okunuşunu düzelt" ile açılır. Önizleme ve Bitti'de altyazıdaki kelimeden de açılır; o zaman kayıttan sonra "Sesi yenile" düğmesi çıkar.

```
┌ 2  Bir gece rüyasında Hz. Muhammed'den şefaat dileyecekti…      ┐
│    Okunuş: Hz. → hazreti   Evliya → aynen   + kelime seç        │
└─────────────────────────────────────────────────────────────────┘
       ┌ Hz. ─────────────────────────────┐
       │ Böyle okunacak  [ hazreti      ] │
       │ ▶ Dinle                          │
       │ ( ) Bu videoda  (•) Her videoda  │
       │ [Kaydet]  Eski hâline dön        │
       └──────────────────────────────────┘
```

- **Metin:** "Okunuş" / "Reads as"; "Böyle okunacak" / "Will be read as"; "Bu videoda" / "In this video"; "Her videoda" / "In every video"; "Sesi yenile" / "Redo the voice".
- **API:** var olan `GET/POST /pronunciations`. Bugünkü sahne listesi (`affected`) hangi satırda gösterileceğini verir. "Dinle" için kısa ses denemesi **Yeni**: `POST /pronunciations` {type: "listen", written, spoken} seçili sesle tek kelime okur (var olan `type: "preview"` etki hesabıdır, adı değişmez). Ücretli ya da kotalı seste tutar ya da "kotandan 12 karakter" yazar ve basılmadan çağrılmaz.
- **Faz ve kabul:** F17. Kelimeye basıştan kayda en çok üç tık; kaydedilen okunuş `SceneVoice.spoken`'da görünür; satır, farklı okunan kelime yoksa çizilmez.

### 6.2 Araştırma ve kaynaklar: cümlenin yanında dayanağı

- **Bugün:** `apps/studio/src/app/episodes/[id]/research-panel.tsx:39`, ucu `apps/studio/src/app/api/episodes/[id]/research/route.ts:21`, belge `docs/CLAIM_SOURCES.md`. Kaynak ve iddia iki ayrı formla giriliyor (başlık, adres, alıntı, konum, yayıncı, tarih, sahne, alıntı, ifade, tür, ilişki). Kullanıcı aynı cümleyi elle kopyalıyor.
- **Ne zaman gerekir:** Senaryodaki bir tarih ya da sayının doğruluğundan emin olmak isterken; yayın açıklamasına kaynak koyarken.
- **Yeni yeri:** Senaryo durağında, sahne satırının sağındaki küçük sayı ("2 dayanak") ve satıra basınca yan kolonda "Dayanak" kartı.
- **Akış:** cümleyi seç → "Dayanak ekle" → yalnız adresi yapıştır → "Ekle". İfade ve sahne seçimden, başlık ve yayıncı adresten dolar. Alıntı ve tarih "Ayrıntı ekle" altında. Cümle sonradan değişirse kart sarı olur: "Cümle değişti, dayanağı kontrol et".

```
Yan kolon, "Anlatan ses" kartının altında
┌ Dayanak · sahne 1 ───────────────────────┐
│ "1611'de İstanbul'da doğdu"              │
│  ✓ islamansiklopedisi.org.tr             │
│  [ Adres yapıştır                ] [Ekle]│
│  Ayrıntı ekle                            │
└──────────────────────────────────────────┘
```

- **Metin:** "Dayanak" / "Source"; "Adres yapıştır" / "Paste a link"; "Cümle değişti, dayanağı kontrol et" / "The sentence changed, check its source".
- **API:** var olan kaynak ve iddia yazma işlemleri tek `mutation` içinde (`type: "add-link"`), **Genişler** (`packages/pipeline/src/research.ts:41`). Sayfa başlığını otomatik okuma yapılmaz: dış adrese istek SSRF riski taşır; alan adı gösterilir, başlık elle değiştirilebilir. "Dayanaklardan yeniden yaz" (`research.rewrite`) not kartının altında bağlantı olarak kalır.
- **Faz ve kabul:** F17. Adres yapıştırıp bağlamak üç tık; eski kayıtlar aynen görünür; Bitti'de "Kaynaklar" indirmesi dolu.

### 6.3 Anlatım düzenleme: satırda yaz, sonucu önceden gör

- **Bugün:** `apps/studio/src/app/episodes/[id]/narration-editor.tsx:52`, belge `docs/NARRATION_EDITS.md`. Metin değişince ayrı bir etki penceresi açılıyor: ses, zamanlama, çekim, aşama, yeniden kullanım, tahmin tek tek listeleniyor.
- **Ne zaman gerekir:** Bir cümle kulağa kötü geldiğinde. Senaryo durağında çok sık, Bitti'den sonra seyrek.
- **Yeni yeri:** Senaryo satırının kendisi. Video ilerlemişse aynı satır Önizleme'de seçili çekimin altında da açılır.
- **Akış:** yaz → satırın altında "Kaydet" ve "Vazgeç" → senaryo onayından önce hemen kaydolur. Onaydan sonra tek cümle çıkar: "Bu sahnenin sesi ve 3 çekimi yenilenecek." → "Kaydet ve yenile". Son kayıt için satırda "Geri al".

```
┌ 3  O günden sonra kırk yılı aşkın yol yürüdü.                  ┐
│    [Kaydet] Vazgeç            Bu sahne 6 sn · yaklaşık 9 kelime │
└─────────────────────────────────────────────────────────────────┘
```

- **Metin:** "Bu sahnenin sesi ve {n} çekimi yenilenecek" / "This scene's voice and {n} shots will be redone"; "Geri al" / "Undo".
- **API:** var (`/edits`, `edit-narration`, `undo-narration-edit`, `packages/pipeline/src/editing.ts`). Yeni iş yok.
- **Faz ve kabul:** F16. Onaydan önce kayıt pencere açmaz; onaydan sonra etki cümlesi sunucudaki planla aynı sayıyı verir; geri alma bugünkü parmak izi denetimini korur.

### 6.4 Arşiv görseli: çekimin görselini değiştir

- **Bugün:** `apps/studio/src/app/episodes/[id]/archive-picker.tsx:32`, uçlar `apps/studio/src/app/api/archive/route.ts:5` ve `use-archive`, `remove-archive`. Yalnız Wikimedia araması; ayrı panel, çekim listeden seçiliyor.
- **Ne zaman gerekir:** Önizleme'de bir çekim gerçek bir belgeyi, yeri ya da kullanıcının kendi resmini göstermeli olduğunda.
- **Yeni yeri:** Önizleme'de seçili çekimin not kutusunun altında "Başka görsel kullan" bağlantısı.
- **Akış:** bağlantı → pencere, üç sekme: "Arşiv", "Kütüphanem", "Yükle" → resmi seç → "Bu çekimde kullan". Arama kutusu çekimin tarifinden dolu gelir. Kullanılınca çekimde "Arşiv görseli" etiketi ve "Eskisine dön".

```
┌ 7. çekim için görsel ─────────────────────────────── ✕ ┐
│ [Arşiv] [Kütüphanem] [Yükle]     [ Evliya Çelebi map ] │
│ ▢ ▢ ▢ ▢   Kaynak ve lisans resmin altında yazar        │
│                                   [Bu çekimde kullan]  │
└─────────────────────────────────────────────────────────┘
```

- **Metin:** "Başka görsel kullan" / "Use another picture"; "Eskisine dön" / "Put the old one back".
- **API:** arşiv **Var**; kütüphane ve yükleme için `use-image` {shotId, itemId} **Yeni**: `packages/pipeline/src/actions.ts:140` deseniyle çekimin görselini galeri öğesine bağlar. Aynı iş "Resmi videoda sahne yap" için de kullanılır (§7.11).
- **Faz ve kabul:** F19 (veri işi F12). Çekime görsel koymak üç tık; atıf metni paket açıklamasına eskisi gibi yazılır; değişen tek çekimin parçası yeniden çıkar.

### 6.5 Tek "Düzeltilecekler" listesi

- **Bugün:** dört ayrı yer: kalite panosu `apps/studio/src/app/episodes/[id]/quality-issue-board.tsx:51` (`packages/pipeline/src/quality.ts`), ses denetimi `apps/studio/src/app/episodes/[id]/voice-audit-card.tsx:23`, çekim kontrol listesi `apps/studio/src/app/episodes/[id]/steps.tsx:1033`, hareket denetimi (`state.lint`). Aynı çekim üç yerde üç dille anılıyor; süzgeçler hedef, kaynak ve durum diye iç adlar taşıyor.
- **Ne zaman gerekir:** Önizleme'de "bu video hazır mı?" sorusunda.
- **Yeni yeri:** ekran 10'daki zayıf çekim listesi. Tasarımdaki iki satır bu listenin ilk iki satırıdır. Üçten fazlaysa "Hepsi, 7" bağlantısı listeyi uzatır.
- **Akış:** satıra bas → oynatıcı o ana gider → satır açılır, "Neden?" altında bulgular düz cümleyle → "Düzelt" ya da "Böyle kalsın". Ses bulgusu aynı listede: "2. sahnede 3 saniye sessizlik var", düğmesi "Dinle" ve "Sesi yenile".

```
┌ Düzeltilecekler ─────────────────────────── 3 ┐
│ ● 4. çekim  Karakterin başı kadraj dışında     │
│ ● 7. çekim  Defter ekranda çok küçük           │
│ ● 2. sahne  Ses 3 saniye susuyor     ▶ Dinle   │
│ 1 küçük not daha                               │
└────────────────────────────────────────────────┘
   satır açıkken:  Puan 6/10 · Yüz benzerliği 8/10
                   [Bu çekimi yeniden çiz] Böyle kalsın
```

- **Metin:** 14 kontrol maddesinin ve hareket denetimi bulgularının her biri için tek cümle (§10.5). "Böyle kalsın" / "Leave it"; "küçük not" / "minor note".
- **API:** `GET /quality` ve `GET /voice-audit` **Var**; yeni tek uç `GET /api/episodes/<id>/fixes` bunları, `draftBelow`'u ve `lint`'i çekime göre birleştirir: `{shotId?, sceneId?, atMs, severity, reasons[], score?, identity?, action}`. "Böyle kalsın" çekim kimliğiyle `state.acceptedWeak`'e yazılır (**Yeni**, isteğe bağlı alan) ve yalnız listeyi kısaltır; baraj hesabını değiştirmez. Ses denetimini başlatma (`audit-voice`) bu durak açılınca kendiliğinden olur, yereldir ve ücretsizdir.
- **Faz ve kabul:** F19. Aynı çekim listede bir kez görünür; `draftBelow`'daki her çekim listededir; eski `quality` uçları CLI ve MCP için çalışmaya devam eder.

### 6.6 Çizim kararı: kartta neden, gerisi açılırda

- **Bugün:** `apps/studio/src/app/episodes/[id]/steps.tsx:392`. Tanınırlık, sadakat, uzuv puanları, izleyici tahmini, çizim planı, kaynaklar, deneme sayısı hepsi birden açık.
- **Ne zaman gerekir:** Kadro'da bir çizim beğenilmediğinde ya da sistem "benzemedi" dediğinde.
- **Yeni yeri:** kadro kartı. Geçen kartta yalnız yeşil "Hazır"; geçmeyende tek neden cümlesi ve iki düğme (tasarımdaki gibi). "Neye bakarak çizdi?" bağlantısı açılırı kaynak resimleri, izleyicinin ne gördüğünü ve puanları gösterir.
- **Akış:** neden cümlesini oku → "Yeniden çiz" ya da "Yine de kullan" ya da notla çizdir.

```
┌ [resim] ───────────────┐
│ Hz. Muhammed'in kılıcı │
│ ● Kılıca benzemedi,    │
│   baston sanıldı       │
│ [Yeniden çiz] Yine de… │
│ Neye bakarak çizdi? ▾  │
└────────────────────────┘
```

- **Metin:** "{tahmin} sanıldı" / "It was taken for {guess}"; "Neye bakarak çizdi?" / "What was it drawn from?".
- **API:** **Var** (`accept-asset`, `reject-asset`). Neden cümlesi kapı kaydından kodla kurulur: tahmin farklıysa "sanıldı", uzuv düşükse "Kolları doğal durmuyor", sadakat düşükse ilk kusur.
- **Faz ve kabul:** F18. Kart bir cümle ve en çok iki düğme gösterir; bugünkü bütün alanlar açılırda bulunur.

### 6.7 Çizgi karakter, sunucu, maskot: tek karakter sayfasında

- **Bugün:** banka formu `apps/studio/src/app/characters/character-bank.tsx:90` (ad, rol, tarif, stil, çizgi, gerçek kişi araması), maskot alanı aynı kartta, sunucu seçimi yeni video formunda (`apps/studio/src/app/character-bank-picker.tsx`). Aynı kişi "banka" ve "stüdyo" diye iki yerde.
- **Ne zaman gerekir:** Çizgi video yapan kullanıcı aynı kişiyi her bölümde görmek istediğinde; bir serinin sabit yüzü olsun istediğinde.
- **Yeni yeri:** (1) Karakter panelinde stil satırının altında "Nerede kullanacaksın?": "Foto ve animasyon" (açık), "Çizgi video". Yalnız ikincisi seçilirse 06 ve 07 atlanır, tek çizim yapılır. (2) Karakter sayfasında "Çizgi video için de çiz". (3) Karakter sayfasının altında "Bir serinin yüzü" satırı. (4) Video panelinde seçili kutuya ikinci kez basınca menü: "Anlatan bu kişi" (`presenter`), "Çıkar".
- **Akış:** maskot: karakter sayfası → "Bir serinin yüzü" → seri adını seç ya da yaz → kaydolur. O seride yeni video açılınca karakter kendiliğinden seçili gelir.

```
┌ Bir serinin yüzü ──────────────────────────┐
│ Osmanlı serisi ✕   [ seri adı yaz ▾ ]      │
│ Bu serideki her yeni videoda seçili gelir. │
└────────────────────────────────────────────┘
```

- **Metin:** "Bir serinin yüzü" / "Face of a series"; "Anlatan bu kişi" / "This person narrates"; "Nerede kullanacaksın?" / "Where will you use it?".
- **API:** **Var** (`POST /api/characters`, `/mascot`, `/studio/<id>/vector`). Rol ve "gerçek kişi, araştır" alanları Gelişmiş'te; ad gerçek kişiye benziyorsa "Gerçek bir kişi mi?" sorusu önde.
- **Faz ve kabul:** F13, F15. Çizgi karakter yeni panelden CLI'daki `bank add` ile aynı kaydı üretir; maskot videoda seçili gelir.

### 6.8 Gerçekçilik, hareket denemesi, 3D sahne

- **Bugün:** `set-realism` kalite kartının üstünde (`apps/studio/src/app/episodes/[id]/steps.tsx:410`); hareket modu ve deneme klibi Konsept sekmesinin altında (`apps/studio/src/app/episodes/[id]/steps.tsx:286`); `set-world` genel bakışta (`apps/studio/src/app/episodes/[id]/overview.tsx:99`). Üçü de nedenini söylemiyor.
- **Ne zaman gerekir:** Gerçekçilik: hayalî bir dünya çizilecekse. Deneme: ücretli klip harcamadan önce. 3D sahne: çizgi video fazla düz görünüyorsa.
- **Yeni yeri:** Kadro durağının yan kolonunda, onay kartının altında dört satır. "Hareketli çekim" satırına basınca hareket notu da açılır. Bitti'de "Küçük değişiklik" kartında yalnız 3D sahne.
- **Akış:** "Nasıl hareket edeceğini dene" → tutar yazar ("Bir klip, yaklaşık $0,20") → "Dene" → klip satırın içinde oynar.

```
┌ Görünüm        Gerçekçi ▾ ──────────┐
│ Hareketli çekim      Hepsi ▾        │
│ Hareketi dene  1 klip ≈$0,20 [Dene] │
│ Gerçeğe bakarak çiz        (●) │
└────────────────────────────────┘
```

- **Metin:** "Gerçeğe bakarak çiz" / "Draw from real references"; alt satır "Kapatırsan kişi ve eşyalar hayalî çizilebilir" / "When off, people and objects can be imagined".
- **API:** **Var** (`preview`, `set-realism`, `set-world`); `set-motion` **Genişler**: `motionBrief` alır.
- **Faz ve kabul:** F18, F20. Kadro onayından önce not ve seçim değişince tahmin yenilenir. Deneme basılmadan önce tutar yazılı; fiyat bilinmiyorsa "… fiyat bildirmiyor".

### 6.9 Seri: bir önceki bölümün devamı

- **Bugün:** formda seri alanı (`apps/studio/src/app/new-episode-form.tsx:453`), video başlığında düzenleme (`apps/studio/src/app/episodes/[id]/episode-view.tsx:261`), `/videos` sayfasında süzgeç. Serinin ne işe yaradığı görünmüyor. Veri `packages/pipeline/src/series.ts:44`.
- **Ne zaman gerekir:** Aynı görünümde ikinci videoyu yaparken.
- **Yeni yeri:** Bitti durağında "Aynı karakterle yeni video"nun altında "Bu serinin yeni bölümü" satırı; video panelinde Gelişmiş altında "Seri" alanı; Kütüphane "Süz" menüsünde seri.
- **Akış:** Bitti → "Bu serinin yeni bölümü" → seri yoksa ad sorar → video paneli stil, dil, ses, karakter ve maskotla dolu; konu boş, imleç konuda.

```
┌ Sırada ne var? ─────────────────────┐
│ [Aynı karakterle yeni video]        │
│ Osmanlı serisinin yeni bölümü →     │
└─────────────────────────────────────┘
```

- **Metin:** "{seri} serisinin yeni bölümü" / "New episode of {series}"; "Bunu bir seri yap" / "Make this a series".
- **API:** **Var** (`set-series`, seri özetleri). Panelin dolması `packages/pipeline/src/series.ts:21` ile. Proje varsayılanı ile seri çakışırsa seri kazanır ve panel "Seriden geldi" yazar.
- **Faz ve kabul:** F12, F20. İki tıkla dolu panel; `/videos?series=` eski adresi Kütüphane'nin seri süzgecini açar.

### 6.10 Kendi stilin, çizgi ve stil notu

- **Bugün:** özel stil düzenleyicisi yeni video formuna gömülü (`apps/studio/src/app/custom-style-editor.tsx:87`): kaydedilmiş liste, görsel ölçme, görsel çözümleme, 8 metin alanı, palet, çizgi. "Ölç" ile "Çözümle" farkı belirsiz. Yalnız videoda kullanılıyor. Belge `docs/REFERENCE_STYLE.md`.
- **Ne zaman gerekir:** Kullanıcının elinde beğendiği bir görsel varken "böyle olsun" dediğinde.
- **Yeni yeri:** stil penceresinde, ilk kart olarak "Kendi stilin" (artı işaretli kutu). Tasarımdaki on iki kart düzeni bozulmaz; kutu ızgaranın ilk hücresidir. Kaydedilen stiller "Hepsi"nin başında çıkar.
- **Akış:** "Kendi stilin" → aynı pencerede ikinci görünüm → resmi bırak → renkler hemen çıkar (yerel ölçüm, ücretsiz) → "Tarzını yaz" (yazı modeli, tutar varsa yazar) → ad ver → "Kaydet ve kullan". Metin alanları "Elle düzelt" altında.

```
┌ ← Stiller    Kendi stilin ─────────────────────── ✕ ┐
│ ┌ Resmi bırak ┐  Renkler ■ ■ ■ ■ ■                  │
│ │             │  Çizgi  (Konturlu)(Düz)(Eskiz)(Mürekkep)│
│ └─────────────┘  Ad [                    ]          │
│ Tarzını yaz       Elle düzelt ▾   [Kaydet ve kullan]│
└──────────────────────────────────────────────────────┘
```

- **Çizgi kalınlığı ve stil notu:** pencerenin alt çubuğunda, seçili stilin adının yanında "Çizgi: Stilin kendisi ▾" (yalnız Çizgi videoda) ve "Not ekle" (`styleHint`).
- **Metin:** "Kendi stilin" / "Your own style"; "Tarzını yaz" / "Describe its look"; "Elle düzelt" / "Edit by hand".
- **API:** **Var** (`/api/styles/custom`, `/analyze`, `/measure`). Fotoğraf ve oyun varlığında kullanılabilmesi **Genişler**: tarifin `promptPrefix`'i foto istemine eklenir, `customStyleId` iş girdisine isteğe bağlı alan olur.
- **Faz ve kabul:** F23. Resimden kayıtlı stile en çok beş tık; ölçüm ücretsiz; kaydedilen stil dört araçta seçilebilir.

### 6.11 Tutar ve süre tahmini, hareket seçimi ve notu

- **Bugün:** formda bütçe ve tahmin kutusu (`apps/studio/src/app/new-episode-form.tsx:686`), karar tahmini servis tarafında (`packages/pipeline/src/service.ts:571`). Uzun ayrıntı listesi açık duruyor.
- **Ne zaman gerekir:** Ana düğmeye basmadan hemen önce. Not, kullanıcının aklında belli bir hareket varsa.
- **Yeni yeri:** ana düğmenin hemen altında tek satır: "Yaklaşık 12 dakika · $0,90 tutar" ya da "OmniRoute fiyat bildirmiyor". Ücretsizse yalnız süre. Satıra basınca döküm açılır. Animasyon ve Gerçekçi seçiliyken görünüm kutularının altında bir satır daha: "Hareketli çekim" (Hepsi, Önemli anlar, Hiçbiri). Gerçekçi "Hepsi" ile, Animasyon "Önemli anlar" ile açılır. Gerçekçi'de satırın altında not alanı açık durur. Animasyon'da satıra basınca çıkar; böylece 04 ekranının varsayılan hâli tasarımla aynı kalır.
- **Akış:** Gerçekçi → istersen "yalnız yolculuk sahneleri hareketli olsun" yaz → tutar satırı "en çok" olur → "Senaryoyu yaz". Çekim planı çıkınca kaç çekimin hareketli olduğu ve kesin tutar yazılır. Kurallar §7.18'de.

```
 Hareketli çekim                 Hepsi ▾
 Nasıl hareket etsin?       isteğe bağlı
┌───────────────────────────────────────┐
│ Örnek: yalnız yolculuk sahneleri      │
│ hareketli olsun, kamera yavaş yaklaşsın│
└───────────────────────────────────────┘
 Boş bırakırsan her çekim hareketli olur.

[        Senaryoyu yaz        ]
 Yaklaşık 25 dakika · en çok $4,20
 Senaryo ücretsiz; tutar kadro onayından sonra harcanır
```

- **Metin:** "Yaklaşık {dk} dakika" / "About {min} minutes"; "{servis} fiyat bildirmiyor" / "{service} does not report prices"; "Hareketli çekim" / "Moving shots"; "Hepsi" / "All"; "Önemli anlar" / "Key moments"; "Hiçbiri" / "None".

| Yer | TR | EN |
| --- | --- | --- |
| Alan adı | Nasıl hareket etsin? | How should it move? |
| Yanındaki söz | isteğe bağlı | optional |
| Örnek | Örnek: yalnız yolculuk sahneleri hareketli olsun, kamera yavaş yaklaşsın | Example: only the travel scenes move, the camera closes in slowly |
| Alt satır, Hepsi | Boş bırakırsan her çekim hareketli olur. | Leave it empty and every shot moves. |
| Alt satır, Önemli anlar | Boş bırakırsan önemli anlar kendiliğinden seçilir. | Leave it empty and the key moments are picked for you. |
| Alt satır, Hiçbiri | Hareketli çekim kapalı. Notun yalnız kamerayı yönlendirir. | Moving shots are off. Your note only guides the camera. |
| Not yazılıyken tutar | En çok {tutar}. Kesin tutar çekimler belli olunca yazılır. | Up to {amount}. The exact amount appears once the shots are planned. |
| Plan çıkınca | {toplam} çekim, {n} hareketli, yaklaşık {tutar}. Devam edeyim mi? | {n} of {total} shots move, about {amount}. Go ahead? |
| Plan çıkınca, fiyat yok | {toplam} çekim, {n} hareketli. {servis} fiyat bildirmiyor. | {n} of {total} shots move. {service} does not report prices. |
- **API:** `POST /api/estimate` **Genişler**: foto, karakter ve oyun varlığı için de cevap; `priceKnown: false` alanı (§7.10). `motionBrief` girdisi **Yeni** (§7.18).
- **Faz ve kabul:** F4, F7, F10, F12. Gerçekçi seçilince "Hepsi" seçili ve tutarı düğmeye basmadan görünür. Not yazılınca tutar "en çok" olur. Fiyatı bilinmeyen servis varken ekranda "$0" geçmez.

### 6.12 Toplu fotoğraf ve 4'ten fazla sonuç

- **Bugün:** mod açılırı (tek, çeşit, toplu) ve toplu metin kutusu (`apps/studio/src/app/photo-form.tsx:181`). Kullanıcı önce modu bilmek zorunda.
- **Ne zaman gerekir:** Aynı ayarla beş farklı sahne istendiğinde.
- **Yeni yeri:** tarif alanının altında küçük bağlantı "Tarif ekle". Basınca ikinci tarif kutusu gelir; iki ya da daha çok kutu varsa kip kendiliğinden `batch` olur. 4'ten fazla çeşit Gelişmiş'te "Başka sayı" (8'e kadar).
- **Akış:** "Tarif ekle" → yaz → düğme "3 fotoğrafı üret" olur. Satır satır metin yapıştırılırsa "5 satır var, 5 ayrı fotoğraf olsun mu?" sorar.
- **Yerleşim:** bağlantı alanın sağ altında, 13 px, `#a1a1aa`; panel yüksekliği 02 ekranında değişmez (alanın iç boşluğunda durur).
- **Metin:** "Tarif ekle" / "Add another"; "{n} fotoğrafı üret" / "Make {n} photos".
- **API:** **Var** (`mode: "batch"`, `batchPrompts`, `packages/core/src/photo.ts:12`).
- **Faz ve kabul:** F10. Kip adı ekranda hiç geçmez; sekiz tariften fazlası düz cümleyle reddedilir.

### 6.13 Oyun varlığı: üret, öğe öğe seç, tek dosyada indir

- **Bugün:** `apps/studio/src/app/game-asset-form.tsx:230`. Tek formda stil modu, iki stil alanı, boyut, boşluk, `extrude`; onay düğmesi bütün listeye tek kez basılıyor; "sheet", "manifest" sözleri açık.
- **Ne zaman gerekir:** Oyuna konacak ikon setini çıkarırken; bir öğe kötü çıktığında.
- **Yeni yeri:** panelin önünde yalnız öğeler, tür ve stil. İnceleme, sonuç sayfasında oyun varlığı hâli.
- **Akış:** üret → sonuç sayfasında öğe ızgarası, her kutuda "Yeniden çiz" ve işaret; kusurlu olan işaretsiz ve nedenli gelir → "Seçtiklerimi onayla, 5" → "İndir" menüsü: tek PNG, ayrı PNG'ler (ZIP), oyun motoru dosyası.
- **Gelişmiş alanları:** çeşit sayısı, karakter, zemin rengi, her öğeye ek tarif, serbest stil tarifi, resim modeli, harcama sınırı, "Dosya düzeni" (boyut, aralık, kenar payı; eski adları ipucunda).

```
┌ altın ✓ ┐ ┌ anahtar ✓ ┐ ┌ iksir  ┐
│  [img]  │ │  [img]    │ │ [img]  │
│ Yeniden │ │  Yeniden  │ │ Zemini │
└─────────┘ └───────────┘ │ kalmış │
                          └────────┘
Zemin: (Kareli)(Beyaz)(Koyu)(Özgün)    [Seçtiklerimi onayla, 2]
```

- **Metin:** "Seçtiklerimi onayla" / "Approve selected"; "Zemini kalmış" / "Background left over"; "Oyun motoru dosyası" / "Game engine file".
- **API:** yeniden çizme **Var** (`retry`); öğe bazlı onay `approve-items` {indices} **Yeni**: işaretsizler atlasa girmez, kayıtları kalır (`packages/pipeline/src/game-asset-atlas.ts:107`); eski toptan onay çalışmaya devam eder.
- **Faz ve kabul:** F6'dan bağımsız, F13. Bir kusurlu öğe kalanları durdurmaz; ekranda "atlas", "manifest", "extrude" geçmez (Gelişmiş ipucu dışında).

### 6.14 Son kontrol: render denetimi ve stil karşılaştırma

- **Bugün:** iki ayrı kart (`apps/studio/src/app/episodes/[id]/render-audit-card.tsx:36`, `apps/studio/src/app/episodes/[id]/style-comparison-card.tsx:14`), belgeler `docs/RENDER_AUDIT.md`, `docs/STYLE_CRAFT.md`. İkisi de elle başlatılıyor, sonucu ölçü tablosu olarak geliyor.
- **Ne zaman gerekir:** Videoyu yayınlamadan hemen önce.
- **Yeni yeri:** Bitti durağında oynatıcının altında tek satır: "Son kontrol: sorun yok" ya da "Son kontrol: 2 şeye bak". **Yerleşime 44 px'lik bir satır ekler.**
- **Akış:** satıra bas → bulgular zaman düğmeleriyle açılır ("0:42 kare 2 saniye donuk") → basınca oynatıcı o ana gider. "Kendi stilin"le yapılmış videoda ikinci satır: "Örnek resmine benziyor mu? Karşılaştır" → yan yana kareler.

```
✓ Son kontrol: görüntü ve ses sorunsuz            Ayrıntı ▾
● Son kontrol: 2 şeye bak   [0:42 donuk kare] [1:10 ses düşük]
```

- **Metin:** "Son kontrol" / "Final check"; "{n} şeye bak" / "{n} things to look at"; "Örnek resmine benziyor mu?" / "Does it match your reference?".
- **API:** **Var** (`audit-render`, `GET /audit`, `compare-style`). Denetim video çıkınca bir kez kendiliğinden başlar: yereldir, ücretsizdir, render kilidini beklediği için sıraya girer. Rapor indirme Ayrıntı'da.
- **Faz ve kabul:** F20. Kullanıcı hiçbir şeye basmadan sonucu görür; bulgu düğmesi oynatıcıyı ±1 sn içinde o ana götürür.

### 6.15 Kurgu, film senaryosu, YouTube analizi

- **Bugün:** üç ayrı görünüm Senaryo sekmesine yerleşmiş (`apps/studio/src/app/episodes/[id]/footage-plan.tsx:151`, `apps/studio/src/app/episodes/[id]/film-treatment.tsx:69`, `apps/studio/src/app/episodes/[id]/youtube-report.tsx:93`). Kurguda her parça için on alan açık; film ekranında vuruş, ritim tablosu gibi sözler; YouTube'da uzun sahne günlüğü en üstte.
- **Ne zaman gerekir:** Bu üç türün ilk durağında, her seferinde.
- **Yeni yeri ve akış:**
  - **Kurgu (kendi çekimlerin):** ekran 08 düzeni. Solda sahne satırları: 132 px kare, altında anlatım. Satıra basınca parça şeridi; parçada iki tutamaç (başlangıç, bitiş) ve "Kadraj", "Ses", "Süre". Sıralama sürükleyerek ya da ok düğmeleriyle. Yan kolonda "Kurgu tamam, önizle", ekrandaki yazılar, ses ve dil.
  - **Film senaryosu:** ekran 08 düzeni. Satırda sahnenin küçük karesi, yazısı ve süresi; ritim "Hızlı", "Orta", "Yavaş" etiketi. Yan kolonda "Notla yeniden yaz" (`remake-film`), renkler, bulgular düz cümleyle.
  - **YouTube:** iki durak. "Analiz": ilerleme ve sahne akışı. "Short'ları seç": aday kartları (dikey küçük resim, başlık, süre, neden), işaretle, "3 Short yap". Sahne günlüğü ve kesilecek yerler "Bütün sahneler" açılırında.

```
Short'ları seç                                    [3 Short yap]
┌ ☑ [9:16] Neden vazgeçti? ┐ ┌ ☑ [9:16] İlk deneme ┐ ┌ ☐ … ┐
│ 42 sn · 3:10'da başlıyor │ │ 31 sn · 7:45         │
│ Güçlü giriş, net cevap   │ │ Komik an             │
└ ▶ YouTube'da gör ────────┘ └──────────────────────┘
☐ Önce kurgularını göreyim      ☑ Müzik ekle
```

- **Metin:** "Short'ları seç" / "Pick the Shorts"; "Kurgu tamam, önizle" / "Edit is fine, preview it"; "Önce kurgularını göreyim" / "Let me check the edits first".
- **API:** **Var** (`edit-footage`, `remake-film`, `make-shorts`). Bu türlerin sunucusu değişmez.
- **Faz ve kabul:** F21. Bugünkü bütün düzenleme alanları yapılabilir durumda; kaydedilmemiş kurgu varken onay kilitli ve nedeni yazılı; klavyeyle sıralama çalışır.

### 6.16 Görev modelleri: sekiz görev önde, kalanı aynı tabloda

- **Bugün:** 19 görev, rol listesi, katalog ve rol başına ayrı form (`apps/studio/src/app/models/task-routing.tsx:130`, `apps/studio/src/app/models/models-form.tsx:92`, `apps/studio/src/app/models/catalog-panel.tsx:50`). Aynı ayar iki yerde.
- **Ne zaman gerekir:** Bir iş hep aynı modelde takıldığında ya da kullanıcı belirli bir modeli denemek istediğinde.
- **Yeni yeri:** ekran 18. Her grupta tasarımdaki satırlar; altında "Diğer işler, 4" açılırı. Satırın "Değiştir"i yerinde açılır.
- **Akış:** "Değiştir" → asıl model listesi (yalnız işe yarayan ve bağlı olanlar) → yedekler sırayla → "Dene" yok, çünkü deneme ücret yazabilir. En altta "Uzman: alt işleri ayrı seç" rol listesini açar. Katalog, listenin sonunda "Bütün modelleri gör" penceresidir.

```
Resim çizme        seedream-5.5     codex, fal      [Değiştir]
 └ Asıl   [ seedream-5.5 · OmniRoute · fiyat bildirmiyor ▾ ]
   Yedek  1 codex ✕   2 fal ($0,03) ✕ ⚠ ücretli, kapalı   + Yedek ekle
   Yalnız bu sıra denenir. Listede olmayan servis kullanılmaz.
   Uzman: alt işleri ayrı seç ▾
```

Grupların bölünmesi:

| Grup | Önde | "Diğer işler" |
| --- | --- | --- |
| Yazı | story, script, cast | style, pronounce, shot-plan, drawing, package, footage-edit, youtube-analysis, motion-film, model3d |
| Kontrol | asset-check, frame-review | yok |
| Resim, ses ve video | image, image-ref, speech | clip, transcribe |

Öndeki sekiz görev ve sırası `html/18-gorev-modelleri.html` ile aynıdır.

- **Metin:** görev adları `task.*` anahtarlarından sadeleşir: "(t2i)", "(tts)" gibi ekler kalkar, Gelişmiş'te ipucu olur.
- **Sıra ayarlanmamış görev:** "Otomatik" yazar; altında "Sıra seçmedin. Servisler kalite ve fiyata göre denenir." İlk seçimle sıra belirleyici olur (§7.10).
- **API:** `/api/settings/routing` **Genişler** (F4), `/catalog` ve `/models` **Var**. Rol seçimi `models.json`'da kalır; görevin yedekleri o role de uygulanır.
- **Faz ve kabul:** F27. 19 görevin hepsi sayfada; rol seçimi olan görevde "1 alt iş ayrı seçili" yazar; `i18n-routing` testi yeni metinlerle geçer.

### 6.17 Sonuç sayfasının öteki türleri

- **Bugün:** tür farkı üç sayfaya dağılmış: `/library/<id>`, `/projects/<p>/works/<w>`, `/characters/<id>`. Tasarım yalnız fotoğraf hâlini gösteriyor.
- **Ne zaman gerekir:** Fotoğraf dışında bir çıktı açıldığında.
- **Yeni yeri:** aynı ekran 03 düzeni; orta alan ve sağdaki soru türe göre değişir.

| Tür | Ortada | Sağdaki soru | Eylemler |
| --- | --- | --- | --- |
| Fotoğraf | resim | "Videoda neyi kullanalım?" | ekran 03 |
| 3D model | döndürülebilir gösterici; onay bekliyorsa üstte "Model hazır, bakar mısın?" ve "Tamam" | "Bu açıyı videoda kullan" | Yeniden kur, GLB indir, tarif |
| Oyun varlığı | öğe ızgarası (§6.13) | yok | İndir menüsü, Buna benzer üret |
| Karakter resmi | resim | "Bu karakterle video yap" | Karakteri aç |
| Video | kütüphaneden açılınca doğrudan `/videos/<id>` sayfasına gider | | |

- **Metin:** "Bu açıyı videoda kullan" / "Use this angle in a video"; "Model hazır, bakar mısın?" / "The model is ready. Take a look?".
- **API:** **Var** (`approve`, `run` from); açı resmi tarayıcıda çizim alanından alınır ve `POST /api/gallery/upload` ile kaydolur (**Yeni**).
- **Faz ve kabul:** F11. Dört tür de aynı çatıda; 3D onayı bu sayfadan verilir; eski iş adresleri buraya yönlenir.

### 6.18 Ayrıntı ve log sayfası

- **Bugün:** maliyet tablosu, 14 aşama, günlük, künye, dersler genel bakışa ve ayrı sekmelere dağılmış (`apps/studio/src/app/episodes/[id]/costs-panel.tsx:35`, `apps/studio/src/app/episodes/[id]/activity.tsx`, `apps/studio/src/app/episodes/[id]/overview.tsx:323`).
- **Ne zaman gerekir:** Bir şey ters gittiğinde ya da "nereye ne kadar gitti?" sorusunda.
- **Yeni yeri:** durak çizgisindeki "Ayrıntı ve log" bağlantısı; `/videos/<id>/details`.
- **Akış:** tek sayfa, dört bölüm: "Adımlar" (14 aşama, her birinde süre, model, tutar), "Denemeler" (İşler ekranındaki tablonun aynısı), "Teknik log" (kopyala, indir), "Künye" (kimlik, ayarlar, senaryo notları, dersler, denetim raporları).

```
Adımlar
 ✓ Senaryo         42 sn   claude-sonnet-5-6   abonelik
 ✓ Ses             18 sn   George              $0,05
 ● Kareler         3 dk    seedream-5.5        fiyat bildirmiyor
Denemeler ▾   Teknik log ▾   Künye ▾
```

- **Metin:** "Adımlar" / "Steps"; "Denemeler" / "Attempts"; "Künye" / "About this video".
- **API:** `GET /api/episodes/<id>` **Var**; denemeler §7.9.
- **Faz ve kabul:** F16. Burada iç adlar serbesttir; bugünkü tablo ve sekmelerdeki her alan bulunur.

### 6.19 Proje taşıma aracı ve eski kayıtlar

- **Bugün:** Projeler sayfasında üç düğmeli araç (`apps/studio/src/app/projects/project-migration.tsx:57`); arka tarafı `packages/pipeline/src/works.ts:192`. Kullanıcı ne taşındığını anlamıyor.
- **Ne zaman gerekir:** Eski sürümden gelen, hiçbir iş kaydına bağlı olmayan videolar varsa, bir kez.
- **Yeni yeri:** böyle video varsa Projeler ekranında "Projesiz üretimler" kartının içinde tek cümle: "Eski 3 videon burada görünmüyor. Ekle". Yoksa hiçbir şey görünmez.
- **Akış:** "Ekle" → videolar Projesiz'e iş kaydıyla bağlanır → "3 video eklendi. Geri al".

```
┌ Projesiz üretimler ─────────────────────┐
│ 14 üretim            projelere yerleştir │
│ Eski 3 videon burada görünmüyor. Ekle   │
└──────────────────────────────────────────┘
```

- **Metin:** "Eski {n} videon burada görünmüyor" / "{n} older videos are not listed here"; "Ekle" / "Add them".
- **API:** **Genişler**: `migrateEpisodes` hedefi "Genel" yerine Projesiz evi olur; önizleme ve geri alma aynen kalır.
- **Faz ve kabul:** F2 (hedef), F22 (ekran). Bağsız video yokken hiçbir ek satır çizilmez; geri alma eklenen kayıtları kaldırır, videolara dokunmaz.

### 6.20 Bağlantıyı düzenleme ve servis ekleme

- **Bugün:** sekiz yüz satırlık ayar kartları (`apps/studio/src/app/models/config-center.tsx:502`), ayrı OpenAI uyumlu listesi ve ACP listesi. Aynı servis üç yerde ayarlanabiliyor; ortam değişkeni adları açık.
- **Ne zaman gerekir:** İlk kurulumda ve bir servis cevap vermediğinde.
- **Yeni yeri:** satırın "Düzenle"si pencere açar; "Servis ekle" aynı pencereyi boş açar.
- **Akış:** ekle: tür seç (hazır şablonlar: OmniRoute, OpenAI, fal, ElevenLabs, Gemini, ComfyUI, "Başka adres", "Komut satırı programı") → iki alan (anahtar ya da adres) → "Kaydet ve dene" → sonuç aynı pencerede. Yetenekler, fiyatlar, referans sayısı, kalite payı "Ayrıntı" altında; model listesi "Modelleri getir" ile dolar.

```
┌ OmniRoute ───────────────────────────────── ✕ ┐
│ Adres    [ http://127.0.0.1:20128        ]     │
│ Anahtar  [ ••••••••            ] Değiştir      │
│ ✓ Bağlandı, 14 model                           │
│ Ayrıntı ▾                      [Kaydet ve dene]│
└────────────────────────────────────────────────┘
```

- **Metin:** "Kaydet ve dene" / "Save and test"; "Terminalden ayarlı, buradan değişmez" / "Set in the terminal, not editable here".
- **API:** **Var** (`config`, `test`, `openai-providers`, `probe`, `acp`, `discover`, `comfy-workflows`). Anahtar geri okunmaz; yalnız "kayıtlı" bilgisi gelir. ACP komut izni (`YS_ACP_COMMANDS`) kuralı aynen kalır.
- **Faz ve kabul:** F26. Bugünkü her alan pencerede bulunur; uyarılar düz cümle ve tek düğme; anahtar hiçbir cevapta geri dönmez (var olan test korunur).

### 6.21 MCP sayfası: durum, kurulum, araçlar (kullanıcı isteği, tasarımda yok)

- **Bugün:** MCP sunucusu yalnız terminalde ve README'de var. Kurulu mu, çalışıyor mu, bir ajan bağlanmış mı Stüdyo'dan görünmüyor.
- **Yeni yeri:** `/settings/mcp`, sol menüde "MCP". Sayfanın ilk cümlesi: "Claude, Codex gibi yapay zekâ programları Stüdyo'yu buradan kullanır."
- **"Çalışıyor mu" ne demek:** varsayılan yolda (stdio) sürekli açık bir sunucu yoktur; bağlanan program onu kendisi başlatır. Sayfa bu yüzden kalıcı "kapalı" uyarısı vermez. Durum üç ayrı bilgidir: sunucu denenince açılıyor mu, programlara eklenmiş mi, en son kim kullandı.

```
┌ MCP ──────────────────────────────────────────────────┐
│ Durum                                       [Dene]    │
│  ✓ Sunucu açılıyor, 39 araç hazır     2 dk önce       │
│  Claude Code   ✓ Ekli                                 │
│  Codex         Ekli değil             [Nasıl eklenir] │
│  Son kullanan  Claude Code, 14:20, "Video listesi"    │
├ Kurulum ──────────────────────────────────────────────┤
│  [Claude Code] [Codex] [Cursor] [Başka program]       │
│  1. Bu komutu terminale yapıştır      [Kopyala]       │
│  2. Programı kapatıp aç                               │
│  3. Buraya dön, "Dene"ye bas                          │
│  İzinler ▾   Adresle bağlan ▾   Sorun mu var? ▾       │
├ Skill'ler ────────────────────────────────────────────┤
│  9 skill, 1 tanesi eski               [Komutu kopyala]│
├ Araçlar (39) ▾  ne yapar, para harcatabilir mi        │
└───────────────────────────────────────────────────────┘
```

- **Kurulum:** komutlar bu bilgisayardaki gerçek klasörle hazır gelir. "İzinler" açılırında harcama sınırı, dosya okunabilecek klasörler ve dil seçilir; seçim **yalnız kopyalanan komuta** yazılır. Bu sınırlar bugünkü gibi yalnız sunucuyu başlatan ortamdan okunur, Stüdyo onları kaydetmez ve değiştirmez.
- **Adresle bağlan (HTTP):** komut yer tutucuyla gelir (`<uzun-bir-anahtar>`); Stüdyo anahtarı üretmez, sormaz, göstermez.
- **Sınır:** Stüdyo başka programın ayar dosyasını değiştirmez, sunucuyu arka planda açık tutmaz, MCP aracı çalıştırmaz.
- **API ve güvenlik:** §7.19. **Faz:** F26M.

## 7. Veri ve API tasarımı

Genel kural: eski kayıt okunur, yerinde değiştirilmez. Yeni alanlar isteğe bağlıdır; yeni bilgi mümkünse yeni dosyaya yazılır. Böylece dal geri alınırsa eski kod aynı veriyi okur.

### 7.1 Projesiz üretim

**Sorun.** `WorkState.projectId` zorunlu (`packages/pipeline/src/works.ts:61`), iş yolu, kilit ve CLI komutu proje kimliğini taşıyor. Projesi verilmeyen foto "Genel" projesini, video ise gizli bir otomatik proje açıyor (`packages/pipeline/src/service.ts:212`, `packages/pipeline/src/service.ts:209`).

| Seçenek | Artı | Eksi |
| --- | --- | --- |
| A. `projectId` isteğe bağlı olsun, işler `works/<id>/` altına taşınsın | Kavram temiz | Yollar, kilitler, CLI (`<tür> run <proje> <iş>`), MCP, bağlantılar ve bütün testler değişir; eski kayıtlar için iki yol okunur |
| **B. Projesiz işler tek bir sistem projesinde dursun** | Yollar, kilit, CLI ve MCP hiç değişmez; geri dönüş kolay | Listelerde bu projeyi ayırmak gerekir |
| C. Her projesiz iş için gizli proje | Bugünkü videoya benzer | Bugünkü karmaşanın kendisi; yüzlerce gizli proje |

**Seçim B.** Sistem projesi: `projects/projesiz/project.json`, `kind: "inbox"`. İlk projesiz işte oluşur (kilitli, bugünkü "Genel" deseniyle: `packages/pipeline/src/works.ts:185`). Ad değiştirilemez, silinemez; `GET /api/projects` onu `inbox` alanında ayrı döner. `ProjectKind` listesine `"inbox"` eklenir.

**Eski kayıtlar.** Yalnız otomatik video için açılmış proje (`packages/pipeline/src/works.ts:586`) okuma anında projesiz sayılır: listede görünmez, videosu "Projesiz üretimler"de çıkar. İçine sonradan başka iş konmuşsa sıradan projedir. "Genel" adlı proje varsa sıradan proje olarak kalır. Hiçbir dosya taşınmaz.

**API.** `POST /api/projects/projesiz/works` ve `POST /api/episodes` (proje alanı boş) projesiz açar. MCP `work_create` ve `episode_create` proje verilmezse aynı yolu kullanır; bugünkü `getOrCreateGeneralProject` çağrıları (`apps/mcp/src/tools-phase3.ts` dâhil) `getInboxProject` olur.

### 7.2 Bir çıktı birden çok projede

| Seçenek | Artı | Eksi |
| --- | --- | --- |
| A. İş ve galeri kaydına `projectIds[]` | Tek yerde okunur | Çalışan iş, durumunu bellekten yeniden yazar; o sırada eklenen bağ kaybolur. Galeri kaydı da yerinde değişir |
| **B. Proje başına üyelik dosyası** | Kayıtlar hiç değişmez; dosyaları silmek eski hâle döndürür; çakışma yalnız aynı projede | Bir çıktının projelerini bulmak için bütün üyelik dosyaları okunur (proje sayısı kadar küçük dosya) |
| C. Tek merkezi bağ dosyası | Tek okuma | Her yazma aynı dosyada yarışır; bozulursa bütün bağlar gider |

**Seçim B.** `projects/<id>/members.json`:

```json
{ "version": 1,
  "added":   [{ "type": "item", "id": "…", "at": "…" }, { "type": "work", "id": "…", "projectId": "projesiz", "at": "…" }, { "type": "character", "id": "…", "at": "…" }],
  "removed": [{ "type": "work", "id": "…", "at": "…" }] }
```

**Üyelik kuralı.** Bir iş projenin üyesidir: iş o projenin klasöründeyse ve `removed`'da değilse, ya da `added`'daysa. Bir çıktı üyedir: işi üyeyse ve çıktı `removed`'da değilse, ya da çıktı `added`'daysa. Karakter üyedir: `added`'daysa ya da `defaultCharacterIds`'teyse. Sistem projesi üyelik vermez; bir şey hiçbir projenin üyesi değilse "projesiz"dir.

**Yazma.** CAS ile, galeri indeksindeki deseni izler (`packages/pipeline/src/works.ts:367`). Yeni modül `packages/pipeline/src/members.ts`: `readMembers`, `updateMembers`, `membershipIndex`, `projectsOf`.

**API.** `POST /api/links` `{targets: [{type, id}], add: [proje], remove: [proje]}` → `{ok, projects}`. Var olmayan proje ya da öğe 404; çalışan iş engel değildir, çünkü iş kaydına dokunulmaz. `queryGallery` ve proje özetleri üyelikten süzer. MCP `links_set`, `gallery_list`'e `project: "none"`; CLI `ys project link|unlink`.

**Proje silme (K2).** Sessiz varsayılan yoktur; seçim her seferinde sorulur.

| Seçenek | `mode` | Ne olur |
| --- | --- | --- |
| Üretimleri projesize taşı | `keep` | Proje kaydına `deletedAt` yazılır, proje listelerden kalkar. Dosyalar yerinde kalır, üretimler "Projesiz üretimler"de görünür. Başka projeye bağlı olan orada da durur |
| Üretimleriyle birlikte sil | `with-works` | Yalnız başka projeye bağlı olmayan işler, çıktılar ve videolar silinir. Başka projeye de bağlı olan kalır. Kalan varsa proje klasörü ve `deletedAt`'li kayıt da durur, çünkü o dosyalar oradadır |

```
┌ "Osmanlı" projesi silinsin mi? ─────────────────────┐
│ [ Üretimleri projesize taşı ]                       │
│   12 üretim silinmez, Projesiz üretimler'e geçer    │
│ [ Üretimleriyle birlikte sil ]                      │
│   9 üretim kalıcı olarak silinir                    │
│   3 üretim başka projede de olduğu için kalır       │
│                                        [ Vazgeç ]   │
└─────────────────────────────────────────────────────┘
```

- **Pencere:** iki seçenek de önceden seçili değildir; odak "Vazgeç"te açılır, Esc de vazgeçer. Birlikte silme kırmızıdır. Üretimi olmayan projede de aynı pencere çıkar, sayılar 0'dır. Metin: "Üretimleri projesize taşı" / "Move them to No project"; "Üretimleriyle birlikte sil" / "Delete them too"; "{n} üretim başka projede de olduğu için kalır" / "{n} stay because another project uses them".
- **Bugün:** `DELETE` gövdesiz ve seçeneksizdir. `packages/pipeline/src/works.ts:302` projenin klasörünü ve galeri kayıtlarını siler, bağlı videolar kalır; çalışan iş varsa 409 döner (`apps/studio/src/app/api/projects/[id]/route.ts:66`). Yeni hâlde 409 iki seçenekte de sürer.
- **API:** `GET /api/projects/<id>?impact=1` → `{keep: {moved}, withWorks: {deleted, shared}, hasRunningWork}`. `DELETE /api/projects/<id>?mode=keep` ya da `mode=with-works`. `mode` yoksa ya da tanınmıyorsa 400 ve "Üretimlere ne olacağını seç"; hiçbir şey silinmez. Etki özeti bugünkü işlevi genişletir (`packages/pipeline/src/works.ts:744`).
- **Kod içi çağrılar:** `deleteProject(store, id, mode)` üçüncü değeri zorunlu ister. Yarım kalan oluşturmayı geri alan ve boş otomatik projeyi temizleyen iki çağrı (`packages/pipeline/src/service.ts:229`, `packages/pipeline/src/service.ts:743`) onu açıkça yazar.
- **CLI ve MCP:** ikisinde de bugün proje silme yok. CLI `ys project delete <id> --mode keep|with-works`; `--mode` yoksa hiçbir şey silmez, iki seçeneği ve sayılarını yazıp hata koduyla çıkar. MCP `project_delete` {projectId, mode}; `mode` şemada zorunludur, cevap taşınan, silinen ve kalan sayıyı verir.

Projeden çıkarmak hiçbir dosyayı silmez.

### 7.3 Galeri indeksi

İndeks sürümü 2 olur (`packages/pipeline/src/works.ts:366`). Kayda `workId`, `media` ve `name` eklenir; sürüm farkı indeksi kendiliğinden yeniden kurar, galeri kayıtları değişmez. Yeni süzgeçler: `work`, `project=none`, `sort=new|old|name`, `kind=video|character`.

**Videolar** galeride kayıt değildir ve öyle kalır. Kütüphane, sunucuda galeri sayfasını bitmiş video özetleriyle (`packages/pipeline/src/summaries.ts:109`) ve karakter kayıtlarıyla birleştirir; sıralama tarih üstünden, sayfa imleci `tarih:id`.

| Seçenek | Karar |
| --- | --- |
| Bitmiş videoyu galeriye de yazmak | Seçilmedi: iki doğruluk kaynağı olur, silme ve yeniden çıkarma ikisini de tutmak zorunda |
| **Okurken birleştirmek** | **Seçildi.** Veri değişmez; eski videolar da görünür |

**Yüklenen resimler** (F9, `POST /api/gallery/upload`) galeride `media: "image"`, `source {kind: "photo", workId: "upload-…", stage: "upload"}`, `tags: ["upload"]` kayıtlarıdır; işleri yoktur. `isUploadItem(item)` (`packages/core/src/gallery.ts`) bunu söyler: sonuç ekranı (F11) yüklenen resimde "Tekrar üret" ve "Buna benzer"i göstermez, iş sayfasına bağlanmaz; Kütüphane (F24) onları "Fotoğraf" çipinde gösterir, istenirse `upload` etiketiyle ayrı süzer.

### 7.4 Karakter kartı, 12'li ve seçmeli set

**Bugün.** `views {front, side, back}`, `expressions` ve `poses` en çok dörder, `ready` yalnız 11 resimle (`packages/core/src/characters.ts:55`).

| Seçenek | Artı | Eksi |
| --- | --- | --- |
| A. Alanları genişlet: `views.left`, `views.right`, sınırları kaldır | Az kod | Özel görünüm, kusur ve sıra bilgisi için yer yok; eski kod yeni kartı reddeder |
| B. Yeni `v2` dosyası, eskisini bırak | Eski dosya bozulmaz | İki dosya birbirinden ayrışır |
| **C. Aynı dosyada `slots[]` + eski alanları da yaz** | Tek kaynak; eski kod eski alanları okur; özel görünüm doğal | Yazarken eski alanları türetmek gerekir |

**Seçim C.**

```ts
slots?: { slotId: string; group: "direction" | "expression" | "pose" | "custom";
          label: string; description?: string; itemId: string;
          issues?: { code: "no_face" | "wrong_person" | "cut_off" | "wrong_view"; text: Msg }[];
          acceptedAt?: string; score?: number }[]
approvedAt?: string
```

- Yönler: `front`, `right`, `left`, `back`. İfadeler ve pozlar bugünkü kimliklerle. Özel görünüm `custom-<n>`.
- Eski `side` okunurken "Yandan" etiketiyle Sağdan kutusunda durur; Soldan boş kalır. Yeni kart yazılırken eski `side` alanına `right` yazılır.
- `status: "ready"` yalnız eski on bir görsel tamamsa yazılır ki eski şema geçsin. Onayın yeni kaynağı `approvedAt`'tir; `approvedAt` yok ama `status: "ready"` ise onaylı sayılır.
- Tek okuyucu `packages/core/src/character-card.ts`: `cardSlotsOf`, `isCardApproved`, `isCardUsable` (önden görünüm var), `missingSlots(card, "full")`. `views.side` okuyan her yer buna geçer: `packages/pipeline/src/card-refs.ts:226`, `character-work.ts`, `photo.ts`, `game-asset-work.ts`, `apps/studio/src/app/api/characters/studio/[id]/identity-card/route.ts:22` ve karakter sayfaları.
- Tam set 12'dir. Eski 11 resimlik onaylı kart "Hazır" sayılır; karakter sayfasında yalnız bilgi olarak "Soldan görünüm yok, istersen ekle" yazar.

**Karakter iş akışı.** `character` işinin aşamaları korunur; `generate` içinde kapılar eklenir. Girdi alanları: `slots[]`, `mainCandidates[]`, `mainItemId`. Bekleme değerleri: `main` (aday seç), `views` (kutuları seç), `review` (onayla).

| Eylem | Ne yapar |
| --- | --- |
| `select-main` {itemId} | Ana resmi önden görünüm yapar, `views` kapısına geçer |
| `redraw-main` {note?} | İki yeni aday çizer; eskiler kalır |
| `generate-slots` {slots[]} | Yalnız seçilenleri çizer |
| `redraw-slots` {slots[], note?} | Eski resim galeride kalır; yenisi kutuya girer. Çizim hakkı yeni istekle sıfırlanır |
| `add-slot` {label, description} | Özel görünüm ekler; en çok 6, etiket 40, tarif 200 karakter |
| `accept-slot` {slotId} | Kusuru kullanıcı kabul eder |

Kusurlu bir görünüm bugün işi durduruyor (`packages/pipeline/src/character-work.ts:202`). Yeni davranış: hak dolunca en iyi deneme `issues` ile karta girer, sıradaki görünüme geçilir. **Kusurlu ve kabul edilmemiş görünüm referans olarak gönderilmez** (`rankCardImages` onu atlar), kalite barajı böylece gevşemez.

### 7.5 Türe göre duraklar

Durak yalnız gösterimdir; 14 aşama ve üç onay değişmez.

| Tür | Durak | Aşamalar | Bekleme |
| --- | --- | --- | --- |
| Konulu | Senaryo | style, story, script | `script` |
| | Kadro | cast, concept | `concept` |
| | Önizleme | voice, shots, keyframes, clips, timeline | `preview` |
| | Bitti | render, package, short, review | yok |
| Kendi çekimlerin | Kurgu | style (boş), story (tarama), script (kurgu) | `script` |
| | Önizleme, Bitti | konulu gibi; boş geçen cast ve concept Önizleme'ye sayılır | `preview` |
| Grafik film | Senaryo | style (boş), story, script | `script` |
| | Önizleme, Bitti | kendi çekimlerin gibi | `preview` |
| YouTube | Analiz | bütün aşamalar (yalnız story ve script iş yapar) | yok |
| | Short'ları seç | yok (`make-shorts`) | kullanıcı seçer |

Kod `STAGES` sırasını kaynaktan okur; tablo ile kod ayrışırsa kod kazanır. Yeni modül `apps/studio/src/lib/stops.ts`: `stopsOf(state)`, `currentStop(state)`, `stopStatus(state, stop)`. Her aşama her türde tam bir durağa düşer; bunu bir test denetler. Geçmiş duraklar açılır; ilerideki kapalıdır. Üretim sürerken durak sayfası canlı ilerleme gösterir.

### 7.6 Görünüm: Animasyon, Çizgi, Gerçekçi (Q4)

Girdiye isteğe bağlı `look: "animation" | "drawing" | "realistic"` yazılır. `motionMode` bugünkü gibi asıl alandır; `look` ekranın hangi kutuyu göstereceğini belirler. `look` yoksa: `vector` = Çizgi; paketi `realistic` işaretliyse Gerçekçi; kalanı Animasyon.

| | Animasyon (varsayılan) | Çizgi | Gerçekçi |
| --- | --- | --- | --- |
| Alt metin | "Hareketli resim, seçtiğin stilde" | "Çizilmiş karakterler" | "Fotoğraf gibi, gerçek kamera hissi" |
| EN | "Moving pictures in your style" | "Drawn characters" | "Like a photo, real camera feel" |
| Hareketli çekim (varsayılan) | "Önemli anlar": `mixed`, klip oranı 0,2 | satır yok: `vector` | "Hepsi": `animated`, her çekim hareketli |
| Öteki seçenekler | "Hepsi": `animated`; "Hiçbiri": `still` | yok | "Önemli anlar": `mixed`; "Hiçbiri": `still` |
| Hareket notu | Satıra basınca | yok | Açık durur (§7.18) |
| Stil | Kullanıcının stili | Kullanıcının stili | Yalnız "Gerçekçi" grubu ve kendi stilin; varsayılan `photoreal-cinematic` (`packages/core/src/styles.ts:381`) |
| Karakter | En çok 4 kimlik kartı | Çizgi çizimi olanlar | En çok 4 kimlik kartı |
| Kare denetimi | Karakter varsa açık | Bugünkü gibi | Her zaman açık; kapatılamaz, nedeni yazar |
| Ücret | Klip servisi varsa yazılır | Genellikle abonelik | Klip servisi varsa yazılır |

**Yerleşim.** Tasarımda iki kutu yan yana. Üçüncüsü aynı kutunun üçe bölünmüş hâlidir: üç kolon, aralık 8 px, ikon 40 px, alt metin iki satır. Panelin toplam yüksekliği değişmez. 1440 px karşılaştırmasında bu satır beklenen fark sayılır.

**Stil ile ilişki.** Gerçekçi seçilince stil satırı "Gerçekçi sinematik" olur ve önceki stil saklanır; Animasyon'a dönülürse geri gelir. Stil penceresinde Gerçekçi grubundan bir stil Animasyon'dayken seçilirse görünüm Gerçekçi'ye geçer ve panel "Bu stil gerçekçi görünüm ister, değiştirdim" yazar.

**Kod işi.** Kimlik kartlı karakterin kayıtlı çizim tarzı bugün paketin istem önekini eziyor (`packages/pipeline/src/pipeline.ts:1086`). `look: "realistic"` iken paketin öneki kullanılır; yoksa gerçekçi videoda çizgi karakter çıkar.

**Maliyet gösterimi.** Klip fiyatları koddadır (`packages/media-gateway/src/providers/fal.ts`); saniyesi $0,04 ile $0,112 arası. Örnek hesap, 60 saniyelik video: "Hepsi" (Gerçekçi'nin varsayılanı) $2,4–6,7; "Önemli anlar" yaklaşık 12 saniye klip, $0,48–1,34; resim tutarı ayrıca. Klip servisi 5 ya da 10 saniyelik adımla faturalarsa tutar biraz artar. Beş katlık bu fark kutunun hemen altında görünür: Gerçekçi seçilince tutar satırı yenilenir ve "Önemli anlar"ın tutarı seçenek listesinde yanında yazar. Panel bu aralığı değil, `/api/estimate`'in canlı sonucunu yazar. Klip servisi yoksa: "Hareketli çekim servisi bağlı değil. Video, hareket ettirilen resimlerle yapılır." Klip başarısız olursa çekim resim olarak kalır (`packages/core/src/messages/pipeline.ts:344`); Bitti'de "4 çekim hareketli çıkmadı" ve "Yeniden dene" yazar.

`still`, "Hareketli çekim" satırındaki "Hiçbiri"dir. `world` ("3D sahne") ve klip oranı sayısı Gelişmiş'tedir.

### 7.7 Stil grupları

`StylePack.group` alanı eklenir. Her paket tam bir gruptadır; test, 65 paketin hepsinin grubu olduğunu denetler.

| Grup | Paketler |
| --- | --- |
| Tarihî (15) | warm-documentary, vintage-engraving, ottoman-miniature, manuscript, sepia-archive, gothic, stained-glass, byzantine-mosaic, egyptian-papyrus, greek-vase, cave-painting, botanical-plate, anatolian-kilim, cyanotype, terracotta-relief |
| Çizgi (16) | flat-explainer, nature-doc, comic-pop, noir, blueprint, storybook, kids-cartoon, chalkboard, monoline, pictogram, anime-cel, graphite-sketch, technical-cutaway, whiteboard, manga-screentone, scratchboard |
| Boya (7) | watercolor, crayon, ink-wash, gouache, oil-impasto, charcoal, sand-art |
| Gerçekçi (1) | photoreal-cinematic |
| Baskı (10) | mid-century, ukiyo-e, art-deco, constructivist, risograph, linocut, bauhaus, swiss-poster, silkscreen-travel, art-nouveau |
| 3D ve malzeme (12) | paper-cutout, soft-3d, clay, vinyl-toy, low-poly, isometric, frosted-glass, felt-applique, embroidery, paper-quilling, origami, wood-inlay |
| Gelecek (4) | synthwave, space-sci-fi, pixel, cyberpunk |

"Gerçekçi" grubunda bugün yalnız bir hazır stil var: `nature-doc`'un tarifi gerçekte düz çizimdir (`packages/core/src/styles.ts:311`). Süzgeçte onun yanında kullanıcının gerçekçi işaretlediği kendi stilleri de çıkar. Bu işte yeni hazır gerçekçi stil eklenmez (K3). Gerçekçi görünümün izin verdiği stiller `StylePack.realistic: true` işaretiyle belirlenir; kendi stilin için aynı işaret kayıtta tutulur.

**Sonradan büyüme.** "Belgesel gerçekçi" ve "Eski film" ayrı işte gelecek (§1.3). O gün yalnız `packages/core/src/styles.ts:39` listesine tanım eklenmesi yetsin diye:

- Stil penceresi, süzgeç, görünümün izin listesi ve "Otomatik" stil seçimi paket kimliği saymaz, `group` ve `realistic` alanlarını okur.
- `photoreal-cinematic` adı tek yerde geçer: Gerçekçi'nin varsayılanını tutan sabit (`look.ts`).
- `realistic: true` ile "Gerçekçi" grubu aynı paketlerdir; bir test ikisinin ayrışmasını yakalar.
- Bir test, listeye sahte bir gerçekçi paket verip pencerede, süzgeçte ve izin listesinde kendiliğinden çıktığını gösterir.

### 7.8 Git, tamamla, dön (Q5)

**Kullanıcının gördüğü.** Video panelinde Evliya Çelebi seçili; altında "Yalnız önden görünümü var. Yandan ve arkadan çekimler kayabilir. **Görünümleri tamamla**". Basınca karakter kurma ekranı açılır; üstte "← Videona dön, bilgilerin duruyor". Görünümler biter, "Onayla ve videona dön" denir. Panel aynı metin, stil ve seçimlerle, karakter güncel hâliyle seçili gelir.

**Taslağın yeri.**

| Seçenek | Artı | Eksi |
| --- | --- | --- |
| `sessionStorage` (bugün) | Var | Sekme kapanınca gider |
| **`localStorage`, araç başına bir taslak** | Sekme ve tarayıcı kapansa da durur; sunucu işi yok | Başka tarayıcıda görünmez (Stüdyo yerel, sorun değil) |
| Sunucuda taslak | Her yerden | Yeni kayıt türü, temizleme, çakışma |

**Seçim `localStorage`.** Anahtar `ys.draft.<araç>.<proje ya da none>`, `{v: 1, at, values, refs: [galeri kimlikleri]}`; 30 gün sonra silinir. Yüklenen resimler hemen galeriye yazıldığı için taslakta yalnız kimlik durur; footage dosyaları için yükleme anahtarı saklanır. Şema sürümü değişirse taslak sessizce atılmaz: tanınan alanlar alınır.

**Dönüş adresi.** `?return=<araç>&project=<id>&pick=<karakter>`. `return` yalnız araç kimliği, `project-<id>` ya da `cast-<videoId>` olabilir; serbest adres kabul edilmez (açık yönlendirme olmaz). Dönünce adres `/?tool=<araç>&project=<id>&characterId=<karakter>` olur; `characterId` taslaktaki seçime eklenir.

| Durum | Ne olur |
| --- | --- |
| Üretim sürerken "Videona dön" | Karakter kutuda "Hazırlanıyor" işaretiyle seçili. Panel yoklar; önden görünüm gelince işaret kalkar |
| Önden görünüm henüz yok | Ana düğme kapalı, altında "Evliya'nın ana resmi çiziliyor". Kullanıcı karakteri çıkarırsa düğme açılır |
| Karakter kurma yarıda bırakıldı | Taslak durur; karakter "eksik" olarak seçilebilir |
| İş hata verdi | Kutu kırmızı, "Nedenini gör" |
| Karakter silindi | Seçim düşer, panel söyler |
| Dönüşte proje değişmiş | Adresteki proje geçerlidir |
| Kadro durağından gidildi (`cast-<id>`) | Dönüşte Kadro açılır, "Eksik bir şey ekle" penceresi karakter seçili gelir |

Eksik kartla devam edilince `photo.ts` ve `game-asset-work.ts`'teki `ready` şartı `isCardUsable` olur (`packages/pipeline/src/photo.ts:187`, `packages/pipeline/src/game-asset-work.ts:30`). Uyarı bir kez ve satır içindedir; onay penceresi açılmaz.

### 7.9 Deneme kayıtları, teknik log, kart durumu

**Deneme kaydı.** Bugün `GatewayEvent.failure` metni ve süreyi taşıyor, durum kodunu taşımıyor (`packages/media-gateway/src/gateway.ts:45`); bazı yollarda "ayrıntı yok" yazılıyor (`packages/core/src/messages/gateway.ts:43`). Kod `HttpError.status`'ta duruyor (`packages/media-gateway/src/http.ts:3`).

```ts
interface AttemptRecord {
  id: string; at: string; durationMs: number; stage: string; item?: string;
  task?: ModelTaskId; capability?: Capability; agent?: AgentRole;
  providerId?: string; model?: string; billing?: "free" | "subscription" | "paid" | "unknown";
  outcome: "ok" | "failed" | "budget" | "cached" | "stopped";
  httpStatus?: number; code?: string;      // ECONNREFUSED, ETIMEDOUT, invalid_json …
  message?: string;                         // düz metin, en çok 300 karakter
  raw?: string;                             // redakte edilmiş ham cevap, en çok 4 KB
  fallbackTo?: string; costMicros?: number; priceKnown?: boolean;
}
```

- **Yeri:** `projects/<p>/works/<w>/attempts.json` ve `episodes/<id>/attempts.json`; en çok 500 kayıt, eskisi düşer. Etkinlik günlüğünden (`packages/pipeline/src/work-activity.ts`) ayrıdır, çünkü o 400 satırla sınırlı ve insan dilindedir. `episodePrefixes` bölüm klasörünü zaten siler; iş silmede dosya da silinir.
- **Yazma:** tek yazıcı işi yürüten süreçtir; bellekte biriktirir, 2 saniyede bir ve aşama sonunda yazar.
- **Kanca:** `GatewayEvent.failure`'a `httpStatus`, `code`, `raw` eklenir; ajan tarafında `AgentEvent`'e aynı alanlar. "Ayrıntı yok" üretilmez: metin yoksa "Servis boş cevap verdi, HTTP 502" ya da "Bağlantı kurulamadı, ECONNREFUSED" yazılır.
- **Gizlilik:** ham metin `packages/core/src/redact.ts:36` süzgecinden geçer. İstemin tamamı loga yazılmaz; sağlayıcı istemi geri yansıtırsa kesilir. HTML cevaptan yalnız başlık alınır.
- **API:** `GET /api/jobs/logs?job=<id>&errors=1&download=1`, işsiz çağrıda bütün loglar (imleçli). MCP `work_show` ve `episode_status` cevabına `attempts` özeti; CLI `ys log <id> [--errors]`.
- **Eski işler:** deneme dosyası yok; tablo yerinde "Bu iş eski sürümde yapıldı, deneme kaydı tutulmamış" yazar ve etkinlik satırları gösterilir.

**Kart durumu.** Beş durum, tek fonksiyonla: `cardState(work | episode)`.

| Kart | Bugünkü durum | Renk ve düğme |
| --- | --- | --- |
| Sürüyor | `running` | mavi, "Durdur" |
| Onay bekliyor | `waiting` | sarı, işin adı ("Senaryoyu oku") |
| Durdu | `stalled`, `draft`, kullanıcının durdurduğu | gri, "Devam et" |
| Hata | `error` | kırmızı, "Tekrar dene", "Nedenini gör" |
| Bitti | `done` | yeşil ya da resim, "Videoda kullan" |

Kullanıcının durdurduğu iş bugün yalnız bellekte işaretli (`packages/pipeline/src/cli-jobs.ts:140`); Stüdyo kapanınca hata gibi görünebilir. Yeni: iş ve video kaydına isteğe bağlı `stoppedAt` yazılır, yeniden başlayınca silinir. `workStatus` değişmez; `cardState` onun üstündedir.

**Hata cümlesi.** `apps/studio/src/lib/work-failure.ts:85` son denemenin alanlarıyla genişler ve tek cümle ile tek eylem döner: `{sentence, action: "retry" | "other-model" | "connections" | "approve-cost" | "wait"}`. Cümle listesi §10.4'te.

### 7.10 Fiyat ve harcama onayı

- `PriceRule`'a `{ unit: "unknown" }` eklenir (`packages/media-gateway/src/types.ts:66`). OmniRoute adaptörleri `free` yerine bunu kullanır (`packages/media-gateway/src/providers/omniroute.ts:46`). OpenAI uyumlu servislerde `billing` üçüncü değer alır: "bildirmiyor".
- Tahminler `{ usd: number | null, priceKnown: boolean, unknownProviders: string[] }` döner. Ekran bilinmeyen tutar için sayı göstermez, "OmniRoute fiyat bildirmiyor" yazar.
- Otomatik seçimde `unknown`, puanlamada bugünkü `free` gibi işlem görür.

**Yedek sırası (K1).** Kural: kullanıcının Görev modelleri'nde yazdığı sıra belirleyicidir. Asıl model, Yedek 1, Yedek 2 sırayla denenir; liste bitince iş hata verir, başka servis denenmez.

| Durum | Bugünkü kod | Hedef | İş |
| --- | --- | --- | --- |
| Sıra ayarlı, listedeki servisler bağlı | Yalnız listedekiler aday olur, liste sırasıyla (`packages/media-gateway/src/router.ts:99`). Liste bitince hata; başka servise geçmez | Aynı | yok |
| Sırada OmniRoute yedek | Kartı ücret türü taşımadığı için "ücretli" sayılır (`packages/media-gateway/src/router.ts:112`) ve "Ücretli yedeklere de geç" kapalıyken **sıradan sessizce çıkar** (`packages/core/src/model-tasks.ts:205`) | Sıradaysa yeniden sorulmadan denenir | F4 |
| Sıra ayarlı ama listedekilerin hiçbiri bağlı değil | Sıra boşalınca **otomatik seçime düşer**, listede olmayan servis denenir (`packages/media-gateway/src/router.ts:126`, `packages/media-gateway/src/gateway.ts:211`) | Açık hata: "Seçtiğin servislerin hiçbiri bağlı değil", düğme "Bağlantılarda düzelt" | F4 |
| Ayar dosyası okunamıyor | **Otomatik seçime düşer** (`packages/pipeline/src/settings.ts:140`) | Açık hata; hiçbir servis denenmez | F4 |
| Sıra ayarlı değil (Otomatik) | Destekleyen bütün bağlı servisler kalite ve fiyat puanıyla sıralanır; biri düşünce sıradaki denenir. **Ücretli olup olmadığına bakılmaz** (`packages/media-gateway/src/router.ts:105`) | Puan sırası sürer. İlk servisten sonrakiler yedektir: fiyatı bilinen ücretli yedek, ayar açık değilse denenmez | F4 |
| Yazı modelleri, sıra ayarlı | Yedekler sırayla; ücretli olan ayar kapalıyken çıkar (`packages/core/src/model-tasks.ts:174`) | Aynı | yok |
| Yazı modelleri, listedekilerin hepsi silinmiş | Görev kaydı düşer, varsayılan Claude modeli kullanılır (`packages/core/src/model-tasks.ts:131`) | Açık hata, listede olmayan model denenmez | F4 |
| Bir alt işe ayrı model seçilmiş | O alt işe görevin **yedekleri uygulanmaz** (`packages/core/src/model-tasks.ts:186`) | Ayrı seçim yalnız asıl modeli değiştirir, Yedek 1 ve 2 aynen denenir | F4 |
| Sıra kaydedilirken bir servis o an bağlı değil | Listeden **sessizce silinir** (`apps/studio/src/app/api/settings/routing/route.ts:51`) | Sırada kalır, "bağlı değil" yazar, atlanır | F27 |

- **Ücret türü.** `Billing` dördüncü değeri alır: `unknown` (`packages/core/src/model-tasks.ts:149`). OmniRoute ve "bildirmiyor" seçilen servisler bunu taşır. Süzgeç yalnız `paid`'i eler.
- **Boş sıra ile sırasızlık ayrılır.** `undefined` "Otomatik", boş liste "sıra var ama aday yok" demektir. Tahmin aynı işlevi kullanır (`packages/pipeline/src/estimate.ts:142`), böylece ekranda yazan servis ile denenen servis ayrışmaz.
- **Otomatik görevde ücretli yedek ayarı.** Bugün ayar yalnız modeli seçilmiş görevde saklanabiliyor. Yönlendirme kaydına isteğe bağlı `autoPaidFallback` eklenir; yoksa kapalı sayılır. Eski kayıt aynen okunur.
- **Arka arkaya hata.** Üç kez düşen servis on dakika atlanır, sıradaki yedek denenir (`packages/media-gateway/src/router.ts:60`). Bu sırayı bozmaz.
- **Bir üretime özel seçim.** "Olmazsa denenecek" doluysa o üretimde bu sıra geçerlidir; "Otomatik" ise görevin sırası.

**Harcama sınırı.**

| Seçenek | Artı | Eksi |
| --- | --- | --- |
| A. Sınır zorunlu kalsın | Güvenli | Tasarım "Sınır yok" diyor; ücretsiz işte anlamsız |
| B. Sınır tamamen kalksın | Basit | Sürpriz fatura riski |
| **C. İsteğe bağlı; bilinen ücretli tutar varsa bir kez onay, onaylanan tutar tavan olur** | Yönergedeki "tutarı göster ve bir kez sor" kuralı | Onay kaydı gerekir |

**Seçim C.** İş girdisine ve video durumuna `costApproval: {usd, at}` yazılır. Ücretli sağlayıcı sıraya gelir, sınır ya da onay yoksa çağrılmaz; iş `waitingFor: "cost"` ile durur, kart "Bu adım yaklaşık $0,40 tutar. Devam edeyim mi?" der. Onaylanan tahminin 1,25 katı, yukarı yuvarlanarak tavan olur (K13); aşılacaksa yeniden sorar. Kullanıcı panelde sınır yazdıysa o sınır onaydır. Eski işlerin sınırı aynen geçerlidir. Tavan yalnız ücretli medya içindir; ajan çağrıları bugünkü gibi sayılmaz. MCP'nin `YS_MCP_MAX_BUDGET_USD` tavanı ve sınır zorunluluğu değişmez: ajan arayüzünde kimseye sorulamaz.

`waitingFor: "cost"` üretim hattına yeni bir onay noktası değildir: üç kapı (`GATES`) aynen kalır; bu, yalnız ücretli çağrıdan önceki izindir ve ücretsiz işte hiç çıkmaz.

**Ücretli yedek.** Ücretli ya da fiyat bildirmeyen yedek, ayar kapalıysa denenmez (`allowPaidFallback`, R-002). Açıksa fiyatı bilinen ücretli yine harcama onayı ister. Ücretsiz ve abonelikli yedekler sorulmadan denenir.

**Tavanın sınırı: fiyat bilinmiyorsa tavan yoktur.** Bu gizlenmez, ekranda yazar.

- Fiyat bildirmeyen servisin çağrısı tutara eklenemez, bu yüzden 1,25 katlık tavan ve kullanıcının yazdığı "Harcama sınırı" onu durdurmaz. Servis kendi tarafında ücret yazıyorsa uygulama bunu göremez.
- Ekran sayı uydurmaz: "OmniRoute fiyat bildirmiyor". Karışık işte bilinen kısım ayrı yazılır: "Klipler yaklaşık $1,10 · resimler: OmniRoute fiyat bildirmiyor".
- "Harcama sınırı" doluysa ve sırada böyle bir servis varsa altında yazar: "Bu sınır OmniRoute'u durdurmaz, fiyatını bildirmiyor." / "This limit cannot stop OmniRoute, it does not report prices."
- Kaç istek gideceği bilinir ve dökümde yazar ("36 resim"). Bu tutar değildir.
- Bu servisin ücretli olduğunu bilen kullanıcı, Bağlantılar'da fiyatını yazar. O andan sonra fiyatı bilinen ücretli servis sayılır: onay, tavan ve ücretli yedek ayarı ona da uygulanır.

### 7.11 Resmi videoda sahne yapmak

`EpisodeInput.sceneImages?: {itemId, note?}[]`, en çok 6. Yönetmene "şu resimler hazır, uygun çekimlerde kullan" diye verilir; plan çekimde `sceneImage: <n>` döner. Kod çekimin görselini galeri öğesine bağlar. Bugünkü arşiv yolu örnektir (`packages/pipeline/src/actions.ts:140`, `state.archives`); yeni alan `state.shotImages[shotId] = {itemId, key}`.

| Seçenek | Karar |
| --- | --- |
| Resmi ilk karenin yerine koymak | Seçilmedi: kullanıcı hangi sahnede olduğunu bilmez |
| **Yönetmen uygun çekimi seçsin; kullanılmayan kalırsa en uygun çekime kod koysun; Önizleme'de değiştirilebilsin** | **Seçildi** |
| Konu metnine tarif eklemek | Seçilmedi: resmin kendisi görünmez |

Çizgi videoda resim, sahnede çerçeveli bir görsel gibi değil, tam ekran çekim olarak girer (arşiv görseli bugün de böyle). Kütüphaneden bir çekime resim koyma (§6.4) aynı alanı yazar.

### 7.12 Yedek ve geri dönüş

- Veri değiştiren fazlar: F2, F3, F5, F6, F7, F12. Hepsi ekleyicidir: eski dosya silinmez, taşınmaz.
- Fazı uygulayan ajan gerçek `.data`'ya dokunmaz; `YS_ROOT` ile geçici kök kullanır.
- F2 `ys backup` komutunu ekler: varlık deposundaki (`.data/assets`) `projects`, `episodes`, `library/characters`, `gallery` ve `settings` klasörlerini `.data/backups/<tarih>.tar.gz`'ye yazar. `secrets.json` ve `.env` yedeğe girmez; büyük resim ve video dosyaları da girmez, çünkü hiçbir faz onları değiştirmiyor. Komut ikisini de söyler. Kullanıcı dalı kendi verisinde ilk açmadan önce bunu çalıştırır.
- Geri dönüş: dal `main`'e girmeden önce eski sürüme dönmek yeter. Yeni dosyalar (`members.json`, `attempts.json`) eski kodca okunmaz. Yeni kartın eski alanları dolu olduğu için eski kod kartı okur. `projesiz` projesi eski sürümde sıradan proje gibi görünür.
- Eski sürümde görünmeyenler: özel görünümler, "Soldan" resmi, bağlar. Dosyaları kalır.
- Test: `packages/pipeline/test/compat.test.ts` elle yazılmış eski biçim örnekleriyle (11'li kart, `kind`'sız proje, sınırlı foto işi, otomatik proje) bütün okuyucuları gezer. Örnekler gerçek kayıtlardan kopyalanmaz.

### 7.13 Sıradaki adım kuralı

Yapay zekâ yok, ücret yok. Sırayla ilk uyan kural:

| Koşul | Öneri |
| --- | --- |
| Projede hiç üretim yok | "İlk videonu yaz" |
| Karakter var, hiç video yok | "{ad} ile ilk video" |
| Bitmiş video var, Short'u yok | "Bu videodan bir Short" |
| Son 14 günde video bitmiş, aynı seri var | "Serinin yeni bölümü" |
| Fotoğraf var, hiçbir videoda kullanılmamış | "Fotoğrafını videoda kullan" |
| Karakterin görünümleri yarım | "{ad} görünümlerini tamamla" |
| Hiçbiri | Kart çizilmez |

Bekleyen onay ya da hata varsa öneri gösterilmez; üstte zaten bekleyenler vardır.

### 7.14 Proje varsayılanları

`Project.defaults?: {lang?, voiceId?, aspect?: "16:9" | "9:16" | "1:1", look?}`. Var olan `defaultStylePackId` ve `defaultCharacterIds` yerinde kalır (`packages/pipeline/src/works.ts:27`); okuyucu `projectDefaults(project)` hepsini tek nesnede verir. `PATCH /api/projects/<id>` gövdesine `defaults` eklenir; bilinmeyen ses, dil ya da stil reddedilir.

Öncelik: kullanıcının panelde seçtiği > adresle gelen (`from`, `characterId`) > seri > proje > uygulama varsayılanı. Seçilen değer üretim girdisine yazılır; proje sonradan değişirse eski üretim etkilenmez. Panelde değişiklik projeyi değiştirmez; satırın yanında "Projeden farklı" yazar, "Projenin ayarına dön" bağlantısı çıkar.

### 7.15 Fotoğraftaki kişiden karakter

Fotoğraf `referenceItemIds` olur. "Nasıl biri?" boşsa var olan benzerlik ajanı görünüşü yazar (`packages/agents/src/likeness.ts`); kullanıcı metni görür ve değiştirir. Ajanın kuralları aynen kalır: ad vermez, reşit olmayabilecek kişiyi reddeder. O durumda ekran "Bu fotoğraftan karakter kurulamıyor. Tarifini kendin yazabilirsin" der. Birden çok kişi varsa "Hangisi?" sorulur: tarif alanına "soldaki kadın" yazılır. Ana resim adayları fotoğraf örnek verilerek çizilir; örnek resim kabul eden servis yoksa ana düğme kapalıdır ve Bağlantılar'ı gösterir.

### 7.16 Yeni ve genişleyen uçlar

| Uç | Durum | Faz |
| --- | --- | --- |
| `POST /api/links` | Yeni | F2 |
| `GET /api/projects` (`inbox`), `GET /api/projects/<id>?impact=1` (iki seçeneğin sayıları), `DELETE /api/projects/<id>?mode=keep` ya da `mode=with-works` (**zorunlu**, yoksa 400) | Genişler | F2 |
| `GET /api/gallery` (`work`, `project=none`, `sort`, video, karakter) | Genişler | F2, F24 |
| `GET /api/jobs/logs`, `GET /api/jobs/hub` (`cardState`, `project`, onay sayısı) | Yeni, Genişler | F3 |
| `POST /api/estimate` (bütün türler, `priceKnown`), `approve-cost` eylemi | Genişler | F4 |
| `GET/POST /api/characters/studio/<id>/identity-card` | Genişler | F5 |
| `POST …/works/<w>` karakter eylemleri (§7.4) | Yeni | F6 |
| `PATCH /api/projects/<id>` (`defaults`, `cover`) | Genişler | F7, F22 |
| `POST /api/gallery/upload` | Yeni. Proxy bugün ham gövdeyi yalnız footage'a açıyor (`apps/studio/src/proxy.ts:54`); ikinci izinli yol eklenir. Yalnız PNG, JPEG, WebP; imza denetimi; 20 MB | F9 |
| `rewrite-script` {note}, `set-lang` | Genişler, Yeni | F16 |
| `pronunciations` `listen`, `research` `add-link` | Yeni | F17 |
| `redraw-cast`, `add-cast` | Yeni | F18 |
| `set-motion` {motionMode, motionBrief} | Genişler | F7, F18 |
| `GET /api/episodes/<id>/fixes`, `accept-weak`, `use-image`, `set-shot-motion` {shotIds, moving} | Yeni | F19 (`use-image` verisi F12) |
| `redraw` {shotIds, note} | Genişler | F19 |
| `GET/PUT /api/settings/routing` (`autoPaidFallback`, "bağlı değil" işareti) | Genişler | F4, F27 |
| `GET /api/episodes/<id>/video?package` | Genişler | F20 |
| `GET /api/gallery/zip?ids=` (sıkıştırmasız ZIP, bağımlılık yok, en çok 200 dosya ya da 2 GB) | Yeni | F24 |
| `resume` {providerId, agentModels} | Genişler | F25 |

### 7.17 MCP, CLI ve skills etkisi

| Yer | Değişiklik | Faz |
| --- | --- | --- |
| MCP `work_create`, `episode_create` | Proje verilmezse projesiz; `look`, `motionBrief`, `sceneImages`, `slots` | F2, F6, F7, F12 |
| MCP `episode_redraw` | İsteğe bağlı `note` ve `moving` | F19 |
| MCP `work_approve` | Karakter kapıları, `approve-items` | F6, F13 |
| MCP yeni araçlar | `links_set`, `project_delete` (`mode` zorunlu), `work_logs`; araç sayısı 36'dan 39'a çıkar | F2, F3 |
| MCP `settings_providers_get` | `priceKnown` | F4 |
| CLI | `ys backup`, `ys project link` ve `unlink`, `ys project delete --mode`, `ys log`, `ys character redraw`, `ys episode rewrite-script --note`, `ys episode new --look --motion-brief`, yeni komut `ys episode redraw --shots --note --moving` (değeri `on` ya da `off`; bugün CLI'de çekim yenileme yok) | F2, F3, F6, F7, F16, F19 |
| `skills/*/SKILL.md` | Her veri fazı kendi davranışını yazar ve `pnpm skills:build` çalıştırır; `scripts/skills.test.ts` araç ve komut listesini denetler. Ekran anlatımı (tarayıcı kullanan ajanlar için `avf-browser-operator`) F28'de toplu yenilenir | veri fazları, F28 |

### 7.18 Hareketli çekimler ve hareket notu (K4)

**Bugünkü kod.**

| Soru | Cevap |
| --- | --- |
| Seçim nerede? | `EpisodeInput.motionMode` ve `aiClipRatio` (`packages/pipeline/src/state.ts:64`). Sonradan `set-motion` ile değişir, kadro onayından sonra kapanır (`packages/pipeline/src/actions.ts:254`) |
| Hangi çekimin hareketli olacağını kim seçer? | Yönetmen ajanı her çekime `kind`, `camera` ve `motionPrompt` yazar (`packages/agents/src/schemas.ts:90`, `packages/agents/src/agents.ts:244`). `mixed` dışında kod bu seçimi ezer: `animated` hepsini hareketli, `still` hepsini sabit yapar (`packages/pipeline/src/pipeline.ts:3459`) |
| Çekim başına seçim nerede durur? | `state.shots[].kind`: `ai_clip` ya da `still_motion` (`packages/pipeline/src/state.ts:183`). Klip aşaması yalnız `ai_clip` olanları üretir (`packages/pipeline/src/pipeline.ts:3535`) |
| Zaman çizelgesi neye bakar? | `kind`'a değil, klibin var olup olmadığına (`packages/pipeline/src/timing.ts:178`) |
| Tahmin nasıl hesaplanır? | Çekim planı yokken `animated`'da tahmini çekim sayısının tamamı, `mixed`'de oranı kadarı. Plan çıkınca gerçek süreler; ama `animated`'da `kind`'a bakmadan hepsi sayılır (`packages/pipeline/src/estimate.ts:410`) |
| Klip ne zaman üretilir? | Önizleme onayından **önce**. Yani Önizleme'de sabite çevirmek harcanan parayı geri getirmez |
| Önizleme'de değiştirilebilir mi? | Hayır. Çekim başına eylem yok; notla yeniden kurma yalnız Çizgi'de var |

**Girdi.** `EpisodeInput.motionBrief?: string`, kırpılmış, en çok 300 karakter. Adı `motionNote` değildir, çünkü o ad grafik filmin yeniden yazma notunda kullanılıyor (`packages/pipeline/src/state.ts:361`). Yalnız Animasyon ve Gerçekçi'de geçerlidir; Çizgi'de gelirse açık hata döner. Seri ve "Aynı karakterle yeni video" notu devralmaz, çünkü not o videonun sahnelerini anlatır; hareket seçimini devralır.

**Ajan.** Not, çekim planını yazan yönetmene gider (`packages/agents/src/agents.ts:253`). Sistem metnine değil kullanıcı istemine yazılır, çünkü videodan videoya değişir. Kurallar:

- Not hangi sahnelerin hareketli olacağını söylüyorsa yalnız onlar `ai_clip` olur. Sahne eşlemesini yönetmen, senaryonun sahne metinlerinden yapar.
- Kamera ve hareket biçimi hareketli çekimde `motionPrompt`'a, sabit çekimde `camera`'ya yazılır.
- Sabit seçilen çekime de kullanılabilir bir `motionPrompt` yazılır; Önizleme'de hareketliye çevirince yeni ajan çağrısı gerekmesin.
- Cevaba isteğe bağlı iki alan eklenir: `motionScope: "all" | "chosen"` (not çekim seçiyor mu) ve `motionReason` (nasıl anladığı, tek cümle, video dilinde). İkisi `state.shotPlan` içinde saklanır; eski planlarda yoktur.

**Çelişki kuralı.** Kod son sözü bu tabloyla söyler (yeni `packages/pipeline/src/shot-motion.ts`, saf işlev):

| Seçim | Not yok | Not çekim seçiyor (`chosen`) | Not yalnız hareketi tarif ediyor (`all`) |
| --- | --- | --- | --- |
| Hepsi | Her çekim hareketli | **Not kazanır:** yalnız nottaki çekimler hareketli | Her çekim hareketli, nota göre |
| Önemli anlar | Oran kadar çekim | **Not kazanır:** oran uygulanmaz | Oran kadar çekim, nota göre |
| Hiçbiri | Hepsi sabit | **Seçim kazanır:** hepsi sabit, not yalnız kamerayı etkiler | Hepsi sabit, kamera nota göre |

Neden: not, listeden daha belirli bir istektir. "Hiçbiri" ise para harcamama kararıdır ve bir cümleyle aşılmaz. Not "Önemli anlar"ı genişletirse tutar da büyür; bu yüzden tahmin not varken hep üst sınırı gösterir ve klipler onaysız başlamaz. Yönetmen notu hiçbir çekime uygulayamazsa çekimler sabit kalır ve ekran söyler: "Notuna uyan çekim bulunamadı, hepsi sabit kaldı."

**Tahmin ve onay.**

1. Panelde not boşsa seçimin tutarı yazar ("yaklaşık"). Not doluysa "Hepsi"nin tutarı "en çok" diye yazar, çünkü hangi çekimlerin hareketli olacağı ancak plan çıkınca bilinir. "Hiçbiri" seçiliyken not olsa da klip tutarı yoktur. Tahmin ucu `clipUpperUsd` döner.
2. Not boşsa bilinen ücretli tutar Kadro onayında bir kez sorulur; resim, ses ve klipler bu onayın içindedir.
3. Not doluysa Kadro onayında resim ve ses sorulur, klip tutarı "en çok" diye görünür. Çekim planı ve kareler çıkınca kesin klip tutarı bir kez sorulur: "12 çekim, 5 hareketli, yaklaşık $1,10. Devam edeyim mi?" (`waitingFor: "cost"`). Yanındaki "Çekimlere bak" Önizleme'yi açar; kullanıcı işaretleri parasını ödemeden düzeltir (§2.1 K17).
4. Tavan her onay için K13'teki gibidir (1,25 kat). Panelde "Harcama sınırı" yazılıysa o sınır onaydır, ayrıca sorulmaz. Klip servisi ücretsiz, abonelikli ya da fiyat bildirmiyorsa durulmaz.
5. Çekim listesi varken tahmin, hangi seçim olursa olsun `kind === "ai_clip"` olan çekimleri sayar. Bu, `estimate.ts`'te bugünkü `animated` ayrımını kaldırır; notsuz "Hepsi"de sonuç aynı kalır.

**Önizleme'de değiştirme.** Her çekimin altında "Hareketli" ya da "Sabit" yazar; `motionReason` şeridin üstünde tek satırdır. Yeni eylem `set-shot-motion` {shotIds, moving}:

| Yön | Ne olur | Tutar |
| --- | --- | --- |
| Sabitten hareketliye | `kind: "ai_clip"`; `clips` ve sonrası açılır; klip var olan kareden çizilir | Düğmede yazar. Onaylı tavana sığıyorsa sormaz, aşıyorsa yeniden sorar |
| Hareketliden sabite | `kind: "still_motion"`, klip kaydı kaldırılır; `timeline` ve sonrası açılır | Ücretsiz; harcanan geri gelmez. Yeniden hareketliye çevrilirse aynı klip önbellekten gelir |

- İkisi de önizleme onayını geri alır (`packages/pipeline/src/actions.ts:164`). Arşiv görseli olan çekimde işaret kapalıdır ve nedeni yazar. Çizgi, kendi çekimlerin, grafik film ve YouTube'da eylem reddedilir.
- Not Önizleme'de değiştirilmez: yeni not bütün planı, kareleri ve klipleri baştan kurardı. Tek çekim için not `redraw` {note} ile verilir; not o çekimin kare ve hareket tarifine eklenir.
- Ses, dil ya da senaryo değişirse çekim planı yeniden yazılır. Not yine uygulanır, çekim çekim yapılan değişiklikler gider; düğme bunu önceden söyler.

### 7.19 MCP durumu

- `GET /api/mcp` → `{lastTest, clients: [{id, state: "added"|"other-folder"|"missing"|"unknown"}], http: {port, listening}, lastUse, skills: {total, installed, stale}, install}`. Hiçbir süreç başlatmaz.
- `POST /api/mcp/test` → sunucuyu bir kez stdio ile açar, `initialize` ve `tools/list` yapar, kapatır; `{ok, tools, ms, error}`. Komut sabittir, istekten komut ya da argüman alınmaz; kabuk kullanılmaz; en çok 20 saniye sürer, bitince alt süreç ağacı kapanır; aynı anda tek deneme çalışır. Araç çağrılmaz, yani para harcanmaz. Hata metni `redactSecrets`'ten geçer.
- Programa ekli mi: Claude Code için `~/.claude.json`, Codex için `config.toml` sunucuda okunur. Yalnız bizim kaydın var olup olmadığı ve klasörünün eşleşip eşleşmediği döner; dosyanın öteki içeriği, ortam değişkenleri ve yollar ne cevaba ne günlüğe girer. Dosya yoksa ya da okunamazsa "bilinmiyor". Örnek: `packages/pipeline/src/dev-tools.ts` `devToolStatus`.
- Son kullanan: MCP sunucusu her araç çağrısında `.data/mcp/activity/` altına kendi oturum dosyasını yazar: program adı, araç adı, zaman, sonuç. **Girdi ve cevap yazılmaz.** Yazılamazsa araç çağrısı etkilenmez. Son 20 oturum tutulur.
- HTTP açık mı: `127.0.0.1`'deki ayarlı kapıya anahtarsız istek; 401 gelirse açık sayılır. Stüdyo anahtarı bilmez.
- Araç listesi denemeden gelir; düz ad ve "para harcatabilir" işareti Stüdyo sözlüğündedir. Sözlükte olmayan araç kendi adıyla görünür; test, bütün araçların sözlükte olduğunu denetler.
- Stüdyo `apps/mcp`'yi içe aktarmaz; ortak kod `@ys/pipeline/service` tarafında durur.

## 8. Ortak bileşenler

Hepsi `apps/studio/src/ui/kit/` altında, Türkçe açıklama ve İngilizce dosya adıyla. Ekran fazları kendi kopyasını yazmaz; eksik özellik varsa bileşeni genişletir ve devir notuna yazar.

### 8.1 Belirteçler

| Belirteç | Değer | Kullanım |
| --- | --- | --- |
| zemin, kart, alan | `#0e0e10`, `#18181a`, `#1f1f23` | sayfa, kart, girdi |
| çizgi, güçlü çizgi, kesikli | `#2c2c31`, `#45454d`, `#55555e` | kenar, kapalı anahtar, bırakma alanı |
| metin, ikincil, sönük | `#ececf0`, `#a1a1aa`, `#8b8b94` | |
| ana, ana üstü | `#f2b33d`, `#1a1405` | ana düğme |
| mavi, yeşil, kırmızı metin | `#8fbcff`, `#6fd296`, `#f58b7b` | durum yazıları |
| seçili zemin | `rgba(242,179,61,.10)`; görünüm kutusu .07, karakter satırı .08 | |
| rozet zeminleri | `rgba(110,168,254,.16)`, `rgba(242,179,61,.16)`, `rgba(240,109,90,.16)` | |
| log | metin `#c9c9d1`, 12.5/21 eş aralıklı | |
| yazı | Inter 14/20; başlık 28/41; panel başlığı 20/28 | |
| odak | 2 px `#f2b33d`, aralık 2 px | |

Sönük metin `#8b8b94`, `#18181a` üstünde yaklaşık 5,2:1 karşıtlık verir; F1 bunu testle sabitler.

### 8.2 Bileşenler

Hepsi yeni dosyadır ve `apps/studio/src/ui/kit/` altındadır. **Yazan faz:** `attempts.tsx` F3; `look-cards.tsx` ve `motion-choice.tsx` F7; `tool-panel.tsx`, `style-picker.tsx`, `reference-drop.tsx`, `advanced.tsx` F9; `job-card.tsx` F10; `own-style.tsx` ve `frame-grab.ts` kendi ekranlarında (F23, F20); kalan hepsi F1. Sonraki fazlar bileşeni genişletebilir, ikincisini yazamaz.

| Bileşen (dosya) | Sorumluluk | Props taslağı | Ölçü | Ekranlar |
| --- | --- | --- | --- | --- |
| `UstMenu` (`top-nav.tsx`) | Menü, rozetler, dil | `active, counts` | 10/20 boşluk, ~61 px; bağlantı 9/14, radius 8 | hepsi |
| `AracRayi` (`tool-rail.tsx`) | Beş araç | `active, onPick` | 92 px; öğe 12/4, radius 12, ikon 22 | 01, 02 |
| `AracPaneli` (`tool-panel.tsx`) | Başlık, kayan gövde, altta sabit düğme, taslak | `title, submitLabel, note, onSubmit, busy, children` | 368 (en az 300), boşluk 20, aralık 22; düğme 48, radius 12 | 02, 04 |
| `Secenek` (`choice-group.tsx`) | Tek seçimli düğme grubu, ok tuşları | `options, value, onChange, columns` | en az 44 px yükseklik | 02, 04, 06 |
| `GorunumKutusu` (`look-cards.tsx`) | Animasyon, Çizgi, Gerçekçi | `value, onChange, onStyleSuggest` | üç kolon, aralık 8 | 04, 13 |
| `HareketSecici` (`motion-choice.tsx`) | Hepsi, Önemli anlar, Hiçbiri; hareket notu | `look, value, brief, estimate, onChange` | satır 44; not alanı en az 72 yükseklik, 300 karakter | 04, 09 |
| `KarakterKutulari` (`character-boxes.tsx`) | Seçim, durum, eksik uyarısı, "Yeni" | `characters, value, max, use, onNew, onComplete` | 76 px kutu, 64×64 resim, radius 16, 20 px tik | 02, 04, 13 |
| `ReferansAlani` (`reference-drop.tsx`) | Sürükle, seç, yükle | `value, max, accept, onChange` | kesikli kenar `#55555e` | 02, 04 |
| `StilSatiri`, `StilPenceresi` (`style-picker.tsx`) | Seçili stil, 1000 px pencere | `value, lang, groups, allowNone, noneLabel, onPick` | satır 56×48; pencere radius 22, 4 kolon | 02, 04, 13, 14 |
| `GelismisBolum` (`advanced.tsx`) | Kapalı bölüm, özet satırı | `summary, children` | | 04 |
| `Anahtar` (`switch.tsx`) | `role="switch"` | `checked, label, hint, onChange` | kapalı `#45454d` | 04, 11, 18 |
| `ModelSecici` (`model-select.tsx`) | Model ve yedek; bugünkü `model-picker` mantığı | `capability, role, value, onChange` | | 04, 16, 18 |
| `ProjeSecici` (`project-switch.tsx`) | Projesiz, projeler, yeni | `value, onChange` | 52 px | 01, 02 |
| `IsKarti` (`job-card.tsx`) | Beş durumun hepsi | `card: CardView, onAction` | radius 16, görsel 220, ilerleme 180×6, düğme 40 | 02, 13 |
| `CiktiKarti` (`output-card.tsx`) | Bitmiş çıktı, seçim kutusu | `item, selectable, selected, menu` | görsel 200, kutu 26 | 13, 15 |
| `DurakCizgisi` (`stop-rail.tsx`) | Duraklar ve adımlar | `stops, active, detailsHref` | 14/24; daire 26; bağlantı 2×72 (karakterde 56) | 06–11 |
| `OnayKarti` (`approve-card.tsx`) | Başlık, tek ana düğme, açıklama, tutar | `title, note, action, cost` | yan kolon 360–460 | 08, 09, 10 |
| `NotAlani` (`note-box.tsx`) | Not ve düğmesi | `placeholder, submitLabel, onSubmit` | | 07–10 |
| `YerindeMetin` (`inline-text.tsx`) | Satırda düzenleme, kaydet, geri al | `value, onSave, impact, onUndo` | 17/26 | 08, 13 |
| `Pencere` (`dialog.tsx`) | Odak tuzağı, Esc, dönüş odağı; `<dialog>` | `open, title, onClose, size` | | 07, 09, 14, 17 |
| `Menu` (`menu.tsx`) | "⋯" menüsü, ok tuşları | `items, label` | | 02, 12, 13 |
| `Bildirim` (`toast.tsx`) | "Kaydedildi", "Geri al"; `aria-live` | `text, action` | | hepsi |
| `HataSatiri` (`failure-line.tsx`) | Tek cümle, tek düğme | `failure` | | 02, 05, 13, 16 |
| `TutarSatiri` (`cost-line.tsx`) | Süre ve tutar ya da "bildirmiyor" | `estimate` | 13 px, `#a1a1aa` | 04, 08–10 |
| `DenemeTablosu`, `TeknikLog` (`attempts.tsx`) | Deneme satırları, log | `attempts, onlyErrors` | kolonlar %16, 26, 40, 18 | 16, ayrıntı |
| `BosDurum` (`empty.tsx`) | Boş liste ve tek öneri | `text, action` | | 02, 05, 13, 15, 16 |

### 8.3 Ortak davranışlar

- Yükleme: kart yerinde sabit yükseklikte iskelet; yerleşim kaymaz.
- Klavye: her şey Tab ile gezilir; pencerede Esc; ızgara seçiminde Boşluk ve Shift.
- Sürükle bırakmanın her zaman düğmeli karşılığı vardır.
- `prefers-reduced-motion` açıkken ilerleme ve önizleme hareketleri durur.
- Yoklama: süren iş varken 2,5 saniye, yokken 15 saniye; sekme gizliyken durur. Var olan `use-work-poll` genişletilir.

### 8.4 Dar ekran

1100 px altında: araç rayı altta sabit beş ikon; panel tam ekran açılır, üstte "Kapat"; ızgara 1–2 kolon; yan kolonlar ana içeriğin altına iner; durak çizgisi yalnız etkin adımın adını ve "2/4" yazar; tablolar satır satır karta döner. 360 px'te yatay kaydırma olmaz. Ayrı tasarım çizilmez.

## 9. Rota haritası

### 9.1 Yeni rotalar

| Adres | Ekran | Sorgu |
| --- | --- | --- |
| `/` | 01, 02, 04 | `tool`, `source`, `project`, `show`, `example`, `characterId`, `ref`, `refs`, `from`, `again`, `return`, `pick` |
| `/projects`, `/projects/<id>` | 12, 13 | `kind` |
| `/characters`, `/characters/<id>`, `/characters/<id>/build` | 05, 07, 06 | `return`, `project` |
| `/library`, `/library/<öğe>` | 15, 03 | `kind`, `project`, `find`, `sort`, `character`, `style`, `series`, `select`; `ask` |
| `/jobs` | 16 | `job`, `group`, `tab=logs` |
| `/videos/<id>`, `/videos/<id>/<durak>` | 08–11 | durak: `script`, `cast`, `preview`, `done`, `edit` (kurgu), `analysis`, `shorts`, `details` |
| `/settings/connections`, `/settings/models`, `/settings/pricing`, `/settings/costs`, `/settings/rules`, `/settings/lessons`, `/settings/mcp`, `/settings/dev-tools` | 17, 18 ve kalanı | `service` |

`/videos/<id>` etkin durağa yönlenir. **`/` adresinde `q`, `series`, `queue`, `page` sorgu adları kullanılmaz:** bugün bunlar kalıcı (308) yönlendirmeyle `/videos`'a gidiyor (`apps/studio/next.config.ts:17`) ve tarayıcılar bunu önbelleğinde tutuyor olabilir.

### 9.2 Eski adresler

| Eski | Yeni | Yol |
| --- | --- | --- |
| `/create`, `/create/<tür>` | `/?tool=<tür>`; `/create/video?kind=footage` → `/?tool=video&source=footage` | `next.config.ts` |
| `/tools`, `/tools/<tür>` | aynı | `next.config.ts`, tek adımda |
| `/episodes/new` | `/?tool=video` | `next.config.ts` |
| `/episodes/<id>` | `/videos/<id>` | `next.config.ts`; `#script`, `#concept`, `#shots`, `#overview` karması istemcide durağa çevrilir (karma sunucuya gelmez) |
| `/videos` (liste) | `/library?kind=video`; `q`, `series`, `status`, `stylePack` eşlenir | sayfa içinde yönlendirme |
| `/?q=`, `/?series=` … | `/library?kind=video&…` | `next.config.ts` |
| `/projects/<p>/<sekme>` | `/projects/<p>?kind=<tür>` | `next.config.ts` |
| `/projects/<p>/works/<w>` | işin türüne göre `/library/<ilk çıktı>`, `/characters/<id>`, `/videos/<id>`; çıktı yoksa `/jobs?job=<w>` | sayfa kalır, sunucuda yönlendirir |
| `/settings/agents` | `/settings/connections` | `next.config.ts` |
| `/settings` | `/settings/connections` | `next.config.ts` |
| `/gallery`, `/models`, `/pricing`, `/prices`, `/rules`, `/lessons`, `/costs`, `/dev-tools` | yeni karşılıkları, tek adımda | `next.config.ts` |

Yeni yönlendirmeler geliştirme boyunca geçicidir (307); F28 kalıcı (308) yapar. API adresleri (`/api/episodes/…`) değişmez.

Yönlendirme, hedef ekran hazır olunca açılır: `/create/*` araç panelleri bittikçe (F10, F12, F13), `/episodes/<id>` F16'da, `/videos` listesi F24'te. Böylece hiçbir ara sürümde ulaşılamayan ekran kalmaz.

## 10. Metin kuralları

### 10.1 İlkeler

- Kısa ve düz cümle. Kullanıcıya "sen" denir. Bugünkü metinlerin "siz"li olanları ekranla birlikte çevrilir.
- Düğme, ne olacağını söyler: "Senaryoyu yaz", "Kaydet ve dene".
- Ekranda en çok bir ana düğme olur.
- Sayı ve birim yereldir: `Intl` ile; Türkçede `$0,90`, İngilizcede `$0.90`.
- Her anahtarın Türkçesi ve İngilizcesi vardır. Yeni metinler ekran başına dosyaya yazılır: `apps/studio/src/lib/i18n/<ekran>.ts`. Var olan `apps/studio/src/lib/i18n-routing.ts` deseni örnektir; paralel fazlar tek dev dosyada çakışmaz.

### 10.2 Sözlük

| Kavram | Türkçe | İngilizce | Kullanılmaz |
| --- | --- | --- | --- |
| Çalışma alanı | Stüdyo | Studio | ana sayfa, dashboard |
| Bir üretim | video, fotoğraf, karakter… | video, photo… | iş kaydı, work, episode |
| Çalışan üretim listesi | İşler | Jobs | kuyruk |
| Duraklar | Senaryo, Kadro, Önizleme, Bitti | Script, Cast, Preview, Done | konsept, keyframe, timeline |
| Diğer duraklar | Kurgu, Analiz, Short'ları seç | Edit, Analysis, Pick the Shorts | |
| Görünümler | Animasyon, Çizgi, Gerçekçi | Animated, Drawn, Realistic | mixed, vector, raster |
| Kimlik kartı | görünümler | looks | identity card, slot |
| Yönler | Önden, Sağdan, Soldan, Arkadan | Front, Right, Left, Back | |
| Set | Yalnız yönler, Tam set, Kendim seçeyim | Angles only, Full set, I'll pick | |
| Referans | örnek resim | example picture | ref, i2i |
| Yedek | Olmazsa denenecek | Try next | fallback |
| Sağlayıcı | servis | service | provider |
| Ajan | model | model | agent, rol |
| Harcama tavanı | Harcama sınırı | Spending limit | budget cap |
| Hareket seçimi | Hareketli çekim: Hepsi, Önemli anlar, Hiçbiri | Moving shots: All, Key moments, None | mixed, animated, still |
| Hareket notu | Nasıl hareket etsin? | How should it move? | motion brief |
| Çekimin hareketi | Hareketli, Sabit | Moving, Still | ai_clip, still_motion |
| Projesiz | Projesiz | No project | inbox |
| Render | videoyu çıkarmak | make the video | render |
| Kare incelemesi | kareleri denetle | check the frames | qa |
| Durumlar | Sürüyor, Onay bekliyor, Durdu, Hata, Bitti | Running, Needs you, Stopped, Failed, Done | stalled, draft |

### 10.3 Gizlenecek iç adlar

`asset-guess`, `asset-gate`, `t2i`, `i2i`, `i2i_multiref`, `i2v`, `tts`, `stt`, `llm`, `workflow`, `keyframes`, `timeline`, `concept`, `slot`, `atlas`, `manifest`, `extrude`, `provider`, `stage`, `gate`, `tier`, `preset`, `vector`, `mixed`, `animated`, `rubric`, `lint`, `fingerprint`, `revision`. Bunlar yalnız teknik logda, "Ayrıntı ve log"da ve Gelişmiş ipuçlarında görünür. F1 bu listeyi `apps/studio/test/server/plain-text.test.ts` içinde sabitler: yeni sözlük dosyalarındaki metinler bu sözleri içeremez; izinli anahtarlar `advanced.` ve `log.` ile başlar.

### 10.4 Hata cümleleri

| Durum | Cümle (TR) | EN | Düğme |
| --- | --- | --- | --- |
| Bağlantı yok (`ECONNREFUSED`, `ENOTFOUND`) | {servis} servisine bağlanılamadı | Could not reach {service} | Tekrar dene; ikinci kez olduysa Bağlantılarda düzelt |
| Zaman aşımı | {servis} zamanında cevap vermedi | {service} took too long | Tekrar dene |
| 401, 403 | {servis} anahtarı kabul etmedi | {service} rejected the key | Bağlantılarda düzelt |
| 404 (model) | {servis} bu modeli tanımıyor | {service} does not know this model | Başka modelle dene |
| 413, referans sınırı | {servis} bu kadar örnek resmi kabul etmiyor | {service} takes fewer example pictures | Sınırı düzelt |
| 429, kota | {servis} kotası doldu, {saat} açılır | {service} is out of quota until {time} | Başka modelle dene |
| 5xx | {servis} şu an çalışmıyor | {service} is down right now | Tekrar dene |
| İçerik reddi | {servis} bu tarifi çizmek istemedi | {service} declined this description | Tarifi değiştir |
| Boş ya da bozuk cevap | {servis} eksik cevap verdi | {service} sent an incomplete answer | Tekrar dene |
| Denetim geçmedi | Sonuç yeterince iyi çıkmadı: {neden} | The result was not good enough: {reason} | Yeniden çiz |
| Harcama sınırı | Bu adım sınırını aşıyor: {tutar} | This step goes over your limit: {amount} | Sınırı değiştir |
| Sıradaki servisler bağlı değil | Seçtiğin servislerin hiçbiri bağlı değil | None of the services you picked is connected | Bağlantılarda düzelt |
| Sıra bitti | Sıradaki servislerin hiçbiri yapamadı: {neden} | None of your services could do it: {reason} | Görev modellerini aç |
| Ücretli yedek kapalı | Ücretsiz seçenekler bitti. Ücretli yedek kapalı | Free options ran out. Paid backup is off | Görev modellerini aç |
| Disk ya da ffmpeg | Bu bilgisayarda {araç} çalışmadı | {tool} failed on this computer | Nedenini gör |
| Bilinmeyen | {adım} yarıda kaldı | {step} stopped halfway | Tekrar dene |

### 10.5 Denetim bulguları

`packages/agents/src/review.ts:39` listesindeki 14 madde ve hareket denetiminin türleri (`packages/video/src/lint.ts`) için F19 birer cümle yazar. Örnek:

| Kimlik | Türkçe | İngilizce |
| --- | --- | --- |
| `character_cut_off` | Karakterin başı kadraj dışında | The character's head is out of frame |
| `wrong_scale` | {nesne} ekranda çok küçük | {object} is too small on screen |
| `text_overlap` | Yazı bir yüzün üstünde | Text covers a face |
| `off_story` | Görüntü anlatılanla uyuşmuyor | The picture does not match the story |
| `character_floating` | Karakter havada duruyor | The character is floating |
| `empty` | Sahne boş kalmış | The scene looks empty |
| `wrong_character` | Karakter kendine benzemiyor | The character does not look like themselves |

### 10.6 Fiyat dili

- Bilinen tutar: "yaklaşık $0,40". Tavan: "en çok $1,34".
- Abonelik: "aboneliğinden gider". Yerel: "bu bilgisayarda, ücretsiz".
- Bilinmeyen: "OmniRoute fiyat bildirmiyor". "$0", "ücretsiz" ve "en çok" yazılmaz: fiyat yoksa tavan da yoktur (§7.10).
- Kota: "kotandan yaklaşık 900 karakter".

## 11. Fazlar

### 11.1 Çalışma düzeni

**Dal.** Bütün fazlar `feat/yeni-arayuz` dalında toplanır. Faz kendi dalında yapılır (`feat/yeni-arayuz-f<no>`, `origin/feat/yeni-arayuz`'den açılır). Bitince `caglar09/AI-Video-Factory` içinde `feat/yeni-arayuz` hedefli PR açılır (`gh pr create -R caglar09/AI-Video-Factory --base feat/yeni-arayuz`). Ayrı bir ajan PR'ı inceler, bulgular düzeltilir, sonra koordinatör birleştirir; fazı yapan ajan kendi PR'ını birleştirmez. `main`'e hepsi bitince ve kullanıcı onaylayınca girer. `main`'de olan değişiklikler her dalga başında bu dala alınır.

**Her fazın sırası**

1. Bu planın §2, §8, §10 bölümlerini, kendi fazını ve fazın andığı bölümleri oku. Bağlı olduğun fazların devir notlarını oku.
2. Ekran fazıysa önce PNG'yi aç, sonra aynı adlı HTML'i oku, sonra kodla.
3. Önce testi, sonra kodu yaz. Küçük commit'ler at.
4. `pnpm typecheck && pnpm test`, sonra `pnpm test:coverage` (%100).
5. Ekran fazıysa: `pnpm studio:build && YS_ROOT=<örnek veri kökü> pnpm studio:start`, ardından `node scripts/ui-compare.mjs <ekran>`. Fark varsa düzelt; beklenen farkı devir notuna yaz.
6. Kabul ölçütlerini tek tek işaretle; işaretleyemediğini açıkça yaz.
7. Tarayıcıda dene, kanıtları topla.
8. Devir notunu yaz, commit et, push et ve `feat/yeni-arayuz` hedefli PR aç.

**Değişmez kurallar**

- Node 24 kullanılır (`engines`). Sürümler tam yazılır, yeni bağımlılık ancak plan söylüyorsa eklenir; plan hiçbir yerde istemiyor.
- Resim, ses, video, müzik ve konuşmayı yazıya çevirme servislerine canlı çağrı yok; ücretsiz ya da abonelikli olsa da yok (Codex ile resim, OmniRoute, ElevenLabs, fal dâhil). Otomatik testler sahte ağ geçidi, sahte ajan ve üretilmiş PNG kullanır.
- Yalnız elle denemede, fazın gerektirdiği kadar, **yazı üretimi** CLI üzerinden canlı denenebilir (abonelikli Claude ya da ACP; ücretli API anahtarıyla değil). Deneme örnek veri kökünde yapılır, köke `.env` ve `secrets.json` konmaz ve komut senaryoda durdurulur; ses, kadro ve sonrası çalıştırılmaz. Kullanılan komut kanıt klasörüne yazılır.
- Gerçek `.data`, `secrets.json` ve `.env` açılmaz.
- Metin TR ve EN olarak sözlükte; bileşende gömülü metin yok. Kod açıklamaları Türkçe.
- **MCP, CLI ve skill uyumu (kullanıcı isteği).** Her faz kendi değişikliğinin bunlara etkisini arar ve düzeltmeyi aynı PR'a koyar; F28'e bırakmaz. Etki sayılanlar: form alanı, durak ya da onay kapısı, eylem, durum adı, API ucu, adres, komut, araç, kaynak, şema, varsayılan değer. MCP aracı ya da şeması değişince `apps/mcp` testleri, komut değişince CLI testleri, davranış değişince ilgili `skills/*/SKILL.md` güncellenir ve `pnpm skills:build` çalışır. Var olan araç ve komutlar eski girdilerle çalışmaya devam eder; bozulacaksa durup sorulur. Devir notuna "MCP/CLI/skill etkisi" satırı yazılır, etki yoksa "yok" ve nedeni. PR incelemesi bu satırı koddan doğrular. Yalnız ekran anlatımı (`avf-browser-operator`) F28'de toplu yenilenir.
- README değişirse iki dil birden.
- Başka fazın alanına taşan sorun düzeltilmez, devir notuna yazılır. Kendi fazını engelliyorsa en küçük düzeltme yapılır ve not edilir.
- Boş düğme bırakılmaz. Hedefi henüz hazır değilse bugünkü ekrana bağlanır ve devir notuna yazılır.

**Tarayıcıda deneme.** Ekrana dokunan her faz, uygulamayı örnek veri kökünde ayağa kaldırıp gerçek tarayıcıda dener: ana akış, boş, hata ve yükleniyor hâlleri, klavye, TR ve EN, 1440 px ve dar ekran, konsol hataları. T3 önizleme araçları (`preview_*`) varsa onlar, yoksa kurulu Chrome kullanılır; yeni bağımlılık eklenmez. Paralel fazlar çakışmasın diye kapı 3200 + faz numarasıdır (F7 için 3207), adres yalnız `127.0.0.1`. İş bitince açılan sunucu ve sekme kapatılır. Üretim düğmesi canlı medya servisine gidiyorsa basılmaz; sahte servisle denenir.

**Kanıtlar.** `/Users/caglar/Desktop/Frontend/AI-Video-Factory/.temp_files/yeni-arayuz-kanit/F<iki haneli no>/` altında toplanır; bu klasör git'e girmez. İçinde: `OZET.md` (ne denendi, sonuç, denenemeyen; her kabul ölçütü için kanıt dosyası), ekran görüntüleri ve tasarımla yan yana karşılaştırmalar, test ve kapsam çıktısının son bölümü. İnceleme sonucu aynı klasöre `INCELEME.md` olarak yazılır. Anahtar ve kişisel bilgi konmaz.

**Devir notu biçimi** (`docs/yeni-arayuz/devir/F<no>.md`, en çok bir sayfa)

```
# F<no> devir notu
Bitti: …            (commit aralığı, tarih)
Sonraki faza verilenler: … (ad, dosya, biçim)
Kabul ölçütleri: 5/6; eksik: …
Beklenen görsel farklar: …
Geçici bağlantılar: … → hangi faz değiştirecek
Plandan sapmalar ve nedeni: …
Bilinen sorunlar: …
MCP/CLI/skill etkisi: … (yoksa "yok" ve nedeni)
```

**Büyüklük ölçüsü.** Küçük: birkaç dosya. Orta: tek ekran ya da tek veri konusu. Büyük: bir oturumu doldurur. Çok büyük: bölme noktasından ikiye ayrılması beklenir. Zorluk, yanlış yapılırsa veri ya da var olan davranış bozulur mu sorusuna göredir.

### 11.2 Sıra ve paralellik

| Dalga | Fazlar | Neden birlikte yürür |
| --- | --- | --- |
| 0 | F1 | Herkes bunu kullanır |
| 1 | F2, F4, F5 | Proje, fiyat ve kart ayrı dosyalarda. `service.ts`, `service-studio.ts` ve `photo.ts`'e üçü de dokunur: birleşme sırası F2, F4, F5 |
| 2 | F3, F6, F7, F8 | F3 günlük, F6 karakter, F7 stil ve görünüm, F8 kabuk. F3 ve F6 `works.ts`'te kesişebilir: önce F3 |
| 3 | F9 | Panellerin temeli |
| 4 | F10 | Stüdyo ve ilk panel |
| 5 | F11, F12, F13, F14, F16, F22, F24, F25, F26 | Ayrı ekranlar. F11 ile F12 "Videoda kullan"da buluşur: F11 önce |
| 6 | F15, F17, F18, F19, F23, F26M, F27 | Ekranların devamı |
| 7 | F20, sonra F21 | F19'dan sonra |
| 8 | F28 | Kapanış |

Tek ajan yürütürse numara sırası izlenir; bu, veri işlerinden sonra yönergedeki ekran sırasıdır (01'den 18'e). Paralel yürütülürse yönergenin "bir ekranı bitirmeden ötekine geçme" kuralı her ajan için ayrı geçerlidir. Aynı anda en çok dört faz önerilir; hepsi `i18n` birleştirme satırına ve `next.config.ts`'e dokunduğu için birleştirme sırayla yapılır.

Aşağıdaki çizim ana bağları gösterir. Bağlayıcı olan, her fazın "Bağımlılık" satırıdır.

```mermaid
flowchart LR
  F1 --> F2 & F4 & F5 & F8
  F2 --> F3 & F6 & F7
  F4 --> F7
  F5 --> F6
  F7 --> F9
  F8 --> F9 --> F10
  F3 --> F10
  F4 --> F10
  F10 --> F11 & F12 & F13 & F24
  F8 --> F14 & F16 & F22 & F25 & F26
  F6 --> F13 --> F15
  F14 --> F15
  F3 --> F16 --> F17 & F18 & F19
  F12 --> F19 --> F20 --> F21
  F3 --> F22 --> F23
  F3 --> F25
  F4 --> F26 --> F27
  F3 --> F26M
  F26 --> F26M
```

### 11.3 Faz ayrıntıları

### F1. Görünüm zemini, ortak bileşenler ve karşılaştırma aracı

**Amaç.** Bütün ekranların kullanacağı renkleri, bileşenleri, metin düzenini ve 1440 px karşılaştırma aracını bir kez kurmak. Kullanıcının gördüğü ekranlar değişmez.

**Bağımlılık:** Yok. **Zorluk:** Orta. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/globals.css`
- `apps/studio/src/lib/i18n.ts` (yalnız ekran sözlüklerini birleştirme)
- yeni: `apps/studio/src/ui/kit/` (§8.2'de yazan fazı F1 olan bileşenler)
- yeni: `apps/studio/src/lib/i18n/common.ts`
- yeni: `scripts/ui-compare.mjs`, `scripts/ui-fixture.ts`

**Adımlar**

1. §8.1 belirteçlerini `globals.css`'e ekle. Var olan `card`, `btn`, `field` sınıflarına dokunma; yeni bileşenler yeni belirteçleri kullansın.
2. Bileşenleri HTML ölçüleriyle yaz: seçenek grubu, anahtar, menü, pencere, bildirim, kart çatısı, durak çizgisi, not alanı, yerinde metin, boş durum, model seçici, karakter kutuları, proje seçici.
3. Ekran sözlüğü düzenini kur: `lib/i18n/<ekran>.ts` dosyaları tek sözlükte birleşir; iki dilde aynı anahtarlar yoksa tip hatası.
4. Yasak sözcük testini yaz (§10.3).
5. `ui-fixture.ts`: verilen kök klasöre örnek proje, iş, karakter, video ve galeri kaydı yazar; resimler `docs/yeni-arayuz/html/resimler`den gelir. Gerçek `.data` verilirse durur.
6. Örnek kökte iş başlatma: Stüdyo CLI'yi `YS_ROOT` altında arıyor (`packages/pipeline/src/cli-jobs.ts:86`), bu yüzden örnek kökte üretim düğmesi hata verir. Betik kökte `apps`, `packages` ve `node_modules` için bağ (symlink) kurar; `.env` ve `secrets.json` bağlanmaz, böylece anahtar da olmaz.
7. `ui-compare.mjs <ekran>`: kurulu Chrome'u ekransız açar, tasarım HTML'ini ve uygulama adresini 1440 px'te çeker, ikisini yan yana tek PNG yapar ve `data-part` işaretli parçaların yerini, ölçüsünü karşılaştırır. Yeni bağımlılık ekleme; Node'un kendi WebSocket'i yeter.
8. Her ekranın parça listesini yeni `docs/yeni-arayuz/parcalar.json`'a yaz: ekran, parça adı, HTML seçicisi.

**Testler**

- yeni `apps/studio/test/client/kit.test.tsx`: her bileşenin klavye, ekran okuyucu adı ve durumları
- yeni `apps/studio/test/server/plain-text.test.ts`: yasak sözcükler, iki dil eşitliği, karşıtlık oranları
- yeni `scripts/ui-compare.test.ts`: ölçü karşılaştırma işlevi (Chrome açılmadan)

**Kabul ölçütleri**

- [ ] Var olan ekranların görüntüsü değişmedi: `/`, `/projects`, `/jobs` öncesi ve sonrası karşılaştırıldı
- [ ] `node scripts/ui-compare.mjs 01` tasarım ve uygulamayı yan yana PNG olarak üretir, çıkış kodu farkta 1
- [ ] Her bileşen sözlük dışı metin içermiyor
- [ ] Pencere kapanınca odak açan düğmeye dönüyor

**1440 px karşılaştırması.** Bu fazda ekran yok. Araç, tasarımın kendisiyle kendisini karşılaştırınca 0 fark vermeli.

**Riskler**

- Bileşenler ekranlar görülmeden yanlış genelleşebilir. Önlem: yalnız §8.2'deki props; ek özellik ilk kullanan fazda
- Chrome farklı makinede yok. Önlem: açık hata cümlesi ve `YS_CHROME` yolu

**Görev metni**

> `docs/YENI_ARAYUZ_PLANI.md` §2, §8, §10 ve §11 F1'i oku. `docs/yeni-arayuz/html` altındaki 18 HTML'den ölçüleri al. Ortak bileşenleri `apps/studio/src/ui/kit/` altında, ekran sözlüğü düzenini ve `scripts/ui-compare.mjs` aracını yaz. Var olan ekranların görünümünü değiştirme. Yeni bağımlılık ekleme. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F01.md`. Ortak başlıklara ek olarak: Bileşen listesi ve props'ları, karşılaştırma aracının çalıştırma satırı, örnek verinin kimlikleri, sözlük dosyası ekleme adımı.

### F2. Proje bağları ve projesiz üretim

**Amaç.** Her iş projesiz başlayabilsin; bir çıktı birden çok projede görünsün; projeden çıkarmak dosyayı silmesin; proje silinirken üretimlere ne olacağı her seferinde açıkça seçilsin.

**Bağımlılık:** F1 (yalnız sözlük düzeni). **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `packages/pipeline/src/works.ts`
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/service-studio.ts`
- `apps/studio/src/app/api/projects/route.ts`
- `apps/studio/src/app/api/projects/[id]/route.ts`
- `apps/studio/src/app/api/gallery/route.ts`
- `apps/studio/src/lib/projects.ts`
- `apps/studio/src/app/projects/project-actions.tsx`
- `apps/mcp/src/tools-phase3.ts`
- `apps/mcp/src/tools-phase4.ts`
- `apps/cli/src/index.ts`
- yeni: `packages/pipeline/src/members.ts`, `packages/pipeline/src/backup.ts`, `apps/studio/src/app/api/links/route.ts`

**Adımlar**

1. §7.1: `getInboxProject` ekle; `getOrCreateGeneralProject` ve gizli otomatik proje açan çağrıları ona çevir. Eski işlevi yalnız taşıma aracının eski kayıtları için bırak.
2. §7.2: `members.ts`; üyelik kuralını saf işlev olarak yaz, CAS ile sakla.
3. §7.3: galeri indeksini 2. sürüme çıkar, `workId`, `media`, `name` ekle; yeni süzgeçler.
4. `POST /api/links`; projeler listesinde `inbox` ve otomatik projelerin ayrılması.
5. Silme (§7.2, K2): `mode` zorunlu, `keep` ya da `with-works`; yoksa 400 ve hiçbir şey silinmez. `deleteProject` üçüncü değeri zorunlu ister, iki iç çağrı açıkça yazar. Etki özeti taşınan, silinecek ve başka projede olduğu için kalacak sayıyı versin.
6. Bugünkü silme penceresine (`project-actions.tsx`) iki seçeneği en sade hâliyle koy; F22 yeni görünümünü yazana kadar eski pencere yeni uçla çalışsın.
7. `migrateEpisodes` hedefini projesiz eve çevir (§6.19); geri alma aynen çalışsın.
8. `ys backup`, `ys project link|unlink`, `ys project delete --mode`; MCP `links_set`, `project_delete`, `gallery_list` için `project: none`.
9. Bugünkü formlarda proje zorunluluğunu kaldır (`projects.required` hatası); böylece yeni ekranlar gelmeden de projesiz çalışır.
10. `skills/avf-media-studio-tools` ve `skills/avf-cli-and-mcp`'yi güncelle, paketi yeniden kur.

**Testler**

- yeni `packages/pipeline/test/members.test.ts`: üyelik kuralının bütün dalları, eşzamanlı iki yazma
- `packages/pipeline/test/works.test.ts`: projesiz ev, eski otomatik proje, silmenin iki kipi, kipsiz çağrının reddi, başka projeye bağlı üretimin iki kipte de kalması
- yeni `packages/pipeline/test/compat.test.ts`: §7.12 eski kayıt örnekleri
- `apps/studio/test/server/projects.test.ts`, `apps/mcp/test/phase3-4.test.ts`, `apps/cli/test/index.test.ts`

**Kabul ölçütleri**

- [ ] Proje vermeden foto, karakter, oyun varlığı, 3D ve video işi açılıyor (sahte sağlayıcıyla)
- [ ] Aynı çıktı iki projede görünüyor; birinden çıkarınca dosya ve öbür bağ duruyor
- [ ] Çalışan işe bağ ekleyip iş bitince bağ hâlâ var
- [ ] Eski biçimli örneklerin hepsi okunuyor, hiçbir eski dosyanın baytı değişmiyor
- [ ] `ys backup` arşivinde `secrets.json` yok
- [ ] `mode` verilmeyen silme API'de, CLI'de ve MCP'de reddediliyor; proje ve dosyalar aynen duruyor
- [ ] `with-works` sonrası başka projeye bağlı çıktı açılıyor

**1440 px karşılaştırması.** Ekran yok.

**Riskler**

- Galeri indeksinin yeniden kurulması büyük arşivde ilk açılışı yavaşlatır. Önlem: süreyi 5.000 sahte kayıtla ölç, 3 saniyeyi aşarsa parça parça kur
- CLI komutları proje kimliği bekliyor. Önlem: sistem projesi gerçek kimlik taşır, komut biçimi değişmez

**Görev metni**

> Plan §7.1, §7.2, §7.3, §7.12, §7.17 ve F2'yi uygula. Üyelikler proje başına `members.json`'da; iş ve galeri kayıtlarına alan ekleme. Projesiz işler `projesiz` kimlikli sistem projesinde durur. Proje silmede varsayılan kip yok: `mode` verilmezse reddet. Eski dosyaları değiştirme, gerçek `.data`'ya dokunma, testlerde geçici kök kullan. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F02.md`. Ortak başlıklara ek olarak: Üyelik işlevlerinin adları, `inbox` cevabının biçimi, indeks alanları, silme kipleri, eski otomatik projelerin nasıl göründüğü.

### F3. Deneme kayıtları, kart durumu ve hata cümleleri

**Amaç.** Her deneme adımı, modeli, servisi, HTTP kodu, ham metni ve süresiyle kaydolsun; her iş beş durumdan birinde olsun; her hata tek cümle ve tek düğme versin.

**Bağımlılık:** F2. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `packages/media-gateway/src/gateway.ts`
- `packages/media-gateway/src/http.ts`
- `packages/agents/src/runner.ts`
- `packages/agents/src/openai.ts`
- `packages/agents/src/acp.ts`
- `packages/pipeline/src/work-activity.ts`
- `packages/pipeline/src/works.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/pipeline/src/cli-jobs.ts`
- `packages/core/src/redact.ts`
- `packages/core/src/messages/gateway.ts`
- `apps/studio/src/lib/work-failure.ts`
- `apps/studio/src/lib/jobs-hub.ts`
- `apps/studio/src/lib/jobs-hub-types.ts`
- yeni: `packages/pipeline/src/attempts.ts`, `apps/studio/src/app/api/jobs/logs/route.ts`, `apps/studio/src/lib/card-state.ts`, `apps/studio/src/ui/kit/attempts.tsx`

**Adımlar**

1. §7.9'daki `AttemptRecord` ve dosya düzenini yaz; 500 kayıt sınırı, 2 saniyelik toplu yazma.
2. `GatewayEvent.failure`'a `httpStatus`, `code`, `raw` ekle; ajan olaylarına aynısını.
3. `gw.noDetails` kullanan her yeri bul; metin yoksa durum kodu ya da bağlantı kodu yaz.
4. Ham metni redakte et, istem yankısını ve HTML gövdeyi kısalt.
5. `stoppedAt`: Stüdyo iptali ve CLI Ctrl+C ikisi de yazsın.
6. `cardState` ve §10.4 cümleleri; `explainWorkFailure` tek cümle ve tek eylem dönsün.
7. `GET /api/jobs/logs` ve indirme; merkeze `cardState`, proje süzgeci, onay sayısı.
8. `attempts.tsx`: deneme tablosu ve teknik log bileşeni. F16 ve F25 bunu kullanır; bu fazda hiçbir sayfaya konmaz.
9. MCP `work_logs`, CLI `ys log`; `skills/avf-troubleshooting`.

**Testler**

- yeni `packages/pipeline/test/attempts.test.ts`: sınır, sıra, yarıda kalan yazma, eski iş
- `packages/media-gateway/test/gateway-extra.test.ts`: 401, 429, 502, bağlantı reddi, boş gövde, HTML gövde
- `packages/core/test/redact.test.ts`: anahtar, taşıyıcı belirteç, adres içindeki anahtar, istem yankısı
- yeni `apps/studio/test/server/card-state.test.ts`: durum tablosunun her satırı
- `apps/studio/test/server/jobs-hub.test.ts`, `jobs-routes.test.ts`

**Kabul ölçütleri**

- [ ] Sözlüklerde ve üretilen kayıtlarda "ayrıntı yok" geçmiyor
- [ ] Yedeğe geçilen işte iki deneme satırı var, birincisi `fallbackTo` taşıyor
- [ ] Durdurulan iş, Stüdyo yeniden açılınca "Durdu"
- [ ] Sahte anahtar içeren hata metni logda, indirmede ve API cevabında maskeli
- [ ] §10.4'teki her satır için bir test

**1440 px karşılaştırması.** Ekran yok.

**Riskler**

- Çok yazma. Önlem: toplu yazma ve sınır; 200 denemelik sahte işte yazma sayısını ölç
- Gizli bilgi sızması. Önlem: ham metin yalnız redaksiyondan sonra nesneye girer; test bunu kaynakta denetler

**Görev metni**

> Plan §7.9, §10.4 ve F3'ü uygula. Deneme kayıtlarını ayrı dosyada tut, etkinlik günlüğünü değiştirme. HTTP kodu ve ham metni ağ geçidinden taşı, redakte et. Beş kart durumunu tek işlevde topla. "Ayrıntı yok" sözünü üretimden kaldır. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F03.md`. Ortak başlıklara ek olarak: `AttemptRecord` son hâli, log ucunun sorguları, `cardState` ve hata nesnesinin biçimi, kapsanamayan sağlayıcılar.

### F4. Fiyat bilgisi, harcama onayı ve yedek sırası

**Amaç.** Bilinmeyen fiyat için sayı gösterilmesin; harcama sınırı isteğe bağlı olsun; bilinen ücretli tutar bir kez sorulsun; kullanıcının yazdığı yedek sırası belirleyici olsun.

**Bağımlılık:** F1. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Fiyat ve onay bitince durulabilir; yedek sırası ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `packages/media-gateway/src/types.ts`
- `packages/media-gateway/src/pricing.ts`
- `packages/media-gateway/src/router.ts`
- `packages/media-gateway/src/gateway.ts`
- `packages/media-gateway/src/providers/omniroute.ts`
- `packages/media-gateway/src/providers/openai-compat.ts`
- `packages/core/src/openai-providers.ts`
- `packages/core/src/model-tasks.ts`
- `packages/pipeline/src/settings.ts`
- `packages/core/src/photo.ts`
- `packages/core/src/characters.ts`
- `packages/core/src/work-kinds.ts`
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/estimate.ts`
- `apps/studio/src/app/api/estimate/route.ts`
- `apps/studio/src/app/settings/pricing/page.tsx`
- yeni: `packages/pipeline/src/cost-approval.ts`

**Adımlar**

1. `unknown` fiyat birimi; OmniRoute ve "bildirmiyor" seçilen OpenAI uyumlu servisler.
2. `describePrice`, tahmin ve fiyatlar sayfası bilinmeyeni yazsın; defterde tutar 0 kalır ama `priceKnown: false` işareti taşır.
3. Dört iş türünde ve videoda sınırı isteğe bağlı yap; eski kayıtlar aynen.
4. `costApproval` ve `waitingFor: "cost"`; `approve-cost` eylemi hem işte hem videoda.
5. Ücretli sağlayıcı, sınır ya da onay yoksa çağrılmasın: denetim ağ geçidinin içinde.
6. Tavan (K13): onaylanan tahminin 1,25 katı, yukarı yuvarlanır; aşacak çağrıdan önce yeniden sor. Fiyatı bilinmeyen servis tavana girmez; cevapta `unknownProviders` ile söylenir (§7.10 "Tavanın sınırı").
7. Yedek sırası (K1), §7.10 tablosundaki F4 satırları: `Billing`'e `unknown`; OmniRoute sırada ücretli sayılmasın; sıra ayarlıyken aday kalmazsa ya da ayar okunamazsa otomatik seçime düşme, açık hata ver; otomatik seçimde ilk servisten sonraki ücretli yedekleri `autoPaidFallback` kapalıyken ele; ayrı model seçilen alt işe de görevin yedeklerini uygula.
8. Tahmin, ağ geçidiyle aynı sıra işlevini kullansın; aday yoksa sayı değil neden dönsün.
9. Tahmin ucu bütün türler için; `fallbackProviderIds` girdisi ve sıraya yazılması.
10. MCP'de sınır zorunlu kalsın; `settings_providers_get`'e `priceKnown`.
11. `skills/avf-settings-and-models`.

**Testler**

- `packages/media-gateway/test/omniroute.test.ts`, `routing.test.ts`: bilinmeyen fiyat; §7.10 yedek sırası tablosunun her satırı (sırada OmniRoute, boş kalan sıra, okunamayan ayar, otomatikte ücretli yedek)
- `packages/core/test/model-tasks.test.ts`: `unknown` süzülmüyor, alt iş seçimi yedekleri düşürmüyor, eski kayıt okunuyor
- yeni `packages/pipeline/test/cost-approval.test.ts`: onaysız ücretli çağrı yok, tavan aşımı yeniden sorar, eski sınır geçerli
- `packages/pipeline/test/estimate.test.ts`, `apps/studio/test/server/routing-route.test.ts`

**Kabul ölçütleri**

- [ ] Yalnız OmniRoute bağlıyken hiçbir cevapta `$0` ya da `usd: 0` gösterim metni yok
- [ ] Sınırsız ve onaysız işte ücretli sahte sağlayıcı 0 kez çağrılıyor
- [ ] Onaydan sonra bir kez çağrılıyor, ikinci kez sormuyor
- [ ] Ücretsiz işte onay hiç çıkmıyor
- [ ] Sıra "codex, OmniRoute" ve ücretli yedek kapalıyken codex düşünce OmniRoute sorulmadan deneniyor
- [ ] Elle ayarlı sırada listede olmayan sahte servis hiçbir durumda çağrılmıyor
- [ ] Tavanı aşacak çağrı yapılmadan iş duruyor; fiyatı bilinmeyen serviste durmuyor ve cevap bunu söylüyor

**1440 px karşılaştırması.** Ekran yok. Fiyatlar sayfası bugünkü düzeninde "fiyat bildirmiyor" yazar.

**Riskler**

- Bilinmeyen fiyatlı servis aslında ücretli olabilir. Önlem: kullanıcı servis ayarında fiyat yazabilir; ekran tavanın o servise uygulanmadığını söyler (§7.10)
- Bugün sessizce otomatik seçime düşen kurulum artık hata verir. Önlem: cümle nedeni ve "Bağlantılarda düzelt"i gösterir; `ys doctor` aynı durumu yazar
- `waitingFor` yeni değeri eski ekranları şaşırtabilir. Önlem: eski iş sayfasında "Harcama onayı" metni ve düğmesi

**Görev metni**

> Plan §7.10, §10.6 ve F4'ü uygula. `unknown` fiyat birimini ekle, sınırı isteğe bağlı yap, bilinen ücretli tutarı bir kez soran `costApproval` akışını ağ geçidinin önüne koy. Yedek sırasını §7.10'daki tabloya göre düzelt: elle ayarlı sırada listede olmayan servis denenmez, sıradaki OmniRoute sorulmadan denenir. Otomatik seçimin puanlaması bugünkü gibi kalsın. MCP'de sınır zorunluluğunu kaldırma. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F04.md`. Ortak başlıklara ek olarak: Onay nesnesinin biçimi, tahmin cevabı, sınır verilmeyen işlerin davranışı, fiyatı bilinmeyen sağlayıcıların listesi, sıra ile otomatik seçimin nasıl ayrıldığı, yeni hata anahtarları.

### F5. Karakter kartı v2: 12 görünüm ve eksik kart kullanımı

**Amaç.** Sağ ve sol ayrı, özel görünümlü, kusurlarını taşıyan kart; eski 11 resimli kart geçerli; yalnız önden görünümle kullanım ve onay.

**Bağımlılık:** F1. **Zorluk:** Yüksek. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `packages/core/src/characters.ts`
- `packages/pipeline/src/characters.ts`
- `packages/pipeline/src/card-refs.ts`
- `packages/pipeline/src/photo.ts`
- `packages/pipeline/src/game-asset-work.ts`
- `packages/pipeline/src/character-work.ts`
- `apps/studio/src/app/api/characters/studio/[id]/identity-card/route.ts`
- `apps/studio/src/app/api/characters/studio/[id]/vector/route.ts`
- `apps/studio/src/app/api/characters/studio/route.ts`
- yeni: `packages/core/src/character-card.ts`

**Adımlar**

1. §7.4 `slots[]` ve `approvedAt`; şema eski kartları olduğu gibi kabul etsin.
2. `character-card.ts` okuyucuları; `views.side` geçen her yeri bunlara çevir (`grep -rn "views.side\|views\["`).
3. Yazıcı: yeni kartı yazarken eski alanları da doldur.
4. `rankCardImages`: sağ ve sol ayrı aday; tarifte "soldan" ya da "left" geçiyorsa o yön; özel görünüm etiketi ve tarifiyle eşleşme; kusurlu ve kabul edilmemiş görünüm atlanır.
5. `ready` şartlarını `isCardUsable` yap: foto, oyun varlığı, 3D renk örneği, video.
6. Onay ucu eksik setle onaylasın; cevapta eksik listesi dönsün.
7. MCP ve `skills/avf-media-studio-tools` metinleri.

**Testler**

- yeni `packages/core/test/character-card.test.ts`: eski 11'li, eski taslak, yeni 12'li, yalnız önden, özel görünümlü
- `packages/pipeline/test/card-refs.test.ts`: yön seçimi, kusurlu görünümün atlanması, referans sınırı 1, 3 ve 4
- `packages/pipeline/test/characters.test.ts`, `game-asset-work.test.ts`, `photo.test.ts`
- `packages/pipeline/test/compat.test.ts`: yeni kartı eski şema da okuyor (eski şema test içinde sabit kopya)

**Kabul ölçütleri**

- [ ] Eski 11'li onaylı kart `isCardApproved` ve videoda aynı referansları seçiyor (önceki sonuçla bayt eşit)
- [ ] Yalnız önden görünümlü kartla foto ve oyun varlığı işi başlıyor
- [ ] Yeni kart eski şemadan geçiyor
- [ ] Kusurlu görünüm hiçbir istekte referans değil

**1440 px karşılaştırması.** Ekran yok.

**Riskler**

- Referans sırası değişirse var olan videoların görünümü kayar. Önlem: eski kartlarda sıra bayt bayt aynı, test sabitler

**Görev metni**

> Plan §7.4 (kart kısmı), §7.8 son paragraf ve F5'i uygula. Aynı dosyaya `slots[]` ve `approvedAt` ekle, eski alanları yazmayı sürdür, bütün okuyucuları `character-card.ts`'e çevir. Eski kartların referans sırası değişmemeli. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F05.md`. Ortak başlıklara ek olarak: Okuyucu işlevlerin adları, kusur kodları, eski kartın 12 kutuya nasıl yerleştiği.

### F6. Karakter iş akışı

**Amaç.** Aday seçme, seçmeli görünüm, tek görünümü yeniden çizme, özel görünüm ve fotoğraftan karakter arka tarafta çalışsın.

**Bağımlılık:** F2, F5. F4 varsa sınırsız çalışır. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `packages/pipeline/src/character-work.ts`
- `packages/core/src/characters.ts`
- `packages/core/src/work-kinds.ts`
- `packages/pipeline/src/service-studio.ts`
- `packages/agents/src/likeness.ts`
- `apps/studio/src/app/api/characters/studio/route.ts`
- `apps/studio/src/app/api/projects/[id]/works/[workId]/route.ts`
- `apps/cli/src/index.ts`
- `apps/mcp/src/tools-phase3.ts`

**Adımlar**

1. Kapılar: `main`, `views`, `review`. `slots` verilmeden açılan iş (eski CLI, MCP, eski iş) bugünkü gibi durmadan tam set çizer.
2. §7.4 eylem tablosu; her eylem iş kilidi altında.
3. Kusurlu görünüm işi durdurmasın; `issues` ve en iyi deneme karta yazılsın.
4. Denetim cevabından kusur kodu: yüz görünmüyor, başka kişi, kesik, yanlış yön.
5. Sağ ve sol için istem: "karakterin kendi sağı" yerine "yüzü sağa bakıyor" gibi kareye göre açık yön.
6. §7.15 fotoğraftan görünüş yazma; reddedilen fotoğraf düz hata.
7. CLI `ys character redraw|add-view|approve`; MCP `work_approve` eylemleri; skill metinleri.

**Testler**

- `packages/pipeline/test/character-work.test.ts`: her kapı ve eylem, iki eşzamanlı istek, hak dolması, iptal, kaldığı yerden devam
- `packages/agents/test/likeness.test.ts`: ret, birden çok kişi
- `packages/pipeline/test/service-studio.test.ts`, `apps/cli/test/character-agent.test.ts`, `apps/mcp/test/phase3-4.test.ts`

**Kabul ölçütleri**

- [ ] Dört kutu seçilince tam dört çizim isteği gidiyor
- [ ] Tek görünüm yeniden çizilince yalnız bir istek; öbürleri ve eski resim duruyor
- [ ] Bir kusurlu poz kalan pozların çizilmesini engellemiyor
- [ ] Kapısız eski iş akışı aynı sayıda istekle bitiyor

**1440 px karşılaştırması.** Ekran yok.

**Riskler**

- Karakter kapıları ile üretim hattının üç onayı karışabilir. Önlem: bunlar yalnız `character` işinin durma yerleridir; video kapıları değişmez
- Yön karışması. Önlem: denetim "yanlış yön" kodu üretir ve bir kez kendiliğinden yeniden çizer

**Görev metni**

> Plan §7.4 (iş akışı), §7.15 ve F6'yı uygula. Karakter işine `main`, `views`, `review` duraklarını ve altı eylemi ekle. Eski girdili işler aynen eskisi gibi çalışmalı. Kusurlu görünüm işi durdurmaz, işaretlenir. Canlı servis çağırma. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F06.md`. Ortak başlıklara ek olarak: Eylem gövdeleri, durma değerleri, kusur kodları, örnek iş durumu (JSON).

### F7. Proje varsayılanları, görünüm, hareket notu ve stil grupları

**Amaç.** Projede dil, ses, biçim ve görünüm saklansın; Animasyon, Çizgi, Gerçekçi tek yerden doğru üretim ayarına çevrilsin; kullanıcının hareket notuna çekim planı uysun; stiller gruplansın.

**Bağımlılık:** F2, F4. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Varsayılanlar, görünüm ve stil grupları bitince durulabilir; hareket notu ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `packages/pipeline/src/works.ts`
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/core/src/styles.ts`
- `packages/core/src/custom-style.ts`
- `apps/studio/src/app/api/projects/[id]/route.ts`
- `packages/pipeline/src/actions.ts`
- `packages/pipeline/src/estimate.ts`
- `packages/pipeline/src/state.ts`
- `packages/agents/src/agents.ts`
- `packages/agents/src/schemas.ts`
- `apps/cli/src/episode.ts`
- `apps/mcp/src/server.ts`
- yeni: `packages/core/src/look.ts`, `packages/pipeline/src/shot-motion.ts`, `apps/studio/src/ui/kit/look-cards.tsx`, `apps/studio/src/ui/kit/motion-choice.tsx`

**Adımlar**

1. §7.14 `defaults` ve doğrulaması.
2. `look.ts`: `lookOf(input)`, `inputForLook(look, …)`; §7.6 tablosunun tek kaynağı. Gerçekçi varsayılanı `animated`, Animasyon varsayılanı `mixed` (K4).
3. `createNormalEpisode` `look` alanını kabul etsin; `motionMode` ayrıca verildiyse o kazansın (MCP ve CLI uyumu).
4. Gerçekçi görünümde kart karakterinin kayıtlı çizim tarzı paketin önekini ezmesin.
5. §7.18 arka tarafı: `motionBrief` girdisi ve doğrulaması, yönetmenin istemi, `motionScope` ile `motionReason`, çelişki tablosu (`shot-motion.ts`), `set-motion`'ın notu alması.
6. §7.18 tahmini: plan yokken not varsa `clipUpperUsd`; plan varken yalnız `ai_clip` çekimler. Not varsa ve klip servisi ücretliyse klipten önce `waitingFor: "cost"` (F4'ün akışı).
7. `StylePack.group` ve `realistic`; dağılım ve sonradan büyüme kuralı §7.7. Yeni paket ekleme (K3).
8. `look-cards.tsx`: üç görünüm kutusu, stil önerisi. `motion-choice.tsx`: seçim ve not. F12, F18 ve F23 kullanır.
9. CLI `--look`, `--motion-brief`; MCP `look`, `motionBrief`; skill metinleri.

**Testler**

- yeni `packages/core/test/look.test.ts`: üç görünüm, eski kayıtlar, Gerçekçi'de `animated` varsayılanı
- yeni `packages/pipeline/test/shot-motion.test.ts`: §7.18 çelişki tablosunun dokuz hücresi, nota uyan çekim yok, eski plan
- `packages/pipeline/test/estimate.test.ts`: notlu üst sınır, plan sonrası gerçek sayı, notsuz "Hepsi" eskisiyle aynı
- `packages/agents/test/agents.test.ts`: not kullanıcı isteminde, sistem metninde değil
- `packages/core/test/styles.test.ts`: her paket tek grupta; `realistic` ile grup aynı; listeye eklenen sahte gerçekçi paket kendiliğinden izinli
- `packages/pipeline/test/pipeline-cards.test.ts`: gerçekçi istemde paketin öneki
- `packages/pipeline/test/service.test.ts`

**Kabul ölçütleri**

- [ ] Aynı ayarlarla `look` verilmeden açılan video, önceki sürümle aynı girdiyi üretiyor
- [ ] Gerçekçi: istem `photoreal-cinematic` öneki ile başlıyor, kare denetimi açık
- [ ] Gerçekçi, hareket seçimi verilmeden: bütün çekimler hareketli. Animasyon: bugünkü gibi `mixed`
- [ ] Sahte yönetmen "yalnız yolculuk sahneleri" notunda iki çekimi seçince yalnız iki klip isteği gidiyor; not yokken hepsi
- [ ] "Hiçbiri" seçiliyken not klip açtıramıyor
- [ ] Notlu ve ücretli klipli işte onaydan önce klip servisi 0 kez çağrılıyor
- [ ] 65 paketin 65'i gruplu, paket sayısı artmadı
- [ ] Proje varsayılanı bozuk değerde açık hata, eski değer duruyor

**1440 px karşılaştırması.** Ekran yok.

**Riskler**

- Önek değişikliği eski bölümlerin yeniden çiziminde görünüm kaydırabilir. Önlem: yalnız `look: "realistic"` yazılı videolarda
- Yönetmen notu olduğundan geniş yorumlar. Önlem: `motionScope` ve `motionReason` not varken istemde açıkça istenir, gelmezse `all` sayılır; ücretli klipten önce liste onayı
- Şema değişikliği eski `shotPlan` kaydını okunmaz yapar. Önlem: iki alan isteğe bağlı

**Görev metni**

> Plan §7.6, §7.7, §7.14, §7.18 ve F7'yi uygula. Gerçekçi'de varsayılan her çekimin hareketli olmasıdır; hareket notu §7.18'deki tabloya göre bu seçimi daraltır. Yeni stil paketi ekleme. Görünüm eşlemesini `packages/core/src/look.ts`'te tek yerde tut. Eski videoların davranışını değiştirme. Stil gruplarını plandaki tabloya göre yaz. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F07.md`. Ortak başlıklara ek olarak: `inputForLook` imzası, proje varsayılanlarının biçimi, grup kimlikleri, `shot-motion.ts` imzası, tahmin cevabındaki yeni alanlar.

### F8. Kabuk, üst menü ve rotalar

**Amaç.** Yeni üst menü ve yeni adresler; hiçbir eski bağlantı kırılmaz.

**Bağımlılık:** F1. Rozetlerin onay sayısı için F3 yoksa bugünkü sayılar kullanılır. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/layout.tsx`
- `apps/studio/src/app/nav-menu.tsx`
- `apps/studio/src/app/jobs-indicator.tsx`
- `apps/studio/next.config.ts`
- `apps/studio/src/app/settings/page.tsx`
- yeni: `apps/studio/src/app/videos/[id]/page.tsx`, `apps/studio/src/app/settings/connections/page.tsx`, `apps/studio/src/app/settings/models/page.tsx`, `apps/studio/src/lib/routes.ts`

**Adımlar**

1. `routes.ts`: bütün iç bağlantıların tek üreticisi; `videoHref`, `toolHref`, `resultHref`, `jobHref`. Kodda elle yazılmış `/episodes/`, `/create/` yolları kalmasın.
2. Üst menü HTML'deki ölçülerle; Stüdyo, Projeler, Karakterler, Kütüphane, İşler, sağda Ayarlar ve TR/EN.
3. Yeni adresler ilk hâlinde eski ekranı gösterir: `/videos/<id>` bugünkü `EpisodeView`, `/settings/connections` bugünkü ayar sayfası.
4. §9.2 yönlendirmeleri; hedefi hazır olmayanlar listede kapalı durur ve hangi fazın açacağı yazılır.
5. `#script` gibi karmaları durağa çeviren küçük istemci parçası.
6. Dar ekranda menü tek satırda kayar, taşmaz.

**Testler**

- yeni `apps/studio/test/server/routes.test.ts`: §9.2'nin her satırı tek adımda yönleniyor, döngü yok
- `apps/studio/test/client/shell.test.tsx`: menü, rozet 0 iken yok, etkin bağlantı
- elle yazılmış eski yol arayan test

**Kabul ölçütleri**

- [ ] Eski adreslerin hepsi en çok bir yönlendirmeyle 200 veriyor
- [ ] Üst menüde Ana sayfa, Videolar, Oluştur yok
- [ ] `/` adresinde `q`, `series`, `queue`, `page` sorguları yalnız eski anlamında

**1440 px karşılaştırması.** Üst menü: 01 ekranının üst 61 px'i.

**Riskler**

- Tarayıcıda önbelleğe alınmış eski 308'ler. Önlem: §9.1'deki yasak sorgu adları
- MCP kaynakları ve `skills` eski adres veriyor. Önlem: yönlendirme kalır, metin F28'de

**Görev metni**

> Plan §9 ve F8'i uygula. Üst menüyü 01 ekranına göre kur, `routes.ts` ile bütün iç bağlantıları tek yerden üret, eski adresleri yönlendir. Ekranları henüz değiştirme; yeni adres eski ekranı göstersin. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F08.md`. Ortak başlıklara ek olarak: Kapalı bekleyen yönlendirmelerin listesi ve açacak fazlar, `routes.ts` işlevleri.

### F9. Araç paneli çatısı, taslak, dönüş, yükleme ve stil penceresi

**Amaç.** Beş panelin ortak gövdesi: taslak hiç kaybolmaz, gidip dönülür, resim yüklenir, stil seçilir.

**Bağımlılık:** F1, F7, F8. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Panel, taslak ve dönüş bitince durulabilir; stil penceresi ve yükleme ikinci oturuma kalabilir.

**Dokunulacak dosyalar**

- `apps/studio/src/proxy.ts`
- `apps/studio/src/lib/style-previews.ts`
- `apps/studio/src/app/api/styles/[pack]/sample/route.ts`
- yeni: `apps/studio/src/ui/kit/tool-panel.tsx`, `style-picker.tsx`, `reference-drop.tsx`, `advanced.tsx`, `apps/studio/src/lib/drafts.ts`, `apps/studio/src/lib/return-to.ts`, `apps/studio/src/app/api/gallery/upload/route.ts`, `apps/studio/src/lib/i18n/tools.ts`

**Adımlar**

1. `drafts.ts`: §7.8 biçimi, sürüm, 30 gün, bozuk kayıtta boş taslak.
2. `return-to.ts`: izinli hedefler, adres kurma ve çözme.
3. Yükleme ucu: proxy'de ikinci izinli ham gövde yolu, köken denetimi aynı; imza ve boyut denetimi; galeri öğesi `source.stage: "upload"` (§7.3; `source.kind` bir iş türüdür, "upload" alamaz).
4. Referans alanı: bırak, seç, çıktı kartını sürükle; klavye için "Kütüphaneden seç" penceresi.
5. Stil penceresi 14. ekrana göre: arama, sekiz süzgeç, dört kolon, seçili stil çubuğu, araca göre "Stilsiz devam et" metni. Özel stil kutusu F23'te; şimdilik kayıtlı özel stiller listelenir.
6. Panel çatısı: gövde kayar, düğme altta sabit, tutar satırı, gönderim sırasında kilit, hata satırı.

**Testler**

- yeni `apps/studio/test/client/drafts.test.tsx`, `return-to.test.ts`: §7.8 durum tablosunun her satırı, dış adres reddi
- yeni `apps/studio/test/server/upload.test.ts`: yanlış imza, büyük dosya, çapraz köken
- yeni `apps/studio/test/client/style-picker.test.tsx`: arama iki dilde, klavye, odak dönüşü

**Kabul ölçütleri**

- [ ] Panele yaz, sayfayı kapat, aç: değerler duruyor
- [ ] `return=https://…` yok sayılıyor
- [ ] PNG uzantılı HTML dosyası reddediliyor
- [ ] Stil penceresi 65 stili 200 ms içinde süzüyor (sahte resimlerle ölçüldü)

**1440 px karşılaştırması.** Stil penceresi: 14. ekran, pencere alanı ±4 px.

**Riskler**

- Aynı araç iki sekmede açıkken taslak ezilir. Önlem: son yazan kazanır; `storage` olayıyla öbür sekme uyarır
- Yükleme ucu yeni bir yazma kapısı. Önlem: güvenlik testleri footage ucuyla aynı

**Görev metni**

> Plan §7.8, §8.2, §8.3 ve F9'u uygula. Panel çatısını, taslak ve dönüş modüllerini, resim yükleme ucunu ve stil penceresini yaz. Henüz hiçbir araç panelini doldurma. Dönüş adresi yalnız izinli değerleri kabul etsin. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F09.md`. Ortak başlıklara ek olarak: Panel çatısının props'ları, taslak anahtarları, dönüş sorguları, yükleme ucunun cevabı.

### F10. Stüdyo 01 ve 02, fotoğraf paneli

**Amaç.** `/` Stüdyo olur: ilk açılış, canlı iş kartları ve ilk çalışan araç.

**Bağımlılık:** F2, F3, F4, F8, F9. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** 01, 02 ve kartlar bitince durulabilir; fotoğraf paneli ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/page.tsx`
- `apps/studio/src/lib/jobs-hub.ts`
- `apps/studio/src/ui/use-work-poll.ts`
- `apps/studio/src/app/photo-form.tsx` (yalnız okunur, davranışı taşınır)
- `apps/studio/next.config.ts`
- yeni: `apps/studio/src/app/studio/` (`studio-view.tsx`, `welcome.tsx`, `feed.tsx`, `photo-panel.tsx`), `apps/studio/src/ui/kit/job-card.tsx`, `apps/studio/src/lib/i18n/studio.ts`

**Adımlar**

1. Sunucu bileşeni: proje, akış, karakterler, varsayılanlar; hiç iş yoksa 01.
2. 01: beş örnek ve üç satır. Paneli bitmemiş araçlar eski `/create/<tür>` sayfasına gider.
3. 02: ray, panel, akış. Süzgeçler, proje seçici, yoklama.
4. İş kartının beş durumu; menüsü; onay bekleyen harcama kartı.
5. Fotoğraf paneli: §4.2, §4.4, §6.12 toplu tarif, karakter eksik uyarısı, tutar satırı.
6. `/create/photo` yönlendirmesini aç.

**Testler**

- yeni `apps/studio/test/client/studio.test.tsx`: ilk açılış, beş kart durumu, süzgeç, durdur, tekrar dene, projesiz
- yeni `apps/studio/test/client/photo-panel.test.tsx`: `photo-form.test.tsx`'teki bütün davranışlar taşındı
- `apps/studio/test/server/jobs-hub.test.ts`: proje süzgeci

**Kabul ölçütleri**

- [ ] Fotoğraf başlatınca sayfa değişmeden kart çıkıyor, bitince resme dönüyor
- [ ] Var olan foto formundaki her alan §5.3'teki yerinde
- [ ] Hata kartında tek cümle ve tek ana düğme
- [ ] Bilinmeyen fiyat "$0" değil

**1440 px karşılaştırması.** 01 ve 02; ray, panel, seçici, kartlar ±4 px. Beklenen fark: örnek resim ve sayılar.

**Riskler**

- Çok işte yoklama ağırlaşır. Önlem: akışta en yeni 60 kart, kalanı Kütüphane'de; cevap boyutu testi
- Eski ana sayfa yer imi. Önlem: `/` aynı adres

**Görev metni**

> Plan §3.1, §3.2, §4.1, §4.2, §4.4 Fotoğraf, §6.11, §6.12 ve F10'u uygula. Önce 01 ve 02 PNG'lerine, sonra HTML'lerine bak. Eski foto formunun bütün davranışını yeni panele taşı, dosyasını silme. Bitince 1440 px karşılaştırmasını çalıştır. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F10.md`. Ortak başlıklara ek olarak: Kart bileşeninin eylem adları, akış cevabı, hangi örneklerin hâlâ eski sayfaya gittiği.

### F11. Sonuç ekranı 03

**Amaç.** Her çıktının tek sayfası: büyük görüntü, "Videoda neyi kullanalım?", eylemler, bilgi.

**Bağımlılık:** F2, F10. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/library/[itemId]/page.tsx`
- `apps/studio/src/app/library/[itemId]/usage-panel.tsx`
- `apps/studio/src/lib/usage.ts`
- `apps/studio/src/app/projects/[id]/works/[workId]/page.tsx`
- `apps/studio/src/app/projects/[id]/works/[workId]/model3d-viewer.tsx`
- yeni: `apps/studio/src/app/library/[itemId]/result-view.tsx`, `apps/studio/src/lib/i18n/result.ts`

**Adımlar**

1. Fotoğraf hâli 03'e göre.
2. "Kişiyi" ve "Resmi": F12 bitene dek "Resmi" bugünkü footage formuna, "Kişiyi" karakteri varsa bugünkü video formuna, yoksa karakter akışına gider.
3. Buna benzer üret, Bundan karakter kur, İndir, Tarifi gör, Logu aç.
4. §6.17: 3D, oyun varlığı, karakter resmi hâlleri; 3D onayı burada.
5. Kullanıldığı yerler ve bağlı projeler bilgi satırlarında.
6. Eski iş sayfası türüne göre yönlenir.

**Testler**

- yeni `apps/studio/test/client/result.test.tsx`: dört tür, soru, tarif, benzer üret
- `apps/studio/test/client/library-usage.test.tsx`, `model3d-work.test.tsx` davranışları korunur
- `apps/studio/test/server/work-shell-routes.test.tsx`: yönlendirmeler

**Kabul ölçütleri**

- [ ] Dört türün her biri açılıyor; 3D onayı veriliyor
- [ ] Hiçbir düğme boş değil: her birinin tıklama testi var
- [ ] Kaynağı silinmiş çıktı sayfası hata vermiyor

**1440 px karşılaştırması.** 03; resim alanı 740, yan panel 400–460.

**Riskler**

- İşi olmayan eski galeri kaydı. Önlem: tarif ve log satırı gizlenir, nedeni yazılır

**Görev metni**

> Plan §3.3, §4.3, §6.17 ve F11'i uygula. 03 PNG ve HTML'ini hedef al. Henüz bitmemiş video paneline giden düğmeleri plandaki geçici adrese bağla. Bitince karşılaştırmayı çalıştır. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F11.md`. Ortak başlıklara ek olarak: Geçici bağlantılar ve F12'nin değiştireceği yerler.

### F12. Video paneli 04 ve resmi sahne yapmak

**Amaç.** Dört video kaynağı tek panelde; Animasyon, Çizgi, Gerçekçi görünür; seçilen resim videoda sahne olur.

**Bağımlılık:** F4, F5, F7, F9, F10. **Zorluk:** Yüksek. **Büyüklük:** Çok büyük.

**Bölme noktası.** A bölümü tek başına devredilebilir. B'de önce "Bir konu", sonra öteki üç kaynak.

**Dokunulacak dosyalar**

- `apps/studio/src/app/new-episode-form.tsx`
- `apps/studio/src/app/footage-form.tsx`
- `apps/studio/src/app/youtube-form.tsx`
- `apps/studio/src/app/motion-form.tsx` (dördü yalnız okunur, davranışı taşınır)
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/pipeline/src/actions.ts`
- `packages/agents/src/agents.ts`
- `packages/agents/src/vector.ts`
- `apps/studio/src/app/api/estimate/route.ts`
- yeni: `apps/studio/src/app/studio/video-panel.tsx` ve kaynak başına dosya

**Adımlar**

1. A bölümü, arka taraf: `sceneImages`, yönetmene verilmesi, `state.shotImages`, kullanılmayanın yerleştirilmesi, `use-image` eylemi (§7.11). MCP ve CLI alanı, skill metni.
2. B bölümü, panel: kaynak düğmeleri, konu, süre, görünüm, karakter, stil, Gelişmiş; §5.1 ve §5.2'nin her satırı.
3. Görünüm kutuları §7.6: üç kolon, stil önerisi, klip servisi yoksa uyarı. "Hareketli çekim" ve "Nasıl hareket etsin?" §6.11 ve §7.18'e göre: Gerçekçi "Hepsi" ve açık not alanı, Animasyon "Önemli anlar" ve kapalı not.
4. Tutar satırı canlı tahminden; Gerçekçi ve Animasyon'da klip tutarı ayrı yazılır, öteki seçeneğin tutarı listede yanında durur. Not varsa "en çok"; fiyat bilinmiyorsa sayı yok, sınırın o servisi durdurmadığı yazılır (§7.10).
5. `from` ile dolu açma: karakter, stil, dil, ses, seri, görünüm.
6. Footage, YouTube, grafik film alanları; yükleme bugünkü ucu kullanır.
7. 01'deki örnekleri ve 03'teki iki seçeneği yeni panele bağla; `/create/video` yönlendirmesini aç.

**Testler**

- `packages/pipeline/test/pipeline-run.test.ts`: `sceneImages` planlanan, planlanmayan, çizgi ve raster; Önizleme'den değiştirme
- yeni `apps/studio/test/client/video-panel.test.tsx`: `forms.test.tsx`, `footage-form.test.tsx`, `youtube.test.tsx`, `motion-form.test.tsx` davranışları taşındı
- yeni `apps/studio/test/client/video-panel-motion.test.tsx`: varsayılanlar, görünüm değişince seçim ve notun korunması, notlu ve fiyatsız tutar cümleleri
- gönderim gövdesinin eski formla aynı olduğunu gösteren karşılaştırma testi (dört kaynak)

**Kabul ölçütleri**

- [ ] Aynı seçimlerle yeni panel ve eski form aynı istek gövdesini üretiyor (yeni alanlar dışında)
- [ ] Gerçekçi üç görünür kutudan biri; Gelişmiş'e inmeden seçiliyor
- [ ] Gerçekçi seçilince "Hepsi" seçili, tutarı düğmeye basmadan görünüyor; "Önemli anlar" tek basışta seçiliyor
- [ ] Not istek gövdesinde `motionBrief` olarak gidiyor; Çizgi'de gitmiyor
- [ ] Klip servisi yokken uyarı başlatmadan önce görünüyor
- [ ] Bir resim seçilip video başlatılınca en az bir çekim o resmi kullanıyor

**1440 px karşılaştırması.** 04 video paneli. Beklenen fark: üçüncü görünüm kutusu, "Hareketli çekim" satırı ve tutar satırı. Not alanı Animasyon seçiliyken kapalıdır.

**Riskler**

- En çok alanlı panel; alan kaybolabilir. Önlem: §5.1 ve §5.2 satırları devir notunda tek tek işaretlenir
- Yönetmen resmi uygunsuz yere koyar. Önlem: Önizleme'de değiştirme (F19)

**Görev metni**

> Plan §4.4 Video, §5.1, §5.2, §6.11, §7.6, §7.11, §7.18 ve F12'yi uygula. Önce A bölümünü (sahne resimleri) sahte ajanlarla bitirip commit et, sonra paneli yaz. Eski formların ürettiği istek gövdesini karşılaştırma testiyle koru. Eski form dosyalarını silme. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F12.md`. Ortak başlıklara ek olarak: §5.1 ve §5.2 işaret listesi, `sceneImages` biçimi, panelin sorgu alanları.

### F13. Karakter, oyun varlığı ve 3D panelleri 04

**Amaç.** Kalan üç araç aynı panelde.

**Bağımlılık:** F6, F9, F10. **Zorluk:** Orta. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/game-asset-form.tsx`
- `apps/studio/src/app/model3d-form.tsx`
- `apps/studio/src/app/characters/character-studio.tsx`
- `apps/studio/src/app/characters/character-bank.tsx` (dördü yalnız okunur)
- `packages/pipeline/src/game-asset-work.ts`
- `packages/pipeline/src/game-asset-atlas.ts`
- `packages/pipeline/src/service-studio.ts`
- yeni: `apps/studio/src/app/studio/character-panel.tsx`, `game-asset-panel.tsx`, `model3d-panel.tsx`

**Adımlar**

1. Karakter paneli: ad, tarif, fotoğraf, set, stil, "Nerede kullanacaksın?" (§6.7). Kaydı ve işi açar, 06'ya gider; 06 hazır değilse iş kartı Stüdyo'da kalır.
2. Oyun varlığı paneli: öğe çipleri, tür, stil çipleri, Gelişmiş (§6.13).
3. `approve-items`: işaretsiz öğeler atlasa girmez; eski toptan onay aynen.
4. Sonuç sayfasına oyun varlığı inceleme ızgarası.
5. 3D paneli; fotoğraf alanının altındaki açıklama.
6. Kalan `/create/*` yönlendirmelerini aç.

**Testler**

- yeni `apps/studio/test/client/character-panel.test.tsx`, `game-asset-panel.test.tsx`, `model3d-panel.test.tsx`
- `packages/pipeline/test/game-asset-atlas.test.ts`: seçili öğelerle atlas, hiçbiri seçili değil
- eski formlarla gövde karşılaştırması

**Kabul ölçütleri**

- [ ] Beş araç da `/` içinde
- [ ] Oyun varlığında bir öğe kusurluyken kalanlar indirilebiliyor
- [ ] Panelde `atlas`, `extrude`, `workflow` sözleri yok

**1440 px karşılaştırması.** 04'teki üç panel.

**Riskler**

- Karakter akışı F15'e kadar yarım görünebilir. Önlem: o zamana dek aday seçimi iş kartında yapılır ("Ana resmi seç", iki küçük resim)

**Görev metni**

> Plan §4.4 (Karakter, Oyun varlığı, 3D), §5.3, §6.7, §6.13 ve F13'ü uygula. Üç paneli F9 çatısıyla yaz, `approve-items` eylemini ekle, 04 ekranıyla karşılaştır. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F13.md`. Ortak başlıklara ek olarak: Karakter işinin panelden açılan girdisi, `approve-items` gövdesi, §5.3 işaret listesi.

### F14. Karakterler 05

**Amaç.** Yalnız kütüphane: her karakter tek kart, iki durum satırı, tek ana eylem.

**Bağımlılık:** F5, F8. F6 varsa "Devam et" yeni akışa gider. **Zorluk:** Düşük. **Büyüklük:** Küçük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/characters/page.tsx`
- `apps/studio/src/app/characters/character-library.tsx`
- `apps/studio/src/app/api/characters/all/route.ts`
- yeni: `apps/studio/src/app/characters/characters-view.tsx`, `apps/studio/src/lib/i18n/characters.ts`

**Adımlar**

1. `characters/all` cevabına kart özeti: eksik sayısı, onay, çizgi çizimi, süren iş.
2. Kart: görsel 260, iki durum satırı, duruma göre "Devam et", "Nedenini gör", "Kullan", "Görünüm ekle".
3. Arama; son kart "Yeni karakter kur".
4. Formları sayfadan çıkar; dosyaları F28'e kadar dursun.

**Testler**

- `apps/studio/test/client/character-library.test.tsx`: dört durum, arama, menü
- `apps/studio/test/server/api.test.ts`: özet alanları

**Kabul ölçütleri**

- [ ] Sayfada form yok
- [ ] Banka ve stüdyo kaydı olan aynı kişi tek kart
- [ ] Eski 11'li kart "Hazır"

**1440 px karşılaştırması.** 05.

**Riskler**

- Aynı adlı iki ayrı kayıt. Önlem: birleştirme kimlikle, adla değil

**Görev metni**

> Plan §3.5, §4.5 ve F14'ü uygula. 05 ekranını hedef al. Oluşturma formlarını sayfadan çıkar, düğmeleri Stüdyo paneline bağla. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F14.md`. Ortak başlıklara ek olarak: Karakter özet alanları.

### F15. Karakter kur 06 ve görünüm onayı 07

**Amaç.** Aday seç, görünüm seç, onayla; tek görünümü yeniden çiz; çizgi karakter ve seri yüzü.

**Bağımlılık:** F6, F9, F13, F14. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/characters/[id]/page.tsx`
- `apps/studio/src/app/characters/[id]/character-detail.tsx`
- `apps/studio/src/app/api/characters/mascot/route.ts`
- `apps/studio/src/app/api/characters/studio/[id]/usage/route.ts`
- yeni: `apps/studio/src/app/characters/[id]/build/page.tsx`, `build-view.tsx`, `apps/studio/src/app/characters/[id]/looks-view.tsx`

**Adımlar**

1. 06: adım çizgisi, iki aday, üç set, on iki kutu, özel görünüm, yapışkan alt çubuk.
2. Sayfa yenilenince iş durumundan doğru adım açılır.
3. 07: onay bandı, kutular, kusur nedeni, yeniden çiz penceresi, "Bunu kullan".
4. Dönüş çubuğu ve "Onayla ve videona dön" (§7.8).
5. Karakter sayfasının altı: kullanıldığı yerler, "Bir serinin yüzü", çizgi çizim, adı ve tarifi düzenle.

**Testler**

- yeni `apps/studio/test/client/character-build.test.tsx`: set seçimi, özel görünüm, yenileme, geri
- `apps/studio/test/client/character-studio.test.tsx`, `bank.test.tsx` davranışları taşındı
- dönüş akışının uçtan uca istemci testi: panel → karakter → panel

**Kabul ölçütleri**

- [ ] Eksik setle onay bir uyarıyla geçiyor
- [ ] Dönüşte panel alanları bayt bayt aynı, karakter seçili
- [ ] Tek kutu yeniden çizilirken öbür kutular kullanılabilir
- [ ] Kutular klavyeyle seçiliyor, seçim sayısı düğmede

**1440 px karşılaştırması.** 06 ve 07.

**Riskler**

- Dar kutularda uzun özel görünüm adı. Önlem: iki satır, sonra üç nokta; tam ad ipucunda

**Görev metni**

> Plan §3.6, §3.7, §4.6, §4.7, §6.7, §7.8 ve F15'i uygula. 06 ve 07'yi hedef al. Dönüş akışını F9 modülleriyle kur ve uçtan uca test et. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F15.md`. Ortak başlıklara ek olarak: Kurma sayfasının durum haritası (iş durumu → adım), taşınan banka alanları.

### F16. Video çatısı ve Senaryo 08

**Amaç.** Durak çizgisi, bekleme ve hata hâlleri, Ayrıntı ve log sayfası ve yazılabilir senaryo.

**Bağımlılık:** F3, F4, F8. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Çatı ve Ayrıntı bitince durulabilir; Senaryo ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/episodes/[id]/episode-view.tsx`
- `apps/studio/src/app/episodes/[id]/steps.tsx`
- `apps/studio/src/app/episodes/[id]/narration-editor.tsx`
- `apps/studio/src/app/episodes/[id]/costs-panel.tsx`
- `apps/studio/src/lib/episode-payload.ts`
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/agents/src/agents.ts`
- `apps/cli/src/episode.ts`
- yeni: `apps/studio/src/app/videos/[id]/[stop]/page.tsx`, `apps/studio/src/app/videos/[id]/` altında `video-shell.tsx`, `script-stop.tsx`, `details.tsx`, `apps/studio/src/lib/stops.ts`

**Adımlar**

1. `stops.ts` (§7.5) ve bütün türler için çizgi. Yeni durağı olmayanlar eski sekmeyi yeni çatının içinde gösterir.
2. Üretim sürerken durak gövdesi: şimdi ne oluyor, kalan süre, "Durdur"; hata hâli tek cümle.
3. Senaryo: sahne satırları, satırda kaydetme ve etki cümlesi (§6.3), onay kartı, ses, dil.
4. `rewrite-script` {note}: senaryo yazarına ek yönerge; mevcut metin ve dersler korunur. CLI `--note`.
5. `set-lang`: hikâye kalır, senaryo ve sonrası açılır, elle yapılan okunuşlar korunur.
6. Ayrıntı ve log (§6.18): adımlar, denemeler, log, künye.
7. `/episodes/<id>` yönlendirmesini aç.

**Testler**

- yeni `apps/studio/test/server/stops.test.ts`: her aşama her türde tek durakta
- yeni `apps/studio/test/client/script-stop.test.tsx`: kaydet, geri al, kaydedilmemişken onay, dil onayı
- `packages/pipeline/test/pipeline-run.test.ts`: notla yazma, dil değişimi
- `apps/studio/test/client/narration-editor.test.tsx`, `costs-overview.test.tsx` davranışları

**Kabul ölçütleri**

- [ ] Dört türün dördü de açılıyor, eski sekmelere ulaşılabiliyor
- [ ] Notla yeniden yazınca istemde not var, eski onay kalkıyor
- [ ] Kaydedilmemiş metin sayfa değişince uyarıyor
- [ ] Maliyet tablosu ve künyenin her alanı Ayrıntı'da

**1440 px karşılaştırması.** 08.

**Riskler**

- Eski ve yeni çatı aynı durumu iki kez yoklar. Önlem: tek yoklayıcı çatıda
- Dil değişince ses uymayabilir. Önlem: ses çok dilli değilse "Bu ses {dil} okumuyor" ve liste

**Görev metni**

> Plan §3.8, §4.8, §6.3, §6.18, §7.5 ve F16'yı uygula. Önce çatı ve duraklar, sonra Senaryo. Notla yeniden yazma ve dil değiştirme eylemlerini ekle. Yapılmamış durakta eski sekmeyi göster. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F16.md`. Ortak başlıklara ek olarak: Çatının verdiği veri ve eylemler, eski sekmesi duran duraklar, `stops.ts` kuralları.

### F17. Senaryonun dayanakları: okunuş ve kaynaklar

**Amaç.** Telaffuz ve araştırma, senaryo satırının içinde kullanılabilir olsun.

**Bağımlılık:** F16. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/api/episodes/[id]/pronunciations/route.ts`
- `apps/studio/src/app/api/episodes/[id]/research/route.ts`
- `packages/pipeline/src/pronounce.ts`
- `packages/pipeline/src/pronunciation-settings.ts`
- `packages/pipeline/src/research.ts`
- `apps/studio/src/app/episodes/[id]/pronunciation-panel.tsx`
- `apps/studio/src/app/episodes/[id]/research-panel.tsx` (ikisi yalnız okunur)
- yeni: `apps/studio/src/app/videos/[id]/reads-as.tsx`, `sources-card.tsx`

**Adımlar**

1. §6.1: satırda okunuş, pencere, kapsam, eski hâline dön, sesi yenile.
2. `listen`: tek kelime ses; tutar ya da kota önceden yazılı; önbellekli.
3. §6.2: dayanak sayısı, yan kart, `add-link`, değişen cümle uyarısı, ayrıntı alanları.
4. "Dayanaklardan yeniden yaz" bağlantısı.
5. Eski panellerin her alanının yeni yeri devir notunda.

**Testler**

- `apps/studio/test/client/pronunciations.test.tsx`, `research.test.tsx` davranışları yeni bileşenlerde
- `packages/pipeline/test/pronunciation-settings.test.ts`, `research.test.ts`: yeni işlemler, sürüm çakışması

**Kabul ölçütleri**

- [ ] Kelimeden kayda en çok üç tık
- [ ] Yalnız adresle dayanak ekleniyor; dışarı istek gitmiyor
- [ ] Farklı okunan kelime yoksa satır yok

**1440 px karşılaştırması.** 08; eklenen satırlar boşken görünmediği için fark 0 olmalı.

**Riskler**

- Dinleme ücretli olabilir. Önlem: F4 tahmini ve onayı; sahte sağlayıcıyla test

**Görev metni**

> Plan §6.1, §6.2 ve F17'yi uygula. Senaryo durağındaki satırlara okunuş ve dayanak ekle. Dış adresin içeriğini okuma. Ücretli dinlemeyi onaysız çağırma. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F17.md`. Ortak başlıklara ek olarak: Yeni işlem gövdeleri, eski panel alanlarının eşlemesi.

### F18. Kadro 09

**Amaç.** Kişi, yer ve eşya kartları; değiştir, notla çizdir, ekle, onayla.

**Bağımlılık:** F6, F16. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/episodes/[id]/steps.tsx`
- `packages/pipeline/src/service.ts`
- `packages/pipeline/src/actions.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/pipeline/src/cast-kind.ts`
- yeni: `apps/studio/src/app/videos/[id]/cast-stop.tsx`, `add-cast.tsx`, `apps/studio/src/lib/gate-sentence.ts`

**Adımlar**

1. Kartlar 09'a göre; tür etiketi, durum, neden cümlesi (§6.6).
2. "Değiştir" penceresi: adaylar, kütüphane; raster ve çizgi için doğru liste.
3. `redraw-cast` {castId, note}: yalnız o kişiyi yeniden üretir, öbür seçimler durur; çizgide bugünkü `reject-asset` yolu.
4. `add-cast`: kişi, yer, eşya ya da kayıtlı karakter; senaryoda adı geçmiyorsa "Senaryoda geçmiyor, yine de ekleyeyim mi?".
5. Yan kolon: onay, tutar, görünüm, "Hareketli çekim" ve hareket notu (§7.18; onaydan sonra kapanır), hareket denemesi, gerçekçilik (§6.8), "Senaryoya dön".
6. Uyarılı karakterde "Görünümleri tamamla" ve dönüş.

**Testler**

- `packages/pipeline/test/concept-flow.test.ts`: tek kişiyi notla çizme, kişi ekleme, kayıtlı karakter ekleme
- `packages/pipeline/test/actions.test.ts`: başka kişinin seçimi korunuyor
- yeni `apps/studio/test/client/cast-stop.test.tsx`: `steps.test.tsx` konsept davranışları; not değişince tahminin yenilenmesi

**Kabul ölçütleri**

- [ ] Tek kart yenilenince yalnız onun çağrıları gidiyor
- [ ] Kütüphanedeki eski çizim yerinde değişmiyor
- [ ] Hareket notu varken onay kartı klip tutarını "en çok" diye yazıyor ve kesin tutarın sonra sorulacağını söylüyor
- [ ] Uyarıyla onay mümkün; eksik aday varken onay kapalı ve nedeni yazılı

**1440 px karşılaştırması.** 09.

**Riskler**

- Eklenen kişi hiçbir çekime girmez. Önlem: yönetmene zorunlu kişi olarak verilir; girmezse Önizleme listesinde "Hiç görünmüyor"

**Görev metni**

> Plan §3.9, §4.9, §6.6, §6.8, §7.18 ve F18'i uygula. 09'u hedef al. `redraw-cast` ve `add-cast` eylemlerini sahte ajanlarla test ederek ekle. Ortak kütüphaneyi yerinde değiştirme. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F18.md`. Ortak başlıklara ek olarak: Yeni eylem gövdeleri, neden cümlesi kuralları.

### F19. Önizleme 10 ve düzeltme listesi

**Amaç.** Videoyu çıkarmadan izle, zayıf çekimleri tek listede gör, notla düzelt, başka görsel koy, hangi çekimin hareketli olacağını değiştir.

**Bağımlılık:** F12 (A bölümü), F16. **Zorluk:** Yüksek. **Büyüklük:** Çok büyük.

**Bölme noktası.** Oynatıcı, şerit ve not bitince durulabilir; birleşik liste ve görsel penceresi ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/episodes/[id]/timeline-player.tsx`
- `apps/studio/src/app/episodes/[id]/steps.tsx`
- `apps/studio/src/app/episodes/[id]/archive-picker.tsx`
- `packages/pipeline/src/quality.ts`
- `packages/pipeline/src/state.ts`
- `packages/pipeline/src/actions.ts`
- `packages/pipeline/src/pipeline.ts`
- `packages/pipeline/src/service.ts`
- `apps/mcp/src/server.ts`
- `apps/cli/src/index.ts`
- `packages/agents/src/review.ts` (yalnız okunur)
- yeni: `packages/pipeline/src/fixes.ts`, `apps/studio/src/app/api/episodes/[id]/fixes/route.ts`, `apps/studio/src/app/videos/[id]/preview-stop.tsx`, `apps/studio/src/lib/i18n/checks.ts`

**Adımlar**

1. Oynatıcı 520 px düzeninde; şerit; seçili çekim; kaydırınca eşleşme.
2. §6.5 `fixes.ts`: kalite, ses denetimi, hareket denetimi ve barajı birleştir; §10.5 cümleleri.
3. Not, yeniden çiz, hepsini düzelt; komşu çekimlerin yenileneceği bilgisi. Animasyon ve Gerçekçi'de `redraw` {note}: not, o çekimin kare ve hareket tarifine eklenir.
4. §7.18 Önizleme: "Hareketli" ve "Sabit" işareti, `set-shot-motion`, basmadan önce tutar, tavan aşılırsa yeniden sorma. Klip onayı beklerken (`waitingFor: "cost"`) oynatıcı yerine kareler ve işaretler görünür.
5. MCP `episode_redraw`'a `note` ve `moving`. CLI'de çekim yenileme bugün yok: yeni komut `ys episode redraw <id> --shots <liste> [--note] [--moving on|off]` aynı servis işlevini çağırır. Skill metinleri.
6. §6.4 görsel penceresi: arşiv, kütüphane, yükle.
7. "Neden?" açılırı: puan, kimlik puanı, kontrol listesi, çekim niyeti; teknik alanlar Ayrıntı'ya.
8. Onay kartı: tutar yok, süre var, zayıf sayısı.

**Testler**

- yeni `packages/pipeline/test/fixes.test.ts`: aynı çekim bir kez, sıralama, `accept-weak` barajı değiştirmiyor
- yeni `apps/studio/test/client/preview-stop.test.tsx`: `quality`, `review-workspace`, `archive-picker`, `voice-audit`, `shot-intent` testlerinin davranışları
- `packages/pipeline/test/actions.test.ts`: iki yön, arşivli çekim, Çizgi ve footage reddi, önizleme onayının geri alınması; `pipeline-run.test.ts`: tek çekim hareketlenince tek klip isteği, geri çevirince önbellek
- `apps/studio/test/server/quality.test.ts` aynen geçiyor

**Kabul ölçütleri**

- [ ] `draftBelow`'daki her çekim listede
- [ ] 15'ten fazla bulgulu videoda liste kısa kalıyor, "Hepsi" açılıyor
- [ ] Kütüphaneden seçilen resim o çekimde oynuyor
- [ ] Bir çekim hareketliye çevrilince yalnız o klip çiziliyor, tutarı önceden yazılı; sabite çevirmek hiç çağrı yapmıyor
- [ ] Gerçekçi videoda notla yeniden çizim çalışıyor, bugünkü hata çıkmıyor
- [ ] Oynatıcı bitmiş videoyla aynı süreyi gösteriyor

**1440 px karşılaştırması.** 10.

**Riskler**

- Oynatıcı geliştirme kipinde yavaş. Önlem: ölçüm üretim derlemesinde yapılır

**Görev metni**

> Plan §3.10, §4.10, §6.4, §6.5, §7.18, §10.5 ve F19'u uygula. 10'u hedef al. Dört denetim kaynağını `fixes.ts`'te birleştir; eski uçları bozma. Kalite eşiklerine dokunma. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F19.md`. Ortak başlıklara ek olarak: `set-shot-motion` ve `redraw` gövdeleri, `fixes` cevabı, bulgu cümlelerinin tam listesi, eski panellerin eşlemesi.

### F20. Bitti 11 ve son kontrol

**Amaç.** Videoyu al, metinleri kopyala, küçük değişiklik yap, sıradakine geç.

**Bağımlılık:** F12, F16, F19. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/episodes/[id]/overview.tsx`
- `apps/studio/src/app/episodes/[id]/render-audit-card.tsx`
- `apps/studio/src/app/episodes/[id]/style-comparison-card.tsx`
- `apps/studio/src/app/api/episodes/[id]/video/route.ts`
- `packages/pipeline/src/service.ts`
- yeni: `apps/studio/src/app/videos/[id]/done-stop.tsx`, `apps/studio/src/ui/kit/frame-grab.ts`

**Adımlar**

1. Oynatıcı, Short geçişi, indirmeler, kopyalanabilir metinler, bölümler.
2. Küçük değişiklik: anahtarlar toplanır, tek "uygula" düğmesiyle yeniden çıkarılır; Çizgi'de 3D sahne.
3. Kare alma: oynatıcıdan canvas ile PNG, yükleme ucu, kaynak bilgisi (video, saniye).
4. §6.14 son kontrol: bir kez kendiliğinden, satır ve zaman düğmeleri.
5. §6.9 seri ve "Aynı karakterle yeni video".
6. Hareketli çıkmayan çekim sayısı (§7.6).
7. Ses değiştirmek isteyene "Videoyu yeni sesle kopyala".

**Testler**

- yeni `apps/studio/test/client/done-stop.test.tsx`: `film-episode`, `costs-overview`, `render-audit`, `style-comparison` davranışları
- `apps/studio/test/server/api.test.ts`: `?package`
- kare alma sahte canvas ile

**Kabul ölçütleri**

- [ ] Üç anahtar değişip bir kez uygulanınca tek yeniden çıkarma işi açılıyor
- [ ] Alınan kare Kütüphane'de, videosuna bağlı
- [ ] Bütün indirmeler doğru dosya adıyla

**1440 px karşılaştırması.** 11. Beklenen fark: "Son kontrol" satırı (44 px).

**Riskler**

- Render denetimi render kilidini bekler. Önlem: "Sırada" yazar, sayfayı bekletmez

**Görev metni**

> Plan §3.11, §4.11, §6.8, §6.9, §6.14 ve F20'yi uygula. 11'i hedef al. Anahtarları tek uygulamada topla, kareyi tarayıcıda al, son kontrolü kendiliğinden bir kez çalıştır. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F20.md`. Ortak başlıklara ek olarak: Genel bakıştaki her kartın yeni yeri, kare alma modülünün imzası.

### F21. Öteki video türleri: Kurgu, film senaryosu, YouTube

**Amaç.** Üç türün ilk durağı yeni düzende.

**Bağımlılık:** F16, F19, F20. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Kurgu, film ve YouTube ayrı ayrı bitirilip devredilebilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/episodes/[id]/footage-plan.tsx`
- `apps/studio/src/app/episodes/[id]/film-treatment.tsx`
- `apps/studio/src/app/episodes/[id]/youtube-report.tsx`
- `apps/studio/src/lib/episode-kind.ts`
- yeni: `apps/studio/src/app/videos/[id]/edit-stop.tsx`, `film-stop.tsx`, `analysis-stop.tsx`, `shorts-stop.tsx`

**Adımlar**

1. Kurgu (§6.15): satır, parça şeridi, tutamaçlar, sıralama, yazılar, kaydet; bütün alanlar.
2. Film: sahne satırları, ritim etiketi, notla yeniden yaz, bulgular.
3. YouTube: ilerleme, aday kartları, seçim, sahne günlüğü.
4. Önizleme ve Bitti'nin bu türlerde gizlediği parçalar (notla yeniden kurma yok, kadro yok).

**Testler**

- `apps/studio/test/client/footage-episode.test.tsx`, `film-episode.test.tsx`, `youtube.test.tsx` davranışları yeni bileşenlerde
- klavyeyle sıralama ve tutamaç testi

**Kabul ölçütleri**

- [ ] Kaydedilen kurgu isteği eski düzenleyiciyle aynı biçimde
- [ ] Kaydedilmemiş kurgu varken onay kapalı
- [ ] YouTube'dan seçilen üç aday üç Short açıyor

**1440 px karşılaştırması.** Tasarımda ekranı yok. 08'in çatı parçaları (çizgi, kolon genişlikleri) ±4 px.

**Riskler**

- Sürükleme ile hassas saniye ayarı zor. Önlem: tutamaç yanında sayı alanı

**Görev metni**

> Plan §6.15, §7.5 ve F21'i uygula. Üç türün ilk durağını 08 ekranının düzeniyle yaz. Sunucu tarafına dokunma. Eski düzenleyicinin bütün alanları kalsın. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F21.md`. Ortak başlıklara ek olarak: Alan eşleme listesi.

### F22. Projeler 12

**Amaç.** Kaldığın yer üstte, diğer projeler altta, projesizler bir kart.

**Bağımlılık:** F2, F3, F8. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/projects/page.tsx`
- `apps/studio/src/app/projects/projects-board.tsx`
- `apps/studio/src/app/projects/project-actions.tsx`
- `apps/studio/src/app/projects/project-migration.tsx`
- `apps/studio/src/lib/projects.ts`
- `apps/studio/src/app/api/projects/[id]/route.ts`
- `packages/pipeline/src/works.ts`
- yeni: `apps/studio/src/app/projects/projects-view.tsx`, `apps/studio/src/lib/i18n/projects.ts`

**Adımlar**

1. Özet: son dört görsel, bekleyenler, sayılar; en son çalışılan proje.
2. Kolaj, bekleyen satırları ("Oku", "Düzelt"), "Projeye bak".
3. Kapak: `cover` alanı ve seçme penceresi; boşsa kolaj.
4. Silme penceresi §7.2'deki gibi: "Üretimleri projesize taşı", "Üretimleriyle birlikte sil", "Vazgeç"; önceden seçili seçenek yok, odak "Vazgeç"te, taşınan, silinen ve kalan sayılar yazılı. F23 aynı pencereyi kullanır.
5. Projesiz üretimler kartı, eski videolar cümlesi (§6.19).

**Testler**

- `apps/studio/test/client/projects.test.tsx`: kart, menü, projesiz; silme penceresi: iki kip, vazgeçme, Enter'ın hiçbir şey silmemesi, üretimsiz proje, başka projede kalanlar
- `apps/studio/test/server/projects.test.ts`: özet, kapak doğrulama

**Kabul ölçütleri**

- [ ] Hiç proje yokken tek öneri görünüyor
- [ ] Silme her seferinde soruyor; iki seçeneğin sayısı ve başka projede kalan üretim sayısı yazılı
- [ ] Seçim yapılmadan hiçbir silme isteği gitmiyor
- [ ] Eski otomatik projeler listede yok, videoları projesizde

**1440 px karşılaştırması.** 12.

**Riskler**

- Çok projede özet yavaşlar. Önlem: dörder dörder okuma, 100 sahte projeyle ölçüm

**Görev metni**

> Plan §3.12, §4.12, §6.19, §7.2 ve F22'yi uygula. 12'yi hedef al. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F22.md`. Ortak başlıklara ek olarak: Özet cevabı, kapak alanı.

### F23. Proje detayı 13, stil penceresi 14 ve kendi stilin

**Amaç.** Bekleyenler, tür sekmeleri, sıradaki adım, kendiliğinden kaydeden varsayılanlar; kullanıcının kendi stili.

**Bağımlılık:** F7, F9, F22. **Zorluk:** Orta. **Büyüklük:** Büyük.

**Bölme noktası.** Proje sayfası ve kendi stilin ayrı devredilebilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/projects/[id]/page.tsx`
- `apps/studio/src/app/projects/[id]/project-defaults.tsx`
- `apps/studio/src/app/custom-style-editor.tsx`
- `apps/studio/src/app/api/styles/custom/route.ts`
- `packages/pipeline/src/photo.ts`
- `packages/pipeline/src/game-asset-work.ts`
- `packages/core/src/photo.ts`
- yeni: `apps/studio/src/app/projects/[id]/project-view.tsx`, `apps/studio/src/lib/next-step.ts`, `apps/studio/src/ui/kit/own-style.tsx`

**Adımlar**

1. 13'ün gövdesi: başlıkta düzenleme, bekleyenler, sekmeler, ızgara, §7.13 sıradaki adım.
2. Başlıktaki "⋯" menüsünde "Sil", F22'nin silme penceresini açar.
3. Yan panel: her değişiklik hemen kaydolur, hata olursa eski değer geri gelir ve söyler.
4. 14 ile son karşılaştırma.
5. §6.10 kendi stilin; çizgi ve stil notu; dört araçta kullanım.
6. `/projects/<p>/<sekme>` yönlendirmesini aç.

**Testler**

- yeni `apps/studio/test/client/project-view.test.tsx`: sekmeler, kendiliğinden kayıt, geri alma
- yeni `apps/studio/test/server/next-step.test.ts`: §7.13'ün her satırı
- `apps/studio/test/client/custom-style.test.tsx` davranışları; `packages/pipeline/test/photo.test.ts` özel stille istem

**Kabul ölçütleri**

- [ ] Varsayılan değişince Stüdyo'da o proje seçilince panele geliyor; açık taslaktaki elle seçim ezilmiyor
- [ ] Kaydetme düğmesi yok, durum görünür
- [ ] Kendi stilin foto isteminde görünüyor

**1440 px karşılaştırması.** 13 ve 14.

**Riskler**

- Hızlı art arda kayıt yarışı. Önlem: son istek kazanır, sıra numarası

**Görev metni**

> Plan §3.13, §3.14, §4.13, §4.14, §6.10, §7.13, §7.14 ve F23'ü uygula. 13 ve 14'ü hedef al. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F23.md`. Ortak başlıklara ek olarak: Sıradaki adım kuralları, özel stilin foto istemine giriş biçimi.

### F24. Kütüphane 15

**Amaç.** Videolar ve karakterler dâhil bütün çıktılar; seç, projeye bağla, videoda kullan, indir.

**Bağımlılık:** F2, F8, F10. **Zorluk:** Orta. **Büyüklük:** Büyük.

**Dokunulacak dosyalar**

- `apps/studio/src/app/library/page.tsx`
- `apps/studio/src/app/videos/page.tsx`
- `apps/studio/src/ui/library-grid.tsx`
- `apps/studio/src/lib/library.ts`
- `apps/studio/src/app/api/gallery/route.ts`
- `apps/studio/next.config.ts`
- yeni: `apps/studio/src/app/library/library-view.tsx`, `apps/studio/src/app/api/gallery/zip/route.ts`, `apps/studio/src/lib/zip.ts`

**Adımlar**

1. Sunucuda birleşik liste (§7.3) ve imleç.
2. Çipler, arama, proje, sırala, "Süz" menüsü.
3. Çoklu seçim: kutu, Shift, Boşluk; sayfa içi kalıcı.
4. Projeye bağla penceresi: kısmî bağ gösterimi, geri al bildirimi.
5. Sıkıştırmasız ZIP yazıcı, akış hâlinde; sınır aşılırsa düz hata.
6. `/videos` listesini yönlendir; kart menüsünde sil.

**Testler**

- `apps/studio/test/server/library.test.ts`: birleşik sıra, süzgeçler, eski `/videos` sorguları
- yeni `apps/studio/test/server/zip.test.ts`: iç dizin, Türkçe dosya adı, aynı ad
- yeni `apps/studio/test/client/library-view.test.tsx`

**Kabul ölçütleri**

- [ ] Bitmiş video listede
- [ ] İki çıktı iki projeye tek işlemle bağlanıyor
- [ ] ZIP macOS ve `unzip` ile açılıyor (testte üretilen dosya elle denendi)
- [ ] Eski `/videos?series=…` doğru süzgeçle açılıyor

**1440 px karşılaştırması.** 15.

**Riskler**

- Büyük ZIP belleği doldurur. Önlem: akış, 2 GB sınırı

**Görev metni**

> Plan §3.15, §4.15, §7.3 ve F24'ü uygula. 15'i hedef al. Videoları galeriye yazma; okurken birleştir. ZIP için bağımlılık ekleme. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F24.md`. Ortak başlıklara ek olarak: Birleşik liste cevabı, süzgeç adları.

### F25. İşler 16

**Amaç.** Neden, denemeler, log; tekrar dene, başka modelle dene, bağlantıda düzelt.

**Bağımlılık:** F3, F8. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/jobs/page.tsx`
- `apps/studio/src/app/jobs/jobs-board.tsx`
- `apps/studio/src/ui/work-failure-summary.tsx`
- `packages/pipeline/src/service-studio.ts`
- `packages/pipeline/src/service.ts`
- yeni: `apps/studio/src/app/jobs/jobs-view.tsx`, `apps/studio/src/lib/i18n/jobs.ts`

**Adımlar**

1. Üç grup ve sayılar; seçili iş adresten.
2. Ayrıntı: cümle, üç düğme, deneme tablosu, log; süzgeç, kopyala, indir.
3. Başka modelle dene: işin takıldığı göreve göre liste; `resume` {providerId, agentModels} video için de.
4. Bütün loglar sekmesi: imleçli akış, süzgeç, indirme.
5. Bitenler'de seç ve sil.

**Testler**

- `apps/studio/test/client/jobs-hub.test.tsx`: gruplar, beş durum, silme
- yeni `apps/studio/test/client/jobs-log.test.tsx`: süzgeç, kopyala, eski iş
- `packages/pipeline/test/service.test.ts`: videoda başka modelle devam

**Kabul ölçütleri**

- [ ] Yönergedeki altı alan (adım, model, servis, HTTP kodu, ham mesaj, süre) tabloda
- [ ] Log indirmesi ekrandakiyle aynı ve maskeli
- [ ] Hata cümlesi Stüdyo kartındakiyle birebir aynı

**1440 px karşılaştırması.** 16.

**Riskler**

- Uzun ham mesaj tabloyu bozar. Önlem: üç satır, tıklayınca açılır

**Görev metni**

> Plan §3.16, §4.16, §7.9, §10.4 ve F25'i uygula. 16'yı hedef al. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F25.md`. Ortak başlıklara ek olarak: Log ve deneme bileşenlerinde yapılan değişiklikler (Ayrıntı sayfası da kullanır).

### F26. Ayarlar çatısı ve Bağlantılar 17

**Amaç.** Servisler tek listede; dene, düzenle, ekle; uyarı tek düğmeyle düzelir.

**Bağımlılık:** F1, F4, F8. **Zorluk:** Yüksek. **Büyüklük:** Büyük.

**Bölme noktası.** Ayarlar çatısı ve liste bitince durulabilir; ekle ve düzenle penceresi ikinci oturum olabilir.

**Dokunulacak dosyalar**

- `apps/studio/src/app/models/providers-panel.tsx`
- `apps/studio/src/app/models/config-center.tsx`
- `apps/studio/src/app/models/openai-providers.tsx`
- `apps/studio/src/app/models/acp-agents.tsx`
- `apps/studio/src/app/settings/agents/page.tsx`
- `apps/studio/src/app/settings/costs/page.tsx`
- `apps/studio/src/app/settings/pricing/page.tsx`
- `apps/studio/src/app/settings/rules/page.tsx`
- `apps/studio/src/app/settings/lessons/page.tsx`
- `apps/studio/src/app/settings/dev-tools/page.tsx`
- `apps/studio/src/lib/update.ts`
- yeni: `apps/studio/src/app/settings/layout.tsx`, `apps/studio/src/app/settings/connections/connections-view.tsx`, `service-dialog.tsx`, `apps/studio/src/lib/connections.ts`

**Adımlar**

1. Sol menü ve altı sayfanın yeni çatıya alınması; içerikleri aynı.
2. `connections.ts`: ayar kartları, OpenAI uyumlu servisler, ACP ve ComfyUI'yi tek satır biçimine çevirir; ad, durum, ücret türü, ne işe yarar.
3. Düzenle ve ekle penceresi (§6.20); var olan alan bileşenlerini parçala.
4. Fiyat bildirmeyen serviste fiyat yazma alanı: yazılınca servis ücretli sayılır, onay ve tavan uygulanır (§7.10).
5. Uyarı kuralları: referans sınırı, anahtar reddi, bağlanamama, OmniRoute taşıma; her biri bir düğme.
6. "Bu bilgisayar" açılırı: araçlar, render, altyapı, ortam değişkeninden gelen değerler.
7. Sürüm bildirimi.

**Testler**

- `apps/studio/test/client/config-center.test.tsx`, `openai-providers.test.tsx`, `acp-agents.test.tsx`, `omniroute-migration.test.tsx` davranışları yeni pencerede
- `apps/studio/test/server/config-api.test.ts` aynen
- yeni `apps/studio/test/server/connections.test.ts`: satır üretimi, uyarı kuralları

**Kabul ölçütleri**

- [ ] Bugünkü her ayar alanı pencerede ya da "Bu bilgisayar"da; liste devir notunda işaretli
- [ ] Anahtar hiçbir cevapta yok
- [ ] "Hepsini dene" ücretli üretim çağrısı yapmıyor
- [ ] `?service=` satırı açıp odaklıyor

**1440 px karşılaştırması.** 17.

**Riskler**

- Sekiz yüz satırlık iki dosyanın davranışı kaybolabilir. Önlem: testler önce yeşil taşınır, sonra görünüm değişir

**Görev metni**

> Plan §3.17, §4.17, §6.20 ve F26'yı uygula. 17'yi hedef al. Önce var olan testleri yeni pencereye taşı, sonra eski kartları listeden çıkar. Anahtarı istemciye döndürme. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F26.md`. Ortak başlıklara ek olarak: Alan eşleme listesi, uyarı kuralları, servis kimlikleri (`?service=`).

### F26M. MCP sayfası

**Amaç.** MCP'nin durumunu görmek ve kurulumu Stüdyo'daki talimatla yapmak.

**Bağımlılık:** F3, F26 (araç listesi F2 ve F3'te son hâlini alır). **Zorluk:** Orta. **Büyüklük:** Orta. Kapı: 3229. Kanıt klasörü: `F26M`.

**Dokunulacak dosyalar**

- `apps/studio/src/app/settings/layout.tsx`
- `apps/mcp/src/server.ts`
- `skills/avf-cli-and-mcp/SKILL.md`, `skills/avf-settings-and-models/SKILL.md`
- `README.md`, `README-TR.md`
- yeni: `apps/studio/src/app/settings/mcp/page.tsx`, `mcp-view.tsx`, `apps/studio/src/app/api/mcp/route.ts`, `apps/studio/src/app/api/mcp/test/route.ts`, `packages/pipeline/src/mcp-status.ts`

**Adımlar**

1. `mcp-status.ts`: program kaydı, skill durumu, son kullanım, kurulum komutları (§7.19).
2. MCP sunucusu oturum kaydını yazsın.
3. İki uç ve sayfa (§6.21).
4. Kurulum komutlarının tek kaynağı bu modül olsun; README ve skill metni onunla aynı mı diye test ekle. Skill'deki kayıt komutunda bugün `--silent` eksik; README'deki doğru.
5. Komutlar Windows, macOS ve boşluklu klasör adıyla doğru tırnaklansın.

**Testler**

- `packages/pipeline/test/mcp-status.test.ts`: kayıt var, yok, başka klasör, bozuk dosya; öteki sunucuların adı ve anahtarı cevapta yok
- `apps/mcp/test`: oturum kaydında girdi yok, yazma hatası çağrıyı bozmuyor
- `apps/studio/test/server/mcp-api.test.ts` (sahte süreç): başarı, hata, zaman aşımı, ikinci eşzamanlı deneme
- `apps/studio/test/client/mcp-view.test.tsx`

**Kabul ölçütleri**

- [ ] "Dene" örnek veri kökünde gerçek sunucuyu açıp araç sayısını gösteriyor, ardında süreç kalmıyor
- [ ] Sayfadaki komutla Claude Code'a ekleme denenmiş (geçici bir `HOME` ile, kullanıcının ayarı değişmeden)
- [ ] Hiçbir cevapta anahtar, başka sunucu adı ya da ayar dosyası içeriği yok
- [ ] Hiç kurulum yokken sayfa ne yapılacağını tek bakışta söylüyor

**1440 px karşılaştırması.** Tasarımı yok; 17'nin satır, boşluk ve düğme düzeni kullanılır.

**Riskler**

- Başka programın ayar biçimi değişebilir. Önlem: okunamazsa "bilinmiyor", hata değil

**Görev metni**

> Plan §6.21, §7.19 ve F26M'yi uygula. Başka programın ayar dosyasını değiştirme, içeriğini döndürme. MCP aracı çalıştırma. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F26M.md`. Ortak başlıklara ek olarak: denenen programlar ve sürümleri.

### F27. Görev modelleri 18

**Amaç.** Üç grup, tek ücretli yedek anahtarı, yerinde değiştirme, uzman ayrıntısı.

**Bağımlılık:** F4, F26. **Zorluk:** Orta. **Büyüklük:** Orta.

**Dokunulacak dosyalar**

- `apps/studio/src/app/models/task-routing.tsx`
- `apps/studio/src/app/models/models-form.tsx`
- `apps/studio/src/app/models/catalog-panel.tsx`
- `apps/studio/src/app/models/model-refresh.tsx`
- `apps/studio/src/app/api/settings/routing/route.ts`
- `apps/studio/src/lib/i18n-routing.ts`
- `packages/core/src/model-tasks.ts`
- yeni: `apps/studio/src/app/settings/models/routing-view.tsx`

**Adımlar**

1. Görev grupları (§6.16) `model-tasks.ts`'e `group` ve `front` olarak.
2. Tablo, yerinde açılan satır, yedek sırası, ücretli işareti. Satırda "Yalnız bu sıra denenir" yazar; sıra yoksa "Otomatik" ve nasıl seçildiği (§6.16).
3. Fiyat bildirmeyen servis "ücretli" diye işaretlenmez, "fiyat bildirmiyor" yazar.
4. Sıra kaydedilirken o an bağlı olmayan servis silinmez; "bağlı değil" işaretiyle yerinde kalır (§7.10).
5. Tek anahtar: bütün görevlere ve sırası ayarlanmamış görevler için `autoPaidFallback`'e yazar, karışık durumu gösterir.
6. Gruba model verme: uygun olmayanları listeler.
7. Uzman rol seçimi, katalog penceresi, listeyi yenile.
8. Görev adlarından teknik ekleri çıkar.

**Testler**

- `apps/studio/test/client/task-routing.test.tsx`: grup, anahtarın üç hâli, toplu seçim
- `packages/core/test/model-tasks.test.ts`: her görev tek grupta; bağlı olmayan servis kayıtta kalıyor
- `apps/studio/test/server/routing-i18n.test.ts`

**Kabul ölçütleri**

- [ ] 19 görevin 19'u sayfada
- [ ] Eski rol seçimleri kaybolmuyor ve görünüyor
- [ ] Anahtar kapalıyken ücretli yedek "kapalı" işaretli; aynı anda sıradaki OmniRoute açık görünüyor
- [ ] Ekrandaki sıra ile ağ geçidinin denediği sıra aynı (sahte servislerle)

**1440 px karşılaştırması.** 18.

**Riskler**

- Toplu yazma elle yapılmış ayrıntıyı ezer. Önlem: önce etkilenecekleri sayar, "Geri al" verir

**Görev metni**

> Plan §3.18, §4.18, §6.16 ve F27'yi uygula. 18'i hedef al. Yedek sırası belirleyicidir (§7.10, K1). Yönlendirme kaydının biçimini bozma; yalnız F4'ün eklediği isteğe bağlı alanı kullan. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F27.md`. Ortak başlıklara ek olarak: Grup kimlikleri, taşınan rol ayarları.

### F28. Kapanış

**Amaç.** Eski kodu kaldırmak, belgeleri ve yetenek dosyalarını yenilemek, bütün turu denetlemek ve dalı birleştirmeye hazırlamak.

**Bağımlılık:** F1–F27'nin ve F26M'nin hepsi. **Zorluk:** Orta. **Büyüklük:** Büyük.

**Bölme noktası.** Doğrulama ve silme; belgeler; son tur ayrı oturumlar olabilir.

**Dokunulacak dosyalar**

- `apps/studio/next.config.ts`
- `README.md`
- `README-TR.md`
- `CHANGELOG.md`
- `CLAUDE.md`
- `docs/STUDIO.md`
- `docs/FEATURES.md`
- `docs/STUDYO_ARAYUZ_PLANI.md`
- `skills/avf-browser-operator/SKILL.md`
- `skills/avf-video-from-topic/SKILL.md`
- `skills/avf-video-review-and-fix/SKILL.md`
- §3'te "Kaldırılacak" denen dosyalar

**Adımlar**

1. §5'in her satırını yeni arayüzde elle bul; bulunamayan varsa silmeden önce tamamla.
2. Eski dosyaları, kullanılmayan metin anahtarlarını ve testlerini sil; kullanılmayan anahtar arayan bir test ekle.
3. Yönlendirmeleri kalıcı yap.
4. `skills`, README (iki dil), CHANGELOG, `CLAUDE.md` Stüdyo notları.
5. Dar ekran turu: 360, 768, 1100 px. Erişilebilirlik turu: yalnız klavye, ekran okuyucu adları, karşıtlık, azaltılmış hareket.
6. İki dilde 18 ekranın karşılaştırması; sonuçlar `docs/yeni-arayuz/sonuc/`.
7. Kullanıcının verisinin KOPYASIYLA tam tur: `ys backup`, kopya kök, bütün ekranlar. Kopyayı kullanıcı verir ya da izin verir.
8. MCP, CLI ve skill son denetimi: bütün MCP araçlarını, kaynaklarını ve CLI komutlarını servis katmanı ve `skills/*/SKILL.md` ile satır satır karşılaştır. MCP sunucusunu örnek veri kökünde gerçekten başlat, araçları listele, okuma araçlarını ve üretim başlatmayan yazma araçlarını çağır. Skill'lerde anlatılan her ekran, düğme, adres, araç ve komut bugünkü hâliyle var mı bak. Sonuç kanıt klasörüne.
9. `pnpm typecheck`, `pnpm test:coverage`, `pnpm studio:build`; `main` ile son birleştirme denemesi.

**Testler**

- Bütün takım ve %100 kapsam
- kullanılmayan sözlük anahtarı testi
- §9.2 yönlendirme testleri 308 ile

**Kabul ölçütleri**

- [ ] §14'teki her satır işaretli
- [ ] §3'teki kaldırılacak dosyaların hiçbiri yok
- [ ] 360 px'te hiçbir sayfa yatay kaymıyor
- [ ] Üretim derlemesinde 18 ekranın konsolunda hata yok
- [ ] MCP sunucusu örnek veri kökünde çalışıyor; araç, komut ve skill metinleri yeni davranışla aynı

**1440 px karşılaştırması.** 18 ekranın hepsi, iki dilde.

**Riskler**

- Eski dosyaya hâlâ bağlı kod. Önlem: silme ayrı commit'lerde, her birinden sonra tip denetimi

**Görev metni**

> Plan §3 (kaldırılacaklar), §5, §8.4, §9.2, §14 ve F28'i uygula. Önce §5'i satır satır doğrula, sonra sil. Belgeleri ve yetenek dosyalarını güncelle. `main`'e birleştirme ve sürüm çıkarma kullanıcının onayını bekler. Ortak kurallar: §11.1.

**Devir notu:** `docs/yeni-arayuz/devir/F28.md`. Ortak başlıklara ek olarak: Kalan açık konular ve kullanıcıya gidecek kısa kullanım notu.

## 12. Onay bekleyen kararlar

Q1–Q7 ile K1, K2, K3, K4, K13 ve K17 burada yoktur; onlar kesindir (§2.1). K5–K12 ve K14–K16 kullanıcıya soruldu, itiraz gelmedi: **öneri uygulanır**.

| No | Karar | Öneri ve nedeni | Etkilediği faz |
| --- | --- | --- | --- |
| K5 | Kaldırılması önerilen: karakter sayfasındaki dört süzgeç | Yerini arama ve kart durum satırları alıyor. **Kaldırılsın.** Kabul edilmezse aramanın yanına tek "Süz" menüsü konur | F14 |
| K6 | Kaldırılması önerilen: ana sayfadaki "bu ay" harcama özeti ve proje maliyet kutusu | Ana sayfa kalkıyor; bilgi Maliyetler'de ve proje "⋯" menüsünde duruyor. **Kutu kalksın, bilgi kalsın** | F10, F23 |
| K7 | Kaldırılması önerilen: videoda ekonomi, standart, premium adları | Gelişmiş'te "Kalite: Ekonomik, Dengeli, En iyi" olarak kalsın; **yalnız adları değişsin** | F12 |
| K8 | Telaffuzda "Dinle" düğmesi | Yeni ses çağrısı demek; ücretli ya da kotalı seste tutarı yazıp basınca çağırır. **Eklensin** | F17 |
| K9 | Bitti'deki "Son kontrol" kendiliğinden çalışsın mı? | **Evet**, yerel ve ücretsiz; video çıktıktan sonra bir kez. Yavaş bilgisayarda Ayarlar'dan kapatılabilsin | F20 |
| K10 | Sesi video bittikten sonra değiştirmek | Aynı videoda değil, **"yeni sesle kopya"** olarak. Eski video durur | F20 |
| K11 | Fotoğraftan 3D | Bu işte **yapılmasın**; fotoğraf yalnız renk ve tarz verir. Gerçek dönüşüm yeni bir ücretli servis ister | F13 |
| K12 | Yedek dosyaları nerede dursun? | `.data/backups`. **Son üç yedek tutulsun**, eskisi silinmeden önce sorulsun | F2 |
| K14 | Eskiden videoların gizlice açtığı projeler | **"Projesiz üretimler"de görünsün**, proje listesinde çıkmasın. İçinde başka iş olan proje olarak kalır | F2, F22 |
| K15 | Videoya eklenen fotoğrafın yeri | **Yeri yönetmen seçsin**, kullanıcı Önizleme'de değiştirebilsin. Başta "hangi sahnede" diye sorulmaz | F12, F19 |
| K16 | Tasarıma eklenen iki yerleşim | Video panelinde üç görünüm kutusu (Q4'ün sonucu) ve Bitti'de 44 px'lik "Son kontrol" satırı. **İkisi de uygulansın** | F12, F20 |

## 13. Riskler

| Risk | Etki | Önlem | Faz |
| --- | --- | --- | --- |
| Bir form alanı taşınırken kaybolur | Kullanıcı bugünkü bir işi yapamaz | §5 tablosu; istek gövdesi karşılaştırma testi; F28 satır satır denetler | F10, F12, F13, F28 |
| Eski kayıt okunmaz | Proje, kart ya da video görünmez | Yalnız ekleme; `compat.test.ts`; yedek | F2, F3, F5, F6, F7 |
| Dal uzun yaşar, `main` ilerler | Zor birleştirme | Her dalga başında `main` alınır; eski ekranlar F28'e kadar durur | hepsi |
| Paralel fazlar aynı dosyada çakışır | Kayıp değişiklik | Ekran başına sözlük; §11.2 birleştirme sırası | dalga 1, 2, 5 |
| Habersiz ücret | Fatura | Onaysız ücretli çağrı ağ geçidinde engellenir | F4 |
| Fiyat bildirmeyen servis aslında ücretli | Tavan ve sınır onu durduramaz | Ekranda açık söz, istek sayısı, Bağlantılar'da fiyat yazma yolu (§7.10) | F4, F12, F26 |
| Gerçekçi'de "Hepsi" varsayılanı | "Önemli anlar"ın yaklaşık beş katı tutar, daha uzun üretim | Tutar ve süre düğmeden önce, "Önemli anlar"ın tutarı yanında; onay ve tavan | F7, F12 |
| Hareket notu yanlış anlaşılır | Yanlış çekim hareketlenir, para gider | Ücretli klipten önce liste ve onay (K17); Önizleme'de çekim çekim değiştirme | F12, F19 |
| Elle yazılan yedek sırası dar kalır | İş, başka servis varken hata verir | Bu, kararın sonucudur (K1). Hata cümlesi sırayı ve düğmeyi gösterir | F4, F27 |
| Proje yanlışlıkla üretimleriyle silinir | Kalıcı kayıp | Önceden seçili seçenek yok, sayılar yazılı, odak "Vazgeç"te, API'de `mode` zorunlu | F2, F22 |
| Gizli bilgi loga düşer | Güvenlik | Tek redaksiyon yolu, testle | F3, F25 |
| Yeni yükleme ucu | Güvenlik | İmza, boyut, köken; footage ucuyla aynı denetim | F9 |
| Eksik kartla karakter kayar | Kötü görüntü | Uyarı, kimlik denetimi, "Görünümleri tamamla" | F5, F12 |
| Gerçekçi videoda klip servisi yok | Beklenti boşa çıkar | Başlamadan önce uyarı; Bitti'de kaç çekimin hareketsiz kaldığı | F12, F20 |
| 1440 px karşılaştırması örnek veriyle yanıltır | Yanlış "aynı" kararı | Parça ölçüsü + yan yana PNG'ye gözle bakma; ikisi de devir notunda | ekran fazları |
| Fazı farklı ajanlar farklı üslupta yazar | Tutarsız arayüz | Ortak bileşenler, sözlük, yasak sözcük testi | hepsi |

## 14. İzlenebilirlik

Kaynak: `docs/yeni-arayuz/OKU-VE-UYGULA.md`. F28 her satırı yeniden denetler.

| No | Yönerge maddesi | Karşılandığı yer | Faz |
| --- | --- | --- | --- |
| Y1 | Hedef `ekranlar/` görüntüleri; yerleşimi baştan kur | §3, §4 | F8–F27 |
| Y2 | Sırayla git, bir ekranı bitirmeden ötekine geçme | §11.2 | hepsi |
| Y3 | Önce PNG, sonra HTML, sonra kod | §11.1 | ekran fazları |
| Y4 | 1440 px görüntü al, yan yana karşılaştır | F1 aracı, her fazın karşılaştırma satırı | F1, ekran fazları, F28 |
| Y5 | Tekrar eden parçaları bir kez yaz (üst menü, araç rayı, araç paneli, iş kartı, durak çizgisi, stil seçici, karakter kutusu) | §8.2 | F1, F8, F9, F10, F16 |
| Y6 | Örnek veriyi koda gömme | F1 örnek verisi ayrı kökte; §11.1 | F1, hepsi |
| Y7 | Renkler ve Inter'e dokunma | §1.4, §2.3 çelişki 1 | F1 |
| Y8 | 14 aşama ve üç onay noktasına dokunma | §1.4, §7.5 | F16 |
| Y9 | `.data/`, eski projeler ve videolar; önce yedek, eskiyi oku | §7.12 | F2, F3, F5, F6, F7 |
| Y10 | Short, YouTube, hareketli grafik arka tarafına dokunma | §1.4, §6.15 | F21 |
| Y11 | 01: hazır örnekler, basınca panel dolar | §3.1, §4.1 | F10 |
| Y12 | 02: solda araç, yanında panel, ortada canlı kartlar | §3.2, §4.2 | F9, F10 |
| Y13 | 03: "Videoda kullan" iki seçenek sorar | §3.3, §4.3 | F11 |
| Y14 | 04: beş araç aynı düzende, model ayarları Gelişmiş'te | §3.4, §4.4 | F10, F12, F13 |
| Y15 | 05: yalnız kütüphane, form çıkar | §3.5, §4.5 | F14 |
| Y16 | 06: yön, ifade, poz kutucukla | §3.6, §4.6 | F6, F15 |
| Y17 | 07: tek tek yeniden çizim, onay üstte | §3.7, §4.7 | F6, F15 |
| Y18 | 08–11: dört durak | §3.8–§3.11, §7.5 | F16–F21 |
| Y19 | 12: üstte kaldığın proje, altta diğerleri | §3.12, §4.12 | F22 |
| Y20 | 13, 14: varsayılanlar yan panelde, kendiliğinden kaydeder | §3.13, §3.14 | F7, F23 |
| Y21 | 15: seçip projeye bağlama, projesizler | §3.15, §4.15 | F24 |
| Y22 | 16: düz neden, deneme tablosu, teknik log | §3.16, §4.16 | F3, F25 |
| Y23 | 17, 18: önde bağlantılar, kalanı Gelişmiş | §3.17, §3.18 | F26, F27 |
| Y24 | Üst menü ve kalkan üç bağlantı; eski adresler yönlenir | §4.0, §9 | F8 |
| Y25 | "Ekranı çizip düğmeyi boş bırakma; yapılamayanı söyle" | §4, §4.19 | bütün ekran fazları |
| Y26 | Projesiz üretim | §7.1 | F2 |
| Y27 | Bir çıktı birden çok projede; çıkarmak silmez | §7.2 | F2, F24 |
| Y28 | Sağ ve sol ayrı, 12 resim, eski 11 geçerli | §7.4 | F5 |
| Y29 | Seçmeli görünüm, tek yeniden çizim, kendi görünümü | §7.4 | F6, F15 |
| Y30 | Fotoğraftaki kişiyi karakter yapma | §7.15 | F6, F11 |
| Y31 | Proje varsayılanları: stil, karakter, dil, ses, biçim; panel değişikliği yalnız o üretimi etkiler | §7.14 | F7, F10, F23 |
| Y32 | Beş kart durumu | §7.9 | F3, F10 |
| Y33 | Kartta tek düz cümle, tek düğme | §10.4 | F3, F10 |
| Y34 | Her deneme: adım, model, servis, HTTP kodu, ham mesaj, süre; kopyala, indir | §7.9 | F3, F25 |
| Y35 | Ücretsiz ve abonelikli yedek kendiliğinden; ücretli yalnız ayar açıksa | §7.10 (yedek sırası, K1) | F4, F27 |
| Y36 | "Ayrıntı yok" yazma; kodu ve metni kaydet, gizliyi çıkar | §7.9 | F3 |
| Y37 | Bilinmeyen fiyatta sayı yok, "$0" yok | §7.10 (tavanın sınırı, K13), §10.6 | F4 |
| Y38 | Bilinen ücretli tutarı göster, bir kez sor | §7.10; hareket notu varsa klip tutarı ayrı ve bir kez, §7.18 | F4, F10, F12 |
| Y39 | Maliyet takibi ayrı iş | §1.3 | kapsam dışı |
| Y40 | Kısa, düz Türkçe; iç adlar gizli | §10.1–§10.3 | F1, hepsi |
| Y41 | İngilizce çeviri | §10 | hepsi |
| Y42 | MCP durumu ve kurulum talimatı için ayar sayfası | §6.21, §7.19 | F26M |
| Y43 | MCP, CLI ve skill'ler yeni davranışla uyumlu kalsın | §7.17, §11.1 | hepsi, F28 |

| Karar | Karşılandığı yer |
| --- | --- |
| Q1 | §5, §6, F28 denetimi |
| Q2 | §4, §4.19 |
| Q3 | §7.5, F16, F21 |
| Q4 | §7.6, §7.18, F7, F12 |
| Q5 | §7.4, §7.8, F5, F6, F9, F15 |
| Q6 | §8.4, F28 |
| Q7 | §11.1 |
| K1 | §7.10, §6.16, §10.4, F4, F27 |
| K2 | §7.2, §4.12, §4.13, §7.16, §7.17, F2, F22, F23 |
| K3 | §1.3, §7.7, F7 |
| K4 | §7.18, §7.6, §6.8, §6.11, §4.4, §4.10, F4, F7, F12, F18, F19 |
| K13 | §7.10, §10.6, F4, F10, F12 |
| K17 | §7.18, F7, F12, F19 |

## 15. Doğrulanamayanlar

- **Klip fiyatları** koddaki kayıtlardan alındı; sağlayıcının bugünkü fiyat sayfası açılmadı. F12 panelde canlı tahmin kullanır, sayı gömmez.
- **ElevenLabs hazır ses örneği.** Sağlayıcının ses listesinde örnek adresi olduğu biliniyor ama bu depoda denenmedi. Bu yüzden Senaryo'da "Dinle" yalnız var olan kayıtla çalışır.
- **OmniRoute'un sağ ve sol yönü tutarlı çizip çizmeyeceği** denenmedi; canlı çağrı yasaktı. F6 yanlış yönü yakalayan denetim koyar.
- **Yönetmenin hareket notunu doğru sahnelere uygulayıp uygulamadığı** ancak gerçek ajanla görülür. F7 davranışı sahte ajanla denetler. Bu yüzden ücretli klipten önce liste gösterilir (K17).
- **OmniRoute'un gerçek ücreti** bilinmiyor; kodda "abonelik ya da kota tarafında" diye varsayılıyor (`packages/media-gateway/src/providers/omniroute.ts:37`).
- **Yönetmenin `sceneImages`'i iyi yerleştirip yerleştirmediği** ancak gerçek ajanla görülür. F12 sahte ajanla davranışı, kullanıcı ilk gerçek videoda sonucu görür.
- **Fazların tek oturuma sığması** tahmindir. Sığmayacağı bilinenlere bölme noktası yazıldı.
- **Tarayıcıdaki eski kalıcı yönlendirmeler** kullanıcının makinesinde önbellekte olabilir; F8 sorgu adlarını buna göre seçti ama gerçek tarayıcı profili denenmedi.
- **Karşılaştırma aracı ve örnek veri kökü** (F1) tasarlandı, denenmedi. Örnek kökte bağ (symlink) ile iş başlatmanın çalışacağı koddan okundu.
- Bu iş belge işidir: test, tip denetimi ve uygulama çalıştırılmadı.
