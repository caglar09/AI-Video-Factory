# Faz 2 — Oyun varlıkları

Durum: 2a, 2b ve 2c uygulandı. Kullanıcı kararları işlendi: motor bağımsız PNG + genel JSON atlas; motor adaptörü sonraya; varsayılan stil yok; stil kilidi veya kısa stil tarifi zorunlu; 256×256 ikon, varsayılan 2048×2048 ve en çok 4096×4096 tek sayfa, değiştirilebilir 2 px padding; chroma-key için iş başına değiştirilebilir magenta; otomatik QC sonrasında ve atlas dışa aktarımından önce zorunlu kullanıcı onayı.

## Amaç ve kapsam

Tek bir `game-asset` işiyle tutarlı stilde ikon/eşya/tile/UI görsel seti üretmek, şeffaf PNG'leri önizlemek ve genel JSON tanımlı atlas/sprite sheet olarak dışa aktarmak. Kabul hedefi: **30 ikonluk set tek komutla, tutarlı stilde, atlas olarak dışa aktarılır.** Mevcut MediaGateway `t2i` ve `i2i_multiref` kabiliyetleri kullanılır; iş akışı sağlayıcıdan bağımsızdır. Üretim testleri sahte gateway ve sahte ajan kullanır; gerçek API çağrısı yoktur.

Kapsam dışı: oyun motoru entegrasyonu (Unity/Godot), motor SDK'ları, oyun türüne özgü sanat yönetimi, animasyon klip üretimi, 3D model/ses ve ayrı ajan CLI görsel sağlayıcısına bağlanma. Motor adaptörü sonradan bağımsız dilim olabilir.

## Mimari ve veri modeli

`game-asset`, `works.ts` ortak iş kaydı, aşama kaydetme/resume, kilit, iptal ve USD tavanı kurallarını kullanır. Uygulanan aşamalar: `brief → prompt → generate → transparency → review → atlas → export`; `review` onayı hem inceleme kapısını hem atlas kapısını açar. QC uyarısı alan görseller inceleme sayfasında görünür; kullanıcı onayı bu öğeleri kabul eder ve `GameAssetItemState.userAccepted` alanına yazar. Kullanılabilir işlenmiş PNG'si olmayan, failed/unknown durumda olan ya da QC uyarısı kullanıcıca kabul edilmeyen öğeler adlarıyla atlas hatasında listelenir. Atlas ve export aşamaları `WorkState.approved.review` yoksa çalışmaz. Yeniden üretim/şeffaflık işleme/inceleme başlangıcı eski onayı ve atlas indirme işaretçilerini temizler. `photo.ts` ve `character-work.ts` yeniden kullanılabilir davranış/yardımcılar için referans alınır; bunlara oyun varlığı özel davranışı yüklenmez. Galeri mevcut item/blob depolamasını kullanır; blob silme/GC bu faza girmez.

Girdi şeması (Zod, kesin adlar 1a API kararı): `projectId`, kısa açıklama ve varlık adları, `assetType` (icon/item/tile/ui), `count` (1–30), stil talimatı veya kilit, isteğe bağlı onaylı `characterId`, ikon başına varyant/negatif talimatlar, ölçü hedefi, arka plan kaldırma modu, padding, atlas boyutu ve kullanıcı iş başına USD tavanı. Şu an 2b üretiminde `atlasName` kullanılmaz; atlas sözleşmesi 2c'de eklenir. Sınırlar şemada doğrulanır; provider/model seçimi giriş sözleşmesine bağlanmaz. Karakter kaydı ve onaylı kimlik/stil kilidi Faz 1 kayıtlarından yeniden kullanılır; taslak karakter veya onaylanmamış kart otomatik kimlik kaynağı sayılmaz.

Galeri öğeleri `source.kind=game-asset` ile proje/iş/aşamaya bağlanır; etiketler `game-asset`, indeks, tür, alfa/chroma-key sonucu ve QC kararını taşır. Kaynak görsel korunur; işlenmiş PNG ayrı öğe/blob olur ve `parentId` ile kaynağı gösterir. Atlas sheet ve preview galeriye `atlas:<atlasId>` etiketleriyle eklenir. Atlas çıktıları iş deposunda `atlas/<atlasId>/manifest.json`, `atlas/<atlasId>/sheet.png`, `atlas/<atlasId>/preview.png` anahtarlarıyla tutulur. Manifest TexturePacker JSONHash ve Phaser uyumlu `frames` eşlemesi (`frame`, `rotated`, `trimmed`, `spriteSourceSize`, `sourceSize`, `name`, `sourceGalleryId`) ile `meta` boyut/görsel alanlarını taşır. İsim sırası kod noktası sırasıyla sabitlenir; MaxRects best-short-side-fit döndürmesiz çalışır. Padding varsayılanı 2 px, extrusion varsayılanı 0'dır; sığmayan içerik yeni sayfa açmak yerine TR/EN `LocalizedError` üretir. Aynı onaylı kaynaklar ve ölçüler aynı manifest/sheet baytlarını üretir.

