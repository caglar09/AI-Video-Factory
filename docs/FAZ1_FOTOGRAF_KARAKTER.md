# Medya Stüdyosu Faz 1: Fotoğraf ve karakter kaydı

Durum: plan onaylandı; uygulama 1a dilimiyle sınırlı (3 Aralık 2026).

Onaylar: üç ardışık PR; `library/characters/<id>/...` anahtarları; bankadan `libraryIdOf(key)` adaptasyonu ve legacy kaydı değiştirmeme; OmniRoute i2i `verified: false` ve kapalı; gerçek deneme harcama tavanı 1c'de ayrıca belirlenecek; 10 istem ölçütü mock akış testi ve kullanıcının gerçek görsel kabulü olarak ayrı kanıtlanacak.

Üst plan: [`MEDYA_STUDYOSU_PLANI.md`](MEDYA_STUDYOSU_PLANI.md). Faz 0 kararı: [`IS_TURU_KATMANI.md`](IS_TURU_KATMANI.md).

## Hedef ve sınırlar

Fotoğraf üretimini ve ortak karakter kaydını `work` katmanında üretilebilir hale getirmek. Tek görsel, varyasyon, toplu üretim, istem iyileştirme, stil kilidi, oran/boyut ön ayarları ve galeri kapsamdadır. Karakter aracı ortak kayıttan türeyen karakter oluşturur; ön/yan/arka, ifade ve poz referanslarını kimlik kartında toplar. Fotoğraf çıktısı kartla karşılaştırılır ve `QUALITY_GATE` benzeri eşik altında kaldığında sınırlı sayıda yeniden denenir.

Korunacaklar: video hattı ve video kilidinin davranışı; `EpisodePipeline`, mevcut `STAGES`/`GATES`, video varlıklarının kaydı ve mevcut CLI akışı. Değişiklik `packages/pipeline/src/works.ts` iş yürütücüsü sınırında kalır. Dış sağlayıcı, Claude, render ve gerçek OmniRoute çağrısı bu tasarım turunda yapılmaz; `.env` değiştirilmez; commit/push yapılmaz.

## Dilimleme önerisi

Üç ardışık PR önerilir. Faz 1 tek PR için çok geniş: depo/lock kuralları, API/gateway, UI ve görsel kalite döngüsü ayrı ayrı doğrulanmalı; 1b ve 1c ancak önceki dilimin kararlı arayüzlerine bağlanır.

| PR | İçerik | Bitiş kapısı |
| --- | --- | --- |
| **1a — İş güvenliği ve karakter kaydı** | `lock.ts` anahtar genellemesi ve `runWork` kilidi; `planned` engeli; `createWork` proje varlık kontrolü; shared character şeması, bankadan adaptör ve karakter yönetimi/CLI'nin temel CRUD'u. | Mevcut video kilidinin anahtarı ve kilit davranışı aynı; planned işler hiç aşama çalıştırmıyor; yalnız geçerli projeye iş açılıyor; onaylı bank karakteri ortak kayıtta listeleniyor. |
| **1b — Fotoğraf aracı ve galeri** | `photo` türünü `ready` yap; tek görsel, varyasyon/toplu üretim, istem iyileştirme, stil kilidi, ön ayarlar, iş API/CLI ve Studio fotoğraf formu/galerisi. | Mock gateway ile bir ve çok görselli işler tamamlanıyor, her çıktı için galeri öğesi var, proje/iş filtreleri doğru. |
| **1c — Kimlik kartı ve kalite kapısı** | Karakter kimlik kartı üretim akışı, kart editörü/önizlemesi, fotoğraf çıktı puanlaması ve sınırlı yeniden deneme; OmniRoute i2i mock adaptörü ve ayrı izinli gerçek deney adımı. | Kartlı aynı karakter için 10 farklı fotoğraf istemi kalite kapısını geçiyor; gerçek i2i doğrulanmadıysa `verified: false` kalıyor. |

1a'nın karakter kaydı yalnız mevcut bankadaki onaylı karakterleri adapte eder; çoklu görünüş üretimini 1c'ye bırakır. Böylece 1b, karakter anahtarını ve galeri şemasını tüketebilir. 1b olmadan fotoğraf üretimi/gallery bağları yoktur; 1c kalite döngüsü üretim işini genişletir, bu nedenle en son gelir.

