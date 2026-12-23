# Studio Arayüz Planı: Tek Parça "AI Media Studio"

> **Bu plan geçersizdir.** Yerini [YENI_ARAYUZ_PLANI.md](YENI_ARAYUZ_PLANI.md) aldı; buradaki ekran ve adresler artık uygulamada bulunmayabilir. Belge yalnız geçmiş için tutulur.

Durum: taslak plan (4 Aralık 2026). Kod değişmedi; bu belge yalnız denetim, hedef bilgi mimarisi (IA) ve PR fazlarını içerir. Üst vizyon: [`MEDYA_STUDYOSU_PLANI.md`](MEDYA_STUDYOSU_PLANI.md). Mimari kararlar: [`PROJE_PLANI.md`](PROJE_PLANI.md) ve `CLAUDE.md`.

## 1. Neden bu plan

Kullanıcının (4 Aralık 2026) sözleri:

- Araçlar tek menü altında, eski video ve bölüm oluşturma ayrı sekmelerde. "AI medya stüdyosu" olması için iyi bir arayüz ve menüler arası tutarlılık gerekiyor.
- Karakter oluşuyor ama nerede olduğu bulunamıyor. 3D model oluşuyor ama bulunamıyor.
- Oyun varlığı için proje seçimi var ama yeni proje oluşturulamıyor, projeler görülemiyor.
- Proje başına kaç karakter, model, fotoğraf, video olduğu görülemiyor.
- Arayüzler tutarlı olmalı. Bir karakter video üretiminde kullanılabilmeli. "Bunun gibi başka durumlar var."

Bu plan hepsini kanıtla doğrular (§3, §4), sonra medya türleri arası yeniden kullanım akışlarını (§5), ortak görsel dili (§6), hedef IA'yı (§7), veri ve API değişikliklerini (§8) ve PR fazlarını (§9) verir. Ürün kararları §10'da, önerilen cevaplarıyla listelidir.

## 2. Yöntem ve kanıt

