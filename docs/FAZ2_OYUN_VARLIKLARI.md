# Faz 2 — Oyun varlıkları

Durum: 2a uygulaması tamamlandı; 2b ve 2c bekliyor. Kullanıcı kararları işlendi: motor bağımsız PNG + genel JSON atlas; motor adaptörü sonraya; varsayılan stil yok; stil kilidi veya kısa stil tarifi zorunlu; 256×256 ikon, tek 2048×2048 sayfa, değiştirilebilir 2 px padding; chroma-key için iş başına değiştirilebilir magenta; otomatik QC sonrasında ve atlas dışa aktarımından önce zorunlu kullanıcı onayı.

## Amaç ve kapsam

Tek bir `game-asset` işiyle tutarlı stilde ikon/eşya/tile/UI görsel seti üretmek, şeffaf PNG'leri önizlemek ve genel JSON tanımlı atlas/sprite sheet olarak dışa aktarmak. Kabul hedefi: **30 ikonluk set tek komutla, tutarlı stilde, atlas olarak dışa aktarılır.** Mevcut MediaGateway `t2i` ve `i2i_multiref` kabiliyetleri kullanılır; iş akışı sağlayıcıdan bağımsızdır. Üretim testleri sahte gateway ve sahte ajan kullanır; gerçek API çağrısı yoktur.

Kapsam dışı: oyun motoru entegrasyonu (Unity/Godot), motor SDK'ları, oyun türüne özgü sanat yönetimi, animasyon klip üretimi, 3D model/ses ve ayrı ajan CLI görsel sağlayıcısına bağlanma. Motor adaptörü sonradan bağımsız dilim olabilir.

## Mimari ve veri modeli

`work-kinds.ts` içinde `game-asset` önce `planned`, dilimi hazır oldukça `ready` olur; yürütücü planned türleri reddetmeye devam etmelidir. `works.ts` ortak iş kaydı, aşama kaydetme/resume, kilit, iptal ve USD tavanı kurallarını kullanır. Önerilen aşamalar: `brief → prompt → generate → transparency → review → atlas → export`. `photo.ts` ve `character-work.ts` yeniden kullanılabilir davranış/yardımcılar için incelenir; bunlara oyun varlığı özel davranışı yüklenmez. Galeri mevcut item/blob depolamasını kullanır; blob silme/GC bu faza girmez.

Girdi şeması (Zod, kesin adlar 1a API kararı): `projectId`, kısa açıklama ve varlık adları, `assetType` (icon/item/tile/ui), `count` (1–30), stil talimatı veya kilit, isteğe bağlı onaylı `characterId`, ikon başına varyant/negatif talimatlar, ölçü hedefi, arka plan kaldırma modu, atlas adı ve kullanıcı iş başına USD tavanı. Sınırlar şemada doğrulanır; provider/model seçimi giriş sözleşmesine bağlanmaz. Karakter kaydı ve onaylı kimlik/stil kilidi Faz 1 kayıtlarından yeniden kullanılır; taslak karakter veya onaylanmamış kart otomatik kimlik kaynağı sayılmaz.

Galeri etiketleri: `kind=game-asset`, proje, iş, `assetType`, varlık adı/indeksi, karakter kimliği (varsa), stil kilidi kimliği, şeffaflık durumu, atlas kimliği ve üretim/inceleme durumu. Öğe prompt/provider/ölçü/ebeveyn ve iş indeksini taşır. Atlas çıktısı iş deposunda `atlas/<atlasId>/manifest.json`, `atlas/<atlasId>/sheet.png`, `atlas/<atlasId>/preview.png`; manifest her sprite için ad, x/y, genişlik/yükseklik ve kaynak galeri kimliğini tutar. Anahtarlar sabit/tekrar üretilebilir olmalı.

## Alfa ve kalite kontrolü

Öncelik sağlayıcının gerçek alfa PNG çıktısıdır. Desteklenmiyorsa opak düz renk zeminle üret, arka plan rengini/komşu pikselleri maskeleyerek chroma-key uygula, anti-aliased kenarları renk saçaklarından arındır ve alfa kanalını doğrula. Tek renk toleransı kontrollü olmalı; alfa kenarına yakın renk decontamination yapılmalı. Kaynak ve temizlenmiş önizleme kullanıcıya gösterilir. QC: PNG/ölçü doğrulama, boş/çok düşük alfa alanı, kenar halosu ve beklenmeyen arka plan denetimi; başarısız görsel review durumuna düşer, sessizce atlas'a girmez. Otomatik görsel sınıflandırma karar verici değildir; kullanıcı önizleme/onayı nihai kapıdır.