## Mevcut mimariye uyum

- `WORK_KIND_DRAFTS` şu an `photo: brief → prompt → generate → review`, `character: brief → identity → references → generate → review` olarak tanımlı; tüm yeni türler `planned`. `runWork` ise `WORK_KINDS` kontrolünden sonra tür durumunu kontrol etmiyor. 1a'da `ready` tür şartı yürütücüde fail-closed olmalı.
- `ProjectRepo.createWork` kimliği doğruluyor fakat `project.json` varlığını kontrol etmiyor. Önce `get(projectId)` ile kontrol edilmeli; bulunamazsa iş kaydı yazılmamalı.
- `packages/pipeline/src/lock.ts` `acquireLock(store, id)` ile `episodes/<id>/run.lock.json` anahtarını `lockKey(id)` içinde türetiyor; 14 mevcut çağrı var. `acquireLockForKey(store, id, key)` iç yardımcısıyla genelleme yapılır. Eski dış fonksiyon aynı `lockKey(id)` ve aynı CAS, ölü süreç, tekrar deneme, token ile bırakma akışına delege eder. `runWork` proje/işe özel `projects/<projectId>/works/<workId>/lock` anahtarını kullanır; her `runWork` çağrısında kilit alıp `finally` içinde bırakır.
- Galeri zaten `gallery/items/<id>.json` ve `gallery/blobs/<sha256>.<ext>` kullanıyor; `addGalleryItem` içerik tekrarını blob'da önlüyor. Proje silme öğe kayıtlarını temizliyor ancak ortak blob'u tutuyor. Bu fazda blob silme eklenmemeli; GC algoritması 1a tasarımında kayıt altına alınmalı, uygulanması güvenli referans tarama ve kuru çalıştırma eşiği kararlaştırılınca ayrı iş olmalı.
- `packages/media-gateway` isteklerinde `refs` ve sağlayıcı `capabilities`/`limits.maxRefs` desteği gateway seçiminde zaten hesaba katılıyor. Ancak bu, OmniRoute'un referanslı üretimi desteklediğini kanıtlamıyor.
- Video hattındaki mevcut `designAsset`/`gateCheck`, `asset-guess`, `asset-gate`, `QUALITY_GATE` çizim kontrolü ve `maxDraws=3` politikası desen olarak incelenecek; bu yöntemler fotoğraf modülüne bağımlılık olarak bağlanmayacak ve video davranışı değiştirilmeyecek.

## Veri şemaları ve anahtarlar

Şemalar `packages/core/src/` içinde Zod ile doğrulanır, `packages/core/src/index.ts` üzerinden dışa açılır. Alan isimleri uygulama öncesi onaylanacak tasarım önerisidir.

### Ortak karakter kaydı

`SharedCharacter` (ör. `packages/core/src/characters.ts`):

```ts
{
  id: string;                 // mevcut bankadan geliyorsa libraryIdOf(key), yeni ise UUID
  name: string;
  description: string;
  distinctive: string[];      // saç, yüz, kıyafet, renk ve değişmez aksesuarlar
  stylePack?: string;
  artStyle?: string;
  lineStyle?: string;
  source: { type: "bank" | "studio"; key?: string };
  referenceItemIds: string[]; // galerideki onaylı kaynak/kimlik görselleri
  identityCardId?: string;
  createdAt?: string;         // legacy bankadan sanal adaptasyonda tarih yok; kalıcı Studio kaydı ikisini yazar
  updatedAt?: string;
}
```

Bankadan adaptör yalnız `listLibraryCharacters`'ın kabul ettiği, kalite kontrolünü geçmiş ve insan tarafından reddedilmemiş karakterleri dönüştürür. Karakter kartı ayrı tutulur; eski `VectorAssetMeta.identity` kaydı göç sırasında silinmez veya yeniden yazılmaz. Paylaşılan kayıt anahtarı: `library/characters/<characterId>/character.json`.

### Kimlik kartı

`CharacterIdentityCard`:

```ts
{
  id: string;
  characterId: string;
  views: { front?: string; side?: string; back?: string }; // GalleryItem id
  expressions: Array<{ id: string; label: string; itemId: string }>;
  poses: Array<{ id: string; label: string; itemId: string }>;
  status: "draft" | "ready";
  createdAt: string;
  updatedAt: string;
}
```

