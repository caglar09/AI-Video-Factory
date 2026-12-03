# İş türü katmanı (Medya Stüdyosu, Faz 0)

Durum: tasarım onaylandı, Faz 0 uygulanıyor (3 Aralık 2026). Üst plan: [`MEDYA_STUDYOSU_PLANI.md`](MEDYA_STUDYOSU_PLANI.md).

Faz 0'ın hedefi: proje ve iş türü katmanı, ortak galeri şeması ve Studio'da Araçlar menüsü; **mevcut video hattına dokunmadan**. Bitiş ölçütü: boş bir iş türü Studio'da görünür, testler yeşil, video aynı çalışır.

## Bugünkü durum

- Video hattının tek aşama listesi var: `STAGES` (`pipeline/src/state.ts`, style → review, 14 aşama) ve onay kapıları `GATES` (script, concept, preview). `EpisodePipeline.runLocked` bu listeyi sırayla yürütür, kapıda durur, her aşamadan sonra `save()` eder.
- Üç "iş türü" zaten var ama ayrı bir katman değil, video bölümünün içinde: `input.footage`, `input.youtube`, `input.motion` doluysa `runStage` aşamayı `footageStages` / `youtubeStages` / `motionStages` haritasından alır, olmayan aşama normal video aşamasıdır (`pipeline.ts`, `runStage` içindeki tek satırlık dispatch). Aşama listesi ve kapılar paylaşılır; tür, kullanmadığı aşamaları boş (`noop`) yapar. Durum `EpisodeState` içinde, anahtar `episodes/<id>/state.json`.
- Studio türü `?kind=footage|youtube|motion` ile yeni bölüm sayfasında sekme olarak seçer; etiket `lib/episode-kind.ts` `kindLabel`.
- Depo: `AssetStore` (Fs / S3), anahtarlar `/` ile. Bölüme ait önekler `episodePrefixes` (`actions.ts`), silme `deleteEpisode`. Gateway üretimleri `assets/<requestHash>/…` altında içerik adresli; paylaşılan kütüphane `library/…`.
- Studio'da "job" kelimesi zaten CLI çocuk süreci demek (`startJob`, `getJob`, `DEV_TOOLS_JOB`). Yeni katman bu kelimeyi kullanmamalı.

## Kavramlar ve adlar

| Kavram | Kodda | Açıklama |
| --- | --- | --- |
| İş türü | `WorkKind` | Bir aracın tanımı: kimlik, aşama listesi, onay kapıları, çıktı medya türleri, durum (`ready` / `planned`) |
| Proje | `Project` | Kullanıcının işleri bir arada tuttuğu kap: ad, oluşturma tarihi, (sonra) stil paketi ve karakterler |
| İş | `WorkState` | Bir projede tek bir türün tek çalıştırması: tür, girdi, `done`, `approved`, `waitingFor`, `lastError`, `stats` |
| Galeri öğesi | `GalleryItem` | Herhangi bir işin ürettiği, galeride gösterilen tek çıktı |

"Job" yerine "work" seçildi; Studio'nun süreç işleriyle karışmasın.

## İş türü kaydı

Saf veri, `packages/core/src/work-kinds.ts` (istemci bileşenleri de okuyabilsin; Node bağımlılığı yok):

```ts
export const WORK_KINDS = ["video", "photo", "character", "game-asset", "model3d"] as const;
export type WorkKindId = (typeof WORK_KINDS)[number];

export interface WorkKind {
  id: WorkKindId;
  /** Sıralı aşama adları; bir türün aşamaları başka türü etkilemez. */
  stages: readonly string[];
  /** Kapı adı → onaydan sonra açılan ilk aşama (GATES ile aynı biçim). */
  gates: Readonly<Record<string, string>>;
  /** Galeriye düşen çıktı türleri. */
  outputs: readonly GalleryMedia[];
  /** ready: üretilebilir · planned: kayıtlı ama aşamaları henüz yok (Studio'da "yakında"). */
  status: "ready" | "planned";
  /** Bu türün mevcut ekranı varsa (video: /episodes/new). */
  legacyHref?: string;
}
```

