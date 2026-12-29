# AI Video Factory

**English** · [Türkçe](README-TR.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Release](https://img.shields.io/github/v/release/ersinkoc/AI-Video-Factory)](https://github.com/ersinkoc/AI-Video-Factory/releases)

![AI Video Factory style catalogue.](docs/assets/ai-video-factory-0.6.0-styles.png)

Turn a topic into a narrated, animated YouTube video. Claude agents write the story and script, plan shots, design vector art and review the result. Media providers supply voice, images and clips; Remotion renders the final cut. The same factory cuts vertical Shorts from your own footage or a YouTube video and makes motion-graphics films from a brief. The web Studio keeps the process visible and puts approvals in your hands.

[Documentation](docs/README.md) · [Getting started](docs/GETTING_STARTED.md) · [Studio guide](docs/STUDIO.md) · [CLI guide](docs/CLI.md) · [Changelog](CHANGELOG.md)

## What you can make

- **Four visual modes:** rigged vector animation, moving stills, a mix of stills and AI clips, or fully generated clips.
- **3D scenes (experimental):** a vector episode can be drawn in 3D with three.js: the room is projected onto a floor and a wall, people and objects stand at their depths as the episode's own drawings, and the camera moves through them in every shot. In a 3D-style pack people become 3D figures and desks, seats and laptops are built in 3D.
- **77 styles:** consistent palettes, drawing rules and textures, with reusable characters, presenters and series settings. *Office comedy* draws adult characters with very large heads and compact bodies.
- **Narrated videos in multiple languages:** synchronized captions, lip sync, music and sound effects. The Studio supports English and Turkish.
- **A publishing package:** video, `.srt` subtitles, title, description, chapters, tags, thumbnail and a vertical Short from horizontal episodes.
- **Shorts from your own footage:** upload videos and photos, pick a length (15–180 s), and AI edits a 9:16 Short with narration or the original speech, captions, on-screen texts, music and sound effects.
- **Motion-graphics films:** from a brief, brand colours and a logo, a film of kinetic type, charts, diagrams, card montages, particle fields and 3D objects cut on the beat to a synthesized score; no people, no drawings, narration optional, 16:9 or 9:16.
- **Shorts from a YouTube video:** a long video of yours is analysed scene by scene into a scene log, cuts and ranked Short candidates; the ones you pick become vertical Shorts.
- **Any model through ACP:** besides Claude, each agent can run on an Agent Client Protocol agent such as Antigravity (`agy`), with its Gemini, Claude or GPT-OSS models, added on **Settings → Connections** and picked per task or per agent on **Settings → Task models** (`/settings/models`). A motion-graphics film without narration whose agents all run this way costs nothing.
- **Review throughout production:** script and concept approvals, shot previews and drawing checks. Before the render every frame is checked against a checklist and must score 8/10; scenes below the bar are replanned, and while any stays below, the render waits for your approval. Re-create selected shots with a note, and play an episode in the browser without rendering it.
- **Resumable, cost-aware production:** saved stage progress, generation caching, provider fallback and estimates before paid calls.

What each kind asks for, the steps it goes through and what it delivers are under [Episode types](#episode-types). A spending limit is optional: without one, a paid step stops and asks once before calling a priced service, and the approved amount (1.25× the estimate) becomes the ceiling. A written budget caps paid image, voice and video APIs. A service that does not report its price is never called without asking: the job stops, names the service and says the price is unknown, even when a budget is written (no limit can hold an unknown price). One approval covers the named services for that job. Claude agent usage is tracked separately and can exceed that cap. See [Production features](docs/FEATURES.md) for the details.

## Media Studio

This repository includes four Media Studio work tools: **Photo** for single images, variations and prompt batches; **Characters** for shared character records, reviewable realistic looks and drawn looks for vector video (example pictures are used as inspiration, and a drawing the quality check rejects can be used anyway or redrawn with a note); **Game assets** for icon and item sets, transparent PNGs and sprite atlases; and **3D models** for simple prompt-built GLB objects. **Video** uses the existing episode pipeline with YouTube, Shorts, Instagram Reels and TikTok presets. **Projects** (`/projects`) groups works, output counts, status and costs by project. A project is optional: productions without one are listed under **No project**, one production can be in several projects, and deleting a project asks whether to keep its productions or delete them too. The Studio opens on **Studio** (`/`): the five tools (video, photo, character, game asset, 3D model) beside one feed of jobs, with what is running or waiting for you on top; **Library** (`/library`) holds every output and finished video, and **Jobs** (`/jobs`) the progress, errors and logs; the CLI supports photo, character, game-asset and model3d work. See [examples](examples/README.md) for sample inputs and commands.

## Quick start

You need **Node.js 24+** and **pnpm 11**. FFmpeg is optional for setup and is used by selected video workflows; Docker is optional. For agents, sign in to Claude Code or configure `ANTHROPIC_API_KEY`; Codex CLI image generation is optional (`YS_IMAGE_CLI=codex`), and ACP agents such as Antigravity use their own CLI sign-in. OmniRoute is optional; its configuration names are `OMNIROUTE_URL`, `OMNIROUTE_KEY` and `OMNIROUTE_IMAGE_MODEL`. Add only the media-provider credentials for the services you choose.

For subscription-based Codex CLI image generation, install and sign in to Codex CLI, then set `YS_IMAGE_CLI=codex`. This enables the unverified `cli-image:codex` text-to-image and multi-reference image-to-image adapter (up to four PNG or JPEG references); it uses subscription quota rather than an API key or per-image API charge. `pnpm ys doctor` checks the local `codex --version` command without contacting a provider. Claude continues to write and review prompts; it does not generate raster images.

Codex runs with a restricted environment, but its read-only sandbox can still read accessible files and does not block network access. Generated images remain in `$CODEX_HOME/generated_images` after being copied to the asset store.

```sh
git clone https://github.com/ersinkoc/AI-Video-Factory.git
cd AI-Video-Factory
pnpm install
pnpm doctor:setup
```

`pnpm doctor:setup` checks Node, pnpm and optional local tools, and creates `.env` from `.env.example` only when `.env` is absent. It does not read or print `.env` values, install tools, or call providers. Edit `.env` locally if you need provider configuration; providers without credentials are disabled. Then start the Studio:

```sh
pnpm studio
```

Open **<http://localhost:3100>**, create an episode and review its script and concept before production. For smooth in-browser episode playback, use `pnpm studio:build` followed by `pnpm studio:start`.

To make your first photo, pick **Photo** on the Studio tool rail (`/?tool=photo`), describe it (a project and a spending limit are optional) and press *Make the photo*. For CLI use, use a project ID from `pnpm ys project list` (or `projesiz` for no project) and run `pnpm ys photo new <project-id> --prompt "A red bicycle leaning against a sunlit brick wall" --budget 1`. Photo generation needs an available image provider and may use paid provider quota; `pnpm doctor:setup` itself never generates media.

To inspect your setup or try a local render without paid API calls:

```sh
pnpm ys doctor
pnpm ys render-demo
```

`pnpm ys backup` writes a compressed copy of the records (projects, episodes, characters, gallery, settings) to `.data/backups/`; `secrets.json`, `.env` and image, audio, video and 3D files are not included, so keep those separately. Projects are managed with `pnpm ys project list|link|unlink|delete`; `delete` needs `--mode keep` or `--mode with-works`.

The demo pauses for preview approval; follow the [demo steps](docs/CLI.md#local-render-demo) to finish rendering.

Assets, the cost ledger and episodes are stored under `.data` by default. The Studio has no login and binds to `127.0.0.1`; keep network access limited to people you trust. See [Getting started](docs/GETTING_STARTED.md) for configuration and [Studio access](docs/STUDIO.md#start-and-access) for network setup.

Codex text and visual-inspection tasks use the installed Codex CLI app server (0.180.0 or newer) with its existing login. Existing `acp:codex:<model>` selections remain valid; these calls use an isolated, tool-free temporary session. A failed call names its reason (quota, login, unsupported model, temporary outage); *Test* on the Codex row only checks that the CLI is installed and new enough, without a model request. Restart Studio after updating the application so new jobs use this path.

## Connections and model settings

After starting Studio, open **Settings → Connections** (`/settings/connections`) to manage your AI services in one list: keys, subscription and local tools, ComfyUI job files and command line programs (ACP agents), without editing `.env` by hand. Things that need fixing are listed on top, each with one button; *Test* and *Test all* only check the connection. *This computer* at the bottom holds render, local program and limit settings and shows what comes from the terminal. Changes refresh the Studio catalog immediately and are picked up by new CLI and worker runs:

- **Precedence:** `shell env > Studio panel > .env > code defaults`, with per-field reset back to `.env`/default.
- **Write-only local secrets:** Keys entered in the panel are stored only on disk in `.data/secrets.json` (`0o600`, atomic write), never uploaded to `AssetStore`/S3, never returned by `GET /api/settings/config`, and redacted verbatim from logs and errors. Set `YS_STUDIO_ALLOW_SECRETS=0` to disable panel secret edits.
- **Safe server-side defaults:** Executable paths (`YS_WHISPER`, `YS_WHISPER_MODEL`, `YS_BROWSER_EXECUTABLE`, `YS_MANIM`, `YS_LATEX_BIN`, `YS_YTDLP`) can only be chosen from server-detected candidates unless `YS_ALLOW_EXEC_PATHS=1` is set on the server. `COMFYUI_URL` and `OMNIROUTE_URL` are restricted to loopback addresses unless `YS_ALLOW_REMOTE_URLS=1` is set. `YS_ACP_COMMANDS` stays read-only from the server environment with one-click ACP agent registration.
- **Zero-cost probes & ComfyUI workflows:** Test buttons validate presence, binary versions, and free loopback/metadata endpoints without paid media calls. Custom `t2i`/`i2i`/`t2v`/`i2v`/`depth`/`upscale` ComfyUI API-format workflows can be uploaded or reset to bundled defaults in the same view (overriding via `YS_COMFY_WORKFLOWS_DIR`).
- **`pnpm ys doctor` alignment:** Running `pnpm ys doctor` resolves effective settings (`shell > panel > .env > defaults`) without exposing secret values.

### VoysLity (Turkish ElevenLabs reseller)

VoysLity is a built-in narration-only service: the ElevenLabs models (v4, v4 Turbo, v3, Multilingual v2, Turbo v2.5, Flash v2.5) paid with credit packages in Turkish lira. It has **not been verified with a real call**; it was written from [its API documentation](https://voyslity.com/docs.php).

- **One key.** Add `VOYSLITY_API_KEY` under **Settings → Connections** (or in `.env`). Its terms allow one account per person, so there is no key list or account switching. *Test* reads the free voice list and spends no credit.
- **Choosing it.** Pick it as the service of a video's voice, or put it first under **Settings → Task models → Narrator voice**, then choose a voice from the list (below) or type its ID. It returns no word timings (they are aligned from the audio), so while ElevenLabs is also connected and in the same order, ElevenLabs is used.
- **Voice list.** Wherever a voice ID is asked for a VoysLity voice (a video's voice change, a dialogue speaker, a series cast), **Choose from the voice list** searches by name, filters by language, gender, age, quality and use, sorts, and plays each voice's ready sample. Listening costs nothing. Picking a voice writes its ID into the same field; the screens then show its name. The list and samples come through the Studio server, so the key and your browser never reach the service. The service allows 20 requests a minute, shared with narration, so Studio asks for at most 10 lists a minute and keeps each answer for 5 minutes. The CLI and MCP have no voice search.
- **Price.** 1 character = 1 credit. The default is $0.068 per 1000 characters (the smallest package); enter your own package's price in the same window. It is a paid service: it asks for spending approval and is never a fallback while paid fallback is off.
- **Never paid twice.** A request is at most 5000 characters and is refused, never cut. It is sent again only when the service says it did not take it (429). If a result does not arrive, the job is held: **Resume** (CLI `--retry-unknown`) first asks for that job's result and sends a new paid request only when the service reports an error or an unknown job. A late job can take up to 48 hours and results are kept for 24.

### OpenAI-compatible providers

OpenAI-compatible endpoints (such as Ollama, LM Studio, OmniRoute, OpenAI, OpenRouter, Groq, or Together) can be configured on the **Connections** page (`/settings/connections`) or via the `YS_OPENAI_PROVIDERS` environment variable (resolved in `shell > panel > .env > defaults` order):

- **Capabilities & models:** Each instance enables any combination of `chat` (`POST /v1/chat/completions`, selectable per agent role as `openai:<id>:<model>`), `t2i` (`POST /v1/images/generations`), `tts` (`POST /v1/audio/speech` with optional `ttsVoice`; left empty, no voice is sent and the server picks the model's default), and `video` (`POST /v1/videos/generations`, text-to-video and first/last-frame image-to-video; unverified: the reply may carry a URL, base64, or a job id that is polled at `<endpoint>/<id>`; price per second). The OmniRoute template turns on chat, image, speech and video. The **Fetch models** button calls free `GET /v1/models` through connect-time SSRF-checked fetch and never infers capabilities.
- **Pricing & keys:** Instances use `free` (local/subscription), `paid` billing with explicit USD unit prices stored as integer micro-dollars (required for image, speech and video; a record without them stays off until you add the price or choose "price not reported"), or `unknown` when you do not know the price (shown as "price not reported", never as $0; no limit can hold it, so every job asks before its first call to it). A record with no billing information counts as `unknown`; only an explicit `free` is free. API keys live in `.data/secrets.json` (or env) under `OPENAI_COMPAT_KEY__<INSTANCE_ID>` (uppercase with `-` replaced by `_`), are write-only in Studio, and can be disabled via `YS_STUDIO_ALLOW_SECRETS=0`.
- **Network safety:** Local loopback addresses (`localhost`, `127.0.0.1`, `[::1]`) accept HTTP/HTTPS. Remote endpoints require HTTPS on port 443 (or default), block private/reserved/metadata IPs at connect time (redirects blocked), and require the host to be in the built-in allowlist (`api.openai.com`, `openrouter.ai`, `api.groq.com`, `api.together.xyz`) or `YS_ALLOWED_REMOTE_HOSTS` (or `YS_ALLOW_REMOTE_URLS=1` on trusted hosts). Run `pnpm ys doctor` to verify configured instances without printing secrets.

## Photo tool

The **Photo** panel (`/?tool=photo`) creates one image, variations of one description, or a batch (one photo per description). Choose a format, a style, and optional ready realistic looks or gallery reference images (`i2i_multiref`); *Improve the description first* uses the existing art-director agent. The USD budget cap of a photo work is optional: without it you are asked once before a priced image service is called. Only paid image generation counts, while LLM costs are shown separately. Provider size mappings are unverified. Generated images are saved to the shared library (`/library`), and each has its own result page (`/library/<item-id>`). The CLI supports `pnpm ys photo new <project-id> --prompt "..." --budget 1`, `pnpm ys photo new <project-id> --prompt "..." [--ref item-id] --dry-run`, and `pnpm ys photo run <project-id> <work-id>`.

## Video tool

The **Video** panel (`/?tool=video`) feeds the existing episode pipeline with YouTube 16:9 or YouTube Shorts, Instagram Reels, and TikTok 9:16 presets. The selected approved shared character keeps its style and line settings through the character bank. Each new video adds a `video` work record linked to the episode id to the chosen project, or to **No project** (no project is created automatically; video projects auto-created by earlier versions stay on disk and their videos show under No project); episode state and rendering continue through the existing pipeline.

## Game asset tool

**Studio → Game asset** (`/?tool=game-asset`) creates 1–30 named icons, items, tiles, or UI images with a required style description or style lock and an optional character with a realistic look (a front view is enough). Only paid image generation counts toward the per-work USD cap; LLM ledger entries use `llm` and remain outside it. `pnpm ys game-asset new <project-id> --asset-name "Potion" --style "pixel art" --max-cost-usd 2 --count 30 --dry-run` prints a provider and cost estimate without creating a work or calling a provider. Remove `--dry-run` to start generation; resume with `pnpm ys game-asset run <project-id> <work-id>`. If a result is unknown, select its item explicitly with `--retry-item 0` before another paid attempt. On the result page each item has a checkbox (flawed ones start unchecked) and *Redraw*; *Approve selected* puts only the checked items on the sheet, and checked QC-flagged items keep their findings. The work creates one deterministic, unrotated MaxRects atlas with a TexturePacker/Phaser-compatible JSON manifest. Padding defaults to 2 px; the configurable page is capped at 4096×4096 and supports optional edge extrusion. Studio shows the atlas preview and separate manifest, sheet, and preview downloads. The shared Library (`/library`) can filter all items, photos, characters, or game assets; the `/api/gallery` endpoint accepts the same `kind` filter. `pnpm ys game-asset export <project-id> <work-id> [--output-dir atlas-folder]` downloads approved outputs to disk; it does not generate new images.

The Studio **Character** panel (`/?tool=character`) and the **Characters** library create shared character records and realistic looks (identity cards) with front/side/back views, four expressions and four poses. A person can approve a card in Studio, also while some images are missing; approval is optional, and it lapses when a new image enters the card. Realistic video, photos and game assets accept any card with a front view; when it is not approved or a right or back view is missing, the Studio forms, the CLI (on stderr) and MCP (`warnings` in the reply) say so. CLI commands include `pnpm ys character list`, `pnpm ys character create --name "Mina" --desc "Short dark hair, blue jacket"`, and `pnpm ys character new <project-id> --character <character-id> --budget 2`. With `--slot` (for example `--slot right --slot back`) the work goes step by step: two main picture candidates (`character select`), only the chosen views (`character views`), then approval (`character approve`); `character redraw` redraws one view with an optional note and `character add-view` adds a custom view. A view that fails the check no longer stops the work: the best attempt is kept on the card with its issue and is not used as a reference until accepted (`character accept`). Without `--slot`, a front view that fails still stops the work, since the other ten images are drawn from it; a new work tries it again and also redraws views left marked. With example photos and an empty description, the appearance is written from the photo. In Studio the same steps are screens: `/characters/<id>/build` (describe, pick the main picture, pick the views) and the character's own page, where the views are approved, redrawn or added and the character is taken back to the video or tool you came from. `character edit <character-id> --name … --desc …` changes the name and description, and `character accept` also works while a drawing is running. A **drawn character** (a bank drawing you made or accepted) stays a drawing: its page leads to a drawn video, and a photo look is a separate choice that names the image service, the number of pictures and the price before anything is drawn (CLI `--photo-look drawing|realistic`, MCP `photoLook`). After that confirmation the drawing is also sent to the image service as the identity reference for the main picture, in both looks; if no connected service takes reference pictures the confirmation says so and the pictures are made without it, and it names the service and price that will be used. *Remove the photo look* detaches it again and keeps the drawing. A character keeps its style: a new character work that names none uses the style saved on the character (a custom style included), and the first style chosen for a character without one is saved on it. The photo and game asset panels preselect the picked character's style (your own choice wins), and a drawn character without a photo look links to that step. A video that is not a drawn video leaves a series' drawn character out; Studio says so under the character picker, and the job log, CLI and MCP warn.

**Characters in realistic videos.** In the raster modes (`still`, `mixed`, `animated`) the video panel lists characters whose realistic look (identity card) is ready or a draft with at least a front view, and warns about an unapproved or incomplete card (up to 4; CLI `episode new --card id,id`, MCP `cardCharacters`). The cards join the cast without being redrawn and every frame's references come from the card, ranked by the shot (front, side, expression, pose). The reference budget is the first routed image model's limit: OpenAI-compatible connections have a **Max references** field (default 3; write 1 for a server that takes a single image such as OmniRoute's custom-provider layer, then the character sheet is merged into one image). References are shrunk to 1024 px JPEG and the prompt asks for no watermark. With QA on, a cheap `identity-checker` agent scores every card character in each frame (and in the last frame of each clip) against the card; weak frames are redrawn up to twice, a clip that drifted is dropped and the shot stays a still. A card character with a saved art style locks the frame style to it, and **Photoreal cinematic** is a ready style pack for this. The video's *Details and log* page shows the reference plan, and *Why?* on the Preview screen shows the likeness score. Which model does each step is still your choice in Settings → Task models (*Image from examples*, *Frame review*).

When OmniRoute i2i is enabled, trying its subscription/free provider ahead of paid providers is intentional; OmniRoute costs do not count toward the user's USD cap.

### Task routing (which model runs each step)

Services are added on **Settings → Connections**. **Settings → Task models** (`/settings/models`) then lists every step of the tools in plain language, in three groups (writing, checking, image/audio/video); the less common ones sit under *Other tasks*. Each row shows the main model and what happens if it fails. Open a row to choose the main model and up to four fallbacks and, under *Expert*, a separate model for one agent of that task. A task with a written order tries only that order (a service that is not connected stays in it, marked, and is skipped); a task without one is automatic. Text/agent tasks try the fallbacks in order when a call fails, media tasks use the list as the provider order. One switch, *Also fall back to paid services* (default off; a connected main model is always allowed; paid fallbacks and those with no reported price are skipped in writing and media tasks, also when the main model is disconnected; in an automatic media task only the first service counts as main), covers every task and says "mixed" when tasks differ. *Give all the same model* writes one model to a whole group, says how many orders and separate picks change, and can be undone. *See all models* opens the catalogue (by capability and price); the pickers, like the per-job pickers in the tool forms, choose only from it (`GET /api/settings/catalog`). The paid-fallback switch also applies to a job’s own fallback list; a service explicitly selected as the primary remains allowed. If an OpenAI-compatible image is generated but its returned URL cannot be downloaded, its estimated charge is recorded and video and photo jobs hold the paid request as an unknown result before another paid attempt. Precedence: the job's own choice > a model picked for one agent (*Expert*) > the task's order > the default tier. Each tool's creation form shows its steps and the model each will use. Saved in `settings/routing.json` (`GET/PUT /api/settings/routing`). OpenAI-compatible connections can also enable `i2i` (`POST /v1/images/edits`); a connection that covers the same server replaces the legacy `OMNIROUTE_*` image adapters, and Connections offers a one-click move that also carries the saved key and then hides the old row. Connections can list several image, video and speech models (each its own catalog model). Discovered models are listed in a searchable, grouped, collapsible picker. See `docs/MODEL_YAPILANDIRMA_PLANI.md` and `docs/ARAC_AKIS_HARITASI.md` (Turkish).

### 3D model tool (prototype)

The **Studio → 3D model** (`/?tool=model3d`) panel turns a single object prompt and optional style into a binary `.glb` file. The `model3d-designer` agent outputs a Zod-validated JSON recipe of primitives (`box`, `cylinder`, `sphere`, `cone`, `torus` with bounded parts, groups, transforms, and PBR colour/roughness/metalness); model-written code is never executed. Code builds the `three.js` scene and exports `.glb` in Node, saves it to the shared gallery (`media: "model3d"`), and pauses at the `preview` gate. On the result page (`/library/<item-id>`) you can inspect the object in a rotatable `GLTFLoader` + `OrbitControls` browser preview, download the `.glb` file, rebuild it, or approve it. The CLI supports `pnpm ys model3d new <project-id> --prompt "..." [--style-pack <id> | --custom-style-id <id>] [--approve]`, `pnpm ys model3d run <project-id> <work-id>`, and `pnpm ys model3d approve <project-id> <work-id>`.

## Video types

In the Studio, the video panel (`/?tool=video`) has four sources: **A topic**, **My own footage**, **A YouTube video** and **Text and graphics**. Each one takes different input and produces something different. In a topic video you can also make your own pictures scenes: each one fills at least one shot as it is, at no cost (CLI `--scene-image <gallery id>[=note]`). The CLI equivalent of each source follows its description. After `episode new` prints the episode ID, run it with `pnpm ys episode run <id>` and check it with `pnpm ys episode show <id>`.

### Episode from a topic

A narrated, illustrated video on any subject, 16:9 or 9:16.

**You give**
- **Topic:** the only required field.
- **Series:** optional. Picking an existing series copies the settings of its last episode, and its characters come first.
- **Look:**
  - *Drawn:* Claude draws the characters, places and objects as SVG, and code animates them. No image or video API.
  - *Animated:* generated pictures in your style.
  - *Realistic:* like a photo, with a real camera feel.
- **Moving shots** (*Animated* and *Realistic*):
  - *None:* generated images with camera moves.
  - *Key moments:* stills plus a share of AI video clips.
  - *All:* an AI clip for every shot.
- **Style:**
  - **Style:** *Automatic*, one of the 77 styles, or *Custom*.
  - **Style hint:** optional free text.
  - **Line style:** bold outline, flat with no outline, hand-drawn or ink. Vector mode only.
  - **Characters from the character bank:** a presenter and up to five cast members. Vector mode only.
- **Language and voice:**
  - **Language:** Turkish, English, Spanish, Brazilian Portuguese, German, French, Arabic, Hindi, Japanese or Indonesian.
  - **Narrator voice.** Later, **Change the voice** on the video screen picks another service, model and voice and plays a sample made from your own sentence before you apply it. Drawings and shots stay and the timings follow the new voice; on a finished video it changes in place (the earlier video and voice are kept, and the new video is rendered only after you approve), or you can make a separate copy with the new voice. A chosen service is never swapped for another one. CLI `episode voice <id> <service|auto> [--voice <name>] [--copy]`.
  - **Fonts.** The planner picks a heading and a caption font from the Google Fonts catalogue, checked for the video's letters and downloaded once; a series keeps them. Or choose yourself: **Change** opens a searchable picker with samples, separate heading and caption fonts and a plain or bold caption look. Preview and Done show the fonts and why they were picked and let you change them; voice and drawings stay, and a finished video is rendered again only when you ask. Speech bubbles, map labels and text drawn on screens keep their own fonts, and the cover image keeps the font it was made with.
  - **A change that fails keeps your preview.** Until the new draft is ready, the Preview stop plays the last working one and offers **Retry** or **Give up** (back to the previous draft or video; nothing is produced, spent money does not come back). CLI `episode discard-change <id>`.
  - **Earlier videos are kept.** Each render and Short goes to its own folder under `.data/episodes/<id>/renders/`, and earlier drafts are recorded as versions (the last 10, plus up to 3 pinned ones and the latest version of every voice). They take disk space until the video is deleted. Preview and Done have **Voices**, **Versions** and **Videos** tabs: listen to a saved voice with its original draft, switch without a TTS call, view or restore a version, pin up to three and watch or download kept MP4s and Shorts. A stale voice says why it cannot be used; a missing video says the file is gone. CLI and MCP change a finished video in place, with an explicit copy option.
- **Length:** 1, 3, 5 or 10 minutes, 1 by default; any length from 1 to 20 under *Advanced*.
- **Cost:**
  - **Quality tier:** economy, standard or premium.
  - **Budget cap:** optional, in dollars, for paid image, voice and video APIs. Left empty, you are asked once before a priced call.
- **Switches:**
  - Vertical 9:16.
  - Burned-in subtitles.
  - Frame check.
  - Reality check, which draws real things from online references.
  - Background music and sound effects.
  - A vertical Short from a horizontal episode.
  - Vector mode only:
    - side views while walking;
    - reverse angles of rooms used often;
    - set dressing, which adds pieces of furniture to empty rooms;
    - 3D scene (experimental, off by default): the same episode drawn in 3D, with a camera that orbits, pushes in or slides in every shot. A finished vector video can be switched to 3D with *Small change* on its Done screen: script, voice and drawings stay, the timeline and render are redone after you approve the preview.

**Steps** (✋ marks where production waits for you)
1. A style is picked. Agents research the story and write the script.
2. ✋ **Approve the script.** You can edit the narration before approving.
3. The cast is chosen and the concept is drawn: characters, places and objects. Each drawing passes a quality gate.
4. ✋ **Approve the concept.** You can reject drawings or swap characters.
5. Production runs in order:
   1. narration and word timing;
   2. shot plans;
   3. drawings or keyframes;
   4. clips;
   5. timeline, music and sound effects.
6. A draft frame check scores every shot against a checklist. Scenes below 8/10 are replanned, up to three rounds.
7. ✋ **Approve the preview.** Watch it in the browser without rendering, or re-create chosen shots with a note.
8. Render, publishing package, Short and final review.

**You get**
- the MP4;
- the `.srt` subtitles;
- a 1280×720 thumbnail;
- a `<id>.youtube.txt` package with the title, description, chapters, tags and hashtags;
- from a horizontal episode, a 9:16 `<id>.short.mp4`;
- a review report for every shot.

**Cost**
- Claude agents.
- Narration (TTS).
- An image API in the still, mixed and animated modes.
- A video API in the mixed and animated modes.

Vector mode uses no image or video API. The Studio shows an estimate before you start.

Bulk deletion rechecks each job before deleting it: a job that has started or is awaiting approval is skipped with a reason. A waiting job can still be deleted individually after confirmation. CLI episode approvals and candidate selections are refused while the episode is running.

When a paid request has an unknown result, an explicit `--retry-unknown` on `episode run`, `episode preview`, or `photo run` retries only items actually reached by that run. Rejected requests, unrelated items and items served from cache keep their protection.

**From the CLI**

```sh
pnpm ys episode new --topic "Ottoman coffeehouse bans" --lang en --minutes 3 --motion vector --budget 5 --manual
```

| Option | Values |
| --- | --- |
| `--look` | `animation`, `drawing` or `realistic`: fills the motion mode, style and frame check. An explicit `--motion` wins. |
| `--motion-brief` | Which shots move and how, up to 300 characters (not for `vector`). Without `--budget`, paid clips are asked separately once the shots are known. |
| `--motion` | `vector`, `still`, `mixed` or `animated`. Without it the mode is `still`, or `mixed` when `--clips` is above 0. |
| `--clips` | The share of AI clips, 0–1. |
| `--tier` | Default `economy`. |
| `--budget` | Optional. Without it, a paid step waits for `pnpm ys episode approve-cost <id>`. |
| `--lang` | Default `tr`. |
| `--minutes` | Default 3. |
| `--voice` | The narrator voice. |
| `--style` | The style hint. |
| `--style-pack` | `auto`, `custom` or a pack ID. |
| `--line` | The line style. |
| `--presenter` | A character-bank ID. |
| `--with` | Character-bank IDs, comma-separated. |
| `--series` | The series name. |
| `--vertical` | Make a 9:16 episode. |
| `--heading-font`, `--caption-font`, `--caption-look plain\|bold` | Fonts by catalogue name; left out, the planner picks. |
| `--no-captions`, `--no-qa`, `--no-realism`, `--no-reverse-views`, `--no-set-dressing` | Turn off the matching switch. |
| `--side-views` | Turn on side views while walking. |
| `--world` | Draw a vector episode as a 3D scene. |
| `--manual` | Stop at every approval. |

Without `--manual` the CLI approves the script and concept by itself. The render still waits while any scene is below the frame-check bar.

### Dialogue video

A drawn video from a dialogue you already have: 1 to 4 speakers, each with their own voice. Production uses the accepted lines word for word. An optional assistant can propose lines or revisions without changing a saved episode.

- **You give:** the speakers (a character from the bank, or an off-screen narrator), their lines in order, and optionally scenes and a private note per line (what it means; never spoken or shown).
- **Voices:** each character can keep a default voice per language (`bank voice`). The episode keeps its own copy. A speaker without a voice for the video's language stops the creation; no other voice is picked.
- **In the video:** only the speaker's mouth moves, the others listen and look at the speaker, and captions change with the speaker. Changing one line or one speaker's voice reads only those lines again. In 9:16 and 16:9 the framing follows the lines (all speakers, close-up, split screen, card with speaker, full-screen text).
- **On-screen text (optional `elements`):** cards, strips, lists and labels with your exact words. The director only picks the kind (if you left it open), the shot and the moment; each element appears once, long enough to read, and never over a face or the captions.
- **Assistant in Studio:** *Write it with AI* (empty dialogue) or *Ask AI to improve it* (all or selected lines) in the dialogue form shows each change with its reason; you accept or undo them one by one or all at once, and a line you edited meanwhile is never overwritten. At the Script step it improves words and notes only, without adding or removing lines.
- **Assistant:** `pnpm ys dialogue write --file request.json > dialogue.json` or `dialogue revise --file request.json`; MCP `dialogue_assist` and `POST /api/dialogue/assist` offer the same proposal service. The request includes `request`, `noteLang`, `targetSec`, `lang` and `speakers`; revision also includes stable `lines`, and optionally `selectedIds` (only these lines may change and none is added). The proposal shows changed, added, removed and note-only lines with a reason, and new on-screen texts (existing `elements` are never changed). A `seriesId` supplies the cast and settings; speakers, language, place and pace written in the request win. The CLI prints proposal details and cost to stderr; LLM usage is recorded separately. Review the result before using it. Choose voices before creating the episode.
- **Entry points:** Studio (**Video** tool, source **Dialogue**, or `/?tool=video&source=dialogue`), CLI and MCP (`episode_create` with `dialogue`). In Studio you paste or type `Name: words` lines; a name it does not know is asked, never guessed. Before approving, the Script stop lets you edit lines, change a line's speaker or note, pick a voice per speaker (with a listen button) and edit the on-screen texts.

#### Series

A series keeps the setup of a recurring format so that each new episode only needs its dialogue: the cast (character, name in the series, voice per language), the look, language, aspect ratio, setting, sound switches and pace. Make one under **Series** in Studio (`/series`), with `pnpm ys series new --file series.json`, or with MCP `series_save`.

- An episode takes a copy of the setup. Changing or deleting the series never changes existing episodes.
- A removed cast member can be added back and keeps the same voice. An episode may use only some of the cast.
- From the CLI: `pnpm ys episode new --dialogue dialogue.json --series <id or name>`.


```sh
pnpm ys bank import ada.svg --name Ada --desc "..." --pack office-comedy --voice-service <service> --lang-voice en=<voice id>
pnpm ys episode new --dialogue dialogue.json --manual
pnpm ys episode run <id>
```

```json
{ "topic": "Morning chat", "lang": "en",
  "speakers": [{ "name": "Ada", "character": "<bank id>" }],
  "lines": [{ "text": "Did you see this?" }] }
```

`bank import` takes a ready rigged SVG (viewBox `0 0 400 800`) and sends it through the same sanitizer and quality gate as drawn characters. `pnpm ys episode voice <id> <service> --voice <voice id> --speaker sp1` changes one speaker's voice.

### Short from your footage

A vertical Short (1080×1920) edited from your own videos and photos.

**You give**
- **Files:** up to 20 videos and images (mp4, mov, webm, mkv, m4v, jpg, jpeg, png, webp). They upload as you pick them.
- **Brief:** optional.
- **On-screen texts:** up to 8 lines of 60 characters.
- **Length:** 15–180 seconds, 30 by default.
- **Language, voice and budget.**
- **Switches:**
  - *AI narration:* off keeps only the original sound.
  - *Transcribe speech:* the original speech becomes captions and helps the edit.
  - Burned-in subtitles.
  - Background music and sound effects.

**Steps**
1. Each file is scanned: frames from every video, and a word-timed transcript when transcription is on.
2. The editor agent looks at the frames and the transcript, and writes the edit:
   - beats of one to four parts, each with its source range, crop focus, framing and sound;
   - optional narration;
   - your on-screen texts.
3. ✋ **Approve the edit.** On the Edit screen you open a scene's part strip and change:
   - the scene and part order (drag or arrow buttons), removing or adding any;
   - in and out points (two handles or exact seconds);
   - crop focus and framing;
   - sound, mood and texts.
4. Then:
   1. narration;
   2. timing to the target length;
   3. 9:16 cuts with a framing check that recentres cut-off subjects;
   4. music and sound effects.
5. ✋ **Approve the preview.**
6. Render and publishing package.

**You get**
- the vertical MP4;
- `.srt` subtitles;
- a cover frame from the Short itself;
- the `<id>.youtube.txt` package.

**Cost**
- Claude agents.
- Narration (TTS), only when it is on.
- Speech-to-text, only when transcription is on: ElevenLabs Scribe at about $0.40 per hour, or free with a local whisper.cpp (`YS_WHISPER`, `YS_WHISPER_MODEL`).
- Local text-to-speech on macOS (opt-in, $0): set `YS_TTS_LOCAL=say` to enable the built-in `say` voice adapter (`local:say`; optional `YS_SAY_VOICE` and `YS_SAY_RATE` overrides). When enabled, `local:say` outranks Gemini TTS at `ultra`/`economy`/`standard` tiers (filtered at `premium`), while ElevenLabs still wins the voice stage when its key is set because it provides `tts_timestamps`.

**From the CLI**

```sh
pnpm ys episode new --footage trip.mp4 --footage sunrise.jpg --sec 30 --overlay "Best morning ever" --manual
```

- Repeat `--footage` for every file and `--overlay` for every text.
- `--topic` is the brief.
- `--no-narration`, `--no-transcribe`, `--no-captions` and `--no-qa` turn the matching switch off.
- `--budget` is optional.

### From YouTube

An analysis of a long video you own, which you then turn into vertical Shorts. It needs [yt-dlp](https://github.com/yt-dlp/yt-dlp).

**You give**
- **YouTube address:** you confirm that you have the rights to the video.
- **Note:** optional.
- **Candidates:** 1–12, 6 by default.
- **Shortest and longest Short:** 15–180 seconds, 20 and 60 by default.
- **Language and budget:** the language is for the report and the texts.
- **Switches:**
  - *Speech recognition:* used only when the video has no captions.
  - Burned-in captions, background music and sound effects for the Shorts.

Videos up to 90 minutes are accepted (`YS_YOUTUBE_MAX_MIN`).

**Steps**
1. The video is downloaded at up to 1080p and kept in the library, so a second analysis or the Shorts reuse it.
2. The transcript is taken from the video's captions: hand-written ones in the spoken language first. Speech recognition runs only when there are none.
3. Scene cuts and silences are found, and frames are taken from every scene.
4. An analyst agent goes through the video in windows of about six minutes, on contact sheets and the transcript. A curator agent then ranks the Short candidates.
5. Candidate edges are snapped to word boundaries and kept within your length limits.

There are no approvals and no render: the result is a report.

**You get**

The video's **Analysis** screen shows the progress and the scene flow; **Pick the Shorts** shows:
- ranked Short candidates with their hook, a score and links to those moments on YouTube;
- under *All scenes*, a scene log with energy and quality and the parts worth cutting and why.

Pick candidates and press **Make Shorts (N)**. Each one becomes a "Short from your footage" episode:
- the original speech burned in as captions;
- the hook as an on-screen text;
- its own approval before the render.

**Cost**
- Claude agents for the analyst and the curator.
- Speech-to-text, only when the video has no captions.

**From the CLI**

```sh
pnpm ys episode new --youtube https://www.youtube.com/watch?v=<id> --count 6 --min 20 --max 60
pnpm ys episode run <id>
pnpm ys episode shorts <id> --candidates c1,c3
```

- `episode new --youtube` also takes `--no-transcribe` and `--no-captions`.
- `episode shorts` takes `--review`, to edit each Short in the Studio before it is produced, and `--no-music`.

### Motion-graphics film

A short brand or explainer film with no people and no drawings, made of type, data and shapes moving on the beat.

**You give**
- **Brief:** the film's only source for figures. A chart or card number that is not in the brief carries an "illustrative data" badge.
- **Length:** 10–180 seconds, 30 by default.
- **Aspect:** 16:9 or 9:16.
- **Language and budget.**
- **Brand colours:** up to six hex codes.
- **Logo and screenshots:** up to 12 images.
- **Narration:** off by default. When it is on, pick a voice; captions follow it.
- **Switches:** background music and sound effects.

**What a film is made of**
- **Kinetic type:** slam, rise, word by word, or chapter cards with highlight pills.
- **Data:**
  - bars and lines drawn from zero;
  - counters that count up;
  - notes that point at a value.
- **System diagrams:** connectors draw on and packets travel along them.
- **Cards:** card grids and full-screen montages cut on the beat.
- **Particle fields.**
- **Simple 3D objects**, which can carry your logo.
- **Rhythm:**
  - one tempo, 88–140 BPM, with a rhythm sheet of hook, build, stop, peak and resolve sections;
  - transitions on the beat;
  - a synthesized score and sound effects locked to the picture.

**Steps**
1. A director agent writes the whole film as data in one call. Its code never runs.
2. Code checks the rhythm (a hook in 3 seconds, no long gaps, enough cuts) and the reading time of every text, and sends findings back to the director once.
3. ✋ **Approve the script.** The Script screen lists the scenes with their pace, and any findings in plain sentences; the rhythm sheet is under *Rhythm and tempo*. *Rewrite with the note* asks the director for a new version.
4. The timing is fitted to the narration when there is one. Then the timeline, score and sound effects are made.
5. Every scene gets a preview frame, and a frame check scores it out of 10. Without narration, scenes below 8/10 go back to the director once. The revision is kept only if the frames improve and the rhythm does not get worse.
6. ✋ **Approve the preview.**
7. Render, publishing package and, from a 16:9 film, a vertical Short.

**You get**
- the MP4, 1920×1080 or 1080×1920;
- a cover frame from the film;
- the `<id>.youtube.txt` package;
- `.srt` subtitles with narration;
- from a 16:9 film, a 9:16 Short.

**Cost**
- One director call and the frame check: Claude, or free through ACP.
- Narration (TTS), only when it is on.

A film without narration whose agents run on an ACP agent such as `agy` costs nothing.

**From the CLI**

```sh
pnpm ys episode new --film --topic "Relay cuts deploys from 40 to 12 minutes" --sec 30 --color "#2563eb" --asset logo.png
pnpm ys episode run <id>
```

- `--vertical` makes a 9:16 film.
- Repeat `--color` and `--asset` as needed.
- `--narration` turns on narration; `--voice` picks the voice.
- `--no-captions` and `--no-qa` turn the matching switch off.
- `--budget` is optional.

### Models and providers

Every agent above can run on Claude or on an ACP agent, chosen on the Studio's **Settings → Task models** page (`/settings/models`). The [CLI guide](docs/CLI.md) covers approvals, retries, `--until`/`--from`/`--only` stage runs and character reuse.

## MCP server

`apps/mcp` exposes the episode and Media Studio pipelines as a local **stdio** (default) or optional **Streamable HTTP** Model Context Protocol server (`pnpm mcp`), letting external coding agents (Claude Code, Codex, Cursor) create, estimate, run, approve, and inspect episodes, character bank entries, gallery assets, Media Studio works, styles, and agent model settings without running Studio.

### Tools

- **Episodes (Phases 1–2):**
  - `episode_list`: list episode summaries with optional `status`, `series`, `q`, `offset`, and `limit` filters.
  - `episode_show`: inspect episode summary, waiting gates, `draftBelow` scenes, publishing package, and costs (omits `timeline`).
  - `episode_status`: check live `runStatusOf`, `progressOf`, active `run.lock.json`, and recent redacted logs of jobs started by this MCP server.
  - `episode_estimate`: run the same free cost/duration estimate as Studio `POST /api/estimate`.
  - `episode_create`: create a normal topic episode with Studio validation (`look`, `motionMode`, `motionBrief`, `aspect`; `startRun` defaults to `false`; pass `startRun: true` to start `run --until script`; optional `wait` seconds). `dialogue` creates a dialogue video from ready lines.
  - `episode_create_footage`: create a vertical footage Short from local video/image files inside `YS_MCP_ALLOWED_DIRS` (`targetSec`, `overlays`, `narration`, `transcribe`, `startRun`, `wait`).
  - `episode_create_motion`: create a motion-graphics film episode (`topic`/`brief`, `sec`, `vertical`, `colors`, optional local image `assets` inside `YS_MCP_ALLOWED_DIRS`, `narration`, `startRun`, `wait`).
  - `episode_create_youtube`: create a YouTube analysis episode (`url`, required `rightsConfirmed: true`, `count`, `minSec`, `maxSec`, `transcribe`, `startRun`, `wait`).
  - `episode_make_shorts`: generate vertical Short episodes from YouTube analysis candidates (`candidates`, `review`, `music`, `startRun`, `wait`).
  - `episode_run`: start a detached CLI run (`--until`, `--from`, `--only`); refuses when `episodeBusy` is active. Using `from` or `only` re-runs (and re-bills) those stages. Optional `wait` seconds (capped) polls progress and sends `notifications/progress` when the caller supplies a `progressToken`.
  - `episode_approve`: select concept candidates and approve `script`, `concept`, or `preview` gates (requires explicit `force: true` for `preview` when `draftBelow` scenes exist; optional `seen`, the gate's value from `episode_show` `gateDigests`, refuses the approval when that content has changed; optional `wait`).
  - `episode_replan`: re-create vector shots with a producer note (`shotIds`, `note`, optional `wait`).
  - `episode_redraw`: redraw selected shots with a new seed (`shotIds`, optional `note` for animated, mixed and still episodes, or `moving` to make them moving or still without redrawing; optional `wait`).
  - `episode_set_voice`: change a video's voice (`episodeId`, `providerId`, `voiceId`; empty `providerId` means the automatic order in Settings; `copy: true` creates a separate copy; optional `wait`; `speaker` for a dialogue video).
  - `episode_versions`, `episode_restore_version`, `episode_pin_version`, `episode_unpin_version`, `episode_use_voice`: list versions, restore or pin one, or switch to a ready voice without TTS.
  - `episode_discard_change`: give up a change that has not reached the draft and go back to the last working one (`episodeId`).
  - `episode_redraw_cast`: redraw one person, place or thing at the cast stop (`castId`, optional `note`, `wait`).
  - `episode_add_cast`: add a missing person, place or thing (`kind`, `name`, `description`) or a saved character (`kind: "character"` with `characterId` or `key`) before concept approval.
  - `episode_edit_narration`: update a scene's narration before script approval (`sceneId`, `narration`, optional `fingerprint`; for a dialogue video `lineId`, with `speaker` and `note`).
  - `episode_rewrite_script`: re-run script rewriting with gathered sources (optional `note` for the screenwriter, optional `wait`).
  - `episode_set_lang`: rewrite the script in another language (`lang`); the story and hand-written pronunciations stay; refused once the script is approved (optional `wait`).
  - `episode_set_options`: toggle episode flags (`captions`, `sfx`, `music`, `short`, `world`) or change fonts (`fontChoice`: `heading`, `body`, `captionLook`; `episode_create`, `episode_create_footage` and `episode_create_motion` take it too).
  - `episode_delete`: delete an episode, its local render directory, and linked video works; refuses while busy.
  - `episode_cancel`: cancel a running CLI job started by this MCP server.
  - `episode_get_image`: return a `still`, `preview`, `thumbnail`, `keyframe`, or `concept` image as MCP image content (base64 PNG/JPEG/WebP), strictly validated to that episode's prefixes/assets and capped by size.
  - `episode_outputs`: return absolute file paths (`mp4`, `short`, `thumbnail`, `srt`) and redacted publishing package text (never base64 video).
- **Character bank, gallery, styles & Media Studio works (Phase 3):**
  - `bank_list`: list approved characters in the shared character bank with optional `pack`, `lineStyle`, `series`, `bankOnly`, and `q` filters.
  - `bank_show`: inspect a character bank entry by full id or unique prefix (`>=6` chars), with optional `includeImage: true` PNG preview (rasterized from sanitized SVG when no `figurePreview` exists).
  - `bank_add`: start a detached `bank add` CLI drawing job matching Studio (`name`, `description`, `pack`, `lineStyle`, `role`, `reference`; optional local `referenceImages` strictly inside `YS_MCP_ALLOWED_DIRS`).
  - `gallery_list`: query shared gallery items by `kind` (`all`, `photo`, `character`, `game-asset`, `model3d`, `video`) and optional project/work/character/style/date/search filters and `sort` (`new`, `old`, `name`); `project: "none"` lists items that are in no project.
  - `links_set`: add works, gallery items or characters to projects or remove them; membership only, no file is deleted.
  - `project_delete`: delete a project with a required `mode`: `keep` (productions move to No project) or `with-works` (works, outputs and videos no other project uses are permanently deleted; images a character uses are always kept).
  - `gallery_get_image`: return a gallery PNG/JPEG/WebP image as MCP image content (`itemId` or `key`), restricted to registered gallery items, checking the image extension before reading, magic bytes, and size cap.
  - `work_list`: list Media Studio works (`photo`, `character`, `model3d`, `game-asset`, or `all`) across all projects or a single `projectId`.
  - `work_show`: inspect a Media Studio work, its live lock/job status, and gallery outputs.
  - `work_create`: create a `photo`, `character`, `model3d`, or `game-asset` work with Studio form validation (`startRun` defaults to `false`; enforces required per-work USD caps and `YS_MCP_MAX_BUDGET_USD`).
  - `work_run`: start or resume a detached CLI job for an existing Media Studio work (honours `YS_MCP_MAX_BUDGET_USD`, supports `from`, `retryItems`, and `wait` with `notifications/progress`).
  - `work_approve`: approve or rebuild waiting gates matching Studio (`model3d`: `approve`/`rebuild` or `gate: "preview"`, with an optional output `fileKey` that refuses the approval if the model was rebuilt; `game-asset`: `approve: "review"` or `gate: "review"`, or `action: "approve-items"` with `indices`).
  - `work_cancel`: cancel a running Media Studio work CLI job started by this MCP server.
  - `work_logs`: read redacted attempts by work or episode. Use `pnpm ys log <id> --errors` for the same data from the CLI.
  - `work_outputs`: return work outputs and gallery items; optionally export approved `game-asset` atlas files (`manifest.json`, `sheet.png`, `preview.png`) only to a directory inside `YS_MCP_ALLOWED_DIRS` (refuses to overwrite existing files unless `overwrite: true`).
  - `styles_list`: list all built-in styles with ids, localized names, group, photoreal mark, palette/line/texture metadata, and stored sample image keys (free).
- **Settings (Phase 4):**
  - `settings_models_get` / `settings_models_set`: inspect and update per-agent model choices (`settings/models.json`) using the exact same validation as Studio `/api/settings/models`.
  - `settings_providers_get`: inspect OpenAI-compatible provider instances (`hasKey: boolean` only, never secret values), read-only ACP backends (`id`, `label`, `models`, `allowed`, without `command`/`args`), and media providers.

### Resources

- `ys://episodes`: JSON list of episode summaries.
- `ys://episodes/{id}`: resource template returning detailed episode JSON (without `timeline`, with secrets redacted).
- `ys://bank`: JSON list of approved character bank entries.
- `ys://gallery`: JSON page of shared gallery items.
- `ys://works/{id}`: resource template returning detailed Media Studio or video work JSON with secrets redacted.

### Client setup

Replace `/abs/path/to/AI-Video-Factory` with your local repository path. Studio → **Settings → MCP** (`/settings/mcp`) shows these commands with this computer's real folder, together with the server test, which programs have it, who used it last, the skills and the tool list. On Windows put `cmd /c` before `pnpm`.

**Claude Code:**

```sh
claude mcp add --scope user ai-video-factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
```

**Codex:**

```sh
codex mcp add ai_video_factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
```

or in `~/.codex/config.toml`:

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

**Optional Streamable HTTP transport (`127.0.0.1` only):**

`stdio` remains the default. To expose Streamable HTTP over loopback (`http://127.0.0.1:8765/mcp`), set a bearer token and start with `--http` or `YS_MCP_HTTP=1`:

```sh
YS_MCP_HTTP_TOKEN="your-long-random-token" pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp --http
# Optional: YS_MCP_HTTP=1 YS_MCP_HTTP_PORT=8765 YS_MCP_HOSTS="localhost"
```

### Budget, locale, and security notes

- **Budget warning:** Over MCP there is nobody to ask, so limits stay required: each paid Media Studio work needs a USD cap from the caller (`budgetUsd` for `photo`/`character`, `maxCostMicroUsd`/`maxCostUsd` for `game-asset`), and `episode_create*` applies a default (`episode_create` 20, footage/motion at least 5, YouTube 5) when `budgetUsd` is omitted. MCP cannot approve a cost: a run that needs one (an episode created in Studio without a limit) stops with `waitingFor: "cost"` and a `costRequest`; approve it in Studio or with `pnpm ys … approve-cost`. `episode_run` / `work_run` (and creation/approval/edit tools that start a run) execute real pipeline stages that make paid API calls under that cap, and `episode_run` / `work_run` with `from` or `only` re-runs (and re-bills) the selected stages; Claude agent usage is tracked separately. Use `episode_estimate` first for a free cost preview. Optionally set `YS_MCP_MAX_BUDGET_USD` in the MCP process shell environment to enforce a **per-episode / per-work** maximum USD ceiling (not a cumulative server spend limit) on episode creation, `episode_make_shorts`, `work_create`, and `work_run`.
- **Allowed local folders (`YS_MCP_ALLOWED_DIRS`):** set `YS_MCP_ALLOWED_DIRS` (path-delimiter separated absolute paths) in the MCP shell environment to allow `episode_create_footage`, `episode_create_motion` (`assets`), `bank_add` (`referenceImages`), and `work_outputs` (`exportDir` for approved `game-asset` atlases) to read/write local paths. When unset, local file inputs and exports are refused. All paths are lexically and `realpath`-checked against symlinks, read/written with `O_NOFOLLOW`, verified by extension + magic bytes (`sniffFootage`), and size-limited by `YS_FOOTAGE_MAX_MB`.
- **HTTP transport security:** Streamable HTTP refuses to start without `YS_MCP_HTTP_TOKEN`, binds strictly to `127.0.0.1` (default port `8765` via `YS_MCP_HTTP_PORT`), validates `Authorization: Bearer` in constant time, enforces a `Host` allow-list (`localhost`, `127.0.0.1`, `[::1]`, plus `YS_MCP_HOSTS`), checks `Origin` / `Sec-Fetch-Site`, caps concurrent sessions (`YS_MCP_HTTP_MAX_SESSIONS`, default `16`), and closes idle sessions after 30 minutes (`YS_MCP_HTTP_IDLE_TIMEOUT_MS`).
- **Locale (`YS_MCP_LOCALE`):** tool messages and errors are English by default; set `YS_MCP_LOCALE=tr` for Turkish.
- **Activity record:** each tool call writes the program name, tool name, time and result to `.data/mcp/activity/` (the last 20 sessions are kept; inputs and responses are never written). Studio → Settings → MCP reads it.
- **Secrets:** No secret-writing or ACP-writing tools are exposed. `settings_providers_get` reports `hasKey: boolean` only. The server loads `.env` and panel secrets into memory for runtime provider resolution (just like Studio), never exposes or returns `.env`, `.data/secrets.json`, or `OPENAI_COMPAT_KEY__*` values, and passes logs, errors, resources, and outputs through `redactSecrets()`.

## Skills for AI agents

The [`skills/`](skills/README.md) folder holds nine skills that teach an AI agent (Claude, Codex, a browser-use agent or a browser extension) to operate everything above: the Studio forms and approval gates, the CLI, the MCP tools, models and costs. `skills/ALL-IN-ONE.md` is the same content in one file for a single-prompt agent (`node scripts/build-skills-bundle.mjs` rebuilds it).

## Documentation

| I want to… | Guide |
| --- | --- |
| Install, configure or update | [Getting started](docs/GETTING_STARTED.md) |
| Create and revise episodes in the browser | [Studio](docs/STUDIO.md) |
| Run production from the terminal | [CLI](docs/CLI.md) |
| Explore styles, animation and production behavior | [Production features](docs/FEATURES.md) |
| Find editing, source and quality-review tools | [Documentation index](docs/README.md) |
| Work on the codebase or releases | [Development](docs/DEVELOPMENT.md) |
| Add 3D, WebGL or shader work, or install the optional 3D skills for coding sessions | [3D references](docs/3D_REFERENCES.md) |

Architecture decisions and planned work are in the [project plan](docs/PROJE_PLANI.md) (Turkish). Release history is in the [changelog](CHANGELOG.md).

## Sponsor

[**WrongStack**](https://wrongstack.com) — an open-source AI coding agent with persistent project memory. [Website](https://wrongstack.com) · [GitHub](https://github.com/WrongStack/WrongStack)

## License

[MIT](LICENSE) © 2026 Ersin KOÇ. Third-party components, generated media and reference assets retain their own terms; see the [Remotion license](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md), your media providers' terms and each asset's source license.