Fotoğraf işinin girdisinde `characterId?`, metin kimliği, `styleLock?`, `aspectRatio`, boyut ön ayarı, `count` ve kaynak `refs` bulunur. Her çıktı mevcut `GalleryItem` alanlarıyla yazılır; `source.kind` tür, proje, iş ve `generate` aşamasını; `characterIds` ortak karakter kimliğini; `parentId` varyasyon kökenini taşır. Yeni bir galeri blob şeması önerilmez. Kimlik kartı anahtarı: `library/characters/<characterId>/identity-card.json`.

### Store anahtarları

| Anahtar | İçerik |
| --- | --- |
| `projects/<projectId>/project.json` | Mevcut `Project` |
| `projects/<projectId>/works/<workId>/state.json` | Mevcut `WorkState`; JSON girdisinde prompt, stil, çıktı sayısı ve karakter bağlantısı |
| `projects/<projectId>/works/<workId>/lock` | `runWork` kilit CAS kaydı |
| `library/characters/<characterId>/character.json` | Paylaşılan karakter kaydı |
| `library/characters/<characterId>/identity-card.json` | Görünüş/ifade/poz kayıtları |
| `gallery/items/<itemId>.json`, `gallery/blobs/<sha256>.<ext>` | Var olan ortak galeri ve blob anahtarları |

`lock` anahtarı gerçek uygulama öncesi `lockKey` formatı ve `AssetStore.compareAndSwap` sözleşmesiyle eşleştirilecek; yukarıdaki yol önerilen scope'tur. Silme GC'si tüm gallery item kayıtları ve karakter kartı referanslarını taramadan blob silmemelidir. Sahipsiz blob'lar için rapor/kuru çalışma ve sonra silme ayrı karar kapısıdır.

## Aşama listeleri ve yürütme

| Tür | Aşamalar | Davranış |
| --- | --- | --- |
| `photo` | `brief → prompt → generate → review` | `prompt`: gerekirse iyileştir; `generate`: gateway üretimi ve karakter kartı seçildiyse referanslı kalite kapısı; geçmeyen çıktıyı `QUALITY_GATE.maxDraws` ile sınırla; `review`: çıktıların galeriye bağını doğrula. Her iş kullanıcı USD medya tavanı ister. |
| `character` | `brief → identity → references → generate → review` | `identity`: taslak kimlik kartını hazırla; `references`: ortak ve kart referanslarını yükle; `generate`: 3 görünüş, 4 ifade, 4 poz üretip kapıdan geçir; `review`: kartı taslak tut, yalnız açık Stüdyo onayıyla `ready` yap. |

Sıralı listeyi `work-kinds.ts` authoritative hale getirir. Stage fonksiyonları `WorkModule` içinde; her başarı/hata sonrası kayıt ve `from` ile aşağı akış `done` silme Faz 0 davranışına uygun kalır. İnsan onayı mevcut `approved`/`waitingFor` alanları ve `gates` ile ifade edilir. `status: ready` yalnız modül ve sahne bileşenleri gelince işaretlenir. Varyasyon ve toplu sayım aynı photo work'ünde `count`/`parentId` ile temsil edilir; her görsel ayrı gallery item olur.

## Dosya dosya değişiklik planı