## Alfa ve kalite kontrolü

Öncelik sağlayıcının gerçek alfa PNG çıktısıdır. Desteklenmiyorsa opak düz renk zeminle üret, arka plan rengini/komşu pikselleri maskeleyerek chroma-key uygula, anti-aliased kenarları renk saçaklarından arındır ve alfa kanalını doğrula. Tek renk toleransı kontrollü olmalı; alfa kenarına yakın renk decontamination yapılmalı. Kaynak ve temizlenmiş önizleme kullanıcıya gösterilir. QC: PNG/ölçü doğrulama, boş/çok düşük alfa alanı, kenar halosu ve beklenmeyen arka plan denetimi; başarısız görsel review durumuna düşer, sessizce atlas'a girmez. Otomatik görsel sınıflandırma karar verici değildir; kullanıcı önizleme/onayı nihai kapıdır.

Atlas paketleme: sprite'ları deterministik ad sırasına koy; kenar boşluğu/padding ve isteğe bağlı extrude uygula; dikdörtgenleri MaxRects (best-short-side-fit) ile sabit sayfa genişliği/yüksekliği içinde yerleştir, döndürmeyi varsayılan kapat; sığmayan durumda yeni sayfa aç veya açık hata ver. İlk sürüm tek sayfa ve en fazla 4096×4096 atlas üretir; varsayılan sayfa 2048×2048'dir. JSON koordinatları piksel tabanlı ve TexturePacker/Phaser uyumlu genel alanlarla belgelenir. Yeniden üretimde aynı girdi aynı yerleşimi ve manifest'i verir.

## Studio ve CLI

Studio `/tools/game-asset` proje, stil tarifi/stil kilidi, onaylı karakter kimlik kartı, varlık adları/türü/adedi, zemin rengi ve ücretli görsel tavanını alır. Ayrı `/projects/<projectId>/works/<workId>` sayfası öğe durumunu, maliyet ve hatayı, kaynak/temizlenmiş PNG'yi iki zeminde ve açık retry/onay eylemlerini gösterir; inceleme onaylanınca atlas önizlemesi ile manifest/sheet/preview indirmeleri açılır. Ortak Galeri ve `/api/gallery?kind=` uç noktası tüm öğeleri, fotoğrafları, karakterleri veya oyun varlıklarını filtreler. API JSON'u `readJson` ile okur, project/work ID'lerini doğrular, 404/409 döndürür ve onay sırasında iş kilidini kontrol eder. CLI: `pnpm ys game-asset new <project-id> --asset-name "Potion" --style "pixel art" --max-cost-usd 2 --count 30 --dry-run`; tekrar üretim `pnpm ys game-asset run <project-id> <work-id> --retry-item 0`; onaylı atlası yerel klasöre indirmek `pnpm ys game-asset export <project-id> <work-id> [--output-dir atlas-klasörü]`. `--atlas-size` (en çok 4096), `--padding`, `--extrude` ayarları yeni işler için kullanılabilir. Dry-run provider sırasını/maliyet tahminini `MediaGateway.plan` ile gösterir ve iş/çağrı oluşturmaz.

## Maliyet ve tekrar güvenliği

Tavan Faz 1c kuralıyla aynı: yalnız ücretli görsel gideri sayılır, LLM giderleri hariç tutulup ayrı raporlanır (`ledger.spent` semantiği). Her öğe için kalıcı idempotency anahtarı iş kimliği + öğe indeksi + üretim girdisi özeti olur. Aşama her öğeden sonra kaydedilir; tamamlanmış öğeler retry'da atlanır. Provider sonucu belirsiz/submit edilmiş fakat yanıtı kaybolmuşsa otomatik tekrar ücret riski yaratacağından durum `submitted/unknown` olarak durur ve kullanıcı kararı ister; gizli retry yok. Başarısız bağımsız öğeler tekrar edilebilir, yalnız yeni ücretli deneme tavana karşı önceden kontrol edilir. Atlas paketleme ücretsiz/deterministik yeniden çalışır. Gerçek API ve ücretli kabul deneyi bu planın doğrulamasına dahil değildir.

