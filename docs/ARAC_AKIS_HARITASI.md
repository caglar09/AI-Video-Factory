# Araç akış haritası: hangi adımda hangi model kullanılıyor?

Bu harita kodu okuyarak çıkarıldı (`packages/pipeline/src/*`, `packages/agents/src/*`). Amaç: model seçerken "bu ayar hangi adımı etkiliyor?" sorusunu cevaplamak.

## Önce üç tür "model" var

| Tür | Ne işe yarar | Nerede seçiliyor | Örnek |
|---|---|---|---|
| **Metin/ajan modeli (LLM)** | Düşünür, yazar, plan yapar, JSON/SVG üretir; bazıları görsel de "okur" (kare kontrolü) | Modeller sayfası, ajan başına (`claude-*`, ACP, OpenAI uyumlu) | senaryo yazımı, sahne planı, kalite kontrol |
| **Medya modeli** | Gerçekten görsel / ses / video üretir veya sesi yazıya çevirir | Yapılandırma sekmeleri (env) + işte "sağlayıcı" seçici; otomatik seçim kalite/maliyet skoruyla | görsel (t2i), seslendirme (tts), klip (i2v), transkripsiyon (stt) |
| **Yerel kod (model yok)** | Bilgisayarda çalışan, API'siz iş | seçilemez | render (Remotion), müzik/ses efekti sentezi, şeffaflık (sharp), atlas, GLB üretimi |

Önemli sonuç: **birçok araçta "görsel modeli" hiç kullanılmıyor, işin çoğunu LLM yapıyor.** Mesela vektör tarzı video çizimleri SVG olarak LLM tarafından yazılıyor; görsel (t2i) modeli sadece belirli adımlarda devreye giriyor.

---

## 1. Video (bölüm) hattı

Adımlar `STAGES` sırasıyla: style → story → script → cast → concept → voice → shots → keyframes → clips → timeline → render → package → short → review. İnsan onayı üç yerde: senaryo, konsept, önizleme (render öncesi).

| Adım | Ne yapar (sade) | Kullanılan model | Tür |
|---|---|---|---|
| **style** | Videonun görsel stilini seçer/yazar (renk, çizgi, doku) | `style-picker` (otomatik) veya `art-director` (özel) | LLM |
| **story** | Konudan hikâye iskeleti çıkarır (opsiyonel araştırma) | `story-architect` | LLM (yaratıcı seviye) |
| **script** | Sahne sahne anlatım metni yazar, sonra düzeltir | `screenwriter`, `script-doctor` | LLM (yaratıcı) |
| **cast** | Karakterleri ve mekânları belirler; gerçek kişiyse görünüş analizi | `casting-director`, `likeness-analyst` | LLM (görsel okur) |
| **concept** | Karakter/mekân/obje çizimlerini üretir ve kontrol eder | **Vektör (ana yol):** `vector-designer:*` (SVG çizer), `asset-planner`, `asset-guess` + `asset-gate` (kalite kapısı), `prop-physics`, `figure-designer` (3D figür). **Raster yolu:** mekân için **t2i / i2i_multiref** | LLM (+ t2i sadece raster) |
| **voice** | Anlatımı seslendirir, kelime zamanlarını çıkarır | `pronouncer` (okunuş) + **tts_timestamps** (yoksa **tts**) | LLM + ses modeli |
| **shots** | Her sahneyi çekimlere böler, kamera/hareket/jest planlar, set eşyası seçer | `vector-director` / `director`, `set-dresser` | LLM |
| **keyframes** | Çekimlerin karelerini çıkarır ve denetler | Vektörde: çizimler kodla birleştirilir, taslak kareleri `scene-critic` inceler (görsel okur) ve gerekirse sahneyi `vector-director` yeniden planlar. Raster yolunda: **t2i / i2i_multiref** + `frame-inspector` | LLM (+ t2i raster) |
| **clips** | Sadece "AI klip" olan çekimlerde kareyi videoya çevirir | **i2v** (klip modeli; "mixed" hareket modunda) | Video modeli |
| **timeline** | Zamanlama, altyazı, **müzik ve ses efekti** | Yok: müzik ve SFX kodla sentezlenir (ElevenLabs müzik/SFX bu hatta kullanılmıyor) | Yerel kod |
| **render** | MP4'ü çizer | Yok (Remotion + Chrome) | Yerel kod |
| **package** | YouTube başlığı/açıklama/bölümler, küçük resim | `packager` | LLM |
| **short** | Dikey Short'u seçilen sahnelerden yeniden render eder | Yok (aralığı `packager` seçmişti) | Yerel kod |
| **review** | Render sonrası kare denetimi, ders çıkarma | `scene-critic`, `lesson-curator` | LLM (görsel okur) |