| Dosya | Planlanan değişiklik |
| --- | --- |
| `packages/pipeline/src/lock.ts` | İç key-parametreli acquire fonksiyonu; `acquireLock` eski key üretimini koruyarak delege eder. Video çağıranlarının API'si ve anahtar davranışı değişmez. |
| `packages/pipeline/src/works.ts` | `createWork` proje varlık kontrolü; `runWork` `ready`-only koruması ve iş kilidi; ortak karakter kayıt okuma/yazma ve galeri bağlantısı için küçük saf repo yardımcıları. |
| `packages/core/src/work-kinds.ts` | `photo` ve 1c sonunda `character` `ready`; mevcut stage adları korunur; henüz hazır olmayan türler `planned` kalır. |
| `packages/core/src/characters.ts` (yeni) | `SharedCharacter`, `CharacterIdentityCard` Zod şemaları ve tipleri. |
| `packages/core/src/rules.ts` | Fotoğraf kalite kapısı mevcut `QUALITY_GATE` eşiklerini ve `maxDraws` değerini kullanır; yeni eşik kodu eklenmez. `limbsMin` yalnız puan dönerse uygulanır. |
| `packages/media-gateway/src/providers/omniroute.ts` | `i2i_multiref` `/v1/images/edits` multipart mock adapter'ı; `verified: false`; yalnız `OMNIROUTE_I2I_ENABLED=1` ile açıkça kaydedilir, varsayılan kapalıdır. Gerçek çağrı yoktur. |
| `packages/media-gateway/src/schemas.ts`, `gateway.ts`, `pricing.ts`, sağlayıcı konfigürasyonu | Gerekirse capability literal'i ve refs hash/billing/caching davranışı; yalnız gateway sözleşmesi destekliyorsa. `refs` cache hash'ine dahil ve dosyalar büyükse boyut/format limiti. Dosya adları yerel repo incelemesinde teyit edilmeli. |
| `packages/pipeline/src/photo.ts` (yeni) | Fotoğraf için saf stage/module kurucusu; prompt, gateway generation, gallery item ekleme ve gate/retry orchestration. Video pipeline'a import veya dispatch yok. |
| `packages/pipeline/src/character-work.ts` (yeni) | Character work stages; banka adaptörü ve kimlik kartı referanslarını kullanır. |
| `packages/pipeline/src/library.ts` | Mevcut `LibraryCharacter`/`listLibraryCharacters`/`bankChoice` davranışını değiştirmeden ortak kayıt için adaptör; eski karakter kaydı geriye uyumlu kalır. |
| `packages/pipeline/src/light.ts`, `packages/core/src/index.ts`, `packages/pipeline/src/index.ts` | Yeni şema/modül dışa açılımları; video export yüzeyi genişletilmez. |
| `apps/cli/src/index.ts`, `apps/cli/src/photo.ts` (yeni), `apps/cli/src/character.ts` (yeni) | `photo`, `character` alt komutları ve test edilebilir dispatch; CLI `runWork`/store/gateway/agent settings'i kullanır. |
| `apps/studio/src/app/tools/page.tsx`, `apps/studio/src/app/tools/[kind]/page.tsx` | `ready` araçları action'a bağlama; mevcut generic tools catalog pattern'i korunur. |
| `apps/studio/src/app/tools/photo/page.tsx` (yeni) | Fotoğraf formu: prompt, karakter seçici, stil kilidi, varyasyon/toplu sayı, oran/boyut, üretim durumu ve çıktı eylemleri. |
| `apps/studio/src/app/characters/page.tsx` ve karakter detay bileşeni (yeni) | Bankadan/Studio'dan karakter listesi, kayıt düzenleme, kimlik kartı görünümleri ve onay durumu. |
| `apps/studio/src/app/gallery/page.tsx` (yeni) | Ortak `listGallery` kaynağıyla filtreli galeri; proje, iş türü, karakter filtresi ve preview. |
| `apps/studio/src/app/api/characters/`, `apps/studio/src/app/api/gallery/`, `apps/studio/src/app/api/works/` (yeni endpoint grupları) | Şema doğrulamalı CRUD, iş başlatma/durum okuma, gallery öğe/asset erişimi. API gövdesinde kullanıcıdan gelen project/work/character kimlikleri doğrulanır. |
| `apps/studio/src/lib/i18n.ts` | Her yeni görünür string için TR+EN anahtarlar (`tools.*`, `work.*`, `character.*`, `photo.*`, `gallery.*`, `err.*`). |
| ilgili `*.test.ts` dosyaları | Her işlev/test edilen dosya için %100 statement/branch/function/line coverage. Mock gateway, mock agent ve temporary AssetStore only. |

Studio ekran adları/yolları tasarım önerisidir; mevcut `apps/studio/src/app/tools` sayfalarının server/client boundary'si, nav ve route convention'i implementation PR'den önce graph/read-through ile kesinleştirilmelidir.

## Studio akışları