- Kod: `apps/studio/src/app/**` (sayfalar, formlar, API), `lib/i18n.ts`, `packages/core/src/work-kinds.ts`, `video-presets.ts`, `gallery.ts`, `characters.ts`, `packages/pipeline/src/works.ts`, `characters.ts`, `library.ts`.
- Canlı Studio (`http://127.0.0.1:3100`, duman testinden gerçek veri: 1 video, 2 proje, 9 üretim, 23 galeri kaydı, 2 karakter). Yalnız GET sayfaları gezildi; hiçbir şey oluşturulmadı, onaylanmadı, çalıştırılmadı, silinmedi.
- Ekran görüntüleri (git dışında, `.temp_files/` `.gitignore`'da): `.temp_files/ux-audit/` altında `01-…` ile `20-…` arası 20 PNG. Dosya listesi §12'de.
- Ücretli çağrı yapılmadı; `.env` ve `settings/` dokunulmadı.

### Duman testi verisi (denetimin dayanağı)

| Proje | Üretimler |
| --- | --- |
| `…why-the-sky-is-blue…-45e214` ("Why the sky is blue, in one minute 0d65f1") | 1 `video` (bölümün otomatik projesi), 1 `game-asset` (bitmiş, atlas var) |
| `2026-12-03-portre-40f6bb` ("Portre") | 5 `photo` (3'ü hatalı: sağlayıcı yok, ACP hatası), 1 `character` (Mira Test, 12 görsel), 2 `model3d` (1 onay bekliyor, 1 onaylı) |

Karakterler: "John Tyndall" (banka, SVG, kimlik kartı yok) ve "Mira Test" (Studio kaydı, kimlik kartı hazır). Banka listesinde (`/api/characters`) yalnız Tyndall var; Mira Test yalnız `/characters` sayfasının altındaki "Paylaşılan karakterler" bölümünde.

## 3. Mevcut uygulama haritası

### 3.1 Üst menü (`app/nav-menu.tsx`)

`+ Yeni bölüm` · Bölümler · Araçlar · Maliyetler · Fiyatlar · Dersler · Kurallar · Karakterler · Modeller · Geliştirici araçları · TR/EN. Dokuz bağlantı + bir düğme, hepsi aynı düzeyde; öncelik ve gruplama yok.

### 3.2 Sayfalar

| Rota | Ne gösterir | Nasıl ulaşılır | Çıkmaz / yetim / sorun |
| --- | --- | --- | --- |
| `/` | "Bölümler": yalnız episode kartları, filtre, kuyruk, KPI | Menü, logo | Proje, foto, karakter, 3D, oyun varlığı yok. Başlık "Bölümler"; bu bir ana sayfa değil, video listesi (`01`) |
| `/episodes/new` (+`?kind=footage\|youtube\|motion\|video`) | 5 alt form, sekmeli | `+ Yeni bölüm`, Araçlar→Video, ana sayfa | "Video" sekmesi (`?kind=video`) ile "Bölüm konudan" sekmesi aynı işi iki yoldan yapıyor; yalnız `kind=video` proje+preset kaydı açıyor (`09`) |
| `/episodes/[id]` | Bölüm sekmeleri (Genel, Senaryo, Kadro, Çekimler, Maliyet, Etkinlik) | Ana sayfa kartı | Projesine, çalışma kaydına, kullandığı karakterlere bağlantı yok (sayfada `/projects/` geçmiyor) (`10`) |
| `/tools` | WORK_KINDS kart listesi | Menü | Kartlar sayı, son çıktı, durum göstermez; "Hazır" rozeti hep aynı (`02`) |
| `/tools/photo` | Foto formu | Araçlar | Üretim sonrası `/gallery?projectId=` sayfasına atar; foto işinin kendi sayfası yok (`04`) |
| `/tools/character` | Genel `WorkKindPage`: yalnız aşama etiketleri ve çıktı türü | Araçlar→Karakter | **Çıkmaz:** form yok, `/characters` bağlantısı yok. Gerçek karakter aracı `/characters` altında (`03`) |
| `/tools/game-asset` | Oyun varlığı formu | Araçlar | Proje `select required`, **yeni proje oluşturma yok**; başlık iki kez ("tool" + "studio") (`05`) |
| `/tools/model3d` | 3D formu + "son işler" | Araçlar | Son işler yalnız seçili projenin işlerini listeler; ilk proje (video otomatik projesi) seçili gelince "Portre"nin modelleri görünmez (`06`) |
| `/tools/model3d/[projectId]/[workId]` | 3D iş sayfası: geri bağlantı, aşama çipleri, kapı, önizleme, GLB indir | Form listesi, galeri | Bu sayfa desenin en iyi örneği; diğer türlerde yok (`12`) |
| `/projects/[id]/works/[workId]` | Video: yalnız "bölümü aç" bağlantısı; game-asset: form+sonuç; diğerleri 404 | Yalnız oyun varlığı formundan yönlenme | Başlık ham UUID, proje adı yok, breadcrumb yok; foto/karakter/3D 404 (`11`) |
| `/projects` | **404** (sayfa yok) | – | Projeler hiçbir yerde listelenmiyor (`19`) |
| `/characters` | Üstte **Karakter bankası** (SVG, video için), altta **Paylaşılan karakterler ve kimlik kartları** (raster) | Menü | Tek sayfada iki ayrı sistem, iki "yeni karakter" formu; kimlik kartlı karakterler çizim formunun altında, sayfanın sonunda (`08`) |
| `/gallery` | Foto, karakter, oyun varlığı, 3D kartları | Yalnız foto sayfasındaki "Galeri" bağlantısı ve foto sonrası yönlendirme | **Menüde yok.** Başlık "N görsel" ama 3D ve atlas da sayılıyor; görsel kartı tıklanmıyor; proje süzgeci yalnız `?projectId=` ile (arayüzde yok); "← Foto stüdyosu" geri bağlantısı ve tek eylem "Görsel üret" yalnız foto için (`07`) |
| `/costs` | Sağlayıcı ve aşama tabloları, yalnız genel | Menü | Proje/iş kırılımı yok; kayıt anahtarı `episodeId` (`13`) |
| `/models` | **Ajan/yapay zekâ modeli** ayarları | Menü | Adı "Modeller": 3D modelle karışıyor (`14`) |
| `/pricing`, `/lessons`, `/rules`, `/dev-tools` | Sistem/ayar sayfaları | Menü | Üst menüde iş sayfalarıyla aynı düzeyde (`15`–`18`) |

Next.js düzeyinde `loading.tsx`, `error.tsx`, `not-found.tsx` yok (`apps/studio/src/app` altında); hata ve yükleme durumları her formda ayrı yazılmış.

### 3.3 API

`/api/projects` yalnız **GET (liste) + POST (oluştur)**. Yok: yeniden adlandırma, silme (oysa `ProjectRepo.delete`/`deleteProject` var, API'ye açılmamış), sayaç/özet. `/api/projects/[id]/works` GET/POST ve `…/works/[workId]` mevcut; `/api/gallery?kind=&projectId=` mevcut (4 tür için `listGallery`'yi tek tek çağırır; her çağrı tüm `gallery/items/*.json` dosyalarını okur; "tümü" = 4 tam tarama).

### 3.4 Veri modeli

- **Project** `{id, name, createdAt}` (`works.ts`). `projects/<id>/project.json`.
- **WorkState** `{id, projectId, kind, input, done, approved, waitingFor, lastError, stats, items?}` (`projects/<id>/works/<id>/state.json`). Türler: `video | photo | character | game-asset | model3d` (`work-kinds.ts`).
- **GalleryItem** `{id, media, key, source:{kind,projectId,workId,stage}, characterIds[], stylePack, parentId, tags, costMicros …}` (`gallery/items/*.json`, bloblar içerik adresli).
- **Episode** ayrı depoda (`episodes/<id>/state.json`), kendi aşama listesi (14 aşama), kendi çalıştırma kilidi, kendi maliyet anahtarı.
- **Video↔work bağı:** `VideoWorkInput {episodeId, preset, characterIds, stylePack, lineStyle, projectCreatedForEpisode}`. Bölüm oluşturulurken preset seçildiyse **her bölüm için gizli bir proje** (`"<konu> <son6>"`) ve içine bir `video` work'ü açılıyor (`api/episodes/route.ts`). `WorkState.done/approved` bu work'te hep boş; durum yalnız episode state'inde. Preset seçilmediyse (eski "konudan bölüm" yolu) **projesiz** episode.
- **Karakter iki sistem:** (a) *Banka* `LibraryCharacter`: SVG, `library/vector/character/<hash>.svg`, video için, kalite kapısı, `identity` meta'sı. (b) *Studio karakteri* `SharedCharacter` (`library/characters/<uuid>/character.json`) + `CharacterIdentityCard` (ön/yan/arka, 4 ifade, 4 poz → galeri kayıtları). Köprü tek yönlü: `libraryCharacterOf` bankayı Studio listesine "bank" kaynağıyla yansıtır; Studio karakteri bankaya yansımaz.

## 4. Denetim bulguları

Önem: **K** kritik (kullanıcının dile getirdiği ya da veri/akış bozan), **Y** yüksek, **O** orta, **D** düşük.

### 4.1 Bilgi mimarisi ve adlandırma

| # | Önem | Bulgu | Kanıt |
| --- | --- | --- | --- |
| A1 | K | **Proje üst konteyner olarak görünmüyor.** `/projects` yok, menüde yok; proje yalnız dört formun içindeki bir `select`. | `19`, `nav-menu.tsx` |
| A2 | K | **İki paralel dünya:** episode (14 aşamalı, `/episodes`) ve work (`/projects/.../works`, `/tools/...`). Ana sayfa yalnız birini gösterir. | `01`, `works.ts` |
| A3 | K | **Gizli otomatik projeler.** Her preset'li video kendine bir proje açar; bu projeler foto/oyun/3D formlarındaki proje seçicide "Why the sky is blue … 0d65f1" gibi görünür ve kullanıcı yanlışlıkla oraya üretir (duman testinde oyun varlığı videonun projesine yazılmış). | `05`, `06`, API |
| A4 | Y | **Tekrarlı giriş noktaları:** Video için 3 yol (`+ Yeni bölüm`, Araçlar→Video, `/episodes/new` sekmeleri); `?kind=video` ile `?kind=` yok aynı sayfada iki farklı akış. | `02`, `09` |
| A5 | Y | **Adlandırma:** Bölüm / Video / Episode / Üretim / İş / Job aynı şeyi ve farklı şeyleri adlandırıyor (episode=Bölüm, work=iş=`work.*`, job=CLI alt süreci, "Yeni bölüm"=video). "Modeller" = ajan modeli iken "3D model" ayrı tür. | `i18n.ts` `nav.*`, `work.kind.*`, `14` |
| A6 | Y | **Menü düz ve karışık:** iş sayfaları (Bölümler, Araçlar, Karakterler) ile ayar sayfaları (Fiyatlar, Kurallar, Dersler, Modeller, Dev tools, Maliyetler) aynı düzeyde. Galeri menüde yok. | `02` |
| A7 | O | Ana sayfa bir gösterge paneli değil: toplam/çalışan/aktif iş, son çıktılar, onay bekleyenler (tüm türler) yok. | `01` |

### 4.2 Bulunabilirlik (kullanıcının "bulamıyorum" şikâyetleri)

| # | Önem | Bulgu | Kanıt |
| --- | --- | --- | --- |
| B1 | K | **Karakter bulunamıyor:** `/characters` sayfasında kimlik kartlı karakterler çizim formu + banka ızgarasının **altında**; "Karakterler" ile "Araçlar→Karakter" ayrı yerlere gider; `/tools/character` çıkmaz. Üretilen 12 kimlik kartı görseli galeride isimsiz kare olarak (`Mira Test · front` başlığı var ama tıklanmıyor). | `03`, `07`, `08` |
| B2 | K | **3D model bulunamıyor:** liste yalnız `/tools/model3d` formunda ve yalnız seçili projeninkiler; galeri kartı var ama menüde galeri yok; model sayfasına tek giriş galeri/form listesi. | `06`, `07` |
| B3 | K | **Oyun varlığı işi bulunamıyor:** iş sayfasına yalnız oluşturma sonrası yönlenme var; sonra dönmek için URL'yi bilmek gerekir. Galeri kartları işe bağlanmaz. | `11`, `07` |
| B4 | Y | **Foto işleri yetim:** foto işinin sayfası yok; 3 hatalı foto işi (`lastError` dolu) hiçbir ekranda görünmüyor, yeniden denenemez. | API (`works`), `04` |
| B5 | Y | **Video işi↔bölüm bağı tek yönlü:** `/projects/.../works/<video>` bölümü açar, ama bölüm sayfası projesini/çalışmasını bilmez. | `10`, `11` |
| B6 | K | **Proje başına sayaç yok:** kaç karakter/model/foto/video/oyun varlığı, maliyet, son çıktı hiçbir yerde. | `19` |

### 4.3 Proje yönetimi (CRUD)

| # | Önem | Bulgu |
| --- | --- | --- |
| C1 | K | **Oyun varlığı:** `select required`, seçenek yoksa gönderilemez, yeni proje oluşturma kontrolü yok (`game-asset-form.tsx`). |
| C2 | Y | **Dört ayrı proje seçici uygulaması:** foto (`!projects.length` ise ad girişi, projeler varken yeni oluşturma yok), 3D (`!selected` ise oluşturur ama seçili gelen ilk projeyi atlayamazsın), karakter (liste boşsa form), oyun varlığı (yok). Aynı davranış beklenir, dört farklı sonuç. |
| C3 | Y | **Proje yeniden adlandırma/silme/arşiv yok** (API'de de yok); `deleteProject` yazılmış ama kullanılmıyor. |
| C4 | O | Proje adı otomatik üretilince ("konu + son6") kullanıcı bir isim vermemiş oluyor; liste olsa bile anlamsız adlar. |

### 4.4 Medya arası tutarsızlık ve yeniden kullanım

(Ayrıntılı matris §5.)

| # | Önem | Bulgu |
| --- | --- | --- |
| D1 | K | **Karakter videoda kullanılamıyor (Studio karakteri):** video seçicisi (`CharacterBankPicker`) yalnız `listLibraryCharacters` (SVG banka) okur. Mira Test (kimlik kartlı) video, preset ve bölüm formunda hiç görünmez. |
| D2 | Y | Bankadaki SVG karakter foto/oyun varlığı seçicilerinde görünür (köprü) ama kimlik kartı yoksa oyun varlığı üretimi reddeder; seçilirken uyarı yok. |
| D3 | Y | `SharedCharacter.referenceItemIds` (galeriden referans) veride var, **arayüzü yok**; fotoğraf/3D çıktısı karaktere referans yapılamaz. |
| D4 | Y | Oyun varlığı tek `characterId` alır (`GameAssetInput.characterId`), fotoğraf tek `characterId` alır; çok karakterli sahne yok. |
| D5 | O | 3D modeli hiçbir yerde girdi olmaz (video sahnesine, oyun varlığına, fotoğrafa). 3D girdisi karakter/foto/stil almaz (yalnız stil paketi ve renk). |
| D6 | O | Hiçbir çıktıda **"kullanıldığı yerler"** yok: karakter hangi video/foto/oyun işinde, foto hangi karakterin referansı. Silme/yeniden üretme öncesi etki görülmez. |
| D7 | O | Galeri kayıtlarında `characterIds` var; karakter kartından o karakterin tüm çıktılarına geçilmez. |

### 4.5 Ortak görsel dil ve akış

| # | Önem | Bulgu |
| --- | --- | --- |
| E1 | Y | **Her araç kendi iskeleti:** foto (`max-w-5xl` form, sonuçta yönlendirme), karakter (sayfa içi kart), oyun varlığı (form+sonuç aynı bileşen, `max-w-6xl`), 3D (form sayfası + ayrı iş sayfası). Başlık düzeni, geri bağlantı, bölüm başlıkları farklı. |
| E2 | Y | **Durum gösterimi:** episode `Badge` + aşama çubuğu; 3D "Plan: Completed / Review: Waiting"; oyun varlığı kalem kalem "Done"; foto yok. Ortak durum sözlüğü yok (çalışıyor/bekliyor/hata/tamam/durdu). |
| E3 | Y | **Kapı (onay) bandı:** bölüm "Approve and render" banner'ı, 3D "Approve model", oyun varlığı "approve review"; üç farklı düzen ve metin. |
| E4 | O | **Eylem adları:** Üret / Oluştur / Çiz / Draw / Generate / Save character… aynı kavram için farklı fiiller (`photo.generate`, `gameAsset.generate`, "Çiz", "Kaydet"). |
| E5 | O | **Boş durumlar** yalnız galeri ve ana sayfada var; araç sayfalarında "henüz iş yok" yok. |
| E6 | O | **Çıktı kartı** üç farklı uygulama: galeri kartı, 3D liste satırı, bölüm kartı; küçük resim, başlık, durum, tarih, maliyet tutarsız. |

### 4.6 Çok dillilik, erişilebilirlik, mobil, yükleme/hata

| # | Önem | Bulgu |
| --- | --- | --- |
| F1 | O | TR/EN sözlüğü `i18n.ts`'te iki dil birlikte tutuluyor (eşleşmeyi zorlayan testin kapsamı Faz 6'da doğrulanacak); ama kopya metin çok (`gallery.*`/`photo.*` içinde gömülü cümleler), "Game asset tool" + "Game asset studio" çift başlık. Yeni anahtar disiplini sürmeli. Bir sabit yazı: `youtube-form.tsx` yer tutucu URL (kabul edilebilir). |
| F2 | Y | **Mobil (390 px):** menü 4 satıra sarıyor ve ekranın %25'ini (213/844 px) kaplıyor; hamburger/çekmece yok; filtre formu bir ekran. Silme düğmesi 27×27 px (dokunma hedefi < 44). (`20`) |
| F3 | O | Atlama bağlantısı ("içeriğe geç") yok; `nav` landmark'ının `aria-label`'ı yok; çok sayfada tek `h1` var (iyi) ama bölüm başlıkları seviye atlıyor; renkli durum çipleri yalnız renkle ayrışıyor olabilir (metin var, iyi). |
| F4 | O | `loading.tsx` / `error.tsx` / `not-found.tsx` yok: her form kendi `busy`/`error` durumunu yazıyor; sunucu sayfası hatasında Next varsayılan ekranı. `/projects` 404'ü Next varsayılanı. |
| F5 | O | Galeri "tümü" 4 tam tarama yapıyor; 23 kayıtta sorun yok, yüzlerce/binlerce kayıtta yavaşlar; proje başına sayaç aynı taramayı gerektirir. |
| F6 | D | Dev konsolunda ana sayfada bir 404 kaynak isteği görüldü (hangi kaynak olduğu denetimde izlenmedi; Faz 9'da kontrol edilecek). |

## 5. Medya arası yeniden kullanım: "nerede kullanılabilir, seçici nerede"

Okuma: ✅ var, 🟡 kısmen, ❌ yok. "Seçici" = kullanıcının varlığı seçtiği arayüz.

| Varlık → Hedef | Durum | Bugünkü seçici / kanıt | Eksik |
| --- | --- | --- | --- |
| Banka karakteri (SVG) → **Video** (sunucu/kadro) | ✅ | `CharacterBankPicker` (`new-episode-form`), `presenter`, `bankCast`, preset `characterIds` (≤6) | Seçici karakter sayfasından çıkılamıyor: "Bu karakterle video başlat" kısayolu yok |
| Banka karakteri → **Foto** | 🟡 | `photo-form` `characterId` select (kimlik kartı gerekir; bankada kart yok) | Kart yoksa neden seçilemediği açıklanmıyor; "Kart oluştur" kısayolu yok |
| Banka karakteri → **Oyun varlığı** | 🟡 | `game-asset-form` `characterId` (yalnız onaylı kart referans alınır) | Aynı |
| **Studio karakteri (kimlik kartı) → Video** | ❌ | Seçici `listLibraryCharacters` okur; Studio karakteri yok | **Birleşik karakter (Faz 3):** karttan SVG çizim üretimi ya da kartı referans alan video |
| Studio karakteri → **Foto** | ✅ | `photo-form` `characterId` | Çoklu karakter yok |
| Studio karakteri → **Oyun varlığı** | ✅ | `game-asset-form` `characterId` (onaylı kart) | Çoklu karakter yok |
| Karakter → **3D** | ❌ | `Model3dWorkInput` karakter almaz | Karşılık: stil/renk/oran referansı (Faz 8, karar D11) |
| **Foto → karakter referansı** | 🟡 | `SharedCharacter.referenceItemIds` veride | Arayüz yok: "Referans olarak ekle" |
| Foto → **Foto** (varyasyon/i2i) | ❌ | Fotoğraf girdisi görsel almaz (MediaGateway i2i planlanıyor) | Sağlayıcı doğrulaması; Faz 8 |
| Foto/galeri → **Video** (görüntü olarak) | 🟡 | `FootageForm` yalnız yeni yükleme alır | "Galeriden seç" (Faz 8) |
| Galeri (oyun varlığı atlas) → Video | ❌ | – | Gerek yok (kapsam dışı), yalnız indirme |
| Stil paketi → Foto, Karakter, Oyun varlığı, 3D, Video | ✅ | Hepsinde stil paketi/kilidi | Proje düzeyinde **varsayılan stil** yok (her formda yeniden seçilir; Faz 4 önerisi) |
| 3D model → Video sahnesi / Oyun varlığı / Foto | ❌ | – | Video sahnesi SVG; 3D'yi sahnede kullanmak büyük iş: **kapsam dışı**, yalnız "referans görsel olarak render al" fikri Faz 8'de araştırılır |
| Video çıktısı (kapak, Short) → Foto galerisi | ❌ | Küçük resim yalnız episode'da | Kapak/Short'u galeri öğesi olarak yayımlama (Faz 5) |

### 5.1 "Kullanıldığı yerler" (where used) tasarımı

Her çıktı kartında ve detayında bir **"Kullanıldığı yerler"** bölümü:

- Karakter: videolar (bölüm girdisi `presenter`/`bankCast`, `VideoWorkInput.characterIds`), foto/oyun varlığı işleri (`characterId`), kimlik kartı görselleri (galeri `characterIds`).
- Foto/3D/oyun varlığı görseli: hangi karakterin referansı (`referenceItemIds`), hangi işin çıktısı (`source.workId`).
- Stil paketi: hangi projeler/işler.

Veri: yeni bir ters dizin gerekmez, ilk sürümde istek anında hesaplanır (`usedIn(kind,id)`: tüm work `input`'ları + episode girdileri taranır); sayı büyürse `library/index/uses.json` önbelleği (§8).

## 6. Ortak görsel dil

Hedef: her tür aynı iskelet, aynı kelimeler, aynı bileşenler. Bileşenler `apps/studio/src/ui/` (yeni) altında toplanır; mevcut `Badge`, `AutoRefresh` oraya taşınır.

**İş sayfası iskeleti (`WorkShell`):**

```
Breadcrumb: Projeler › <Proje adı> › <Tür sekmesi> › <Başlık>
┌ Başlık + durum çipi + [eylemler: Devam et · Yeniden dene · Sil] ────────┐
│ Aşama şeridi: ● Brief ● Üret ◐ Onay ○ Dışa aktar                         │
│ Kapı bandı (varsa): "Onayınız bekleniyor: <ne>"  [Onayla] [Yeniden üret] │
├──────────────────────────────┬──────────────────────────────────────────┤
│ Çıktı alanı (türe özgü)      │ Yan panel: Girdiler · Maliyet · Kullanıldığı│
│                              │ yerler · Kaynak iş · Etiketler            │
└──────────────────────────────┴──────────────────────────────────────────┘
```

**Oluşturma formu iskeleti (`ToolForm`):** `[Proje (ProjectPicker, + Yeni proje)] → [Girdi bölümleri, hep aynı sıra: Ne üretilecek → Stil → Karakter/referans → Bütçe tavanı → Gelişmiş] → [Tahmini maliyet] → [Birincil düğme: "Oluştur"]`.

**Durum çipleri (tek sözlük, `lib/work-status.ts`):** Taslak · Çalışıyor · Onay bekliyor (kapının adıyla) · Hata · Durdu · Tamamlandı. Aynı çipler episode (`runStatusOf`), work (`done/approved/waitingFor/lastError`) ve kartlarda. Renk + simge + metin.

**Çıktı kartı (`OutputCard`):** küçük resim · başlık · tür etiketi · durum çipi · proje adı · tarih · maliyet · menü (Aç, İndir, Kaynak işe git, Kullanıldığı yerler). Galeri, proje sekmeleri, karakter detayı, ana sayfa aynı kartı kullanır.

**Boş durum (`EmptyState`):** tek cümle neden boş + birincil eylem + ikincil ("Karakter oluştur", "Fotoğraf üret"); sayfa başına bir tane.

**Eylem sözlüğü (TR/EN):** Oluştur/Create (yeni kayıt), Devam et/Resume, Yeniden dene/Retry, Onayla/Approve, Yeniden üret/Regenerate, İndir/Download, Sil/Delete, Aç/Open. "Çiz", "Üret", "Çalıştır" yerine bunlar; teknik bağlamda ("Render") kalır.

**Terim sözlüğü:** *Proje* (konteyner), *Video* (eski "bölüm"/episode; dizi içinde "bölüm" korunur), *Üretim* (work; kullanıcıya foto/karakter/oyun varlığı/3D/video işi), *Görev* (arka planda çalışan süreç; kullanıcıya "çalışıyor"), *Kütüphane* (galeri + karakter bankası). Menü etiketleri: *Ajanlar ve modeller* (eski "Modeller"), *3D modeller* (medya türü). Karar: D3, D6.

**Kelime:** Tüm yeni metinler `lib/i18n.ts` içinde TR ve EN birlikte (kural: `CLAUDE.md`).

## 7. Hedef bilgi mimarisi

### 7.1 Birincil gezinme

```
AI Media Studio   [Ana sayfa] [Projeler] [Kütüphane] [Karakterler]   [+ Oluştur ▾]   [Ayarlar ▾]   TR/EN
                                                                       │                 │
                                      Video · Fotoğraf · Karakter ·    │   Ajanlar ve modeller · Fiyatlar · Kurallar
                                      Oyun varlığı · 3D model          │   Dersler · Maliyetler · Geliştirici araçları
                                      (proje seç / yeni proje)
```

- **Ana sayfa** (`/`): gösterge paneli.
- **Projeler** (`/projects`): üst konteyner.
- **Kütüphane** (`/library`): tüm medya arasında arama (galeri).
- **Karakterler** (`/characters`): tek birleşik karakter kütüphanesi.
- **+ Oluştur**: her yerden erişilen açılır menü (5 tür); proje bağlamındaysa projeyi önceden seçer.
- **Ayarlar** grubu: yalnız sistem sayfaları.

Mobil: menü hamburger çekmecesi; `+ Oluştur` sabit alt çubukta.

### 7.2 URL yapısı

| Rota | İçerik | Eski rotadan |
| --- | --- | --- |
| `/` | Gösterge paneli | `/` (liste → `/projects/…/videos`) |
| `/projects` | Proje listesi + sayaçlar + "Yeni proje" | yeni |
| `/projects/[id]` | Genel bakış (sayaçlar, son çıktılar, bekleyen kapılar, maliyet) | yeni |
| `/projects/[id]/videos` | Video sekmesi (episode'lar) | `/` içi liste |
| `/projects/[id]/photos` | Fotoğraf işleri + çıktılar | yeni |
| `/projects/[id]/characters` | Projede üretilen / kullanılan karakterler | yeni |
| `/projects/[id]/game-assets` | Oyun varlığı işleri | yeni |
| `/projects/[id]/models` | 3D modeller | yeni |
| `/projects/[id]/library` | Projenin galerisi (aynı `LibraryGrid`, süzgeç `project`) | `/gallery?projectId=` |
| `/projects/[id]/works/[workId]` | **Tüm türler için** iş sayfası (`WorkShell`) | var, genişler; `/tools/model3d/[p]/[w]` buraya yönlenir |
| `/episodes/[id]` | Video detayı (kalıcı bağlantı korunur; breadcrumb projeye gider) | aynı |
| `/create/[kind]` (`?project=`) | Oluşturma formu | `/tools/[kind]`, `/tools/photo`, `/episodes/new` |
| `/library` | Küresel galeri: tür, proje, karakter, stil, tarih, arama | `/gallery` |
| `/library/[itemId]` | Öğe detayı: önizleme, indir, kaynak iş, kullanıldığı yerler | yeni |
| `/characters`, `/characters/[id]` | Birleşik karakter kütüphanesi ve detay | `/characters` |
| `/settings/{agents,pricing,rules,lessons,costs,dev-tools}` | Ayar sayfaları | `/models`, `/pricing`, `/rules`, `/lessons`, `/costs`, `/dev-tools` |

Eski rotalar **kalıcı yönlendirme** (`next.config` `redirects`) ile korunur; hiçbir kayıtlı bağlantı kırılmaz. Episode API'leri (`/api/episodes/...`) değişmez.

### 7.3 Ekran taslakları

**Ana sayfa (gösterge paneli)**

```
┌──────────────────────────────────────────────────────────────────────────┐
│ Merhaba · 2 proje · 9 üretim · 1 çalışıyor · Bu ay $0.04                  │
├───────────────┬───────────────┬───────────────┬───────────────────────────┤
│ Onay bekleyen │ Çalışan       │ Hatalı        │ [+ Oluştur ▾]              │
│ 2 (3D, Oyun)  │ 1 (Video)     │ 3 (Foto)      │                            │
├───────────────┴───────────────┴───────────────┴───────────────────────────┤
│ Son çıktılar   [kart][kart][kart][kart][kart]  → Kütüphane                │
├──────────────────────────────────────────────────────────────────────────┤
│ Projeler       Portre  ▫5 foto ▫1 karakter ▫2 model   →                   │
│                Sky…    ▫1 video ▫1 oyun varlığı        →                   │
└──────────────────────────────────────────────────────────────────────────┘
```

**Projeler listesi**

```
Projeler                                              [+ Yeni proje]  [Ara…]
┌────────────────────────────────────────────────────────────────────────┐
│ Portre                       oluşturuldu 3 Ara · son çıktı 4 Ara 09:12  │
│  🎬 0   📷 5 (3 hata)   🧍 1   🎮 0   🧊 2 (1 onay bekliyor)   $0.00     │
├────────────────────────────────────────────────────────────────────────┤
│ Why the sky is blue (video)  …                                          │
│  🎬 1   📷 0   🧍 0   🎮 1   🧊 0                         $0.04           │
└────────────────────────────────────────────────────────────────────────┘
(boş) "Henüz proje yok. İlk projeni oluştur: [Yeni proje]"
```

**Proje detayı**

```
Projeler › Portre                         [Yeniden adlandır] [Sil…]  [+ Oluştur ▾]
[Genel bakış] [Videolar 0] [Fotoğraflar 5] [Karakterler 1] [Oyun varlıkları 0] [3D modeller 2] [Galeri 17]
─────────────────────────────────────────────────────────────────────────────
Onay bekleyen: ▸ 3D: Round Three-Legged Wooden Stool — "Modeli onayla"
Hatalı üretimler: ▸ Fotoğraf (3) — [Yeniden dene]
Son çıktılar:   [thumb][thumb][thumb][thumb][thumb]
Varsayılan stil: (seçilmedi) [Seç]     Maliyet: ödenen $0.00 · ajan $0.12
```

**Birleşik karakter kütüphanesi ve detay**

```
Karakterler                                             [+ Karakter oluştur]
Süzgeç: [Tümü | Kimlik kartlı | Video için hazır | Çizim bekliyor]  [Stil ▾] [Ara]
┌──────────┐ ┌──────────┐
│ [resim]  │ │ [resim]  │   John Tyndall  🎬 video hazır  🪪 kart yok
│ Mira Test│ │ Tyndall  │   Mira Test     🪪 kart hazır   🎬 video çizimi yok
│ 🪪 ✅ 🎬 ❌│ │ 🪪 ❌ 🎬 ✅│
└──────────┘ └──────────┘

Karakterler › Mira Test
 [Önizleme: ön/yan/arka + ifadeler + pozlar]   Eylemler:
 Tanım · ayırt edici özellikler · stil              [Video başlat] [Foto üret] [Oyun varlığı]
 Kullanıldığı yerler: Videolar (0) · Foto (2) · Oyun varlığı (1) · 3D (0)
 Kimlik kartı: Hazır ✔   [Karttan video çizimi üret]
```

**Kütüphane (küresel galeri)**

```
Kütüphane      [Tümü|Foto|Karakter|Oyun varlığı|3D|Video]  [Proje ▾] [Karakter ▾] [Stil ▾] [Ara]
[OutputCard][OutputCard]…        Kart: ⋯ Aç · İndir · Kaynak işe git · Kullanıldığı yerler
```

**Oluşturma (ortak form)**

```
Oluştur › Fotoğraf
Proje:  [Portre ▾]  veya  [+ Yeni proje: ad ____ ]
1 Ne  2 Stil  3 Karakter/referans  4 Bütçe  ·  Tahmini maliyet: $0.04     [Oluştur]
```

### 7.4 Akış: oluştur → çalıştır → kapı → çıktı

Her tür: `Oluştur` (form, proje seçili) → iş sayfasına yönlen (`WorkShell`, aşama şeridi, canlı durum) → kapı varsa **Onay bekliyor** bandı → onay → çıktı kartları (Kütüphane + proje sekmesi) → "Kullanıldığı yerler" ve "Sonraki adım" önerisi (karakter → "Foto üret / Video başlat"; foto → "Karaktere referans yap"; 3D → GLB indir). Bölümün 14 aşaması `WorkShell`'in aşama şeridine eşlenir (aşama listesi `kind.stages`; episode için `STAGES`); video detay sayfası kendi zengin sekmelerini korur, yalnız üst başlık/şerit/çipler ortaklaşır.

## 8. Veri ve API değişiklikleri (özet)

| Değişiklik | Ayrıntı | Geriye uyum |
| --- | --- | --- |
| `Project` genişler | `PATCH /api/projects/[id]` (ad), `DELETE /api/projects/[id]` (`deleteProject` + onay özeti), `kind?: "auto-video"` işareti (gizli otomatik projeler için), `archivedAt?` | Alanlar opsiyonel; eski `project.json` aynen geçerli |
| Özet | `GET /api/projects?summary=1`: proje başına `works` türe ve duruma göre sayı (`listWorks`, ucuz) + `outputs` sayı (tek galeri taraması, projeye ve türe göre gruplanır) + `lastOutputAt` + maliyet | Yeni sorgu parametresi; mevcut yanıt değişmez |
| Galeri | `listGallery` tek taramayla birden çok tür döndürür (şimdi "tümü" 4 tarama); `GET /api/gallery?q=&characterId=&stylePack=&limit=&cursor=` | Eski parametreler çalışır; ileri aşamada `gallery/index.json` önbelleği |
| İş durumu | `workStatus(work, job, episodeSummary?)` saf fonksiyon (`pipeline/light`); video work'ü için durum episode özetinden türetilir | Yok |
| Kullanıldığı yerler | `usedIn(store, {characterId\|itemId\|stylePack})` ve `GET /api/usage?…` | Yeni |
| Maliyet | `CostEntry`'ye opsiyonel `projectId`, `workId` (şimdi yalnız `episodeId`); iş çalıştırıcısı yazar. **Doğrulanacak:** iş modülleri maliyeti bugün hangi `episodeId` ile yazıyor (workId ise geriye dönük proje toplamı hesaplanabilir). | Eski kayıtlar `projectId` olmadan kalır; proje toplamı `workId`→proje eşlemesiyle |
| Karakter birleşimi | `SharedCharacter.vector?: { bankKey }` bağlantısı; "Karttan video çizimi üret" bankaya karakter ekler (mevcut `createBankCharacter`, referans = kimlik kartı görselleri) ve bağlar; `GET /api/characters/all` birleşik liste (`kind: bank\|studio`, `hasCard`, `hasVector`) | Eski banka/Studio rotaları korunur |
| Video↔work | Video work'ü `done/approved` yerine episode durumunu gösterir (türetme); episode girdisine opsiyonel `projectId` (yoksa eski davranış) | Opsiyonel alan |
| Migrasyon | Bkz. Faz 7: projesiz episode'lar için "Genel" projesi ve otomatik video projeleri `kind: "auto-video"` ile işaretlenir; hiçbir kayıt silinmez/taşınmaz, yalnız meta eklenir ve sorgu zamanı gruplanır | Geri alınabilir (meta alanı kaldırmak yeter) |

## 9. Fazlar (PR'lar)

Her faz bağımsız teslim edilir, `pnpm typecheck && pnpm test` yeşil, kapsam %100, TR+EN i18n, README.md ve README-TR.md birlikte, kod yorumları Türkçe. Boyut: S ≈ 1 gün, M ≈ 2–3 gün, L ≈ 4–6 gün (tek geliştirici). Sıra kullanıcı değerine göre; kullanıcının dile getirdiği ağrılar önde.

### Faz 1: Projeler görünür olsun (sayaç, CRUD, liste, detay) — **L** — karar: D1, D2

Çözdüğü: A1, B2, B3, B4, B6, C1, C3, A3 (kısmen).

- **Kapsam:** `/projects` (liste + sayaçlar + yeni proje + boş durum), `/projects/[id]` (genel bakış: türe göre sayaç, bekleyen kapılar, hatalılar, son çıktılar, **tüm üretimlerin tek listesi** → mevcut iş sayfalarına bağlantı; foto işleri için hata/yeniden dene görünümü), yeniden adlandırma, silme (onay + etki özeti), üst menüye "Projeler". Otomatik video projeleri varsayılan olarak "Videolar (otomatik)" altında kapalı gruplanır (D2).
- **Dosyalar:** `app/projects/page.tsx`, `app/projects/[id]/page.tsx`, `app/projects/project-card.tsx`, `lib/projects.ts` (sayaç toplama), `app/api/projects/[id]/route.ts` (PATCH, DELETE), `app/api/projects/route.ts` (`?summary=1`), `packages/pipeline/src/works.ts` (`projectSummaries`, `workStatus`), `nav-menu.tsx`, `lib/i18n.ts`.
- **API/veri:** §8 "Project genişler", "Özet", "İş durumu". Silme `episodeBusy` kontrolüne benzer: çalışan iş varsa 409.
- **i18n:** `projects.*` (başlık, boş durum, sayaç etiketleri, yeniden adlandır, sil onayı, etki özeti), `work.status.*`.
- **Testler:** server: PATCH/DELETE/summary rotaları, kimlik doğrulama yok ama `readJson` ve `Host` kuralları; `projectSummaries` birimleri (boş proje, hatalı iş, video work'ü); client (happy-dom): liste/boş durum/yeniden adlandırma/silme onayı/sayaç sunumu.
- **Riskler:** galeri taraması maliyeti (bir kez, projeye göre gruplama); proje silme galeri bloblarını bırakır (blob içerik adresli, paylaşılabilir; yetim blob temizliği ayrı iş). `ProjectRepo.delete` zaten galeri kayıtlarını siler: etki özetinde yazılmalı.

### Faz 2: Tek proje seçici + ortak iskelet + çıkmaz düzeltme — **M** — karar yok (D3 ile adlandırma aynı fazda uygulanabilir)

Çözdüğü: C1, C2, E1, E5, B1'in çıkmazı, A4 (kısmen).

- **Kapsam:** `ProjectPicker` bileşeni (listeden seç **veya** satır içi "Yeni proje" — dört formda aynı), foto/karakter/oyun varlığı/3D formlarında kullanılır; otomatik video projeleri seçicide görünmez; `?project=` ön seçimi; `/tools/character` çıkmazı: Karakter aracı doğrudan karakter oluşturma/birleşik kütüphane girişine yönlendirilir; çift başlık düzeltilir; `WorkShell`/`ToolForm`/`EmptyState`/`StatusChip` bileşenleri (`apps/studio/src/ui/`) ve mevcut iki formda (3D iş sayfası, oyun varlığı iş sayfası) uygulanır; oyun varlığı iş sayfasına başlık (iş adı, proje adı) ve breadcrumb.
- **Dosyalar:** `src/ui/*` (yeni), `photo-form.tsx`, `game-asset-form.tsx`, `model3d-form.tsx`, `characters/character-studio.tsx`, `tools/[kind]/page.tsx`, `projects/[id]/works/[workId]/page.tsx`.
- **API/veri:** yok (Faz 1 API'si kullanılır).
- **Testler:** client: `ProjectPicker` (boş, tek, çok proje, yeni proje akışı, hata), dört formun bu seçiciyle gönderimi (mevcut `*-form.test.tsx` güncellenir), `/tools/character` yönlendirme testi.
- **Riskler:** mevcut form testlerinin yeniden yazımı; seçici davranışı değişince `photo-form` otomatik-yönlendirme testleri.

### Faz 3: Birleşik karakter kütüphanesi ve videoda kullanım — **L** — karar: D4, D5

Çözdüğü: B1, D1, D2, D7 (kısmen).

- **Kapsam:** `/characters` tek liste (banka + Studio karakterleri, rozetler: kart / video çizimi), `/characters/[id]` detay (kimlik kartı görselleri, eylemler: **Video başlat / Foto üret / Oyun varlığı**, "Kullanıldığı yerler" v1), `CharacterBankPicker` Studio karakterlerini de gösterir: kart yoksa/çizim yoksa "Video için çizim üret" eylemi (kimlik kartı görsellerini referans alan `createBankCharacter`); oluşturma formu tek ("Karakter oluştur": tür seçimi *video çizimi* ve/veya *kimlik kartı*); eski çift bölüm düzeni kaldırılır.
- **Dosyalar:** `app/characters/page.tsx`, `characters/character-library.tsx`, `characters/[id]/page.tsx`, `character-bank-picker.tsx`, `new-episode-form.tsx`, `app/api/characters/all/route.ts`, `packages/pipeline/src/characters.ts` (`linkVector`), `library.ts`.
- **API/veri:** §8 "Karakter birleşimi"; `usedIn` ilk sürüm (tarama).
- **Testler:** server: birleşik liste (banka-only, Studio-only, bağlı), `linkVector`, kart yok/var; client: kütüphane süzgeçleri, detay eylemleri, seçicinin Studio karakteriyle video başlatması; sahte ajan/gateway, canlı sağlayıcı yok.
- **Riskler:** bankanın SVG çizimi ajan çağrısı yapar (ücretli): eylem açık onay + `pnpm ys plan` tahmini göstermeli; kimlik kartı onaysızsa uyarı (D5); video akışı (`withBankChoice`, stil paketi kilidi) değişmemeli.

### Faz 4: Proje sekmeleri ve tek iş sayfası — **L** — karar yok

Çözdüğü: B2, B3, B4, B5, A2 (kısmen).

- **Kapsam:** `/projects/[id]/{videos,photos,characters,game-assets,models,library}` sekmeleri (`OutputCard` + iş listesi + durum + "Yeni …" eylemi); `/projects/[id]/works/[workId]` tüm türler için `WorkShell` (foto işi sayfası yeni: çıktılar, hata, yeniden dene; karakter işi: kimlik kartı gözden geçirme; mevcut 3D ve oyun varlığı içerikleri taşınır); `/tools/model3d/[p]/[w]` yeni rotaya yönlenir; video work'ü bölüme bağlanır, bölüm sayfasında "Proje: …" bağlantısı; proje varsayılan stili (opsiyonel).
- **Dosyalar:** `app/projects/[id]/[tab]/page.tsx`, `ui/work-shell.tsx`, `ui/output-card.tsx`, `projects/[id]/works/[workId]/*` (tür bileşenleri), `episodes/[id]/page.tsx` (breadcrumb), `next.config.ts` (redirect).
- **API/veri:** `GET /api/projects/[id]/works?kind=`; video work durumu episode özetinden.
- **Testler:** client: her sekme (boş/dolu), `WorkShell` türleri, yönlendirme; server: filtreli work listesi.
- **Riskler:** en büyük görsel refaktör; mevcut `model3d-work.test.tsx`, `game-asset-form.test.tsx` taşınır. Yönlendirmeler kayıtlı bağlantıları korur.

### Faz 5: Kütüphane (küresel galeri) v2 ve "Kullanıldığı yerler" — **M** — karar: D7

Çözdüğü: E6, D6, B1/B2'nin galeri yönü, F5.

- **Kapsam:** `/library` (`/gallery` yönlenir): tür/proje/karakter/stil süzgeçleri, arama, sayfalama, `OutputCard`; `/library/[itemId]` detay (önizleme, indir, kaynak iş, "Kullanıldığı yerler", üst öğe `parentId`); galeri sayısı doğru ("N çıktı", türe göre); galeri menüde; tek taramalı `listGallery` ve istenirse `gallery/index.json`.
- **Dosyalar:** `app/library/page.tsx`, `library/[itemId]/page.tsx`, `lib/library-items.ts`, `api/gallery/route.ts`, `api/usage/route.ts`, `works.ts` (`usedIn`, tek tarama).
- **Testler:** server: süzgeç, arama, sayfalama, `usedIn`; client: süzgeç formu, kart eylemleri, detay.
- **Riskler:** büyük galeride tarama süresi (ölçülecek; eşik aşılırsa indeks).

### Faz 6: Yeni gezinme, gösterge paneli, terim ve ayar grubu — **M** — karar: D3, D6, D13

Çözdüğü: A4, A5, A6, A7.

- **Kapsam:** yeni üst menü (Ana sayfa · Projeler · Kütüphane · Karakterler · `+ Oluştur ▾` · Ayarlar ▾), `/create/[kind]` (eski `/tools*`, `/episodes/new` yönlenir; `?kind=` korunur), `/settings/*` (eski yollar yönlenir), "Modeller" → "Ajanlar ve modeller", "Bölümler" → "Videolar", gösterge paneli (`/`: bekleyen, çalışan, hatalı, son çıktılar, projeler; eski episode listesi `/projects/[id]/videos` ve "Tüm videolar" süzgeci olarak taşınır), terim ve eylem sözlüğü (§6) i18n'e uygulanır.
- **Dosyalar:** `nav-menu.tsx`, `layout.tsx`, `app/page.tsx` (yeni içerik), `app/create/[kind]/page.tsx`, `app/settings/*`, `next.config.ts`, `lib/i18n.ts`, `README.md`/`README-TR.md`.
- **Testler:** shell testleri (`shell.test.tsx`) yeni menü ve etkin-durum mantığı; yönlendirmeler; i18n TR/EN eşleşmesi.
- **Riskler:** kullanıcı alışkanlığı (yönlendirmelerle korunur); `isActive` mantığı ve eski testler.

### Faz 7: Mevcut bölümlerin projeye taşınması (migrasyon) — **M** — karar: D1, D2

Çözdüğü: A2, A3, B5.

- **Kapsam:** projesiz episode'lar için tek seferlik, **geri alınabilir ve yalnız meta ekleyen** taşıma: "Genel" projesi + her episode için `video` work'ü (veya episode girdisine `projectId`); otomatik video projeleri `kind: "auto-video"` ile işaretlenir ve kullanıcı isterse gerçek bir projeye "taşı" ya da "yeniden adlandır" eylemi; yeni videolar proje seçici ile başlar (D1 cevabına göre zorunlu/opsiyonel). CLI: `pnpm ys projects migrate [--dry-run]`; Studio'da tek tıkla "Mevcut videoları projelere yerleştir".
- **Dosyalar:** `packages/pipeline/src/works.ts` (`migrateEpisodes`), `apps/cli/src/projects.ts`, `app/projects/migrate.tsx`, `api/projects/migrate/route.ts`, `episodes/new` formu (`ProjectPicker`).
- **Testler:** birim: kuru çalışma, tekrar çalıştırma (idempotent), kilitli/çalışan episode atlanır; server rota; client onay akışı.
- **Riskler:** episode kilidi ve çalışan iş (atlanır, raporlanır); bölüm silme (`deleteEpisode`) work kaydını yetim bırakmamalı: `episodePrefixes` mantığı genişler.

### Faz 8: Medya arası yeniden kullanım (referans ve çoklu karakter) — **L** — karar: D11, D8

Çözdüğü: D3, D4, D5, §5 matrisi ❌/🟡 kalemleri.

- **Kapsam:** "Referans olarak ekle" (foto/galeri öğesi → karakter `referenceItemIds`, UI'sı); foto ve oyun varlığında çoklu karakter (`characterIds`); galeriden seç (`FootageForm`, foto referansı); 3D'ye stil/renk referansı olarak karakter/foto paleti (D11 cevabına göre); kapak/Short'u galeriye ekle; öğe detayında "Bunu kullan →" kısayolları.
- **Dosyalar:** `packages/pipeline/src/character-work.ts`, `core/photo.ts`/`work-kinds.ts` (şema genişletme, geriye uyumlu: `characterId` korunur, `characterIds` eklenir), ilgili formlar, `library/[itemId]`.
- **Testler:** şema geriye uyum (eski tek `characterId` kayıtları), sahte gateway; client seçiciler.
- **Riskler:** i2i desteği doğrulanmadı (`verified: false`, plan notu); çoklu referans maliyet/kalite; kapsam şişmesi → her kalem ayrı alt PR olabilir.

### Faz 9: Erişilebilirlik, mobil, yükleme/hata durumları — **M** — karar yok

Çözdüğü: F2, F3, F4, F6.

- **Kapsam:** atlama bağlantısı, `nav` `aria-label`, odak halkası ve klavye gezinmesi, hamburger çekmece (mobil menü) ve alt `+ Oluştur` çubuğu, ≥ 44 px dokunma hedefleri (silme düğmesi vb.), `loading.tsx`/`error.tsx`/`not-found.tsx` (kök ve `/projects`), ortak `Skeleton`; konsoldaki 404 kaynağı; 390/768/1280 px ekran görüntüsü karşılaştırması (elle).
- **Dosyalar:** `layout.tsx`, `nav-menu.tsx`, `app/loading.tsx`, `app/error.tsx`, `app/not-found.tsx`, `ui/*`.
- **Testler:** client: menü çekmecesi, atlama bağlantısı, `aria` nitelikleri; sunucu: hata/404 sayfaları.
- **Riskler:** düşük.

### Sıra ve bağımlılık

`1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11`. Faz 1 ve 2 birbirinden bağımsız başlatılabilir ama 2, 1'in API'sini kullanır; 3 ve 4 paralel yürütülebilir; 6, 4 ve 5'ten sonra gelir. Faz 10, Faz 2'nin ortak `ToolForm` ve Faz 6'nın `OutputCard` bileşenlerini kullanır. Faz 11, Faz 2'nin `WorkShell`'ini ve Faz 6'nın çıktı/görsel bileşenlerini kullanır; Faz 10 sağlayıcı/model kimliğiyle bütünleşir. Kullanıcının üç ana şikâyeti (karakter/3D bulunamıyor, proje yok, sayaç yok) Faz 1–3 ile giderilir.

### Faz 11: Tüm üretimlerde etkinlik günlüğü ve hata açıklaması — **L** — karar: D19–D21

Çözdüğü: fotoğraf ve diğer work'lerde hata nedeninin görünmemesi, aşama/deneme geçmişinin kaybolması ve takılmış işlerin ayırt edilememesi.

- **Bugünkü durum:** Episode `ActivityEntry`; zaman, aşama, seviye ve çevrilebilir `Msg` taşır, `ACTIVITY_LIMIT = 400` ile sınırlıdır (`packages/pipeline/src/state.ts:237-250`). Episode runner günlük girdilerini duruma ekler ve `heartbeatAt` günceller (`packages/pipeline/src/pipeline.ts:401-405, 478-480`); `runStatusOf`/stall eşiği `packages/pipeline/src/estimate.ts` içindedir. Studio `ActivityTab` ile filtrelenebilir panel sunar (`apps/studio/src/app/episodes/[id]/activity.tsx:53-95`), episode sayfası buraya bağlar (`episode-view.tsx:218`). Work `WorkState` yalnız `lastError`, `waitingFor`, `stats` alanlarına sahiptir (`packages/pipeline/src/works.ts:20-32`); `runWork` gate'te beklemeyi, aşama başarı sayısını ve ham hata metnini saklar ama append-only günlük/heartbeat tutmaz (`works.ts:165-225`). Work modülleri `photo.ts:87`, `character-work.ts:113`, `game-asset-work.ts:13`, `model3d.ts:16` aşama modülleridir; video work durumu episode'a delege edilir. Medya gateway log callback'i provider denemesi/başarı/hata metinlerini üretir (`packages/media-gateway/src/gateway.ts:245-299`), fakat `runWork` bunları WorkState etkinlik geçmişi olarak standartlaştırmaz.
- **Tasarım/veri:** `WorkState.activity` için Episode `ActivityEntry`/`ACTIVITY_LIMIT` desenini paylaşan, son 400 girdilik günlük; yerelleştirilebilir `msg()` ve level/stage/time ile provider/model, duration, cost alanları. `runWork` aşama başlangıç/bitişini, gate beklemesini, başarı/hata ve heartbeat'i yazar. Gateway callback'i seçilen provider, fallback/retry denemeleri ve ACP ile aynı token/key redaksiyonundan geçmiş hata özetini ekler; ajan çağrıları model adıyla, QC sonucu da seviyeli kayıtla günlüğe girer. `lastError` geriye uyumlu kalır ve detaylı başarısızlık özeti için kaynak olur.
- **UI:** Ortak `ActivityLog`, mevcut episode `ActivityTab`/`ActivityLine` bileşenleri mümkün olduğunca genelleştirilerek Faz 2 `WorkShell` içine canlı yenilemeyle eklenir. Başarısız işin üstünde “ne başarısız oldu / neden / sonraki adım” özeti görünür; varsa Faz 10 model seçicisine “başka modelle dene” bağlantısı verir. Work heartbeat'i için episode `STALL_AFTER_MS` benzeri eşik kullanılır; durum “takılmış olabilir” diye açıkça belirtilir, otomatik yeniden çalıştırma yapılmaz. Video work'ünde episode günlük paneli tek doğruluk kaynağı kalır; çift günlük tutulmaz.
- **Testler/uyumluluk:** eski WorkState.activity yoksa boş kabul; sınır 400; mesaj dili seçimi; tüm provider/agent/gate/QC olay tipleri; redaction'da token/key sızıntı testi; canlı panel/başarısızlık özeti/stall eşiği; episode günlük regresyonu. Giderilmiş eski hatalar için geçmiş uydurulmaz.
- **Risk/boyut:** **L**. Günlükte hassas istem/yanıt saklanmamalı; yalnız redakte edilmiş kısa hata özeti tutulmalı. Gateway log callback'lerini work bağlamına bağlamak ve episode/video work çift sayımını önlemek kapsamın ana riskidir.

### Faz 10: Üretim başına sağlayıcı ve ajan modeli seçimi — **L** — karar: D16–D18

Çözdüğü: deneysel üretimlerde sağlayıcı/model kontrolünün olmaması ve küresel ajan modeli ayarının tekil işler için yetersiz kalması.

- **Bugünkü durum:** `GenerationRequest` (`packages/media-gateway/src/types.ts:24-45`) `capability`, `quality` ve içerik alanlarını taşır; `providerId`/model alanı yoktur. `MediaGateway.plan` sağlayıcıları `rankProviders` ile sıralar (`packages/media-gateway/src/gateway.ts:171-173`); yönlendirici kalite eşiği, tier ve maliyete göre puanlar (`packages/media-gateway/src/router.ts:85-99`). Sağlayıcı kayıtları/adapter'lar `registry.ts` ve fal katalog dosyalarında tanımlıdır. Work girdilerinde `providerId` (ör. `GameAssetItemState.providerId`, `packages/core/src/work-kinds.ts:20-35`) görülebilse de tüm türler için standart tercih yoktur; foto/karakter/3D/video tercihleri tutarlı biçimde saklanmaz. `runStructured(call,deps)` imzası çağrı başına model seçeneği sunmaz (`packages/agents/src/runner.ts:168`); rol modelleri `models` üzerinden küresel belirlenir (`packages/core/src/models.ts:1-60`).
- **Tasarım:** Faz 2 `ToolForm` içine ortak, isteğe bağlı iki seçici: medya sağlayıcısı/modeli ve role göre ajan modeli. Photo, character, game asset, 3D ve video preset/episode formlarında gösterilir. Varsayılan `Otomatik (önerilen)` mevcut router davranışını korur. Katalogda kayıtlı ve yapılandırılmış sağlayıcılar fiyat, `verified` durumu ve abonelik/kota/ücretsiz etiketiyle görünür; eksik anahtar veya erişilemeyen sağlayıcı açıklamalı devre dışı kalır. Serbest metin komut kabul edilmez; yalnız katalog ID'leri doğrulanır. ACP modellerinde `acpAllowed` kısıtı değişmez.
- Seçim work `input`'unda saklanır; tekrar deneme ve yeniden çalıştırma aynı seçimi taşır. Çıktı metaverisine gerçekleşen sağlayıcı/model eklenir ve `OutputCard`'da gösterilir. Çıktıdan “Aynı istemi başka modelle dene” yeni work/deneme girdisini üretir, özgün çıktıyı değiştirmez. Tahmin endpoint'i ve `pnpm ys plan` seçili ID'yi hesaba katar; otomatik yönlendirme mevcut tahmini sürdürür.
- **API/veri:** tipli `providerSelection` ve role→`agentModelId` alanları work girdisine; tamamlanan çıktılara gerçekleşen provider/model metaverisi. Planlama API'si seçimi doğrular, tahmini döndürür; run API'si aynı doğrulamayı tekrarlar. Eski girdiler alan yoksa `auto` sayılır; eski çıktı/kayıtlar bilinmeyen sağlayıcı bilgisi uydurmaz. `GenerationRequest` seçili provider/modeli taşıyacak şekilde genişletilir; router açık seçimde yalnız o kayıtlı ve uygun adapter'ı planlar.
- **Testler:** şema ve eski kayıt geriye uyumu; katalog dışı ID/ACP reddi; router pin/auto sıralaması; configured/unavailable UI ve maliyet tahmini; work retry/rerun aktarımı; çıktı metaverisi ve A/B kopya girdisi; `pnpm ys plan` seçimi. Sahte provider/ajan kullanılır, ücretli çağrı yok.
- **Risk/boyut:** **L**. Sabit fiyat ve abonelik kotası gerçek çağrı maliyetini göstermeyebilir; `verified` güncelliği ve anahtar varlığı hassas bilgi sızdırmadan açıklanmalı. Sabitlenen sağlayıcının hata halinde otomatiğe sessiz düşmesi seçimi ihlal eder; açık kullanıcı onayı olmadan fallback yapılmamalı.

## 10. Ürün kararları (cevabı sizden bekleyen sorular)

Her soruda önerim kalın.

| # | Soru | Önerim |
| --- | --- | --- |
| D1 | Proje zorunlu üst konteyner mi? (Her üretim bir projeye bağlı; projesiz video kalmasın.) | **Evet; "Genel" varsayılan proje var, seçici her yerde "+ Yeni proje" sunar.** Zorunluluk video için de geçerli |
| D2 | Her videonun gizlice açtığı otomatik proje ne olsun? | **Korunur ama `auto-video` işaretli, seçicilerde gizli; Projeler'de "Videolar (otomatik)" altında kapalı grup; "Projeye taşı/yeniden adlandır" eylemi** |
| D3 | Kullanıcı terimi: "Bölüm" mü "Video" mu? | **"Video"; "bölüm" yalnız dizi (`series`) içinde. Teknik adlar (`episode`, `work`, `job`) arayüzde görünmez** |
| D4 | Tek karakter kaydı iki temsil taşısın mı (SVG çizim + kimlik kartı)? | **Evet: kayıt tek, iki temsil; Studio karakteri için "Video için çizim üret" (kimlik kartı referanslı, ajan çağrısı, açık onay)** |
| D5 | Onaysız (taslak) kimlik kartı videoda/foto/oyunda seçilebilsin mi? | **Seçilebilsin ama uyarılı; oyun varlığı onaylı kart şartını korusun** |
| D6 | Menü adı "Modeller" (ajan modelleri) değişsin mi? | **"Ajanlar ve modeller"; 3D "3D modeller"** |
| D7 | Galeri tek mi, proje içi ayrı mı? | **Aynı bileşen, iki giriş: `/library` (küresel) ve proje "Galeri" sekmesi (süzgeçli)** |
| D8 | Üretimleri/çıktıları projeler arası taşıma? | **İlk sürümde hayır** (`source.projectId` değişmez kabul); gerekirse "kopyala" |
| D9 | Proje silinince ne olsun? | **Onay + etki özeti; galeri kayıtları gider (mevcut `deleteProject`), bölümler silinmez, video work'ü olan projede uyarı** |
| D10 | Proje bazlı maliyet için ledger'a `projectId`/`workId` eklensin mi? | **Evet (opsiyonel alan); eski kayıtlar iş eşlemesiyle hesaplanır** |
| D11 | Foto/karakterin 3D'ye referans olması (palet/oran) kapsamda mı? | **Faz 8'de yalnız "renk paleti ve stil" referansı; görselden 3D yok** |
| D12 | URL düzeni: `/projects/[id]/…` ana, `/episodes/[id]` kalıcı bağlantı olarak kalsın mı? | **Evet; eski rotalar kalıcı yönlendirme** |
| D13 | "Araçlar" menüsü adı/rolü? | **"+ Oluştur ▾" açılır menü (5 tür); `/tools` → `/create`; araç sayfası "proje seç + formu doldur"** |
| D14 | Proje düzeyinde varsayılan stil paketi ve karakter seti? | **Opsiyonel proje ayarı (Faz 4); formlar önceden doldurur** |
| D15 | Ana sayfa neyi öne çıkarsın: son çıktılar mı, bekleyen onaylar mı? | **Bekleyen onaylar + hatalar üstte, sonra son çıktılar ve projeler** |
| D16 | Her üretimde sağlayıcı/model seçimi varsayılan mı olsun? | **Otomatik (önerilen) varsayılan; katalogdan isteğe bağlı sabitleme ve seçim kullanılabilirliği/fiyatı önceden gösterilir.** |
| D17 | Deneme seçimi nasıl kalıcı olsun; başka modelle deneme özgünü değiştirsin mi? | **Seçim work girdisinde saklanır; başka model denemesi özgün çıktıyı koruyan yeni bir deneme/work oluşturur.** |
| D18 | Ajan modeli kullanıcıya ne kadar açılmalı? | **Yalnız ilgili rol için katalogda izinli model seçimi; ACP'de `acpAllowed` zorunlu, serbest komut yok.** |
| D19 | Work etkinlik geçmişi ne kadar saklansın? | **Son 400 yapılandırılmış kayıt; eski WorkState kayıtları boş günlükle açılır.** |
| D20 | Hata metninde hangi ayrıntı gösterilsin? | **Kullanıcıya redakte edilmiş kısa neden ve yapılabilir sonraki adım; token/key, ham prompt ve gizli yanıt yok.** |
| D21 | Takılmış iş otomatik yeniden başlatılsın mı? | **Hayır; heartbeat eşiği aşılınca “takılmış olabilir” göster, yeniden denemeyi kullanıcı başlatsın.** |

## 11. Riskler ve geri dönüş

| Risk | Önlem |
| --- | --- |
| Çok yüzeyli refaktör çalışan videoyu bozar | Episode API/rotaları (`/api/episodes/*`, `/episodes/[id]`) değişmez; yalnız sarmalayıcılar; eski rotalar yönlenir; her fazda tam test |
| %100 kapsam kuralı | `ProjectPicker`, `WorkShell` gibi ortak bileşenler önce, tek test paketiyle kapsanır; formlar onları kullanınca azalır |
| Galeri tarama maliyeti | Tek tarama + proje gruplama; ölçüm; eşik aşılırsa `gallery/index.json` (içerik adresli bloblara dokunmaz) |
| Migrasyon veri kaybı | Yalnız meta ekler, silmez; `--dry-run`; idempotent; kilitli işler atlanır |
| Ücretli çağrı tetiklenmesi | "Video için çizim üret" ve benzerleri açık onay + tahmin; testler sahte ajan/gateway |
| Terim değişikliği (TR/EN) | TR/EN anahtar eşleşmesi testi (yoksa Faz 6'da eklenir); README iki dilde; CHANGELOG İngilizce |

## 12. Denetim kanıtları

Ekran görüntüleri (git dışı, `.temp_files/ux-audit/`; 1280×800 aksi belirtilmedikçe, Studio EN dilinde):

| Dosya | Sayfa |
| --- | --- |
| `01-home-episodes.png` | `/` (Bölümler) |
| `02-tools.png` | `/tools` |
| `03-tools-character.png` | `/tools/character` (çıkmaz) |
| `04-tools-photo.png` | `/tools/photo` |
| `05-tools-game-asset.png` | `/tools/game-asset` |
| `06-tools-model3d.png` | `/tools/model3d` |
| `07-gallery.png` | `/gallery` |
| `08-characters.png` | `/characters` |
| `09-episodes-new.png` | `/episodes/new` |
| `10-episode-detail.png` | `/episodes/2026-12-04-why-the-sky-is-blue-in-one-minut-0d65f1` |
| `11-project-work-game-asset.png` | `/projects/<id>/works/<oyun varlığı işi>` |
| `12-tools-model3d-work.png` | `/tools/model3d/<proje>/<iş>` |
| `13-costs.png`, `14-models.png`, `15-pricing.png`, `16-lessons.png`, `17-rules.png`, `18-dev-tools.png` | ayar sayfaları |
| `19-projects-404.png` | `/projects` (404) |
| `20-home-mobile-390px.png` | `/` 390×844 |

Kod kanıtları (satır numarası değişebilir, dosya/sembol kararlı): `apps/studio/src/app/nav-menu.tsx` (`ITEMS`), `app/page.tsx`, `app/tools/page.tsx`, `app/tools/[kind]/page.tsx`, `app/projects/[id]/works/[workId]/page.tsx`, `app/api/projects/route.ts`, `app/api/episodes/route.ts` (`projectCreatedForEpisode`), `app/{photo,game-asset,model3d}-form.tsx`, `app/characters/{page,character-studio,character-bank}.tsx`, `app/character-bank-picker.tsx`, `app/new-episode-form.tsx`, `app/gallery/page.tsx`, `app/api/gallery/route.ts`, `packages/core/src/{work-kinds,video-presets,gallery,characters,photo,model3d}.ts`, `packages/pipeline/src/{works,characters}.ts`, `packages/media-gateway/src/ledger.ts` (`CostEntry.episodeId`).
