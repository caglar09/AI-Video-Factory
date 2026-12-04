# Faz 4 — 3D Model (Prototip)

Durum: tasarım onaylandı (koordinatör kararı), uygulanıyor. Üst plan: [`MEDYA_STUDYOSU_PLANI.md`](MEDYA_STUDYOSU_PLANI.md).

## Amaç ve kabul ölçütü

Tek bir istemden basit bir tekil nesneyi (örneğin ahşap sandık veya sandalye) geçerli bir ikili `.glb` dosyasına dönüştürmek, `three.js` `GLTFLoader` ile yüklemek ve Stüdyo'da döndürülebilir tarayıcı önizlemesinde göstermek. Hedef renk ve oran tutarlılığıdır; fotorealizm hedeflenmez.

## Güvenlik ve mimari ilkeler

- **Modelin kodu çalıştırılmaz:** Manim tahtası ve motion-film ilkeleriyle aynı biçimde, ajan yalnız yapısal JSON tarifi üretir; sahne kurulumu ve `.glb` dışa aktarımı tamamen deterministik uygulama koduyla yapılır.
- **Sınırlı ilkel (primitive) tarifi:** Yeni ajan rolü (`model3d-designer`, `fast` sınıfı, `AGENT_ROLES` + Modeller sayfası) `runStructured` ile beş ilkelden oluşan bir liste döner: `box`, `cylinder`, `sphere`, `cone`, `torus`. Her parça `name`, isteğe bağlı `group`, `position`, `rotation`, `scale`, `color` (`#rrggbb`), `roughness` ve `metalness` taşır.
- **Zod sınırları:** En fazla 64 parça, en fazla 16 grup, konum koordinatları `[-20, 20]`, ölçek `[0.01, 20]`, döndürme `[-2π, 2π]` radyan aralığında doğrulanır. Ajan şeması JSON Schema 2020-12 uyumu için tuple yerine `{ x, y, z }` nesneleri kullanır.
- **Node'da GLB dışa aktarma:** Tarayıcı veya WebGL olmadan Node içinde `three` sahnesi kurulur ve `GLTFExporter` (`binary: true`) ile `.glb` baytları üretilir; Node'da eksik olan `FileReader` yalnızca ikili tampon okuma için geçici sarıcıyla sağlanır ve sahne sonunda serbest bırakılır (`dispose`).
- **Maliyet kuralı:** Ücretli görsel/video API çağrısı yoktur; yalnızca `model3d-designer` ajan çağrısı ortak LLM maliyet defterine yazılır ve USD medya tavanından muaf tutulur.

## İş katmanı (`model3d`)

`work-kinds.ts` içinde `model3d` artık `ready` durumundadır (`outputs: ["model3d"]`):

1. `plan`: `Model3dWorkInput` doğrulanır; isteğe bağlı paylaşılan stil paketinden (`stylePackId`) sanat dili ve renk paleti alınır; `model3d-designer` ajanı tarifi üretir ve `state.input.model3dRecipe` alanına kaydeder.
2. `build`: Tariften `three.js` sahnesi kurulur, ikili `.glb` dışa aktarılır, `AssetStore` + ortak galeriye (`media: "model3d"`, `mimeType: "model/gltf-binary"`) kaydedilir.
3. `review` (`gates: { preview: "review" }`): Üretim sonrası iş `waitingFor: "preview"` kapısında durur; kullanıcı Stüdyo'da önizlemeyi inceleyip onayladığında (`POST /api/projects/[id]/works/[workId]` veya CLI `model3d approve`) GLB doğrulaması tamamlanır ve iş kapanır.

## Stüdyo ve CLI

- **Stüdyo yeni iş formu (`/tools/model3d`):** Proje seçimi veya oluşturma, nesne istemi, isteğe bağlı stil paketi seçimi ve projenin mevcut `model3d` iş listesi.
- **Stüdyo iş sayfası (`/tools/model3d/[projectId]/[workId]`):** Aşama durumu, `next/dynamic` (`ssr: false`) ile yalnız istemcide yüklenen döndürülebilir `three.js` (`GLTFLoader` + `OrbitControls`) önizlemesi, `.glb` indirme bağlantısı, parça özeti, yeniden üretme ve onay düğmesi. İstemci bileşenleri `@ys/pipeline/light`tan yalnız tip (`import type`) alır.
- **CLI:** `pnpm ys model3d new <proje> --prompt "..." [--style-pack <id>] [--approve]`, `pnpm ys model3d run <proje> <iş>`, `pnpm ys model3d approve <proje> <iş>`.

## Test ve bağımlılık kararları

- `three` ve `@types/three` mevcut `0.187.0` sürümüne tam sabitlenir (`^` kullanılmaz).
- Tüm testler sahte ajan ile çalışır; gerçek ağ veya Claude çağrısı yoktur. GLB üretimi gerçek `three` matematiği, `GLTFExporter` ve `GLTFLoader` gidiş-dönüşüyle doğrulanır; `%100` test kapsaması korunur.