1. **Araçlar → Fotoğraf:** proje seç/oluştur; prompt gir; isteğe bağlı karakter ve kimlik kartı seç; stil kilidini aç/kapat; oran ve boyutu seç; tek/varyasyon/toplu üretim sayısını belirle; istemi gör/düzenle; üret; gallery'de sonuçları karşılaştır ve varyasyon için kaynak seç.
2. **Karakterler:** bankadan kayıt ekle veya yeni karakter kaydı oluştur; değişmez ayırt edici özellikleri onayla; kimlik kartı setini üret; görünüş, ifade, poz karelerini tek tek onayla; hazır kartı fotoğraf formunda seç.
3. **Galeri:** varsayılan en yeni; proje/tür/karakter filtreleri; her karta prompt, provider, oran/boyut ve parent varyasyon kaydı; detayda görüntü ve yeniden kullanım aksiyonları.

Üretim durumu ve hataları görünür olmalı. Çoklu üretimde tek çıktı hatası diğer tamamlanan çıktıları kaybetmemeli; iş kaydı her aşamadan sonra kaydedilir. Kullanıcı onayı olmadan galeri/karakter görseli silinmez.

## CLI komut önerisi

Yeni komutlar mevcut CLI isimlerine uysun; kesin flag isimleri 1a/1b API kararıdır:

```text
pnpm ys photo --project <projectId> --prompt "..." [--character <id>] [--style-lock] [--aspect 1:1] [--size medium] [--count 1]
pnpm ys photo --project <projectId> --prompt "..." --ref <file> [--ref <file>]
pnpm ys photo show <workId>
pnpm ys character list
pnpm ys character create --project <projectId> --name "..." --desc "..."
pnpm ys character show <characterId>
pnpm ys character card <characterId> [--only identity|references|generate|review]
pnpm ys gallery [--project <projectId>] [--kind photo] [--character <id>]
```

Hiçbir gerçek üretim komutu kendiliğinden maliyetsiz sayılmaz. İlk denemede mevcut `ys image` komutu kullanılabilir; tekrarlanan `--ref` girdilerini `i2i_multiref` isteğine dönüştürüyor. Fotoğraf work/galeri entegrasyonu sonrasında `ys photo` bunun work katmanı sarmalayıcısı olur.

## OmniRoute i2i: deneme tasarımı ve izin sınırı

**Codex CLI:** `YS_IMAGE_CLI=codex` ile açılan, henüz gerçek çağrıyla doğrulanmamış sağlayıcı `i2i_multiref` için en fazla dört PNG/JPEG referansı kabul eder; abonelik kotasını kullanır.

**Kod kanıtı:** Mevcut `ys image` CLI tekrar edilen `--ref` değerlerini `i2i_multiref` isteğine çeviriyor; fakat mevcut `OmniRouteImageAdapter` yalnız `t2i` kabiliyetini ilan ediyor ve JSON `POST /v1/images/generations` yapıyor. Gateway `refs` ve `maxRefs` ile provider uygunluğunu hesaba katıyor. Bu worktree'de `pnpm ys plan --cap i2i_multiref` sonucu “Uygun sağlayıcı yok.”; `pnpm ys plan --cap t2i` de aynı sonucu verdi (sağlayıcı yapılandırması bulunmadığı için). OmniRoute image edit endpoint/model desteği yerel kaynakta doğrulanmış değil.

**Mock'lu uygulama tasarımı:**

1. Mevcut `Capability` değerlerini teyit et; `i2i_multiref` yoksa ekle. `GenerationRequest.refs` mevcut ref modelini kullanmalı ve ref bytes gateway adapter'a aktarılmalı.
2. OmniRoute'ta yalnızca API gerçekten OpenAI-compatible ise `POST /v1/images/edits` `multipart/form-data` seçeneğini dene. `model`, `prompt`, her `image[]` veya sağlayıcının istediği `image` alanı, `size` ve destekleniyorsa `n` multipart formuna girer; `Content-Type` header'ını elle belirleme, `FormData` boundary'yi fetch üretir. Endpoint, alan adları ve çoklu referans desteği doğrulanmamış varsayımlardır.
3. Mock `ctx.fetch` testinde URL, method, form alanları, ref sayısı/bytes, signal, response base64/URL, boş/hatalı cevap ve error parse test edilir. Gerçek ağ kullanılmaz.
4. Adapter `i2i_multiref` capability'yi ve sağlayıcı başına `maxRefs` değerini yalnız mock sözleşmesi eklendikten sonra ilan etsin; `verified: false` metadata/registry durumunda kalsın. `verified` olması için ayrıca kullanıcının açık onayıyla gerçek bir kontrollü deney ve sonuç gözden geçirme gerekir.