Atlas paketleme: sprite'ları deterministik ad sırasına koy; kenar boşluğu/padding ve isteğe bağlı extrude uygula; dikdörtgenleri MaxRects (best-short-side-fit) ile sabit sayfa genişliği/yüksekliği içinde yerleştir, döndürmeyi varsayılan kapat; sığmayan durumda yeni sayfa aç veya açık hata ver. İlk sürüm tek sayfa kabul ölçütüne göre tek atlas üretir; sayfa sınırı kullanıcı kararıdır. JSON koordinatları piksel tabanlı ve TexturePacker/Phaser uyumlu genel alanlarla belgelenir. Yeniden üretimde aynı girdi aynı yerleşimi ve manifest'i verir.

## Studio ve CLI

Studio `/tools/[kind]` altında proje, stil kilidi/karakter, varlık listesi ve adet, boyut, tavan, şeffaflık/atlas seçenekleri tek formda seçilir. Önizleme iki aşamalı: üretilen şeffaf sprite'lar; ardından atlas sayfası/manifest. Her öğenin durumu, maliyet, hata ve yeniden deneme görünür; kısmi başarı korunur. CLI önerisi: `pnpm ys game-asset --project <id> --manifest <file> --style-lock <id> --max-cost-usd <n> --export atlas`; kesin bayraklar dilim 1a'da kararlaştırılır. Önce dry-run/maliyet tahmini sunulur; üretim komutu açıkça çalıştırılınca tavan aşımı engellenir.

## Maliyet ve tekrar güvenliği

Tavan Faz 1c kuralıyla aynı: yalnız ücretli görsel gideri sayılır, LLM giderleri hariç tutulup ayrı raporlanır (`ledger.spent` semantiği). Her öğe için kalıcı idempotency anahtarı iş kimliği + öğe indeksi + üretim girdisi özeti olur. Aşama her öğeden sonra kaydedilir; tamamlanmış öğeler retry'da atlanır. Provider sonucu belirsiz/submit edilmiş fakat yanıtı kaybolmuşsa otomatik tekrar ücret riski yaratacağından durum `submitted/unknown` olarak durur ve kullanıcı kararı ister; gizli retry yok. Başarısız bağımsız öğeler tekrar edilebilir, yalnız yeni ücretli deneme tavana karşı önceden kontrol edilir. Atlas paketleme ücretsiz/deterministik yeniden çalışır. Gerçek API ve ücretli kabul deneyi bu planın doğrulamasına dahil değildir.

## Bağımlılık kararı

İlk dilimde mevcut bağımlılıklarla PNG okuma/yazma olanağı incelensin. Piksel düzeyinde alfa/atlas işlemi için `sharp` gerekiyorsa uygulamadan hemen önce npm registry'deki güncel sürüm doğrulanıp tam sürüm (aralık değil) sabitlensin; gerekçe: PNG decode/encode, alfa işleme ve performanslı sprite-sheet oluşturma. Bu doküman sürüm numarası uydurmaz; bu turda paket eklenmez. Mevcut testlerde sharp mock/fake sınırında tutulur.

## PR dilimleri

| Dilim | Kapsam ve kabul ölçütü | Test stratejisi |
|---|---|---|
| 2a — İş sözleşmesi ve güvenlik | `game-asset` şeması/tür taslağı, maliyet tavanı, kalıcı öğe durumu ve idempotency; planned tür çalıştırılamaz. Mevcut video/photo davranışı değişmez. | Core şema geçerli/geçersiz örnekleri; fake store ile resume, kilit ve tavan; aynı anahtarda çift submit olmaması; hiçbir ağ/API yok. |
| 2b — Üretim ve alfa | Studio/CLI batch girdisi, gateway t2i/i2i_multiref kullanımı, karakter/stil kilidi, alfa temizleme/önizleme ve kısmi hata. | Fake gateway/agent ile 1 ve 30 öğe, provider yok/hata/abort, sahte gerçek alfa ve chroma-key kenar fikstürleri, retry/unknown billing; API çağrısı yok. |
| 2c — Atlas, galeri ve dışa aktarma | Deterministik JSON atlas, sprite sheet, galeri etiketleri ve Studio/CLI indirme/önizlemesi. | Sabit dikdörtgen fixture'ları ile çakışmasız sınırlar, padding, sığmayan görsel, tekrar üretimde aynı manifest; 30 ikon uçtan uca fake akış; mevcut galeri kayıtları korunur. |