- `video`: `stages` ve `gates` mevcut video sabitleriyle eşit, `status: "ready"`, `legacyHref: "/episodes/new"`. Video bu kayıttan **yürütülmez**; kayıt yalnızca tanımdır. Footage, YouTube ve motion-film video türünün alt kipleri olarak kalır.
- `photo`, `character`, `game-asset`, `model3d`: plandaki aşama taslaklarıyla `status: "planned"` (ör. foto: `brief → prompt → generate → review`). Faz 1+ kendi türünü `ready` yapar. "Boş iş türü" bitiş ölçütünü bunlar karşılar.
- Kayıt testleri: kimlikler benzersiz, her kapının hedef aşaması listede, her türün Studio'da TR+EN etiketi var.

## Aşama yürütücüsü

`packages/pipeline/src/works.ts` (hafif; `@ys/pipeline/light`'tan dışa açılır):

```ts
type WorkStageFn = (state: WorkState, opts: { signal?: AbortSignal }) => Promise<void>;
export interface WorkModule { kind: WorkKindId; stages: Record<string, WorkStageFn>; }
export async function runWork(store, state, module, opts: { until?, only?, from?, signal? }): Promise<WorkState>;
```

`runLocked` + `runStage` davranışının türden bağımsız ve Faz 0'da kilitsiz uygulaması: sıra, kapıda durma (`waitingFor`), `done`/`stats`/`lastError` yazımı, her aşamadan sonra kayıt, `from` ile sonraki aşamaların silinmesi. Faz 0'da hiçbir gerçek tür modülü yok; yürütücü sahte bir türle test edilir. CLI ve Studio henüz iş çalıştırmaz. Faz 1'de `planned` türlerin `runWork` ile yürütülmesini reddet ve `createWork` öncesi proje varlığını doğrula.

Neden video yürütücüsü genelleştirilmiyor: `runLocked` 2800 satırlık sınıfın özel durumuna (`agent`, `save`, defter, günlük) bağlı. Şimdi ayırmak videoyu riske atar; plan gereği video Faz 3'te yeni yürütücüye taşınır. O zaman `runStage`'deki footage/YouTube/motion dispatch'i, türün aşama haritasının "verilmeyen aşama temel türden" kuralına (`extends: "video"`) dönüşür.

## Proje ve iş deposu

| Anahtar | İçerik |
| --- | --- |
| `projects/<projectId>/project.json` | `Project` |
| `projects/<projectId>/works/<workId>/state.json` | `WorkState` |
| `projects/<projectId>/works/<workId>/…` | İşe özel ara dosyalar |
| `gallery/items/<itemId>.json` | `GalleryItem` (öğe başına bir dosya: eşzamanlı yazımda çakışma yok) |
| `gallery/blobs/<sha256>.<ext>` | İçerik adresli çıktı; aynı bayt bir kez saklanır |

- `projectPrefixes(id) = ["projects/<id>/"]`; `deleteProject` önce projenin galeri öğe kayıtlarını, sonra proje dosyalarını siler ve `project.json` dosyasını en sona bırakır. Blob'lar paylaşımlıdır ve proje silinirken kalır; referanssız blob'lar için sonraki fazda bir garbage collector (GC) gerekir.
- `episodes/` öneki ve `EpisodeRepo.list` değişmez; yeni önekler onu etkilemez (`episodes/` ile başlamıyor).
- `ProjectRepo`: `create`, `get`, `list` (özetler), `createWork`, `getWork`, `saveWork`, `listWorks`, `delete`. Kimlikler `EpisodeRepo` ile aynı biçimde üretilir.
- `createWork`, Faz 0'da mevcut olmayan bir proje kimliği için varlık kontrolü yapmaz. `runWork` de `planned` türleri yürütme açısından henüz engellemez. Bu iki kontrol, `lock.ts` anahtarını dışarıdan alan iç fonksiyonla genelleştirip iş kilidini ekleme işiyle birlikte Faz 1'e bırakıldı.

## Ortak galeri şeması

`packages/core/src/gallery.ts` (Zod):

```ts
GalleryMedia = z.enum(["image", "svg", "video", "audio", "model3d", "atlas"]);
GalleryItem = z.object({
  id, media: GalleryMedia, key /* gallery/blobs/<sha256>.<ext> */, mimeType,
  width?, height?, durationMs?, bytes,
  source: z.object({ kind: WorkKindId, projectId, workId, stage }),
  title?, prompt?, stylePack?, characterIds: string[], tags: string[],
  providerId?, costMicros?, parentId? /* varyasyon / düzenleme zinciri */,
  createdAt,
});
```

`addGalleryItem(store, bytes, meta)` blob'u sha256 ile yazar (varsa yazmaz) ve öğe kaydını ekler; `listGallery(store, filter)` türe, projeye, karaktere göre süzer. Faz 0'da hiçbir tür galeriye yazmaz; şema ve depo yardımcıları testlidir. Video bölümlerinin çıktıları (render, thumbnail, Short) Faz 3'te galeriye okunur bağdaştırıcıyla eklenir, şimdi kopyalanmaz.

## Studio: Araçlar menüsü

- Üst menüye `Araçlar` / `Tools` (`nav.tools`, `/tools`).
- `/tools`: `WORK_KINDS` kartları. Video kartı "Yeni bölüm"e (`legacyHref`) gider; `planned` kartlar "Yakında" rozetiyle `/tools/<kind>` sayfasını açar.
- `/tools/[kind]`: türün açıklaması, aşama listesi, çıktı türleri ve "Bu araç henüz üretim yapmıyor" notu. Bilinmeyen tür 404.
- Tüm metinler `i18n.ts`'te TR+EN (`tools.*`, `work.kind.<id>.*`, `work.stage.<stage>`).
- Projeler ve galeri ekranı Faz 1'e kalır (ilk gerçek tür onlara veri üretince).

## Mevcut video ile ilişki

- Değişmeyenler: `STAGES`, `GATES`, `EpisodeState`, `runLocked`/`runStage`, footage/YouTube/motion dispatch, `episodePrefixes`, `/episodes/new`, bölüm kartları.
- Eklenenler yalnızca yeni dosyalar, `light.ts` dışa açılımları, menüde bir öğe ve i18n anahtarları.
- Doğrulama: mevcut testler değişmeden geçer; video kaydının `STAGES`/`GATES` ile eşitliği test edilir.

## Riskler

| Risk | Önlem |
| --- | --- |
| İki yürütücü (video ve iş) birbirinden kopar | Yürütücü video davranışının birebir kopyası olarak yazılır ve aynı senaryolarla test edilir; Faz 3'te video ona taşınır, eski kod silinir |
| Kilit kodunun çoğaltılması | Kilit Faz 1'e ertelendi. O fazda `lock.ts`, anahtarı dışarıdan alan bir iç fonksiyonla genelleştirilecek; video kilit anahtarı ve davranışı aynı kalacak. |
| Aşama taslakları Faz 1+'da değişir | `planned` türlerin aşamaları bağlayıcı değil; tür `ready` olurken güncellenir |
| Paylaşımlı galeri blob'larının yetim kalması | Proje silme blob'ları korur; referanssız blob'ları sonraki fazda GC referans sayımıyla temizler |
| Ad çakışması (`job`) | `work` adı seçildi |
| %100 kapsama | Yeni kod küçük ve saf; her dosyanın testi aynı PR'da |

## Kapsam dışı (sonraki fazlar)

Gerçek tür modülleri ve CLI komutları (Faz 1+), proje/galeri ekranı (Faz 1), referans görselli üretim (Faz 1), video çıktılarının galeriye bağlanması ve videonun yeni yürütücüye taşınması (Faz 3).