**Gelecekteki cost check** (şu an provider listesi boş olduğundan çalıştırılınca `Uygun sağlayıcı yok.` döner; yapılandırılmış/etkin provider varsa router tahminini gösterir):

```bash
pnpm ys plan --cap i2i_multiref --prompt "same character, waist-up portrait in a sunlit cafe" --ref <identity-front.png> --ref <identity-side.png> --aspect 1:1 --quality draft --provider omniroute:<model>
```

Gerçek deneme için mevcut CLI komutu (provider/model, gerçek dosya yolları ve toplam maliyet tavanı seçilip kullanıcı tarafından onaylandıktan sonra):

```bash
pnpm ys image --prompt "same character, waist-up portrait in a sunlit cafe" --ref <identity-front.png> --ref <identity-side.png> --aspect 1:1 --quality draft --provider omniroute:<model>
```

Bu komut **şimdi çalıştırılmayacak**. `pnpm ys plan` mevcut konfigürasyonda tahmin vermediğinden bu plan için dürüst sayısal maliyet tahmini yoktur. Gerçek deneme öncesi provider/model fiyatı ve tahmini, `--count 1` sınırı, toplam harcama tavanı ve cache durumu plan çıktısıyla teyit edilmeli; kullanıcıdan bu deney ve harcama tavanı için açık izin alınmalıdır. Kapalı/yanlış endpoint'i tekrarlı denemek ücret veya belirsiz faturalama yaratabilir.

## Ajan ve sağlayıcı seçimi

| İş | Mevcut `AGENT_ROLES` önerisi | Tier | Gerekçe |
| --- | --- | --- | --- |
| Prompt iyileştirme | Mevcut `art-director`; yeni rol gerekirse `photo-prompt-editor` ekleme kararı sonraya | `fast` | Stil/kompozisyon yönergesi; tek metin çıktısı. Ajan görüntü üretmez. Kullanıcı ham ve iyileştirilmiş prompt'u görüp değiştirebilir. |
| İlk kör tanıma | `asset-guess` | `cheap` | Adı ve hedef kimliği göstermeden çıkan görselin ne olarak okunduğunu ölçen mevcut kalıp. |
| Kimlik kartıyla kalite karşılaştırma | `asset-gate` | `cheap` başlangıç | Mevcut rol skor/defect üretiyor ve referans görselleri kabul eden gate pattern'i var. Yeni photo gate prompt/schema çok-modlu karşılaştırmayı doğrulamalı. Ucuz modelde kararsızlık eşiği/fixture varsa, kullanıcı seçimiyle `fast` tier'e yükseltme; varsayılan otomatik upgrade yok. |
| Karakter görsel seti tasarımı | `vector-designer:character` yalnız SVG karakter kaynağında; raster kimlik kartı üretecek `asset-gate`/media provider | `creative` (SVG için), provider tier policy (raster için) | Ajan/provider ayrımı korunur; üretim sağlayıcısı kullanıcı seçimine/taban ayarına göre gateway'den gelir. |

`AGENT_ROLES` mevcut map'te `art-director: fast`, `asset-guess: cheap`, `asset-gate: cheap`, `vector-designer:character: creative` olarak tanımlı. Faz 1 yeni role gerek olmadıkça role tablosu büyütmez. Provider seçimi gateway'deki `Capability`, quality, aspect ratio, maxRefs, maliyet ve kullanıcının provider tercihinden geçer; hiçbir gerçek API varsayılan testte çağrılmaz.

## Riskler, doğrulama ve %100 kapsama