## Bağımlılık kararı

Projede `sharp@0.35.5` zaten kurulu; 2b alfa decode/encode ve iki zemin önizleme çıktısında yeniden kullanır, yeni bağımlılık eklemez. Testlerde sabit PNG fikstürleri kullanılır; sağlayıcı çağrıları sahtedir. Atlas sprite sheet paketi 2c'de aynı bağımlılığı yeniden değerlendirebilir.

## PR dilimleri

| Dilim | Kapsam ve kabul ölçütü | Test stratejisi |
|---|---|---|
| 2a — İş sözleşmesi ve güvenlik | `game-asset` şeması/tür taslağı, maliyet tavanı, kalıcı öğe durumu ve idempotency; planned tür çalıştırılamaz. Mevcut video/photo davranışı değişmez. | Core şema geçerli/geçersiz örnekleri; fake store ile resume, kilit ve tavan; aynı anahtarda çift submit olmaması; hiçbir ağ/API yok. |
| 2b — Üretim ve alfa (tamamlandı) | Studio/CLI batch girdisi, gateway t2i/i2i_multiref kullanımı, onaylı karakter/stil kilidi, alfa temizleme/önizleme, QC incelemesi, iş sayfası ve onay kaydı. | Sahte gateway ile 1 ve 30 öğe, provider yok/hata/abort, alfa/chroma-key fikstürleri, retry/unknown billing; Studio API, client/server; gerçek API çağrısı yok. |
| 2c — Atlas, galeri ve dışa aktarma | Deterministik JSON atlas, sprite sheet, tür filtreli galeri, Studio/CLI indirme ve önizleme. Review onayı QC uyarılı öğeyi kullanıcıca kabul eder; failed/unknown veya PNG'si olmayan öğe adlarıyla durur. | Sabit dikdörtgen fixture'ları ile çakışmasız sınırlar, padding, sığmayan görsel, benzersiz frame adları ve tekrar üretimde aynı manifest; 30 ikon uçtan uca fake akışta 1 QC uyarılı öğe; galeri tür filtreleri; mevcut kayıtlar korunur. |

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

Tarihsel 2a sözleşmesi, 2b başlamadan önce `game-asset` kaydını `planned` bırakıyordu. 2b ile çalışma türü `ready` oldu; `runWork` artık `brief → prompt → generate → transparency → review → atlas → export` aşamalarını kilit altında yürütür. `GameAssetInput` şeması project iş girdisini doğrular: `styleLockId` veya boş olmayan `styleDescription` alanlarından tam biri zorunlu; `maxCostMicroUsd` pozitif mikro-dolar tam sayısıdır; `count` 1–30; ikon ölçüsü, 2048×2048 varsayılan atlas ve en fazla 4096×4096 sayfa boyutu yukarıdaki onaylı kararlardır. Tavan ücretli medya ledger kayıtlarından hesaplanır; LLM türü dışarıda kalır.

Kalıcı item kaydı iş JSON'unda `items` listesidir: `index`, istekten türetilmiş `idempotencyKey`, `status` (`pending | submitted | unknown | done | failed | review`), çıktı anahtarı ve ücretli görsel maliyeti saklanır. Anahtar `game-asset:<workId>:<index>:<canonical-request-hash>` biçimindedir. Gönderim öncesi `submitted` kaydedilir; belirsiz sonuç `unknown` olur ve açık yeniden deneme olmadan tekrar gönderilmez. Tamamlanan öğeler atlanır. Gateway tavanı ücretli medya defterine göre uygular; LLM harcaması tavana dahil değildir. Üretim akışında iş kilidi ve yeniden okuma `runWork` sorumluluğundadır.

`paidImageCostMicroUsd` yalnız gateway'in yanıtla döndürdüğü sonuçların maliyetidir; belirsiz denemelerin tahminleri yalnız ledger'da tutulur ve tavana sayılır. İptal gönderim sırasında gerçekleşirse sağlayıcının isteği alıp almadığı bilinmediğinden öğe `unknown` kalır; bu iptal için gateway ücret kaydı yazmaz.

## Kullanıcıya sorulacak kararlar

Bu dilim için açık kullanıcı kararı kalmadı.
