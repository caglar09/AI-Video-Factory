# AI Video Factory

[English](README.md) · **Türkçe**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Release](https://img.shields.io/github/v/release/ersinkoc/AI-Video-Factory)](https://github.com/ersinkoc/AI-Video-Factory/releases)

![AI Video Factory stil kataloğu.](docs/assets/ai-video-factory-0.6.0-styles.png)

Bir konudan seslendirilmiş, animasyonlu YouTube videosu üretin. Claude ajanları hikâyeyi ve senaryoyu yazar, çekimleri planlar, vektör çizimleri tasarlar ve sonucu inceler. Medya sağlayıcıları ses, görsel ve klipleri üretir; Remotion son videoyu render eder. Aynı fabrika kendi görüntünüzden ya da bir YouTube videosundan dikey Short keser ve bir briften hareketli grafik filmi yapar. Web Stüdyo süreci görünür kılar, onayları size bırakır.

[Dokümanlar](docs/README.md) · [Başlangıç](docs/GETTING_STARTED.md) · [Stüdyo rehberi](docs/STUDIO.md) · [CLI rehberi](docs/CLI.md) · [Sürüm geçmişi](CHANGELOG.md)

## Neler yapabilirsiniz?

- **Dört görsel mod:** iskeletli vektör animasyon, hareketli sabit görseller, görsel ve AI klip karışımı veya tamamen üretilmiş klipler.
- **3D sahneler (deneysel):** vektör bölüm three.js ile 3D çizilebilir: oda zemine ve duvara izdüşer, kişiler ve nesneler bölümün kendi çizimleriyle derinliklerinde durur, kamera her çekimde aralarında hareket eder. 3D görünümlü pakette kişiler 3D figür olur, masa, oturak ve dizüstü 3D kurulur.
- **77 stil:** tutarlı palet, çizim kuralları ve dokular; yeniden kullanılabilen karakterler, sunucular ve seri ayarları. *Ofis komedisi* çok büyük başlı, kısa gövdeli yetişkin karakterler çizer.
- **Birden fazla dilde seslendirilmiş video:** eşzamanlı altyazı, dudak hareketi, müzik ve ses efektleri. Stüdyo Türkçe ve İngilizce kullanılabilir.
- **Yayın paketi:** video, `.srt` altyazı, başlık, açıklama, bölümler, etiketler, kapak görseli ve yatay bölümlerden dikey Short.
- **Kendi görüntünüzden Short:** video ve fotoğraflarınızı yükleyin, süreyi seçin (15–180 sn); AI anlatımla ya da orijinal konuşmayla, altyazı, ekran yazıları, müzik ve efektle 9:16 bir Short kurgular.
- **Hareketli grafik filmi:** bir brif, marka renkleri ve logodan, sentezlenen müziğin vuruşuna kesilen kinetik yazı, grafik, diyagram, kart montajı, parçacık alanı ve 3D nesneden bir film; insan ve çizim yok, anlatım isteğe bağlı, 16:9 ya da 9:16.
- **YouTube videosundan Short:** uzun bir videonuz sahne sahne incelenip sahne günlüğü, kesilecek yerler ve sıralı Short adaylarına dönüşür; seçtikleriniz dikey Short olur.
- **ACP ile istediğiniz model:** Claude'un yanında her ajan, Antigravity (`agy`) gibi bir Agent Client Protocol ajanında ve onun Gemini, Claude ya da GPT-OSS modelleriyle çalışabilir; ajan **Ayarlar → Bağlantılar**'da eklenir, seçim **Ayarlar → Görev modelleri** (`/settings/models`) sayfasında görev ya da ajan başına yapılır. Bütün ajanları böyle çalışan anlatımsız bir hareketli grafik filmi hiçbir ücret doğurmaz.
- **Üretim boyunca inceleme:** senaryo ve konsept onayları, çekim önizlemeleri ve çizim denetimleri. Render'dan önce her kare bir kontrol listesiyle denetlenir ve 8/10 almalıdır; barajın altındaki sahneler yeniden planlanır, altında kalan sahne varken render onayınızı bekler. Seçili çekimleri bir notla yeniden yaptırabilir, bölümü render etmeden tarayıcıda oynatabilirsiniz.
- **Kaldığı yerden süren, maliyeti izlenen üretim:** aşama kaydı, üretim önbelleği, yedek sağlayıcı ve ücretli çağrılardan önce tahmin.

Her türün ne istediği, hangi adımlardan geçtiği ve ne verdiği [Bölüm türleri](#bölüm-türleri) altında. Harcama sınırı isteğe bağlıdır: sınır yazılmadıysa ücretli adım, fiyatı bilinen bir servisi çağırmadan önce durup bir kez sorar; onaylanan tutar (tahminin 1,25 katı) tavan olur. Yazılan bütçe ücretli görsel, ses ve video API'lerini sınırlar. Fiyat bildirmeyen bir servis sormadan hiç çağrılmaz: iş durur, servisin adını yazar ve fiyatın bilinmediğini söyler; bütçe yazılmış olsa da böyledir (bilinmeyen fiyatı hiçbir sınır tutamaz). Tek onay, o iş için adı geçen servisleri kapsar. Claude ajan kullanımı ayrı izlenir ve bu sınırı aşabilir. Ayrıntılar [Üretim özellikleri](docs/FEATURES.md) rehberinde.

## Medya Stüdyosu

Depoda dört Medya Stüdyosu iş aracı var: **Fotoğraf**, tek görsel, varyasyon ve istem toplu üretimi; **Karakterler**, ortak karakter kaydı, incelenebilir gerçekçi görünümler ve vektör video için çizgi görünümü (örnek resimler esin olarak kullanılır; kalite kontrolünün reddettiği çizim yine de kullanılabilir ya da notla yeniden çizdirilebilir); **Oyun varlıkları**, ikon/eşya kümeleri, şeffaf PNG ve sprite atlasları; **3D modeller**, istemden basit GLB nesneleri üretir. **Video**, YouTube, Shorts, Instagram Reels ve TikTok ön ayarlarıyla mevcut bölüm hattını kullanır. **Projeler** (`/projects`) üretimleri, çıktı sayılarını, durumları ve maliyetleri proje altında toplar; Proje zorunlu değildir: projesiz üretimler **Projesiz üretimler** altında görünür, bir üretim birden çok projede olabilir ve proje silerken üretimlerin kalacağı mı silineceği mi sorulur. Stüdyo açılışta **Stüdyo** (`/`) ekranını gösterir: beş araç (video, fotoğraf, karakter, oyun varlığı, 3D model) ve yanında tek iş akışı; süren ve sizi bekleyen işler üsttedir. Bütün çıktılar ve biten videolar **Kütüphane**'de (`/library`), ilerleme, hatalar ve kayıtlar **İşler**'dedir (`/jobs`); CLI fotoğraf, karakter, oyun varlığı ve model3d işlerini destekler. Örnek girdiler ve komutlar için [örneklere](examples/README.md) bakın.

## Hızlı başlangıç

**Node.js 24+** ve **pnpm 11** gerekir. FFmpeg kurulum için isteğe bağlıdır; bazı video işlerinde kullanılır. Docker da isteğe bağlıdır. Ajanlar için Claude Code'da oturum açın veya `ANTHROPIC_API_KEY` ayarlayın; Codex CLI görsel üretimi isteğe bağlıdır (`YS_IMAGE_CLI=codex`), Antigravity gibi ACP ajanları kendi CLI oturumlarını kullanır. OmniRoute isteğe bağlıdır; ayar adları `OMNIROUTE_URL`, `OMNIROUTE_KEY` ve `OMNIROUTE_IMAGE_MODEL` şeklindedir. Yalnız seçtiğiniz servislerin medya kimlik bilgilerini ekleyin.

Abonelik kotasıyla Codex CLI üzerinden görsel üretmek için Codex CLI'ı kurup oturum açın ve `YS_IMAGE_CLI=codex` ayarlayın. Bu, henüz doğrulanmamış `cli-image:codex` metinden görsele ve çoklu referanslı görselden görsele sağlayıcısını açar (en fazla dört PNG veya JPEG referans); API anahtarı ya da görsel başı API ücreti kullanmaz. `pnpm ys doctor`, sağlayıcıya bağlanmadan yerel `codex --version` komutunu denetler. Claude istemi yazıp kalite kapısında inceler; raster görsel üretmez.

Codex sınırlı ortam değişkenleriyle çalışır; ancak salt okunur sandbox erişilebilir dosyaları okuyabilir ve ağ erişimini engellemez. Üretilen görseller varlık deposuna kopyalandıktan sonra `$CODEX_HOME/generated_images` içinde kalır.

```sh
git clone https://github.com/ersinkoc/AI-Video-Factory.git
cd AI-Video-Factory
pnpm install
pnpm doctor:setup
```

`pnpm doctor:setup`, Node, pnpm ve isteğe bağlı yerel araçları denetler; `.env` yoksa `.env.example` dosyasını kopyalar. Mevcut `.env` dosyasına dokunmaz, değerlerini okumaz veya yazdırmaz; araç kurmaz ve sağlayıcı çağrısı yapmaz. Gerekirse sağlayıcı ayarlarını `.env` dosyasına yerel olarak ekleyin; kimlik bilgisi olmayan sağlayıcılar devre dışı kalır. Ardından Stüdyo'yu başlatın:

```sh
pnpm studio
```

**<http://localhost:3100>** adresini açın, bir bölüm oluşturun ve üretimden önce senaryo ile konsepti inceleyin. Tarayıcıda akıcı bölüm oynatımı için `pnpm studio:build`, ardından `pnpm studio:start` kullanın.

İlk fotoğraf için Stüdyo araç şeridinden **Fotoğraf**'ı seçin (`/?tool=photo`), ne göstermesini istediğinizi yazın (proje ve harcama sınırı zorunlu değildir) ve *Fotoğrafı üret*'e basın. CLI'da `pnpm ys project list` ile bir proje kimliği alıp (projesiz için `projesiz`) `pnpm ys photo new <project-id> --prompt "Güneş alan tuğla duvara yaslanmış kırmızı bisiklet" --budget 1` çalıştırın. Fotoğraf için kullanılabilir görsel sağlayıcı gerekir ve ücretli kota kullanılabilir; `pnpm doctor:setup` medya üretmez.

Kurulumu incelemek veya ücretli API çağrısı yapmadan yerel render denemek için:

```sh
pnpm ys doctor
pnpm ys render-demo
```

`pnpm ys backup`, kayıtların (projeler, bölümler, karakterler, galeri, ayarlar) sıkıştırılmış bir kopyasını `.data/backups/` altına yazar; `secrets.json`, `.env` ile görsel, ses, video ve 3D dosyaları alınmaz, onları ayrıca saklayın. Projeler `pnpm ys project list|link|unlink|delete` ile yönetilir; `delete` için `--mode keep` ya da `--mode with-works` zorunludur.

Demo, önizleme onayında durur; render'ı tamamlamak için [demo adımlarını](docs/CLI.md#local-render-demo) izleyin.

Varlıklar, maliyet defteri ve bölümler varsayılan olarak `.data` altında tutulur. Stüdyo'da giriş sistemi yoktur ve `127.0.0.1` üzerinde çalışır; ağ erişimini güvendiğiniz kişilerle sınırlayın. Yapılandırma için [Başlangıç](docs/GETTING_STARTED.md), ağ ayarları için [Stüdyo erişimi](docs/STUDIO.md#start-and-access) rehberine bakın.

Codex yazı ve görsel denetim görevleri, mevcut girişle kurulu Codex CLI uygulama sunucusunu (0.180.0 veya yeni) kullanır. Kayıtlı `acp:codex:<model>` seçimleri geçerlidir; çağrılar yalıtılmış, araçsuz geçici oturumda yapılır. Yeni işlerin bu yolu kullanması için uygulamayı güncelledikten sonra Studio'yu yeniden başlatın. Düşen çağrı nedenini söyler (kota, giriş, desteklenmeyen model, geçici kesinti); Codex satırındaki *Dene* model isteği göndermeden yalnız CLI'ın kurulu ve yeterince yeni olduğunu sınar.

## Bağlantılar ve model ayarları

Stüdyo'yu başlattıktan sonra `.env` dosyasını elle düzenlemeden yapay zekâ servislerinizi tek listede yönetmek için **Ayarlar → Bağlantılar** (`/settings/connections`) sayfasını açın: anahtarlar, abonelikli ve yerel araçlar, ComfyUI iş dosyaları ve komut satırı programları (ACP ajanları). Düzeltilecek şeyler üstte tek düğmeyle durur; *Dene* ve *Hepsini dene* yalnız bağlantıya bakar. Alttaki *Bu bilgisayar* bölümünde video çizimi, yerel program ve sınır ayarları ile terminalden gelen değerler vardır. Yapılan değişiklikler Stüdyo kataloğunu yeniden başlatma gerekmeden yeniler ve yeni CLI ile worker işleri tarafından otomatik okunur:

- **Öncelik sırası:** `kabuk ortamı > Stüdyo paneli > .env > kod varsayılanları`. Her alan tek tıkla `.env`/varsayılana sıfırlanabilir.
- **Salt-yazılır yerel sırlar:** Panelden girilen API anahtarları yalnızca yerel diskte `.data/secrets.json` (`0o600`, atomik yazım) dosyasında saklanır; `AssetStore`/S3'e asla yüklenmez, `GET /api/settings/config` yanıtında geri dönmez ve günlüklerle hata mesajlarından tam değer olarak redakte edilir. Panel sırlarını kapatmak için sunucuda `YS_STUDIO_ALLOW_SECRETS=0` ayarlayın.
- **Sunucu güvenlik sınırları:** Çalıştırılabilir dosya yolları (`YS_WHISPER`, `YS_WHISPER_MODEL`, `YS_BROWSER_EXECUTABLE`, `YS_MANIM`, `YS_LATEX_BIN`, `YS_YTDLP`) sunucuda `YS_ALLOW_EXEC_PATHS=1` açılmadıkça yalnızca sunucunun algıladığı adaylar arasından seçilebilir. `COMFYUI_URL` ve `OMNIROUTE_URL`, `YS_ALLOW_REMOTE_URLS=1` ayarlanmadıkça yalnızca yerel loopback adresleriyle sınırlıdır. `YS_ACP_COMMANDS` panelden düzenlenemez ve yalnızca salt-okunur listelenip tek tıkla ACP ajanı olarak eklenir.
- **Ücretsiz bağlantıyı test et & ComfyUI workflow'ları:** Test düğmeleri ücretli medya çağrısı yapmadan dosya varlığı, sürüm ve ücretsiz loopback/metadata uç noktalarını doğrular. Özel `t2i`/`i2i`/`t2v`/`i2v`/`depth`/`upscale` ComfyUI API workflow JSON dosyalarını doğrudan panelden yükleyebilir veya paket varsayılanına döndürebilirsiniz (`YS_COMFY_WORKFLOWS_DIR` ile de geçersiz kılınabilir).
- **`pnpm ys doctor` uyumu:** `pnpm ys doctor` etkili ortamı (`kabuk > panel > .env > varsayılanlar`) okuyarak panelde kaydedilen sağlayıcıları ve araç yollarını gizli değerleri sızdırmadan denetler.

### VoysLity (Türkiye'deki ElevenLabs satıcısı)

VoysLity yalnız seslendirme yapan yerleşik bir servistir: ElevenLabs modelleri (v4, v4 Turbo, v3, Multilingual v2, Turbo v2.5, Flash v2.5), Türk lirasıyla alınan kredi paketleriyle. **Gerçek bir çağrıyla doğrulanmadı**; [API belgesinden](https://voyslity.com/docs.php) yazıldı.

- **Tek anahtar.** `VOYSLITY_API_KEY` değerini **Ayarlar → Bağlantılar**'dan (ya da `.env`'den) ekleyin. Kullanım koşulları kişi başına tek hesaba izin verir; anahtar listesi ya da hesap değiştirme yoktur. *Dene* ücretsiz ses listesini okur, kredi harcamaz.
- **Seçmek.** Videonun sesinde servis olarak seçin ya da **Ayarlar → Görev modelleri → Anlatıcı sesi**'nde ilk sıraya koyun; sonra sesi listeden seçin (aşağıda) ya da kimliğini yazın. Kelime zamanı vermez (zamanlar sesten hizalanır); bu yüzden ElevenLabs de bağlı ve aynı sıradaysa ElevenLabs kullanılır.
- **Ses listesi.** VoysLity için ses kimliği sorulan her yerde (bir videonun sesini değiştirme, diyalog konuşanı, seri kadrosu) **Ses listesinden seç** düğmesi adla arar; dile, cinsiyete, yaşa, kaliteye ve kullanım alanına göre süzer, sıralar ve her sesin hazır örneğini çalar. Dinlemek ücretsizdir. Seçilen sesin kimliği aynı alana yazılır; ekranlar adını gösterir. Liste ve örnekler Stüdyo sunucusundan gelir; anahtar tarayıcıya inmez, tarayıcınız servise bağlanmaz. Servis, seslendirmeyle ortak olarak dakikada 20 isteğe izin verdiği için Stüdyo dakikada en çok 10 liste ister ve her yanıtı 5 dakika saklar. CLI ve MCP'de ses arama yoktur.
- **Fiyat.** 1 karakter = 1 kredi. Varsayılan 1000 karakterde 0,068 $'dır (en küçük paket); kendi paketinizin fiyatını aynı pencereye yazın. Ücretli servistir: harcama onayı ister ve ücretli yedek kapalıyken yedek olarak kullanılmaz.
- **İki kez ödenmez.** Bir istek en çok 5000 karakterdir; uzunu reddedilir, kesilmez. Yalnız servis isteği almadığını söylediğinde (429) yeniden gönderilir. Sonuç gelmezse iş bekletilir: **Devam et** (CLI `--retry-unknown`) önce o işin sonucunu sorar, yalnız servis hata ya da “iş yok” derse yeni ücretli istek yollar. Geciken iş 48 saate kadar sürebilir, sonuçlar 24 saat saklanır.

### OpenAI uyumlu sağlayıcılar

Ollama, LM Studio, OmniRoute, OpenAI, OpenRouter, Groq veya Together gibi OpenAI uyumlu uç noktalar **Bağlantılar** sayfasından (`/settings/connections`) ya da `YS_OPENAI_PROVIDERS` ortam değişkeniyle (`kabuk > panel > .env > varsayılanlar` önceliğiyle) tanımlanabilir:

- **Yetenekler ve modeller:** Her örnek `chat` (`POST /v1/chat/completions`, ajan rolü başına `openai:<id>:<model>` olarak seçilir), `t2i` (`POST /v1/images/generations`), `tts` (`POST /v1/audio/speech` ve isteğe bağlı `ttsVoice`; boşsa ses gönderilmez, sunucu modelin varsayılan sesini seçer) ve `video` (`POST /v1/videos/generations`; metinden ve ilk/son kareden video; doğrulanmamış: yanıt URL, base64 ya da `<uç>/<id>` adresinden sorgulanan iş kimliği olabilir; saniye başına fiyat) yeteneklerini ayrı ayrı açabilir. OmniRoute şablonu sohbet, görsel, ses ve videoyu birlikte açar. **Modelleri getir** düğmesi bağlantı anı SSRF korumalı ücretsiz `GET /v1/models` uç noktasını kullanır ve yetenek çıkarımı yapmaz.
- **Ücretlendirme ve anahtarlar:** Örnekler `free` (yerel/abonelik) ya da `paid` (yetenek başına tam sayı mikro-dolar olarak saklanan USD birim fiyatları) olabilir. Fiyatı bilmiyorsanız `unknown` seçin ("fiyat bildirmiyor" yazılır, $0 gösterilmez; sınır onu tutamadığı için her iş ilk çağrıdan önce sorar; ücret bilgisi olmayan kayıt da `unknown` sayılır, yalnızca açıkça `free` yazılan ücretsizdir); `paid` seçilirse resim, ses ve video için birim fiyat zorunludur; fiyatsız kayıt, fiyatını yazana ya da "fiyat bildirmiyor" seçene kadar kapalı kalır. API anahtarları `OPENAI_COMPAT_KEY__<ÖRNEK_ID>` (büyük harf, `-` yerine `_`) adıyla yalnızca yerel `.data/secrets.json` (veya ortam) içinde saklanır, panelden salt-yazılır yönetilir ve `YS_STUDIO_ALLOW_SECRETS=0` ile kapatılabilir.
- **Ağ güvenliği:** Yerel loopback adresleri (`localhost`, `127.0.0.1`, `[::1]`) HTTP/HTTPS kabul eder. Uzak adresler port 443 üzerinde HTTPS gerektirir, bağlantı anında özel/loopback/metadata IP adreslerini ve HTTP yönlendirmelerini engeller ve sunucunun yerleşik izin listesinde (`api.openai.com`, `openrouter.ai`, `api.groq.com`, `api.together.xyz`) veya `YS_ALLOWED_REMOTE_HOSTS` içinde bulunmasını şart koşar (güvenilen sunucularda tüm URL kısıtlarını gevşetmek için `YS_ALLOW_REMOTE_URLS=1`). `pnpm ys doctor` tanımlı örnekleri gizli anahtarları göstermeden listeler.

## Fotoğraf aracı

**Fotoğraf** paneli (`/?tool=photo`) tek görsel, tek tarifin varyasyonlarını ya da toplu üretim (her tarife bir fotoğraf) yapar. Biçim, stil ve isteğe bağlı hazır gerçekçi görünümler ya da galeri referans görselleri (`i2i_multiref`) seçilebilir; *Tarifi önce iyileştir* mevcut art-director ajanını kullanır. Fotoğraf işinde USD bütçe tavanı isteğe bağlıdır: yazılmazsa fiyatı bilinen görsel servisi çağrılmadan önce bir kez sorulur. Yalnız ücretli görsel üretimleri sayılır, LLM giderleri ayrı gösterilir. Sağlayıcı boyut eşlemeleri doğrulanmamıştır. Üretilen görseller ortak kütüphaneye (`/library`) kaydedilir ve her birinin kendi sonuç sayfası vardır (`/library/<öğe-kimliği>`). CLI: `pnpm ys photo new <proje-kimliği> --prompt "..." --budget 1`, `pnpm ys photo new <proje-kimliği> --prompt "..." [--ref öğe-kimliği] --dry-run` ve `pnpm ys photo run <proje-kimliği> <iş-kimliği>`.

## Video aracı

**Video** paneli (`/?tool=video`) mevcut bölüm hattını YouTube 16:9 ya da YouTube Shorts, Instagram Reels ve TikTok 9:16 ön ayarlarıyla besler. Onaylı ortak karakter bankasından seçilen karakter stilini ve çizgi ayarlarını korur. Her yeni video, bölüm kimliğine bağlı bir `video` iş kaydı olarak seçilen projeye, proje seçilmediyse **Projesiz üretimler**e eklenir (kendiliğinden proje açılmaz; eski sürümlerin otomatik açtığı video projeleri diskte kalır, videoları Projesiz'de görünür); bölüm durumu ve render mevcut pipeline'da kalır.

## Oyun varlığı aracı

**Stüdyo → Oyun varlığı** (`/?tool=game-asset`); zorunlu stil tarifi veya stil kilidiyle, isteğe bağlı olarak gerçekçi görünümü olan bir karakter (ön görünüş yeter) kullanarak 1–30 isimli ikon, eşya, tile veya arayüz görseli üretir. İş başı USD tavanına yalnız ücretli görsel üretimi sayılır; LLM defter kayıtları `llm` olarak ayrı tutulur ve tavana girmez. `pnpm ys game-asset new <proje-kimliği> --asset-name "İksir" --style "piksel sanat" --max-cost-usd 2 --count 30 --dry-run` sağlayıcı ve maliyet tahmini gösterir, iş oluşturmaz ve sağlayıcı çağırmaz. Üretimi başlatmak için `--dry-run` seçeneğini kaldırın; işi `pnpm ys game-asset run <proje-kimliği> <iş-kimliği>` ile sürdürün. Sonucu belirsiz öğeyi ücret riski nedeniyle yeniden denemek için önce `--retry-item 0` ile açıkça seçin. Stüdyo üretilen ve şeffaflık işleminden geçen görselleri beyaz ve koyu zeminde, QC bulgusu ve öğe maliyetiyle gösterir. İnsan inceleme onayı olmadan atlas aşaması çalışmaz. Sonuç sayfasında her öğede işaret kutusu (kusurlular işaretsiz gelir) ve *Yeniden çiz* vardır; *Seçtiklerimi onayla* yalnız işaretlileri tek sayfaya koyar, işaretli QC uyarılı görseller bulgularını korur. Onaydan sonra varsayılan 2 px padding ile döndürmesiz, deterministik MaxRects atlası ve TexturePacker/Phaser uyumlu manifest üretilir. Sayfa boyutu 4096×4096 ile sınırlıdır; kenar uzatma ayarlanabilir. Stüdyo önizleme ile manifest, sheet ve preview dosyalarını ayrı indirir. Ortak Kütüphane (`/library`) tüm varlıkları, fotoğrafları, karakterleri veya oyun varlıklarını filtreler; `/api/gallery` aynı `kind` filtresini kabul eder. `pnpm ys game-asset export <proje-kimliği> <iş-kimliği> [--output-dir atlas-klasörü]` onaylı çıktıları yerel klasöre yazar; yeni görsel üretmez.

Stüdyo'nun **Karakter** panelinde (`/?tool=character`) ya da **Karakterler** kütüphanesinden ortak karakter kaydı oluşturup karakter işiyle ön/yan/arka görünüş, dört ifade ve dört pozdan oluşan gerçekçi görünüm (kimlik kartı) üretebilirsiniz. Kart, bazı görseller eksikken de Stüdyo'da onaylanabilir; onay isteğe bağlıdır ve karta yeni bir görsel girince düşer. Gerçekçi video, fotoğraf ve oyun varlığı, ön görünüşü olan her kartı kabul eder; kart onaysızsa ya da sağ veya arka görünüş eksikse Stüdyo formları, CLI (stderr) ve MCP (cevapta `warnings`) bunu söyler. `pnpm ys character list`, `pnpm ys character create --name "Mina" --desc "Kısa koyu saç, mavi ceket"` ve `pnpm ys character new <proje-kimliği> --character <karakter-kimliği> --budget 2` komutları da kullanılabilir. `--slot` verilirse (örneğin `--slot right --slot back`) iş adım adım ilerler: iki ana resim adayı (`character select`), yalnız seçilen görünümler (`character views`), sonra onay (`character approve`); `character redraw` tek görünümü isteğe bağlı notla yeniden çizer, `character add-view` özel görünüm ekler. Denetimden geçemeyen görünüm artık işi durdurmaz: en iyi deneme kusuruyla karta girer ve kabul edilene kadar (`character accept`) referans olmaz. `--slot` verilmezse ön görünüm geçemediğinde iş yine durur, çünkü kalan on resim ona dayanır; yeni iş onu yeniden dener ve işaretli kalan görünümleri de yeniden çizer. Örnek fotoğraf verilip tarif boş bırakılırsa görünüş fotoğraftan yazılır. Stüdyo'da aynı adımlar ekrandır: `/characters/<id>/build` (tarif et, ana resmi seç, görünümleri seç) ve görünümlerin onaylandığı, yeniden çizildiği ya da eklendiği, geldiğiniz videoya ya da araca dönebildiğiniz karakter sayfası. `character edit <karakter-kimliği> --name … --desc …` adı ve tarifi değiştirir; `character accept` çizim sürerken de çalışır. **Çizim karakteri** (yaptığınız ya da kabul ettiğiniz banka çizimi) çizim kalır: sayfası çizgi videoya götürür; fotoğraf görünümü ayrı bir seçimdir ve hiçbir şey çizilmeden önce resim servisi, resim sayısı ve tutar gösterilir (CLI `--photo-look drawing|realistic`, MCP `photoLook`). Bu onaydan sonra çizim de iki görünümde ana resmin kimlik referansı olarak resim servisine gider; bağlı hiçbir servis referans resim almıyorsa onay bunu yazar ve resimler çizimsiz üretilir, gösterilen servis ve tutar gerçekten kullanılacak olandır. *Fotoğraf görünümünü kaldır* onu yeniden ayırır, çizim kalır. Karakter stilini korur: stil adı vermeyen yeni görünüm işi karakterde kayıtlı stili (kendi stiliniz dahil) kullanır; stili olmayan karakter için ilk seçilen stil karaktere yazılır. Fotoğraf ve oyun varlığı panelleri seçilen karakterin stilini ön seçer (kendi seçiminiz kazanır); fotoğraf görünümü olmayan çizim karakterinde o adımın bağlantısı çıkar. Çizgi olmayan videoda serinin çizim karakteri kadroya girmez; Stüdyo bunu karakter seçiminin altında, iş günlüğü, CLI ve MCP uyarı olarak söyler.

**Gerçekçi videolarda karakterler.** Raster modlarda (`still`, `mixed`, `animated`) video paneli gerçekçi görünümü (kimlik kartı) hazır ya da en az ön görünüşü olan taslak karakterleri listeler (onaysız ya da eksik kartta panel, karakterin karelerde değişebileceğini uyarır) (en çok 4; CLI `episode new --card id,id`, MCP `cardCharacters`). Kartlar yeniden çizilmeden kadroya girer; her karenin referansları karttan gelir ve çekime göre sıralanır (ön, yan, ifade, poz). Referans bütçesi, yönlendirmedeki ilk görsel modelin sınırıdır: OpenAI uyumlu bağlantılarda **En çok referans** alanı vardır (varsayılan 3; OmniRoute'un özel sağlayıcı katmanı gibi tek görsel alan sunucuda 1 yazın, karakter sayfası tek görselde birleştirilir). Referanslar 1024 px JPEG'e küçültülür, istem filigran istemez. QA açıkken ucuz bir `identity-checker` ajanı her karedeki (ve her klibin son karesindeki) kart karakterlerini karta göre puanlar; zayıf kare en çok iki kez yeniden çizilir, kimliği sapan klip atılır ve çekim resim kalır. Kayıtlı sanat stili olan kart karakteri kare stilini kilitler; bunun için hazır **Gerçekçi sinematik** stil paketi vardır. Videonun *Ayrıntı ve log* sayfasında referans planı, Önizleme ekranındaki *Neden?* altında benzerlik puanı görünür. Her adımı hangi modelin yaptığı yine sizin seçiminizdir: Ayarlar → Görev modelleri (*Örnekten resim*, *Kare incelemesi*).

OmniRoute i2i açıldığında abonelik/ücretsiz sağlayıcının ücretli sağlayıcılardan önce denenmesi bilinçli bir tercihtir; OmniRoute maliyeti kullanıcı USD tavanına sayılmaz.

### Görev yönlendirme (hangi adımı hangi model yapar)

Servisler **Ayarlar → Bağlantılar**'da eklenir. **Ayarlar → Görev modelleri** (`/settings/models`) araçların her adımını sade dille, üç grupta listeler (yazı, kontrol, resim/ses/video); az kullanılanlar *Diğer işler* altındadır. Her satır ana modeli ve olmazsa ne olacağını gösterir. Satırı açınca ana model ve en çok dört yedek, *Uzman* bölümünde de o görevin tek bir ajanı için ayrı model seçilir. Sırası yazılı görevde yalnız o sıra denenir (bağlı olmayan servis işaretli olarak sırada kalır ve atlanır); sırası olmayan görev otomatiktir. Yazı/ajan görevleri çağrı başarısız olursa yedekleri sırayla dener, medya görevleri listeyi sağlayıcı sırası olarak kullanır. Tek anahtar, *Ücretli yedeklere de geç* (varsayılan kapalı; bağlı ana model her zaman kullanılabilir; ücretli ve fiyat bildirmeyen yedekler yazı ve medya görevlerinde, ana model bağlı olmasa da atlanır; otomatik medya görevinde yalnız ilk servis ana sayılır), bütün görevleri kapsar ve görevler farklıysa "karışık" der. *Hepsine aynı modeli ver* bir gruba tek model yazar, kaç sıranın ve ayrı seçimin değişeceğini söyler, geri alınabilir. *Bütün modelleri gör* kataloğu açar (yetenek ve ücrete göre); seçiciler ve araç formlarındaki iş bazlı seçiciler yalnız katalogdan seçer (`GET /api/settings/catalog`). Ücretli yedek anahtarı işin kendi yedek listesine de uygulanır; açıkça asıl servis seçilen servis kullanılabilir. OpenAI uyumlu bir görsel üretilip dönen adresten indirilemezse tahmini ücret kaydedilir; video ve fotoğraf işlerinde başka bir ücretli denemeden önce istek sonucu belirsiz olarak bekletilir. Öncelik: işin kendi seçimi > tek bir ajan için seçilen model (*Uzman*) > görevin sırası > varsayılan seviye. Her aracın oluşturma formu adımlarını ve her birinin kullanacağı modeli gösterir. `settings/routing.json` dosyasında saklanır (`GET/PUT /api/settings/routing`). OpenAI uyumlu bağlantılar ayrıca `i2i` (`POST /v1/images/edits`) açabilir; aynı sunucuyu kapsayan bağlantı eski `OMNIROUTE_*` görsel adaptörlerinin yerini alır, Bağlantılar tek tıkla taşıma sunar; kayıtlı anahtarı da taşır ve eski satırı gizler. Bağlantılar birden fazla görsel, video ve ses modeli listeleyebilir (her biri katalogda ayrı model). Keşfedilen modeller aranabilir, gruplu ve açılır kapanır bir seçicide listelenir. Ayrıntı: `docs/MODEL_YAPILANDIRMA_PLANI.md` ve `docs/ARAC_AKIS_HARITASI.md`.

### 3D model aracı (prototip)

**Stüdyo → 3D model** (`/?tool=model3d`) paneli tek bir nesne istemi ve isteğe bağlı stilden ikili `.glb` dosyası üretir. `model3d-designer` ajanı Zod ile sınırlandırılmış bir ilkel JSON tarifi (`box`, `cylinder`, `sphere`, `cone`, `torus`; sınırlı parça ve grup sayısı, konum/döndürme/ölçek, renk, pürüzlülük/metallik) döner; modelin yazdığı kod asla çalıştırılmaz. Kod Node içinde `three.js` sahnesini kurup `GLTFExporter` ile `.glb` dışa aktarır, ortak galeriye (`media: "model3d"`) kaydeder ve `preview` onay kapısında durur. Sonuç sayfasında (`/library/<öğe-kimliği>`) döndürülebilir `GLTFLoader` + `OrbitControls` tarayıcı önizlemesini inceleyebilir, `.glb` dosyasını indirebilir, yeniden üretebilir veya onaylayabilirsiniz. CLI: `pnpm ys model3d new <proje-kimliği> --prompt "..." [--style-pack <id> | --custom-style-id <id>] [--approve]`, `pnpm ys model3d run <proje-kimliği> <iş-kimliği>` ve `pnpm ys model3d approve <proje-kimliği> <iş-kimliği>`.

## Video türleri

Stüdyo'daki video panelinin (`/?tool=video`) dört başlangıcı var: **Bir konu**, **Kendi çekimlerim**, **YouTube videosu** ve **Yazı ve grafik**. Her biri farklı girdi alır ve farklı bir şey üretir. Konudan yazılan videoda hazır resimlerini sahne de yapabilirsin: her biri en az bir çekimi olduğu gibi doldurur, tutarı yoktur (CLI `--scene-image <galeri kimliği>[=not]`). Her başlangıcın CLI karşılığı kendi açıklamasının sonunda. `episode new` bölüm kimliğini yazdıktan sonra `pnpm ys episode run <kimlik>` ile çalıştırın, `pnpm ys episode show <kimlik>` ile durumuna bakın.

### Konudan bölüm

Herhangi bir konuda seslendirilmiş, görselli bir video; 16:9 ya da 9:16.

**Verdikleriniz**
- **Konu:** tek zorunlu alan.
- **Seri:** isteğe bağlı. Var olan bir seriyi seçerseniz son bölümünün ayarları kopyalanır ve karakterleri öne çıkar.
- **Görünüm:**
  - *Çizgi:* Claude karakterleri, mekânları ve nesneleri SVG olarak çizer, kod canlandırır. Görsel ya da video API'si kullanılmaz.
  - *Animasyon:* seçtiğiniz stilde üretilmiş resimler.
  - *Gerçekçi:* fotoğraf gibi, gerçek kamera hissi.
- **Hareketli çekim** (*Animasyon* ve *Gerçekçi*):
  - *Hiçbiri:* kamera hareketli üretilmiş görseller.
  - *Önemli anlar:* sabit görseller ve belli bir oranda AI video klipleri.
  - *Hepsi:* her çekim bir AI klip.
- **Stil:**
  - **Stil:** *Otomatik*, 77 stilden biri ya da *Özel*.
  - **Stil ipucu:** isteğe bağlı serbest metin.
  - **Çizgi stili:** kalın kontur, konturksuz düz, el çizimi ya da mürekkep. Yalnız vektör modda.
  - **Karakter bankasından karakterler:** bir sunucu ve en çok beş oyuncu. Yalnız vektör modda.
- **Dil ve ses:**
  - **Dil:** Türkçe, İngilizce, İspanyolca, Brezilya Portekizcesi, Almanca, Fransızca, Arapça, Hintçe, Japonca ya da Endonezce.
  - **Anlatıcı sesi.** Sonradan video ekranındaki **Sesi değiştir** ile başka servis, model ve ses seçilir; uygulamadan önce kendi cümlenle örnek dinlenir. Çizimler ve çekimler durur, zamanlar yeni sese uyar; bitmiş videoda ses aynı videoda değişir (önceki video ve ses saklanır, yeni video sen onaylayınca render edilir) ya da istersen yeni sesle ayrı bir kopya açarsın. Seçilen servis başka biriyle değiştirilmez. CLI `episode voice <kimlik> <servis|auto> [--voice <ad>] [--copy]`.
  - **Yazı tipleri.** Planlayıcı, Google Fonts kataloğundan bir başlık ve bir altyazı yazı tipi seçer; videonun harfleri denetlenir ve dosya bir kez indirilir, seri aynı yazı tiplerini sürdürür. Dilerseniz siz seçin: **Değiştir**, örnek cümleli ve aramalı bir pencere açar; başlık ve altyazı ayrı seçilir, altyazı düz ya da kalın olur. Önizleme ve Bitti ekranları yazı tiplerini ve neden seçildiklerini gösterir ve değiştirmenize izin verir; ses ve çizimler aynı kalır, bitmiş video yalnız siz isteyince yeniden çıkar. Konuşma balonları, harita adları ve ekranlara çizilen yazılar kendi yazı tipinde kalır; kapak görseli de çıkarıldığı yazı tipinde kalır.
  - **Düşen değişiklik önizlemeyi götürmez.** Yeni taslak hazır olana kadar Önizleme durağı son çalışan taslağı oynatır; **Yeniden dene** ya da **Vazgeç** (önceki taslağa ya da videoya dönülür; üretim başlamaz, harcanan ücret geri gelmez) sunar. CLI `episode discard-change <kimlik>`.
  - **Önceki videolar saklanır.** Her render ve Short `.data/episodes/<kimlik>/renders/` altında kendi klasörüne yazılır; önceki taslaklar sürüm olarak kaydedilir (son 10, ayrıca en çok 3 sabitlenmiş sürüm ve her sesin en yeni sürümü). Video silinene dek diskte yer kaplar. Önizleme ve Bitti duraklarındaki **Sesler**, **Sürümler** ve **Videolar** sekmelerinde hazır sesi kendi eski taslağıyla dinleyip TTS çağırmadan kullanabilir, sürümü izleyip geri dönebilir, en çok üçünü sabitleyebilir, eski MP4 ve Shortları izleyip indirebilirsin. Eskimiş ses nedeni ile gösterilir; silinmiş dosya belirtilir. CLI ve MCP bitmiş videoyu yerinde değiştirir, kopya ayrı seçilir.
- **Süre:** 1, 3, 5 ya da 10 dakika, varsayılan 1; *Gelişmiş* altında 1–20 arası herhangi bir süre.
- **Maliyet:**
  - **Kalite seviyesi:** ekonomi, standart ya da premium.
  - **Bütçe sınırı:** isteğe bağlı, dolar olarak; ücretli görsel, ses ve video API'leri için. Boş bırakılırsa ücretli çağrıdan önce bir kez sorulur.
- **Anahtarlar:**
  - Dikey 9:16.
  - Videoya basılı altyazı.
  - Kare denetimi.
  - Gerçeklik denetimi: gerçek şeyler internetteki referanslardan çizilir.
  - Arka plan müziği ve ses efektleri.
  - Yatay bölümden dikey Short.
  - Yalnız vektör modda:
    - yürürken yandan görünüm;
    - sık kullanılan odaların ters açısı;
    - set dekoru: boş odalara mobilya parçaları ekler;
    - 3D sahne (deneysel, varsayılan kapalı): aynı bölüm 3D çizilir, kamera her çekimde döner, yaklaşır ya da kayar. Bitmiş bir vektör video, Bitti ekranındaki *Küçük değişiklik* ile 3D'ye çevrilebilir: senaryo, ses ve çizimler kalır, zaman çizelgesi ve render önizlemeyi onayladıktan sonra yeniden yapılır.

**Adımlar** (✋ üretimin sizi beklediği yerler)
1. Stil seçilir. Ajanlar hikâyeyi araştırıp senaryoyu yazar.
2. ✋ **Senaryoyu onaylayın.** Onaydan önce anlatımı düzenleyebilirsiniz.
3. Oyuncular seçilir, konsept çizilir: karakterler, mekânlar ve nesneler. Her çizim bir kalite kapısından geçer.
4. ✋ **Konsepti onaylayın.** Çizimleri reddedebilir, karakterleri değiştirebilirsiniz.
5. Üretim sırayla ilerler:
   1. anlatım ve kelime zamanlaması;
   2. çekim planları;
   3. çizimler ya da ana kareler;
   4. klipler;
   5. zaman çizelgesi, müzik ve ses efektleri.
6. Taslak kare denetimi her çekimi bir kontrol listesiyle puanlar. 8/10'un altındaki sahneler en çok üç turda yeniden planlanır.
7. ✋ **Önizlemeyi onaylayın.** Render etmeden tarayıcıda izleyebilir ya da seçtiğiniz çekimleri bir notla yeniden yaptırabilirsiniz.
8. Render, yayın paketi, Short ve son inceleme.

**Aldıklarınız**
- MP4;
- `.srt` altyazı;
- 1280×720 kapak görseli;
- başlık, açıklama, bölümler, etiketler ve hashtag'lerle `<kimlik>.youtube.txt` paketi;
- yatay bölümden 9:16 `<kimlik>.short.mp4`;
- her çekim için inceleme raporu.

**Maliyet**
- Claude ajanları.
- Anlatım (TTS).
- Canlı resim, karışık ve tamamen animasyon modlarında bir görsel API'si.
- Karışık ve tamamen animasyon modlarında bir video API'si.

Vektör mod görsel ya da video API'si kullanmaz. Stüdyo başlamadan önce bir tahmin gösterir.

Toplu silme her işi silmeden önce yeniden kontrol eder: çalışmaya başlayan veya onay beklemeye geçen iş, nedeni belirtilerek atlanır. Onay bekleyen tek bir iş, onay verildikten sonra yine silinebilir. CLI bölüm onayları ve aday seçimleri, bölüm çalışırken reddedilir.

Ücretli bir isteğin sonucu belirsizse `episode run`, `episode preview` veya `photo run` için açıkça verilen `--retry-unknown`, yalnızca çalışmanın gerçekten ulaştığı öğeleri yeniden dener. Reddedilen istekler, ilgisiz öğeler ve önbellekten karşılanan öğeler korumasını korur.

**CLI'dan**

```sh
pnpm ys episode new --topic "Osmanlı'da kahvehane yasakları" --lang tr --minutes 3 --motion vector --budget 5 --manual
```

| Seçenek | Değerler |
| --- | --- |
| `--look` | `animation`, `drawing` ya da `realistic`: hareket modunu, stili ve kare denetimini seçer. `--motion` verilirse o kazanır. |
| `--motion-brief` | Hangi çekimler nasıl hareket etsin, en çok 300 karakter (`vector` dışında). `--budget` yoksa ücretli klipler, çekimler belli olunca ayrıca sorulur. |
| `--motion` | `vector`, `still`, `mixed` ya da `animated`. Verilmezse mod `still`, `--clips` 0'dan büyükse `mixed` olur. |
| `--clips` | AI klip oranı, 0–1. |
| `--tier` | Varsayılan `economy`. |
| `--budget` | İsteğe bağlı. Yazılmazsa ücretli adım `pnpm ys episode approve-cost <id>` bekler. |
| `--lang` | Varsayılan `tr`. |
| `--minutes` | Varsayılan 3. |
| `--voice` | Anlatıcı sesi. |
| `--style` | Stil ipucu. |
| `--style-pack` | `auto`, `custom` ya da bir paket kimliği. |
| `--line` | Çizgi stili. |
| `--presenter` | Karakter bankası kimliği. |
| `--with` | Virgülle ayrılmış karakter bankası kimlikleri. |
| `--series` | Seri adı. |
| `--vertical` | 9:16 bölüm üretir. |
| `--heading-font`, `--caption-font`, `--caption-look plain\|bold` | Katalog adıyla yazı tipi; verilmezse planlayıcı seçer. |
| `--no-captions`, `--no-qa`, `--no-realism`, `--no-reverse-views`, `--no-set-dressing` | İlgili anahtarı kapatır. |
| `--side-views` | Yürürken yandan görünümü açar. |
| `--world` | Vektör bölümü 3D sahne olarak çizer. |
| `--manual` | Her onayda durur. |

`--manual` olmadan CLI senaryoyu ve konsepti kendisi onaylar. Ancak barajın altında sahne kaldıkça render yine bekler.

### Diyaloglu video

Elinizdeki bir diyalogdan çizgi video: 1–4 konuşan, her biri kendi sesiyle. Üretimde kabul edilen replikler kelimesi kelimesine kullanılır. İsteğe bağlı yardımcı replik veya düzeltme önerir; kayıtlı bölümü değiştirmez.

- **Verdiğiniz:** konuşanlar (bankadaki bir karakter ya da görünmeyen anlatıcı), sırayla replikleri ve isterseniz sahneler ile replik başına size özel bir not (ne demek istediği; seslendirilmez, gösterilmez).
- **Sesler:** her karakter dil başına varsayılan ses tutabilir (`bank voice`). Bölüm sesin kendi kopyasını saklar. Videonun dilinde sesi olmayan konuşan bölümün açılmasını durdurur; başka ses seçilmez.
- **Videoda:** yalnız konuşanın ağzı oynar, ötekiler dinler ve konuşana bakar, altyazı konuşanla değişir. Bir repliği ya da bir konuşanın sesini değiştirmek yalnız o replikleri yeniden okutur. 9:16 ve 16:9'da kadraj repliklere göre kurulur (herkes, yakın, bölünmüş ekran, kart ve konuşan, tam ekran metin).
- **Ekran metinleri (isteğe bağlı `elements`):** kendi kelimelerinizle kart, şerit, liste ve etiket. Yönetmen yalnız türü (boş bıraktıysanız), çekimi ve anı seçer; her öğe bir kez, okunacak kadar görünür ve yüzün ya da altyazının üstüne binmez.
- **Stüdyo'da yardımcı:** diyalog formundaki *Yapay zekâ ile yaz* (boş diyalog) ve *Yapay zekâya düzelttir* (tüm ya da seçili replikler) her değişikliği gerekçesiyle gösterir; tek tek ya da topluca kabul eder veya geri alırsınız, bu arada elle değiştirdiğiniz repliğin üstüne yazılmaz. Senaryo durağında yalnız sözler ve notlar düzeltilir; replik eklenip silinmez.
- **Yardımcı:** `pnpm ys dialogue write --file istek.json > diyalog.json` veya `dialogue revise --file istek.json`; MCP `dialogue_assist` ve `POST /api/dialogue/assist` aynı öneri servisini sunar. İstekte `request`, `noteLang`, `targetSec`, `lang` ve `speakers` bulunur; düzeltmede kararlı kimlikli `lines`, isteğe bağlı olarak da `selectedIds` verilir (yalnız bu replikler değişebilir, yeni replik eklenmez). Öneri; değişen, eklenen, çıkarılan ve yalnız notu değişen replikleri gerekçesiyle, yeni ekran metinlerini de ayrıca gösterir (mevcut `elements` değişmez). `seriesId` kadro ve ayarları sağlar; istekte yazılan konuşanlar, dil, mekân ve tempo seriden önce gelir. CLI öneri ayrıntılarını ve maliyeti stderr çıktısına yazar; LLM gideri ayrı kaydedilir. Sonucu kullanmadan önce inceleyin. Bölüm açmadan önce sesleri seçin.
- **Giriş:** Stüdyo (**Video** aracında **Diyalog** kaynağı ya da `/?tool=video&source=dialogue`), CLI ve MCP (`dialogue` ile `episode_create`). Stüdyo'da `Ad: söz` satırlarını yapıştırır ya da yazarsınız; tanımadığı adı tahmin etmez, sorar. Onaylamadan önce Senaryo durağında replikleri, repliğin konuşanını ve notunu, konuşan başına sesi (dinleme düğmesiyle) ve ekran metinlerini düzeltebilirsiniz.

#### Seriler

Seri, tekrar eden bir biçimin kurulumunu saklar; yeni bölümde yalnız diyaloğu verirsiniz: kadro (karakter, serideki ad, dil başına ses), görünüm, dil, en boy, mekân, ses anahtarları ve tempo. Stüdyo'da **Seriler** (`/series`), `pnpm ys series new --file seri.json` ya da MCP `series_save` ile kurulur.

- Bölüm kurulumun kopyasını alır. Seriyi değiştirmek ya da silmek açılmış bölümlere dokunmaz.
- Kadrodan çıkarılan karakter geri eklenebilir ve aynı sesle döner. Bir bölüm kadronun yalnız bir kısmını kullanabilir.
- Komut satırından: `pnpm ys episode new --dialogue diyalog.json --series <kimlik ya da ad>`.


```sh
pnpm ys bank import ada.svg --name Ada --desc "..." --pack office-comedy --voice-service <servis> --lang-voice tr=<ses kimliği>
pnpm ys episode new --dialogue diyalog.json --manual
pnpm ys episode run <kimlik>
```

```json
{ "topic": "Sabah sohbeti", "lang": "tr",
  "speakers": [{ "name": "Ada", "character": "<banka kimliği>" }],
  "lines": [{ "text": "Bunu gördün mü?" }] }
```

`bank import` hazır iskeletli bir SVG'yi (viewBox `0 0 400 800`) alır ve çizilen karakterlerle aynı temizleyici ile kalite kapısından geçirir. `pnpm ys episode voice <kimlik> <servis> --voice <ses kimliği> --speaker sp1` tek konuşanın sesini değiştirir.

### Kendi görüntünden Short

Kendi videolarınızdan ve fotoğraflarınızdan kurgulanan dikey bir Short (1080×1920).

**Verdikleriniz**
- **Dosyalar:** en çok 20 video ve görsel (mp4, mov, webm, mkv, m4v, jpg, jpeg, png, webp). Seçtikçe yüklenir.
- **Kısa bilgi:** isteğe bağlı.
- **Ekran yazıları:** en çok 60 karakterlik 8 satır.
- **Süre:** 15–180 saniye, varsayılan 30.
- **Dil, ses ve bütçe.**
- **Anahtarlar:**
  - *AI anlatımı:* kapalıyken yalnız orijinal ses kalır.
  - *Konuşma dökümü:* orijinal konuşma altyazı olur ve kurguya yardım eder.
  - Videoya basılı altyazı.
  - Arka plan müziği ve ses efektleri.

**Adımlar**
1. Her dosya taranır: her videodan kareler, konuşma dökümü açıksa kelime zamanlı döküm.
2. Kurgu ajanı kareleri ve dökümü görüp kurguyu yazar:
   - her biri kaynak aralığı, kırpma odağı, kadrajı ve sesiyle bir ila dört parçalık vuruşlar;
   - isteğe bağlı anlatım;
   - sizin ekran yazılarınız.
3. ✋ **Kurguyu onaylayın.** Kurgu ekranında bir sahnenin parça şeridini açıp şunları değiştirirsiniz:
   - sahne ve parça sırası (sürükleyerek ya da ok düğmeleriyle), istediğinizi çıkararak veya ekleyerek;
   - giriş ve çıkış noktaları (iki tutamak ya da tam saniye);
   - kırpma odağı ve kadraj;
   - ses, duygu ve yazılar.
4. Ardından:
   1. anlatım;
   2. hedef süreye zamanlama;
   3. kesilmiş özneyi ortalayan kadraj denetimiyle 9:16 kesimler;
   4. müzik ve ses efektleri.
5. ✋ **Önizlemeyi onaylayın.**
6. Render ve yayın paketi.

**Aldıklarınız**
- dikey MP4;
- `.srt` altyazı;
- Short'un kendisinden bir kapak karesi;
- `<kimlik>.youtube.txt` paketi.

**Maliyet**
- Claude ajanları.
- Anlatım (TTS), yalnız açıksa.
- Konuşmadan metne, yalnız döküm açıksa: ElevenLabs Scribe ile saati yaklaşık 0,40 $, yerel whisper.cpp ile ücretsiz (`YS_WHISPER`, `YS_WHISPER_MODEL`).
- macOS üzerinde yerel seslendirme (isteğe bağlı, $0): yerleşik `say` ses adaptörünü (`local:say`) açmak için `YS_TTS_LOCAL=say` ayarlayın (isteğe bağlı `YS_SAY_VOICE` ve `YS_SAY_RATE` geçersiz kılmaları). Açık olduğunda `local:say`, `ultra`/`economy`/`standard` seviyelerinde Gemini TTS'in önüne geçer (`premium` seviyesinde elenir); ElevenLabs anahtarı varsa `tts_timestamps` sağladığı için seslendirme aşamasında yine ElevenLabs seçilir.

**CLI'dan**

```sh
pnpm ys episode new --footage gezi.mp4 --footage gundogumu.jpg --sec 30 --overlay "Hayatımın sabahı" --manual
```

- Her dosya için `--footage`, her yazı için `--overlay` tekrarlanır.
- `--topic` kısa bilgidir.
- `--no-narration`, `--no-transcribe`, `--no-captions` ve `--no-qa` ilgili anahtarı kapatır.
- `--budget` isteğe bağlıdır.

### YouTube'dan

Sahibi olduğunuz uzun bir videonun analizi; ardından onu dikey Short'lara dönüştürürsünüz. [yt-dlp](https://github.com/yt-dlp/yt-dlp) gerekir.

**Verdikleriniz**
- **YouTube adresi:** videonun haklarına sahip olduğunuzu onaylarsınız.
- **Not:** isteğe bağlı.
- **Aday sayısı:** 1–12, varsayılan 6.
- **En kısa ve en uzun Short:** 15–180 saniye, varsayılan 20 ve 60.
- **Dil ve bütçe:** dil, rapor ve yazılar içindir.
- **Anahtarlar:**
  - *Konuşma tanıma:* yalnız videonun altyazısı yoksa kullanılır.
  - Short'lar için basılı altyazı, arka plan müziği ve ses efektleri.

90 dakikaya kadar videolar kabul edilir (`YS_YOUTUBE_MAX_MIN`).

**Adımlar**
1. Video en çok 1080p indirilir ve kütüphanede tutulur; ikinci bir analiz ya da Short'lar onu yeniden kullanır.
2. Döküm videonun altyazısından alınır: önce konuşulan dildeki elle yazılmış altyazı. Hiç yoksa konuşma tanıma çalışır.
3. Sahne geçişleri ve sessizlikler bulunur, her sahneden kareler alınır.
4. Analist ajanı videoyu altışar dakikalık pencerelerle, temas sayfaları ve döküm üzerinden inceler. Ardından seçici ajan Short adaylarını sıralar.
5. Aday sınırları kelime sınırlarına oturtulur ve süre sınırlarınızın içinde tutulur.

Onay da render da yok: sonuç bir rapordur.

**Aldıklarınız**

Videonun **Analiz** ekranı ilerlemeyi ve sahne akışını gösterir; **Short'ları seç** ekranında şunlar vardır:
- kancası, puanı ve YouTube'daki o ana bağlantılarıyla sıralı Short adayları;
- *Tüm sahneler* altında enerji ve kaliteyle sahne günlüğü, kesilmeye değer kısımlar ve nedenleri.

Adayları seçip **N Short yap** düğmesine basın. Her biri bir "Kendi görüntünden Short" bölümü olur:
- orijinal konuşma basılı altyazı olarak;
- kanca bir ekran yazısı olarak;
- render'dan önce kendi onayı.

**Maliyet**
- Analist ve seçici için Claude ajanları.
- Konuşmadan metne, yalnız videonun altyazısı yoksa.

**CLI'dan**

```sh
pnpm ys episode new --youtube https://www.youtube.com/watch?v=<kimlik> --count 6 --min 20 --max 60
pnpm ys episode run <kimlik>
pnpm ys episode shorts <kimlik> --candidates c1,c3
```

- `episode new --youtube` ayrıca `--no-transcribe` ve `--no-captions` alır.
- `episode shorts`, her Short'u üretilmeden önce Stüdyo'da düzenlemek için `--review`, ayrıca `--no-music` alır.

### Hareketli grafik filmi

İnsan figürü ve çizim olmadan, vuruşa oturan yazı, veri ve şekillerden oluşan kısa bir marka ya da anlatım filmi.

**Verdikleriniz**
- **Brif:** filmin rakamlar için tek kaynağı. Brifte olmayan bir grafik ya da kart rakamı "temsili veri" rozeti taşır.
- **Süre:** 10–180 saniye, varsayılan 30.
- **En-boy:** 16:9 ya da 9:16.
- **Dil ve bütçe.**
- **Marka renkleri:** en çok altı onaltılık kod.
- **Logo ve ekran görüntüleri:** en çok 12 görsel.
- **Anlatım:** varsayılan kapalı. Açıksa bir ses seçin; altyazı da onu izler.
- **Anahtarlar:** arka plan müziği ve ses efektleri.

**Film nelerden oluşur**
- **Kinetik yazı:** vurgu haplarıyla slam, rise, kelime kelime ya da bölüm kartı.
- **Veri:**
  - sıfırdan çizilen çubuklar ve çizgiler;
  - sayan sayaçlar;
  - bir değeri gösteren notlar.
- **Sistem diyagramları:** bağlantılar çizilerek gelir, üzerlerinde paketler yol alır.
- **Kartlar:** vuruşta kesilen kart ızgaraları ve tam ekran montajlar.
- **Parçacık alanları.**
- **Basit 3D nesneler:** logonuzu taşıyabilir.
- **Ritim:**
  - tek tempo (88–140 BPM), kanca, yükseliş, duruş, doruk ve çözülme bölümlerinden bir ritim çizelgesi;
  - vuruşta geçişler;
  - görüntüye kilitli sentezlenmiş müzik ve ses efektleri.

**Adımlar**
1. Yönetmen ajanı filmin tamamını tek çağrıda veri olarak yazar. Yazdığı kod çalıştırılmaz.
2. Kod ritmi (3 saniyede kanca, uzun boşluk yok, yeterli kesme) ve her yazının okunma süresini denetler; bulguları yönetmene bir kez geri gönderir.
3. ✋ **Senaryoyu onaylayın.** Senaryo ekranı sahneleri temposuyla, bulguları düz cümlelerle listeler; ritim çizelgesi *Ritim ve tempo* altındadır. *Notla yeniden yaz* yönetmenden yeni bir sürüm ister.
4. Anlatım varsa zamanlama ona oturtulur. Ardından zaman çizelgesi, müzik ve ses efektleri hazırlanır.
5. Her sahnenin bir önizleme karesi olur; kare denetimi 10 üzerinden puanlar. Anlatımsız filmde 8/10'un altındaki sahneler bir kez yönetmene döner. Düzeltme yalnız kareler iyileşir ve ritim kötüleşmezse tutulur.
6. ✋ **Önizlemeyi onaylayın.**
7. Render, yayın paketi ve 16:9 filmden dikey bir Short.

**Aldıklarınız**
- MP4, 1920×1080 ya da 1080×1920;
- filmden bir kapak karesi;
- `<kimlik>.youtube.txt` paketi;
- anlatım varsa `.srt` altyazı;
- 16:9 filmden 9:16 Short.

**Maliyet**
- Bir yönetmen çağrısı ve kare denetimi: Claude ya da ACP ile ücretsiz.
- Anlatım (TTS), yalnız açıksa.

Ajanları `agy` gibi bir ACP ajanında çalışan anlatımsız bir film hiçbir ücret doğurmaz.

**CLI'dan**

```sh
pnpm ys episode new --film --topic "Relay dağıtımları 40 dakikadan 12'ye indiriyor" --sec 30 --color "#2563eb" --asset logo.png
pnpm ys episode run <kimlik>
```

- `--vertical` 9:16 film üretir.
- `--color` ve `--asset` gerektiği kadar tekrarlanır.
- `--narration` anlatımı açar, `--voice` sesi seçer.
- `--no-captions` ve `--no-qa` ilgili anahtarı kapatır.
- `--budget` isteğe bağlıdır.

### Model ve sağlayıcı ayarları

Yukarıdaki her ajan Claude'da ya da bir ACP ajanında çalışabilir; seçim Stüdyo'nun **Ayarlar → Görev modelleri** (`/settings/models`) sayfasında yapılır. Onaylar, yeniden deneme, `--until`/`--from`/`--only` ile aşama çalıştırma ve karakter kullanımı [CLI rehberinde](docs/CLI.md) açıklanır.

## MCP sunucusu

`apps/mcp`, bölüm ve Media Studio üretim hatlarını yerel bir **stdio** (varsayılan) veya isteğe bağlı **Streamable HTTP** Model Context Protocol sunucusu (`pnpm mcp`) olarak dışa açar; böylece dış kodlama ajanları (Claude Code, Codex, Cursor) Stüdyo çalışmasa bile bölüm, karakter bankası, galeri, Media Studio işleri, stil paketleri ve model ayarlarını yönetip çıktıları okuyabilir.

### Araçlar

- **Bölümler (Faz 1–2):**
  - `episode_list`: isteğe bağlı `status`, `series`, `q`, `offset` ve `limit` filtreleriyle bölüm özetlerini listeler.
  - `episode_show`: bölüm özetini, bekleyen onay kapılarını, `draftBelow` sahnelerini, yayın paketini ve maliyetleri gösterir (`timeline` içermez).
  - `episode_status`: canlı `runStatusOf`, `progressOf`, etkin `run.lock.json` kilidi ve bu MCP sunucusunun başlattığı işlerin redakte edilmiş son günlük satırlarını döner.
  - `episode_estimate`: Stüdyo `POST /api/estimate` ile aynı ücretsiz maliyet ve süre tahminini hesaplar.
  - `episode_create`: Stüdyo doğrulamasıyla normal konudan bölüm oluşturur (`look`, `motionMode`, `motionBrief`, `aspect`; `startRun` varsayılanı `false`; `run --until script` başlatmak için `startRun: true` verin; isteğe bağlı `wait` saniyesi). `dialogue` hazır repliklerden diyaloglu video açar.
  - `episode_create_footage`: `YS_MCP_ALLOWED_DIRS` içindeki yerel video/resim dosyalarından dikey footage Short oluşturur (`targetSec`, `overlays`, `narration`, `transcribe`, `startRun`, `wait`).
  - `episode_create_motion`: hareketli grafik filmi bölümü oluşturur (`topic`/`brief`, `sec`, `vertical`, `colors`, `YS_MCP_ALLOWED_DIRS` içinden isteğe bağlı `assets`, `narration`, `startRun`, `wait`).
  - `episode_create_youtube`: YouTube analizi bölümü oluşturur (`url`, zorunlu `rightsConfirmed: true`, `count`, `minSec`, `maxSec`, `transcribe`, `startRun`, `wait`).
  - `episode_make_shorts`: YouTube analizi adaylarından dikey Short bölümleri üretir (`candidates`, `review`, `music`, `startRun`, `wait`).
  - `episode_run`: ayrık bir CLI çalışması başlatır (`--until`, `--from`, `--only`); bölüm meşgulse (`episodeBusy`) reddeder. `from` veya `only` kullanımı ilgili aşamaları yeniden çalıştırır (ve yeniden ücretlendirir). İsteğe bağlı `wait` (üst sınırlı) saniyesi boyunca durumu izler ve istemci `progressToken` gönderdiyse `notifications/progress` yollar.
  - `episode_approve`: konsept adayı seçer ve `script`, `concept` veya `preview` kapılarını onaylar (`draftBelow` sahneleri varken `preview` onayı için açık `force: true` gerekir; isteğe bağlı `seen` (`episode_show` yanıtındaki `gateDigests` içinden o kapının değeri) verilirse içerik değiştiğinde onay reddedilir; isteğe bağlı `wait`).
  - `episode_replan`: vektör çekimleri yapımcı notuyla yeniden oluşturur (`shotIds`, `note`, isteğe bağlı `wait`).
  - `episode_redraw`: seçilen çekimleri yeni tohumla yeniden çizer (`shotIds`; Animasyon, karışık ve durağan bölümlerde isteğe bağlı `note`, ya da çizmeden hareketli/sabit yapmak için `moving`; isteğe bağlı `wait`).
  - `episode_set_voice`: videonun sesini değiştirir (`episodeId`, `providerId`, `voiceId`; boş `providerId` Ayarlar'daki otomatik sıradır; `copy: true` ayrı kopya açar; isteğe bağlı `wait`; diyaloglu videoda `speaker`).
  - `episode_versions`, `episode_restore_version`, `episode_pin_version`, `episode_unpin_version`, `episode_use_voice`: sürümleri listeler, sürüme döner veya sabitler ya da TTS çağırmadan hazır sese geçer.
  - `episode_discard_change`: taslağa işlenmemiş değişiklikten vazgeçip son çalışan taslağa döner (`episodeId`).
  - `episode_redraw_cast`: kadro durağında yalnız bir kişiyi, yeri ya da eşyayı yeniden çizdirir (`castId`, isteğe bağlı `note`, `wait`).
  - `episode_add_cast`: konsept onayından önce eksik kişi, yer ya da eşya (`kind`, `name`, `description`) veya kayıtlı karakter (`kind: "character"`, `characterId` ya da `key`) ekler.
  - `episode_edit_narration`: senaryo onayından önce sahne anlatımını düzenler (`sceneId`, `narration`, isteğe bağlı `fingerprint`; diyaloglu videoda `speaker` ve `note` ile birlikte `lineId`).
  - `episode_rewrite_script`: toplanan kaynaklarla senaryoyu yeniden yazar (senaryo yazarına isteğe bağlı `note`, isteğe bağlı `wait`).
  - `episode_set_lang`: senaryoyu başka dilde yeniden yazar (`lang`); hikâye ve elle yazılan okunuşlar kalır; senaryo onaylandıktan sonra reddeder (isteğe bağlı `wait`).
  - `episode_set_options`: bölüm seçeneklerini değiştirir (`captions`, `sfx`, `music`, `short`, `world`). Yazı tipi de buradan değişir (`fontChoice`: `heading`, `body`, `captionLook`; `episode_create`, `episode_create_footage` ve `episode_create_motion` da alır).
  - `episode_delete`: bölümü, yerel render klasörünü ve bağlı video işlerini siler; iş çalışıyorken reddeder.
  - `episode_cancel`: bu MCP sunucusunun başlattığı çalışan CLI işini iptal eder.
  - `episode_get_image`: bölüme ait `still`, `preview`, `thumbnail`, `keyframe` veya `concept` görselini MCP image içeriği (base64 PNG/JPEG/WebP) olarak döner; anahtarı o bölümün önekleri/varlıklarıyla sınırlar ve boyut sınırı uygular.
  - `episode_outputs`: mutlak çıktı dosya yollarını (`mp4`, `short`, `thumbnail`, `srt`) ve redakte edilmiş yayın paketi metnini döner (base64 video döndürmez).
- **Karakter bankası, galeri, stiller ve Media Studio işleri (Faz 3):**
  - `bank_list`: paylaşılan karakter bankasındaki onaylı karakterleri isteğe bağlı `pack`, `lineStyle`, `series`, `bankOnly` ve `q` filtreleriyle listeler.
  - `bank_show`: tam kimlik veya benzersiz önek (`>=6` karakter) ile karakter bankası kaydını döner; isteğe bağlı `includeImage: true` ile PNG önizleme görseli üretir/döner.
  - `bank_add`: Stüdyo / `bank add` CLI ile aynı yoldan ayrık çizim işi başlatır (`name`, `description`, `pack`, `lineStyle`, `role`, `reference`; yerel `referenceImages` yalnızca `YS_MCP_ALLOWED_DIRS` içinden okunur).
  - `gallery_list`: ortak galeriyi `kind` (`all`, `photo`, `character`, `game-asset`, `model3d`, `video`), isteğe bağlı proje/iş/karakter/stil/tarih/arama filtreleri ve `sort` (`new`, `old`, `name`) ile sorgular; `project: "none"` hiçbir projede olmayan öğeleri listeler.
  - `links_set`: işleri, galeri öğelerini ya da karakterleri projelere ekler veya çıkarır; yalnız üyelik değişir, dosya silinmez.
  - `project_delete`: projeyi zorunlu `mode` ile siler: `keep` (üretimler Projesiz'e geçer) ya da `with-works` (başka projenin kullanmadığı işler, çıktılar ve videolar kalıcı silinir; bir karakterin kullandığı görseller her zaman kalır).
  - `gallery_get_image`: galeri öğesine ait PNG/JPEG/WebP görseli (`itemId` veya `key`) MCP image içeriği olarak döner; galeri üyeliğini, okumadan önce uzantıyı, sihirli baytları ve boyut sınırını denetler.
  - `work_list`: tüm projelerdeki veya belirli bir projedeki Media Studio işlerini (`photo`, `character`, `model3d`, `game-asset` veya `all`) listeler.
  - `work_show`: bir Media Studio işinin ayrıntılarını, canlı kilit/iş durumunu ve galeri çıktılarını döner.
  - `work_create`: Stüdyo form doğrulamasıyla `photo`, `character`, `model3d` veya `game-asset` işi oluşturur (`startRun` varsayılanı `false`; iş başı USD tavanını ve `YS_MCP_MAX_BUDGET_USD` tavanını zorunlu tutar).
  - `work_run`: mevcut bir Media Studio işi için ayrık CLI işi başlatır/sürdürür (`YS_MCP_MAX_BUDGET_USD` tavanını uygular, `from`, `retryItems` ve `notifications/progress` destekli `wait` kabul eder).
  - `work_approve`: Stüdyo kapılarıyla aynı onay/yeniden kurma işlemlerini yürütür (`model3d`: `approve`/`rebuild` veya `gate: "preview"`; isteğe bağlı çıktı `fileKey` değeri verilirse model yeniden kurulduğunda onay reddedilir; `game-asset`: `approve: "review"` veya `gate: "review"`, ya da `indices` ile `action: "approve-items"`).
  - `work_cancel`: bu MCP sunucusunun başlattığı çalışan Media Studio işi CLI sürecini iptal eder.
  - `work_logs`: işin veya videonun redakte denemelerini okur. Aynı veriyi CLI üzerinden `pnpm ys log <id> --errors` ile alabilirsiniz.
  - `work_outputs`: işin çıktılarını ve galeri öğelerini döner; onaylı `game-asset` atlas dosyalarını (`manifest.json`, `sheet.png`, `preview.png`) yalnızca `YS_MCP_ALLOWED_DIRS` içindeki bir klasöre dışa aktarabilir (`overwrite: true` verilmedikçe mevcut dosyaların üzerine yazmayı reddeder).
  - `styles_list`: tüm yerleşik stilleri kimlik, yerelleştirilmiş ad, grup, gerçekçi işareti, palet/çizgi/doku bilgisi ve kayıtlı örnek görsel anahtarlarıyla listeler (ücretsiz).
- **Ayarlar (Faz 4):**
  - `settings_models_get` / `settings_models_set`: Stüdyo `/api/settings/models` ile aynı doğrulamayı kullanarak ajan başına model seçimlerini (`settings/models.json`) okur ve günceller.
  - `settings_providers_get`: OpenAI uyumlu sağlayıcıları (gizli anahtar değeri olmadan, yalnız `hasKey: boolean`), salt okunur ACP arka uçlarını (`id`, `label`, model listesi ve `allowed` bayrağı; `command`/`args` olmadan) ve medya sağlayıcılarını döner.

### Kaynaklar (Resources)

- `ys://episodes`: bölüm özetlerinin JSON listesi.
- `ys://episodes/{id}`: ayrıntılı bölüm JSON verisini (`timeline` olmadan, gizli veriler redakte edilerek) sunan kaynak şablonu.
- `ys://bank`: karakter bankasındaki onaylı karakterlerin JSON listesi.
- `ys://gallery`: ortak galeri öğelerinin JSON sayfası.
- `ys://works/{id}`: Media Studio veya video işinin ayrıntılı JSON verisini gizli verileri redakte ederek sunan kaynak şablonu.

### İstemci kurulumu

`/abs/path/to/AI-Video-Factory` yerine yerel depo yolunuzu yazın. Stüdyo → **Ayarlar → MCP** (`/settings/mcp`) bu komutları bu bilgisayardaki gerçek klasörle verir; sunucu denemesi, hangi programlara eklendiği, son kullanan, skill'ler ve araç listesi de oradadır. Windows'ta `pnpm` önüne `cmd /c` yazın.

**Claude Code:**

```sh
claude mcp add --scope user ai-video-factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
```

**Codex:**

```sh
codex mcp add ai_video_factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
```

ya da `~/.codex/config.toml` dosyasına:

```toml
[mcp_servers.ai_video_factory]
command = "pnpm"
args = ["--silent", "--dir", "/abs/path/to/AI-Video-Factory", "mcp"]
```

**Cursor (`.cursor/mcp.json`):**

```json
{
  "mcpServers": {
    "ai-video-factory": {
      "command": "pnpm",
      "args": [
        "--silent",
        "--dir",
        "/abs/path/to/AI-Video-Factory",
        "mcp"
      ]
    }
  }
}
```

**İsteğe bağlı Streamable HTTP aktarımı (yalnızca `127.0.0.1`):**

Varsayılan mod `stdio` olarak kalır. Yerel döngü adresi (`http://127.0.0.1:8765/mcp`) üzerinden Streamable HTTP açmak için taşıyıcı belirteci ayarlayıp `--http` veya `YS_MCP_HTTP=1` ile başlatın:

```sh
YS_MCP_HTTP_TOKEN="uzun-rastgele-belirtec" pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp --http
# İsteğe bağlı: YS_MCP_HTTP=1 YS_MCP_HTTP_PORT=8765 YS_MCP_HOSTS="localhost"
```

### Bütçe, dil ve güvenlik notları

- **Bütçe uyarısı:** MCP'de sorulacak kimse olmadığı için sınır zorunlu kalır: her ücretli Media Studio işinin USD tavanını çağıran verir (`photo`/`character` için `budgetUsd`, `game-asset` için `maxCostMicroUsd`/`maxCostUsd`); `episode_create*` araçlarında `budgetUsd` verilmezse varsayılan uygulanır (`episode_create` 20, footage/motion en az 5, YouTube 5). MCP harcama onaylayamaz: onay isteyen çalışma (Stüdyo'da sınırsız açılmış bölüm) `waitingFor: "cost"` ve `costRequest` ile durur; Stüdyo'da ya da `pnpm ys … approve-cost` ile onaylanır. `episode_run` / `work_run` (ve çalışma başlatan oluşturma/onay/düzenleme araçları) bu tavan altında ücretli API çağrıları yapabilen gerçek aşamaları başlatır; `from` veya `only` kullanımı seçilen aşamaları yeniden çalıştırır (ve yeniden ücretlendirir). Claude ajan maliyetleri ayrıca izlenir. Ücretsiz maliyet önizlemesi için önce `episode_estimate` kullanın. İsteğe bağlı olarak MCP sürecinin kabuk ortamında `YS_MCP_MAX_BUDGET_USD` ayarlanırsa bölüm oluşturma, `episode_make_shorts`, `work_create` ve `work_run` için (kümülatif sunucu harcama sınırı değil) **bölüm başına / iş başına** azami USD tavanı zorunlu tutulur.
- **İzinli yerel klasörler (`YS_MCP_ALLOWED_DIRS`):** `episode_create_footage`, `episode_create_motion` (`assets`), `bank_add` (`referenceImages`) ve `work_outputs` (onaylı `game-asset` atlasları için `exportDir`) araçlarının yerel dosya okuyup yazabilmesi için MCP kabuk ortamında `YS_MCP_ALLOWED_DIRS` (yol ayıracıyla ayrılmış mutlak yollar) ayarlayın. Ayarlı değilse yerel dosya girdileri ve dışa aktarımlar reddedilir. Tüm yollar sözlüksel olarak ve `realpath` ile sembolik bağlara karşı doğrulanır, `O_NOFOLLOW` ile açılır/yazılır, uzantı + sihirli bayt (`sniffFootage`) kontrolünden geçer ve `YS_FOOTAGE_MAX_MB` sınırına uyar.
- **HTTP aktarım güvenliği:** Streamable HTTP, `YS_MCP_HTTP_TOKEN` olmadan başlamayı reddeder, yalnızca `127.0.0.1` adresine bağlanır (varsayılan port `YS_MCP_HTTP_PORT=8765`), `Authorization: Bearer` belirtecini sabit zamanlı karşılaştırır, `Host` izin listesini (`localhost`, `127.0.0.1`, `[::1]` + `YS_MCP_HOSTS`) ve `Origin` / `Sec-Fetch-Site` başlıklarını denetler, eşzamanlı oturumları sınırlar (`YS_MCP_HTTP_MAX_SESSIONS`, varsayılan `16`) ve boşta kalan oturumları 30 dakika sonra kapatır (`YS_MCP_HTTP_IDLE_TIMEOUT_MS`).
- **Dil (`YS_MCP_LOCALE`):** araç mesajları ve hataları varsayılan olarak İngilizcedir; Türkçe için `YS_MCP_LOCALE=tr` ayarlayın.
- **Kullanım kaydı:** her araç çağrısı program adını, araç adını, zamanı ve sonucu `.data/mcp/activity/` altına yazar (son 20 oturum tutulur; girdi ve cevap yazılmaz). Stüdyo → Ayarlar → MCP bunu okur.
- **Gizli bilgiler:** Gizli anahtar veya ACP ayarı yazma aracı sunulmaz. `settings_providers_get` yalnızca `hasKey: boolean` bildirir. Sunucu, Stüdyo gibi çalışma anı sağlayıcı çözümlemesi için `.env` ve panel sırlarını belleğe yükler ancak `.env`, `.data/secrets.json` veya `OPENAI_COMPAT_KEY__*` değerlerini asla dışa açmaz veya döndürmez; tüm günlük, hata, kaynak ve çıktıları `redactSecrets()` süzgecinden geçirir.

## Yapay zekâ ajanları için skill'ler

[`skills/`](skills/README.md) klasörü, bir yapay zekâ ajanına (Claude, Codex, browser-use ajanı veya tarayıcı eklentisi) yukarıdaki her şeyi kullanmayı öğreten dokuz skill içerir: Studio formları ve onay kapıları, CLI, MCP araçları, modeller ve maliyetler. `skills/ALL-IN-ONE.md` aynı içeriğin tek dosyalık halidir (`node scripts/build-skills-bundle.mjs` yeniden üretir).

## Dokümanlar

Ayrıntılı rehberler İngilizce tutulur; proje planı Türkçedir.

| Yapmak istediğiniz | Rehber |
| --- | --- |
| Kurmak, yapılandırmak veya güncellemek | [Başlangıç](docs/GETTING_STARTED.md) |
| Tarayıcıda bölüm oluşturmak ve düzenlemek | [Stüdyo](docs/STUDIO.md) |
| Üretimi terminalden yönetmek | [CLI](docs/CLI.md) |
| Stilleri, animasyonu ve üretim davranışını incelemek | [Üretim özellikleri](docs/FEATURES.md) |
| Düzenleme, kaynak ve kalite denetimi araçlarını bulmak | [Doküman dizini](docs/README.md) |
| Kod tabanı veya sürümler üzerinde çalışmak | [Geliştirme](docs/DEVELOPMENT.md) |
| 3D, WebGL ya da shader işi eklemek, kodlama oturumları için isteğe bağlı 3D skill'lerini kurmak | [3D referansları](docs/3D_REFERENCES.md) (İngilizce) |

Mimari kararlar ve planlanan işler [proje planında](docs/PROJE_PLANI.md), sürüm geçmişi [değişiklik günlüğünde](CHANGELOG.md) yer alır.

## Sponsor

[**WrongStack**](https://wrongstack.com) — proje hafızasını oturumlar arasında koruyan, açık kaynaklı AI kodlama ajanı. [Web sitesi](https://wrongstack.com) · [GitHub](https://github.com/WrongStack/WrongStack)

## Lisans

[MIT](LICENSE) © 2026 Ersin KOÇ. Üçüncü taraf bileşenler, üretilen medya ve referans varlıklar kendi koşullarına tabidir; [Remotion lisansını](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md), medya sağlayıcınızın koşullarını ve her varlığın kaynak lisansını inceleyin.