| Risk | Önlem / kanıt |
| --- | --- |
| Faz 0 PR #8 henüz merge bekliyor | Bu dal `feat/media-studio-phase0` tabanı üzerine. Her ardışık PR, #8 `origin/main`'e merge olduktan sonra main üzerine rebase edilmeli; rebase öncesi video/lock diff'i ve tests yeniden incelenmeli. |
| Ortak karakter kaydı eski `VectorAssetMeta.identity` ile ayrışır | Banka adaptörü eski kaydı canonical kaynak kabul eder; mevcut SVG/meta anahtarını değiştirmez. Başarılı/ret/insan override durumları ve eski kayıtlar test edilir. |
| Kimlik kartı üretilen görseller karakteri tutarlı göstermeyebilir | Her kart öğesi ayrı onaylanır; düşük skor `draft` tutar; 10 farklı prompt acceptance benchmark'ı başarısızsa Faz 1 tamamlandı sayılmaz. |
| i2i API endpointi/çoklu referans desteği belirsiz | `verified: false`; mock unit testleri ile sınır çizilir; gerçek çağrı için kullanıcı izni gerekir. T2I/text-identity fallback çalışır. |
| Batch tekrarları maliyeti yükseltir | `count`, retry ve toplam bütçe sayacı `QUALITY_GATE` üst sınırıyla sınırlı; tek provider hatasında belirsiz billed state ise gateway mevcut `SubmittedJobError` kuralını izler; gizli retry yok. |
| Galeri kayıtları orphan blob bırakır | Faz 1 delete sırasında blob silinmez. GC yalnız referans sayımı, dry-run raporu ve ayrı testlerle; karakter kartı referansları da sayılır. |
| Yeni `runWork` kilidi video davranışına sızar | Eski `acquireLock` dış fonksiyonu aynı API/key ile kalır; mevcut lock testlerine key byte eşitliği ve acquire/release/contended senaryosu eklenir. `EpisodePipeline` koduna dokunulmaz. |
| Ajan/provider çıktıları şema dışı veya eksik | Zod parse, mock malformed JSON/image, timeout/abort, no-provider ve provider failure testleri. Üretim öncesi input validation. |

Her PR'de repo kuralı gereği `pnpm typecheck && pnpm test` çalıştırılmalı; yeni dosyalar için Vitest coverage exclude/threshold istisnası eklenmemeli. Minimum test alanları:

- **Core:** her şema geçerli/geçersiz örnekleri, opsiyonel/default alanlar, unknown fields kararı; stage listesi ve `ready/planned` durumları.
- **Pipeline:** `acquireLockForKey` aynı CAS retry/stale/host/token release semantiği; eski `acquireLock` key davranışı; aynı work için yarışta biri busy; project yokken hiçbir state yazılmaz; planned work module hiç çağrılmaz; stage resume/from/only/until/error/abort her biri; metadata/gallery bağlantısı; duplicate blob ve orphan silme yapılmaması.
- **Agent:** iyileştirme çıktısının string olarak doğrulanması; agent hatası, iptal ve kullanıcı düzenlemesinin prompt'u ezmemesi; `asset-guess` kimlik bilgisiz; gate skor sınırı, null/eksik skor fail-closed, retry 0/1/max ve en iyi sonucu saklama.
- **Gateway:** capability selection, refs/maxRefs, hash'te ref içerik değişimi, provider config kapalı/yanlış; mock multipart alan ve bytes; b64/URL parse; timeout/abort/error/empty body; billing estimate ve cache metadata. Gerçek HTTP çağrısı yok.
- **CLI/Studio API/UI:** flag parse/invalid count/ref/size, request schema, 404/409/422/500 mapping, TR/EN i18n tamlığı, ekran boş/loading/error/success, filtreler, batch partial failure ve galeri detay. Ağ adapter ve agent mock'lanır.
- **10 prompt acceptance fikstürü:** sabit karakter ve 10 ayrı prompt fixture; deterministik mocked image/gate skorlarıyla akış testi. Bu yalnız yazılım akışının kanıtı olur; gerçek görsel kaliteyi kanıtlamaz. Bitiş kriterini kullanıcı gerçek üretim örnekleriyle kabul eder ve çağrı/harcama için ayrıca izin verir.

%100 kapsamı report edilmiş ölçüt olarak **statements, branches, functions ve lines** dördünü de kapsamalı. 100% unit coverage tek başına gerçek karakter tutarlılığı ölçütünü sağlamaz; iki kanıt ayrı raporlanır.

## Onaylanan kararlar ve yürütme kapısı