Her dilim Faz 1'in ardışık 1a/1b/1c inceleme düzenini izler: küçük PR, bağımsız kabul, önceki arayüz kararlı olmadan sonraki dilime geçmeme. Depo kuralı uyarınca typecheck/test ve %100 coverage hedefi uygulanır; mock kalite kanıtı gerçek görsel kalite kanıtı değildir.

## Riskler

- Sahte/yanlış alfa, saçak veya ince detay kaybı: iki zemin rengiyle önizleme, kenar fikstürü ve insan onayı.
- Batch kısmi hatası ya da retry'da yinelenen ücret: öğe başına idempotency ve belirsiz submit'te fail-closed duruş.
- Stil tutarsızlığı: onaylı karakter kaydı/stil kilidi sabit referans; prompt'lar öğeye özgü varyasyonla sınırlandırılır.
- Çok büyük atlas veya format uyuşmazlığı: piksel sınırları, sayfa davranışı ve JSON alanları açık; motor adaptörü ertelenir.
- Yeni raster bağımlılığının native/CI yükü: sürüm ve lisans/kurulum doğrulaması 2b öncesi yapılır; gerekmezse eklenmez.

## Kesinleşen kararlar

Kullanıcı kararları: motor bağımsız çekirdek; stil kaynağı her işte zorunlu; kabul boyutları 256×256 / 2048×2048 tek sayfa / 2 px padding (formda değiştirilebilir); magenta chroma-key fallback ve iş başına renk seçimi; atlas dışa aktarımı öncesi kullanıcı onayı zorunlu.

## 2a kapsamı ve veri sözleşmesi

2a, mevcut `game-asset` kaydını `planned` bırakır; `runWork` bunu çalıştırmaya devam etmez. `GameAssetInput` şeması project iş girdisini doğrular: `styleLockId` veya boş olmayan `styleDescription` alanlarından tam biri zorunlu; `maxCostMicroUsd` pozitif mikro-dolar tam sayısıdır; `count` 1–30; ikon ölçüsü ve atlas/padding varsayılanları yukarıdaki onaylı kararlardır. Tavan ücretli medya ledger kayıtlarından hesaplanır; LLM türü dışarıda kalır.

Kalıcı item kaydı iş JSON'unda `items` listesidir: `index`, istekten türetilmiş `idempotencyKey`, `status` (`pending | submitted | unknown | done | failed`), çıktı anahtarı ve ücretli görsel maliyeti saklanır. Anahtar `game-asset:<workId>:<index>:<canonical-request-hash>` biçimindedir. Gönderim öncesi `submitted` kaydedilir; belirsiz sonuç `unknown` olur ve açık yeniden deneme olmadan tekrar gönderilmez. Tamamlanan öğeler atlanır. `runGameAssetItems` aşama yürütücüsüdür; `game-asset` planned kaldığından `runWork` üretimi 2b'ye kadar reddeder. Gateway tavanı ücretli medya defterine göre uygular; LLM harcaması tavana dahil değildir. Üretim akışında iş kilidi ve yeniden okuma `runWork` sorumluluğundadır.

`paidImageCostMicroUsd` yalnız gateway'in yanıtla döndürdüğü sonuçların maliyetidir; belirsiz denemelerin tahminleri yalnız ledger'da tutulur ve tavana sayılır. İptal gönderim sırasında gerçekleşirse sağlayıcının isteği alıp almadığı bilinmediğinden öğe `unknown` kalır; bu iptal için gateway ücret kaydı yazmaz.

## Kullanıcıya sorulacak kararlar

Bu dilim için açık kullanıcı kararı kalmadı.