Kısaca: bir video için gerçek **medya** modeli ihtiyacı yalnızca **seslendirme (tts)**, istenirse **klip (i2v)** ve raster yolunda **görsel (t2i)**; geri kalan 20+ ajan LLM.

## 2. Fotoğraf
1. İstem iyileştirme (isteğe bağlı): `art-director` (LLM).
2. Görsel üretimi: **t2i**; karakter/referans seçildiyse **i2i_multiref**.
3. Çıktı galeriye kaydedilir. (Başka adım yok.)

## 3. Karakter
1. Kimlik kartı taslağı (kodla, Studio onayına kadar taslak kalır).
2. Görseller: **t2i** veya referanslı **i2i_multiref**.
3. Kalite kontrol: `asset-guess` + `asset-gate` (LLM, görsel okur).
4. Onayla → paylaşılan karakter bankası.

## 4. Oyun varlığı
Özet → istem → **t2i / i2i_multiref** (onaylı karakter kartları referans) → şeffaf arka plan (yerel, `sharp`) → inceleme (sen) → atlas paketleme (yerel kod) → dışa aktarma. Bu araçta kullanılan tek model **görsel modelidir**.

## 5. 3D model
`model3d-designer` (LLM) basit şekillerden oluşan JSON tarif yazar → three.js ile GLB üretimi (yerel kod, model kodu çalıştırılmaz) → önizleme ve onay. Görsel/ses modeli yok.

## 6. Kendi videolarından Short (footage)
**stt** (konuşmadan yazıya: ElevenLabs Scribe veya yerel whisper) → `footage-editor` (karelere bakıp kurguyu planlar, LLM) → kesim (ffmpeg, yerel) → `footage-inspector` (kadraj kontrolü, LLM) → istenirse anlatım için **tts** → müzik/SFX kodla.

## 7. YouTube'dan Short'lar
yt-dlp indirir (yerel) → altyazı yoksa **stt** → `youtube-analyst` (sahneleri/anları çıkarır, LLM, kontakt sayfası görür) → `youtube-curator` (aday sıralar) → seçilen anlar footage Short'a dönüşür. Render yok, sadece analiz.

## 8. Motion-graphics film
`motion-director` (tüm filmi JSON olarak yazar, LLM) → kare kontrolü `film-critic` (LLM) → isteğe bağlı **tts** → müzik/SFX kodla → render (yerel). Karakter ve görsel modeli yok.

---

## Planda ne değişiyor?

Bu harita, planın en önemli parçasını netleştiriyor: **model seçimini "teknik rol adı" yerine "bu adımda ne oluyor" diye göstermek.**

1. **Görev tablosu bu haritadan kurulur.** `model-tasks.ts` her adım için: sade ad ("Senaryo yazımı"), tek cümle açıklama ("Sahne sahne anlatım metnini yazar"), hangi araç/adımlarda geçtiği, tür (LLM / medya / yerel kod), gerekli yetenek (görsel okuyabilmeli mi?) ve varsayılan seviye. Yeni ajan eklenince tabloya eklenmeden derlenmez (test).
2. **Her araç sayfasında akış şeridi:** adımlar sırayla, her biri için "ne yapar" + seçili model + ücret rozeti. Model kullanmayan adımlar "yerel, model gerekmez" olarak görünür; böylece "bu araç için neyi seçmem gerekiyor" sorusu bitiyor (fotoğrafta 2 seçim, 3D'de 1, videoda ~4 grup).
3. **Seçici akıllı olur:** görsel okuması gereken adımlara (kalite kontrol, kare denetimi) görsel desteği olmayan modeller seçilemez/uyarı verir; ses adımlarına yalnız TTS/STT modelleri çıkar.
4. **Ayarlar sayfası aynı görevleri kullanır:** Görev Yönlendirme ekranında her satırın altında bu açıklama ve "şu araçlarda kullanılır" etiketi.
5. Bulgu: ElevenLabs müzik/SFX ve Gemini Veo/Omni gibi bazı adaptörler katalogda var ama hiçbir hat kullanmıyor ya da sadece i2v'de kullanıyor; katalogda "kullanıldığı yer: yok" gösterilir ki gereksiz ayar kalabalığı olmasın.