1. Faz 1 üç ardışık PR olarak uygulanır: 1a iş güvenliği ve karakter kaydı; 1b fotoğraf aracı/galeri; 1c kimlik kartı/kalite kapısı.
2. Ortak karakter anahtarları `library/characters/<id>/...`; bankadaki `LibraryCharacter.id` değeri `libraryIdOf(key)` olarak kalır. Adaptör salt okunur; kayıt güncellemesi yalnız yeni ortak anahtara yazar, legacy `library/vector/character/...` metadata'sını değiştirmez.
3. OmniRoute i2i `verified: false` ve kapalı kalır. Gerçek endpoint denemesi ancak ayrıca açık kullanıcı izniyle yapılır.
4. Gerçek deneme için harcama tavanı 1c'de `pnpm ys plan --cap i2i_multiref` çıktısı görüldükten sonra kararlaştırılır.
5. 10 istem ölçütü için mock'lu yazılım akışı ve kullanıcının gerçek görsel kabulü ayrı sonuçlar olarak raporlanır.
6. Kimlik kartı alanları: ön/yan/arka görünüş ve tam 4 ifade + 4 poz; kart ilk üretimden sonra `draft` kalır, kullanıcı onayı `ready` yapar.
7. Ücretli görsel işlerinde kullanıcı iş başına USD tavanı girer. `ledger.spent` yalnız medya giderlerini sayar; `llm` kayıtları tavana dahil edilmez ve ayrı raporlanır.
8. Fotoğraf/karakter kalite kapısı `recognizableMin.character`, `fidelityMin`, `limbsMin` ve `maxDraws` için `QUALITY_GATE`/`gatePasses` kullanır. Referans varken null sadakat puanı kapıyı geçmez; `limbs` ancak skor dönerse değerlendirilir.
9. İyileştirme ve kalite kontrol için var olan `art-director`, `asset-guess`, `asset-gate` rolleri kullanılır; yeni role eklenmez. Kalite ajanları ucuz varsayılan tier'de kalır ve LLM maliyeti ledger'a `llm` olarak yazılır.
10. OmniRoute i2i mock adapter'ı `verified: false` kalır; gerçek deneme, ayrıca açık kullanıcı izni ve maliyet tavanı olmadan yapılmaz.

1a'da CLI komutu eklemek gerekli değil: `CharacterRepository` CRUD API'si pipeline/light package exports üzerinden Studio/API tüketicilerine açılır; CLI, 1b Studio iş akışı netleşince gerekirse eklenir. GC yalnız tasarımda kalır; blob silme kodu eklenmez.

1b tamamlandı: `runWork` kilidi aldıktan sonra kayıtlı `WorkState`'i diskten yeniden yükler, eski anahtarları temizler, kimlik eşleşmezse fail-closed davranır ve tamamlanmış aşamaları atlar. Her başarılı fotoğraf çıktısı aynı iş kaydında galeriye hemen bağlanır; `photo-index:N` yinelenen öğeyi önler. `gallery/items/` metaverisi de Stüdyo varlık uç noktasından sunulur.

Banka gölge kaydı kararı: bankadaki karakterin Studio'da düzenlenmiş kopyası `library/characters/<id>/character.json` altında tutulur. Silme varsa yalnız bu gölge kayıt kaldırılır; legacy banka SVG/meta dosyaları değişmez ve karakter listede banka kaydının salt okunur görünümüyle kalır. Henüz gölge kaydı olmayan banka karakterini silmek reddedilir.

## Kapsam dışı bulgular

- Faz 2 oyun varlıkları, atlas/sprite sheet ve motor dışa aktarma; Faz 3 video iş türüne taşıma veya video çıktısını galeriye kopyalama; Faz 4 3D; ses/müzik bu Faz 1 işine eklenmemeli.
- Orphan blob GC'nin gerçek silme uygulaması, güvenli referans kapsamı (gallery, kartlar ve ilerideki işler) netleşmeden ayrı tutulmalı.
- Mevcut `packages/core/src/schemas.ts` içinde genel `Character` ve `StyleBible` şemaları bulunuyor; bunların work kind/gateway akışına bağlanmadığı görüldü. Bu fazda mevcut kullanımları araştırılmadan yeniden adlandırmak veya migration'a sokmak kapsam dışı.
- Mevcut `pnpm ys plan --cap t2i` ve `pnpm ys plan --cap i2i_multiref` bu worktree ortamında “Uygun sağlayıcı yok.” döndürdü. Bu, OmniRoute'un genel servis durumunu değil, bu komut çalıştırma ortamında uygun sağlayıcı bulunmadığını kanıtlar.
