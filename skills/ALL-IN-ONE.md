# AI Video Factory: all skills in one file

Rules for the agent: read `ai-video-factory` first; never approve a gate, delete anything or start paid work without the user's word; state the cost estimate first.

<!-- skill: ai-video-factory · Single entry point and installer for the AI Video Factory skill set. Start here for anything about AI Video Factory (Studio, `pnpm ys` CLI, MCP). A map of what the app can make, how work flows through approval gates, what costs money, and which other avf-* skill to open next. -->

# AI Video Factory: overview, router and installer

## Install the whole skill set from this one file

The skills live in the source repository (`skills/`) and change with the code, so always install from the repository, never from a copy in chat. Raw base: `https://raw.githubusercontent.com/caglar09/AI-Video-Factory/main/skills` (a local Studio serves the same files at `http://localhost:3100/skills/`, matching the installed version; a local checkout has them in `skills/`).

**If the user says "install the AI Video Factory skills" (or pastes the default prompt from `skills/README.md`), do this:**

1. Detect where skills go: Claude Code uses `~/.claude/skills/<name>/SKILL.md` (use `./.claude/skills/` instead if the user asked for this project only). Other agents: use their own skills folder; ask once if unknown.
2. With a checkout of the repo: run `pnpm ys skills avf install --agent <list>` where the list is any of `claude`, `codex`, `opencode`, `antigravity` (comma separated) or `all`; ask the user which tools they use. `--project` installs into the project folder, `--dir <path>` into another folder. `pnpm ys skills avf list` shows what is installed where. Done.
3. Without a checkout: download each file into its own folder, keeping the name. The list is the bullets below. Example: `mkdir -p ~/.claude/skills/avf-cli-and-mcp && curl -fsSL "$BASE/avf-cli-and-mcp/SKILL.md" -o ~/.claude/skills/avf-cli-and-mcp/SKILL.md`.
   - `ai-video-factory` (this file), `avf-browser-operator`, `avf-video-from-topic`, `avf-video-review-and-fix`, `avf-footage-youtube-film`, `avf-media-studio-tools`, `avf-settings-and-models`, `avf-cli-and-mcp`, `avf-troubleshooting`
4. Check that every folder has a `SKILL.md` starting with `---` and a `name:` equal to the folder, then tell the user the skills are installed and to start a new session so they load.
5. To update later, run the same steps again (files are overwritten, nothing else is touched).

**If the agent cannot write files** (a browser extension, a chat with no shell): do not pretend to install. Read `ALL-IN-ONE.md` from the same base (`.../skills/ALL-IN-ONE.md`) and keep it as working instructions for this conversation, and say so.

## Pick the skill for the job

| The user wants… | Open |
|---|---|
| To drive the Studio web UI with browser automation | `avf-browser-operator` |
| A narrated, illustrated video from a topic | `avf-video-from-topic` |
| To review, approve, repair, re-render or publish a video | `avf-video-review-and-fix` |
| A Short from their own clips, Shorts from a YouTube video, or a motion-graphics film | `avf-footage-youtube-film` |
| Photos, characters, game assets, 3D models, galleries, projects | `avf-media-studio-tools` |
| Models, providers, OmniRoute, ACP agents, routing, keys, costs | `avf-settings-and-models` |
| Terminal commands or MCP tools instead of the browser | `avf-cli-and-mcp` |
| Something failed, is stuck, or looks wrong | `avf-troubleshooting` |

## What AVF can make

| Product | Entry point in Studio | CLI start |
|---|---|---|
| Episode from a topic (vector, still, mixed, animated; 16:9 or 9:16) | Studio `/?tool=video`, start from *A topic* | `episode new --topic` |
| Dialogue video from a ready script (1–4 speakers, each with their own voice; drawn) | `/?tool=video&source=dialogue` (series: `/series`) | `episode new --dialogue [--series]` |
| Short from the user's own videos and images (1080×1920, 15–180 s) | Studio `/?tool=video`, start from *My own footage* | `episode new --footage` |
| Shorts found inside a YouTube video (analysis, then Shorts) | Studio `/?tool=video`, start from *A YouTube video* | `episode new --youtube` |
| Motion-graphics film (no people, no drawings; kinetic type, charts, diagrams, 3D object) | Studio `/?tool=video`, start from *Text and graphics* | `episode new --film` |
| Photo (single, variations, batch) | Studio `/?tool=photo` | `photo new` |
| Character realistic look (front/side/back, 4 expressions, 4 poses; code name identity card) | Characters page → *New character* (Studio `/?tool=character`), looks on the character's page | `character create/new` |
| Game assets (1–30 icons/items/tiles/UI, transparent PNG, atlas) | Studio `/?tool=game-asset` | `game-asset new` |
| 3D model (primitive recipe to GLB, rotatable preview) | Studio `/?tool=model3d` | `model3d new` |
| Character bank (reusable drawn presenters/mascots for vector video) | Characters page | `bank add` |

Every episode also yields: `.srt` subtitles, a 1280×720 thumbnail, a YouTube package text file (title, description with chapters, tags), and, from a horizontal video, a 9:16 Short.

## The core model

- **Episode** = one video production, stored under `episodes/<id>`; rendered files under `.data/episodes/<id>/`. IDs are printed by `episode new`, shown in the Studio URL `/videos/<id>` and on cards.
- **Work** = a Media Studio production record (photo, character, game-asset, model3d, video link) inside a **Project**. A video "work" just links an episode to a project.
- **Stages** of a video, in order: style → story → script → (approval) → cast → concept → (approval) → voice → shots → keyframes → clips → timeline → (preview approval) → render → package → short → review. Each stage is idempotent and saves after every sub-step, so rerunning resumes where it stopped.
- **Approval gates**: *script* (before cast), *concept* (before voice), *preview* (before render). Studio always waits at them. CLI waits only with `--manual`, except the preview gate always waits while any scene scores below 8/10 on the draft review. **Never approve a gate on the user's behalf unless they told you to.** Approving moves to the next, often paid, step.
- **Budget cap** counts only paid image/voice/video APIs. Claude/agent (LLM) cost is tracked separately and does not stop a run.

## Cost rules to respect

- Vector mode uses no image or video API: only agents plus TTS. The estimate shows the real cost.
- Still, mixed and animated modes pay for images (and clips). Check the estimate first.
- Free actions: estimates, `plan`, `doctor`, playing the timeline in the browser, re-rendering with changed captions/sfx/music, Short render, thumbnail.
- Never run commands that spend money (generation, `episode run`, `photo new` without `--dry-run`) unless the user asked for that run. Use estimates and `--dry-run` first.
- Always state the estimate and the budget cap to the user before starting paid work.

## Working rules

1. Ask which surface the user wants (browser, CLI, MCP) if unclear; default to what they said they use. Browser automation is described in `avf-browser-operator`.
2. Read before writing: open the episode or work and read its status before you press anything.
3. Do exactly one state-changing action at a time, then re-read the page; jobs run in a separate process and the UI updates by polling.
4. Narration/script language follows the episode language; the Studio UI language (TR or EN) is separate. Agent instructions inside the app are English.
5. Report outcomes truthfully: failed, skipped and waiting states are results too.


---

<!-- skill: avf-browser-operator · How to operate the AI Video Factory Studio web UI through browser automation or a browser extension: URLs, navigation, the exact labels of buttons and tabs, how to wait for jobs, and where the app stops for human approval. -->

# Operating Studio from a browser agent

Studio is a local Next.js app. Default address `http://localhost:3100` (start: `pnpm studio`, smoother playback with `pnpm studio:build && pnpm studio:start`). It has no login and answers only `localhost`, `127.0.0.1`, `[::1]` or hosts in `YS_STUDIO_HOSTS`. If the page does not load, the app is not running; ask the user to start it. Do not try other hosts.

## Language

The UI is Turkish or English. The switch is in the header (cookie `ys-lang`). Labels below are the **English** ones, with Turkish where it matters. Prefer matching by role, URL and position rather than only by text, and switch to EN if a label does not match.

## URL map

| URL | What it is |
|---|---|
| `/` | **Studio**: tool rail (Video, Photo, Character, Game asset, 3D model). With no jobs yet it shows five examples and three "I already have a video" shortcuts; otherwise the job feed (newest 60 cards; filters All, Running, Waiting for approval, Done; a project picker above it). `/?tool=photo` opens the photo panel beside the feed (`&project=<id>` preselects a project); a started photo adds a card to the feed without leaving the page and the card turns into the picture when done. Each card has one main button (Stop, Resume, Retry, Read the script, Use in a video, Open video) and *More actions* (Download, Add to a project, Remove from the project, Make one like this, Rename, Delete). A card for a priced call waiting for spending approval shows the approval card. `/?tool=video` opens the video panel the same way (`source=topic|footage|youtube|motion|dialogue`, `seriesId=` for a dialogue, `characters=a,b`, `ref=<picture>`, `series=`, `from=<video>`; see avf-video-from-topic). Character (`/?tool=character`), game asset (`/?tool=game-asset`) and 3D model (`/?tool=model3d`) panels open the same way; a new character card with two main picture candidates lets you pick one on the card |
| `/series`, `/series/new`, `/series/<id>`, `/series/<id>/edit` | Saved setups for dialogue videos: cast with voices and a *Listen* button, look, episodes, *New episode* (opens the video tool with the dialogue source). Deleting a series keeps its episodes |
| `/videos` | Redirects to `/library?kind=video` with its filters (`series`, `q`, `style`, `sort`); the old work-queue and unfinished-status filters (`?queue=…`, `?status=error` and the like) now go to `/jobs?group=…` |
| `/videos/<id>/<stop>` | One video, shown as stops in the header: Script, Cast, Preview, Done (a footage Short: Edit, Preview, Done; a motion-graphics film: Script, Preview, Done; a YouTube analysis: Analysis, Pick the Shorts). A stop that is not open yet is not a link; Done stays open while an earlier video exists (after a music or effects change it shows the old video and the progress of the new one); approving Script, Cast or Preview moves on to the next stop; `/videos/<id>` (and the old `/episodes/<id>`) opens the current stop. *Details and log* (`/videos/<id>/details`, top right) has every step with time, model and cost, the cost table, attempts, the technical log and the video facts. Above the current stop a card says what runs now (with *Stop*), asks a spending approval, or gives an error in one sentence with one button. A footage Short's Edit, a film's Script and a YouTube video's Analysis and Pick the Shorts stops are their own screens |
| `/create` | Redirects to `/` (tools are picked on the Studio rail) |
| `/create/video` | Redirects to `/?tool=video` (`?kind=footage`, `youtube` or `motion` picks the source) |
| `/create/character`, `/create/game-asset`, `/create/model3d` | Redirect to `/?tool=<kind>` (`/create/photo` to `/?tool=photo`); `&project=<id>` preselects a project, `&fromWork=<id>` fills the panel from an earlier job |
| `/projects`, `/projects/<id>`, `/projects/<id>/<tab>` | Projects. A project page has its own actions (*Open in Studio*, a ⋯ menu with *Change cover picture*, *Open in Library*, *View spending*, *Delete*), the *Waiting for you* rows, kind chips (*All* and one per kind, `?kind=`; old `/projects/<id>/<tab>` addresses redirect there), the grid, a next-step card and the project defaults |
| `/projects/<id>/works/<workId>?detail=1` | One work: stages, live status, previews, approve/retry. Keep `?detail=1`: without it the address opens what the work made (its video, character, first output, or the current model of a 3D work), or the job in `/jobs` when there is no output yet |
| `/jobs` | **Jobs**: three groups on the left (*Waiting on you*, *Running*, *Done*) and the selected job on the right (`?job=<id>` picks it, `?group=running\|waiting\|error\|draft\|done` picks the first of that state). The detail shows *What happened?*, **Try again** / **Continue** (starts the job where it stopped), **Try another model** (a short list for the step that got stuck; video jobs can change the writing model or the clip service), *Fix in connections*, the attempts table and the technical log (*All* / *Errors only*, *Copy*, *Download file*). The **All logs** tab (`?tab=logs`) shows every job's log. *Select* on *Waiting on you* or *Done* ticks jobs for bulk delete (failed, stopped, draft and done ones); the detail has *Delete*. Running and awaiting-approval jobs cannot be deleted. Lists over 200 jobs show the first 200 |
| `/library` | **Library**: everything made, finished videos and characters included, newest first, 24 at a time with *Show more* (also loads on scroll). Chips All, Videos, Photos, Characters, Game assets, 3D models; search; project picker (all, *No project*, or one project); sort Newest, Oldest, Name; *Filter* (character, style, series, date range, only my uploads, show character view images). Tick cards (Shift selects a range, Space toggles the focused card; selection stays while filters change) for the selection bar: *Add to project* (tri-state boxes show partial links, *New project* inside, *Undo* in the notice), *Use in a video*, *Download* (one file directly, several as one ZIP, at most 200 picks and 2 GB) and *Cancel*. A video card's menu has *Download* and *Delete* (deletes the video and its job). Addresses keep the filters: `kind`, `q`, `project` (`none` = no project), `sort` (`new`, `old`, `name`), `character`, `style`, `series` (`-` = no series), `from`, `to`, `uploads=1`, `views=1` |
| `/library/<itemId>` | **Result** of one output: big picture and the same job's other results; on the right "What should the video use?" (the person or the picture; a character picture asks to make a video with that character; a 3D model offers *Use this angle in a video*), *Make one like this*, *Make a character from this*, *Download*, info rows (project, style, model, cost, where it is used), *Show description* and *Open log*. A 3D model waiting for approval shows *The model is ready. Take a look?* with *Looks good* (this approves it) and *Build again*. A game asset shows its item grid and a *Download* menu; while it waits for approval each item has a checkbox (items with a problem start unchecked), *Redraw*, a background switch (Checkered, White, Dark, Original) and *Approve selected, N*, which builds the sheet from the checked items only. A video output goes to its video page. `?ask=video` puts the focus on the question |
| `/characters`, `/characters/<id>`, `/characters/<id>/build` | Character library, a character's approval page and its set-up steps. Each character has a **realistic look** (11 images; used by photos, animation and game assets; code name: identity card) and a **drawn look** (animated SVG for drawn videos; code name: video drawing), plus **example photos** it is built from. `/characters` is the library only (no forms); drawings that failed the quality check are in their own row above the cards (*Drawings that failed the check*) and open `/characters/drawing/<id>`; otherwise one card per character (a bank drawing and a Studio record of the same person are one card) with two status lines, *Photo, animation* and *Drawn video*, and one main action: *Continue* (a stopped or failed character job carries on; a job waiting for you opens its step), *See why* (the failed job in Jobs), *Use* (a menu: make a video, photo, game asset or 3D model with the character), *Add looks* (set-up page, look choice). The search box also takes the words `photo`, `drawn` and `missing` (Turkish `foto`, `çizgi`, `eksik`). **New character** and the last card open the Studio character panel (`/?tool=character`; old `/characters?new=1` links go there); there the chosen looks and the drawn look are started (the project and the budget cap are optional). `/characters/<id>/build` has the steps *Describe* → *Pick the main picture* (*Draw two options*, *Use this one*) → *Pick the looks* (preset buttons, one box per look, *Write another look*, *Make N looks*). `/characters/<id>` shows the looks with *Redraw*, *Use this one* for a marked look, the optional *Approve the character* (also possible with missing views, after one warning; video, photos and game assets accept any look with a front view and warn when it is not approved or a right or back view is missing), *Make a video with this character*, *Also draw it for drawn videos*, series, example photos, jobs and where it is used. A gallery photo has *Make a character from this* (`/characters?new=1&photo=<itemId>`, which goes on to `/?tool=character&photo=<itemId>`), which adds it as the example photo |
| `/characters/drawing/<id>` | A character drawing the quality check rejected (opened from its card in the Studio feed or Jobs): the picture, the scores and the checker's notes, *Use it anyway* (adds it to the bank as accepted by a person) and *Fix with a note* (redraws from the last drawing; a paid Claude call; the note is at most 2000 characters, a counter shows it and a longer one is refused). In Jobs its technical log shows the drawing's scores and what the checker saw. Drawings rejected by older versions show no reasons |
| `/settings/connections` | **Connections**: AI services, warnings with one button, add, edit, test; *This computer* at the bottom |
| `/settings/models` | **Task models**: task groups with main model and fallbacks, paid-fallback switch, group assign, all-models window, per-agent picks under *Expert* |
| `/settings/pricing`, `/settings/costs`, `/settings/rules`, `/settings/lessons`, `/settings/dev-tools` | Prices, spend ledger, quality constants, learned rules, coding-session tools |

Top menu: the brand name (Studio), Studio, Projects, Characters, Library, Jobs, then Settings (Task models, MCP, Pricing, Costs, Rules, Lessons and Developer tools sit under *Advanced*; a dot means a newer version) and the TR/EN buttons. Counters beside Jobs (running, waiting for you, stuck) appear whenever a job needs attention.

## Safe working loop

1. Navigate to the page and read it (text or accessibility tree) before acting.
2. Fill the form fully, **read the estimated cost shown on the right or below**, then submit. If a spending approval card appears later, ask the user before pressing *Approve and continue*. Submitting the video panel starts the script stage, which spends agent usage (not media budget).
3. After any click that starts a job, poll the same page every 10–30 s. Studio also auto-refreshes while something runs. A job says whether it is running, waiting for you, failed, stalled (no heartbeat for 15 min) or done.
4. Stop and tell the user whenever you reach a gate button (see below) unless they pre-approved it.
5. Never click Delete (a card's menu, a video card in the Library, a project row, a work page, Jobs) unless explicitly asked. Delete is refused while a job runs. Deleting a job record removes the record, and a video job's video; gallery and library outputs stay.
6. Do not open `.data`, `.env` or secrets. API keys in the settings page are write-only; never ask the user to paste a key into chat.

## Gate buttons (human decision points)

| Where | Button (EN) | What it triggers |
|---|---|---|
| Script stop | *Script is good, go to the cast* | Saves any unsaved scene text first, then approves the script; casting and drawing start |
| Script stop | *Rewrite with the note* (note box beside the scenes), *Rewrite from sources* (under the note card, once a source has an excerpt) | Rewrites the script, with the note from the current text; asks first when hand edits, approvals or finished steps would be lost; the script must be approved again |
| Script stop | *Language* select | Asks first, then rewrites the script in the new language (story kept). Closed once the script is approved, so a finished video never loses its approvals and paid steps; *Reopen the script* opens it again, otherwise start a new video |
| Script stop, approved | *Reopen the script* | Takes back the script approval while the cast is not approved |
| Cast stop | *Cast is good, make the video* | Approves drawings; voice-over, shots, frames, timeline run |
| Preview stop | *Good as it is, make the video* | Starts the render (also with weak shots left) |
| Preview stop | *Redraw this shot* (note box or list row), *Fix {n} weak shots at once* | Redraws or re-plans; revokes preview approval; may cost |
| Preview stop | *Leave it* | Removes the row from the list only |
| Preview stop | *Redo the voice* | Reads the scene again and retimes its shots; pictures and clips stay; may cost |
| Preview stop | *Moving* / *Still* | Moving draws one clip (price on the button); still is free |
| Preview stop | *Use another picture* → *Use in this shot* | Shows that picture in the shot as it is |
| Cast stop card | *Use it anyway*, *Redraw*, *Redraw with a note* | Overrides the quality gate for one drawing, or draws it again |
| Result page (or work page) | *Looks good* / *Approve model*, *Approve selected, N* for game assets | Closes the review gate |

## Reading status

- A video's header shows its stops; the card above the current stop says what runs now (with *Stop*), asks a spending approval, or gives an error with one button. Opening a stop does not approve it.
- On the Script stop each scene's text is edited in place: *Save* (or *Save and redo* when its voice or shots exist) keeps it right away, *Undo* takes back the last saved edit. Leaving the page with unsaved text asks first.
- **Details and log** (`/videos/<id>/details`): steps with time, model and cost, the cost table, attempts, the technical log (copy, download) and the activity filtered by step.
- Work pages show the current stage, model/provider, elapsed time and last heartbeat.

## Downloads and outputs

Done stop (after render): player with a *Video* / *Vertical Short* switch, *Download video*, *Vertical Short*, *Cover image*, *Subtitles*, *Share text*, YouTube texts with copy buttons, the final-check line, *Small change* (one *Apply changes*) and *What next?* (including *Take a picture from the video*). Files also exist on disk in `.data/episodes/<id>/`.

## Playing without rendering

The preview stop's player plays the full episode in the browser (free, no file made). A shot in the strip or a row in the list seeks to it. A paused frame matches the render; audio lacks the final loudness pass.

## Uploads

Footage forms upload each file as the raw body to `/api/footage` as you pick it (limit 1 GB per file, `YS_FOOTAGE_MAX_MB`). Browser automation needs a file chooser; if you cannot attach files, ask the user to upload them and continue after.

## When the UI is not enough

Everything has a CLI/MCP twin. If an element is missing or the page errors, read `avf-cli-and-mcp` and `avf-troubleshooting`.


---

<!-- skill: avf-video-from-topic · Make a narrated, illustrated video from a topic with AI Video Factory (Studio form or CLI). Every field and switch, the four motion modes, styles, characters, costs, the 14 stages, and what each stage produces. -->

# Episode from a topic

The main product: a narrated video on any subject, 16:9 or 9:16, with script, voice-over, drawn or generated pictures, music, effects, subtitles, a thumbnail, a YouTube package and a vertical Short.

## Choose the motion mode first (it drives cost and look)

| Mode | `--motion` | How it looks | Paid APIs |
|---|---|---|---|
| **Vector drawing (agent only)** | `vector` | A Claude agent draws characters, places and props as SVG; code rigs and animates them (gestures, lip sync, camera, transitions). Most controllable, no image or video API | none for pictures; TTS only |
| **Living stills + effects** | `still` (default if `--clips` is 0) | Generated images with Ken Burns motion and ambience layers (rain, fog, dust, light) | image API |
| **Mixed** | `mixed` (`--clips 0.2` = 20 % clips) | Stills plus AI video clips on key moments | image + video API |
| **Fully animated** | `animated` | An AI clip for every shot | image + video API |

Default to **vector** unless the user wants photoreal pictures. Vector-only features: line shape, side views, reverse angles, set dressing, 3D scene, bank characters. Raster-only: characters with a realistic look (`--card`).

## Studio panel (`/?tool=video`)

The video panel opens beside the job feed (`/create/video`, `/tools/video` and `/episodes/new` redirect there). Four sources share one draft: *A topic*, *My own footage*, *A YouTube video*, *Text and graphics*. For a topic the visible rows are: what to tell, length (1, 3, 5 or 10 min), look (*Animated*, *Drawn*, *Realistic*), moving shots with an optional note, people, *Use your own picture as a scene*, style; everything else is under *Advanced*. *Animated* opens with *Key moments*, *Realistic* with *All*; *Drawn* has no moving-shots row. The clip amount is written on its own line and the total, time and breakdown sit under the button; a priced service that is not connected is said before you start. Text stays in the browser as a draft per project. After starting, a card joins the feed. An estimate starts nothing.

Address fields (used once): `project`, `source` (`topic`, `footage`, `youtube`, `motion`, `dialogue` with optional `seriesId`; old `kind` works too), `example=1`, `characterId` / `characters` / `pick` (character or drawing ids), `ref` / `refs` (gallery picture ids; scenes of the video, or footage files when `source=footage`), `series`, `from=<video id>` (same settings and people, no topic or note), `again=<work id>&project=<id>` (everything, like the old form's retry).

| Field | Notes |
|---|---|
| Topic (required) | Be concrete: subject, angle, audience. Real people, places and objects are drawn from online references |
| Series | Typing an existing series name copies the last episode's settings (they win over the project's); a drawn series also brings its characters |
| Where it will be published | YouTube 16:9; YouTube Shorts / Instagram Reels / TikTok 9:16 (vertical, captions on, extra Short off) |
| Style (CLI: style pack) | *Automatic* (cheap agent picks from 77 styles by topic), a style from the gallery, or *Custom* (art director designs from the style hint). The style fixes palette, drawing rules, line shape and a texture (paper, halftone, grain…). Same-style episodes can reuse each other's characters |
| Style hint | Optional free text, e.g. "Ghibli-style watercolor" |
| Line shape (advanced) | outline, flat, sketch, ink (vector only; default = the style's own) |
| People, *Drawn* | Characters that have a drawing: a narrator (*Who narrates?*) + up to 5 others. They are not redrawn and bring their style; drawings in different styles can't be mixed. Series mascots join automatically |
| Pictures as scenes | Up to 6 gallery pictures, each with an optional "where should it appear?" note. Each fills at least one shot exactly as it is: not animated, not checked, no cost. CLI `--scene-image <gallery id>[=note]` (repeatable), MCP `episode_create.sceneImages`. In the shot list a picture can be put into or removed from one shot (episode actions `use-image {shotId, itemId}`, `remove-image {shotId}`) |
| Moving shots | *All*, *Key moments* (share under *Advanced*, default 20 %; CLI `--clips`, MCP `aiClipRatio`) or *None*; the note says which shots move and how, up to 300 characters |
| People, *Animated* and *Realistic* | Up to 4 characters with a realistic look: they join the cast and become references in every frame. A character whose realistic look is only a draft (not approved) can be used if it has at least a front view; the panel shows a warning because the character may vary between frames. Approval is optional |
| Language | tr, en, es, pt-BR, de, fr, ar, hi, ja, id. Narration follows it |
| Length | 1–20 min (panel default 1, CLI default 3) |
| Narrator voice | ElevenLabs voices (George, Brian, Daniel, Alice, Matilda) or Gemini TTS (cheapest, timings estimated then aligned to the audio). Local macOS `say` if `YS_TTS_LOCAL=say`. With VoysLity connected, choose it as the voice's service (or first under Task models → Narrator voice); on a video's voice change, a dialogue speaker or a series cast, pick from *Choose from the voice list* or type the voice ID |
| Fonts | The planner picks a heading and a caption font (Google Fonts catalogue; a series keeps them). To choose: Studio *Change* on the *Font* row, CLI `--heading-font`, `--caption-font`, `--caption-look plain\|bold`, MCP `fontChoice`; only catalogue names are accepted |
| Quality tier | ultra (cheapest), economy (default), standard, premium; ranks media providers |
| Budget cap ($) | Paid image/voice/video only. Production stops at the cap |
| Vertical (9:16) | 1080×1920 canvas |
| Burn subtitles | Off still writes `<id>.srt` |
| Frame check (QA) | Draft and final review; also the identity check. Always on for *Realistic* and when a character is picked |
| Reality check | Keep drawings faithful to online references; off = only recognisability is required (stylised stories) |
| Music / Sound effects / Vertical Short | Free, synthesized in code. SFX are vector-only |
| Vector extras | Side view when walking (~$0.15–0.35 per character), reverse angle of rooms used ≥6 times (~$0.11 per room, max 3), set dressing (≤2 big period pieces per place, ~$0.05 each), 3D scene (experimental) |

Submit button: **Write the script**. It starts only the story and script stages.

## Stages and what they do

1. **style**: pack picked (agent) or custom art direction.
2. **story**: research and story skeleton (with online sources where it helps).
3. **script**: screenwriter + script doctor write narration per scene. Numbers/names rules: digits in the language's convention, foreign names kept original; the voice stage respells for pronunciation (e.g. Turkish "C++" → "si pılas pılas") while captions keep the written form.
4. ✋ **Script approval.** Edit narration per scene in place first (Script stop, `/videos/<id>/script`); *Rewrite with the note* rewrites from the current text with a note, the *Language* select rewrites in another language (both ask first when hand edits would be lost), *Rewrite from sources* is under the note card once a source has an excerpt. Each scene row also has a *Reads as* line (click a word, or select text and *Fix how it's read*: spoken form, *Listen*, *In this video* / *In every video*) and its sources (press the row: *Source* card, paste a link and *Add*; the page is never fetched); approval can be revoked with *Reopen the script* until the cast is approved. If a rewrite or language change stops halfway, the old text can't be approved: continue the writing first, then approve the new script.
5. **cast**: casting agent picks people/places/objects. Reuses approved library characters in the same style. Devices are objects; acting robots/mascots with limbs are people.
6. **concept**: every character, place and prop is drawn then goes through the **quality gate**: planner studies references → blind reviewer says what it sees → gate scores recognisability, fidelity (and `limbs` for characters; for places the floor must read as a floor). Failures are redrawn with the defect list; key props get one simpler retry; a still-failing object is dropped and its scenes are replanned. For real people a likeness sheet (face shape, brows, hair, build, hex colours) is measured once from photos.
7. ✋ **Concept approval.** The Cast stop shows one card per person, place and thing: *Change*, *Redraw with a note*, *Use it anyway*, *Add something missing*, *Try the motion*; approve with *Cast is good, make the video* (details in `avf-video-review-and-fix`).
8. **voice**: TTS per scene, word timings (provider timestamps or aligned from audio silences), pronunciation respelling.
9. **shots**: director splits scenes into shots (who stands where, gesture, expression, camera, on-screen text, optional screen content, speech bubbles, map/flag/formula recipes). Code then fixes staging (physics of gestures, framing, name tags on first appearance, shot-size variety).
10. **keyframes**: vector: draw props/backgrounds not yet drawn, then animation lint → replans scenes with defects; draft frame review. Raster: generate images.
11. **clips** (mixed/animated): AI video per shot. Clip identity check for characters with a realistic look.
12. **timeline**: assemble visuals, voice, captions, music, sfx, transitions. 
13. ✋ **Preview approval** (Preview stop). Draft review scores every frame against a checklist: score = 10 − 3 per major failure − 1 per minor; a scene passes at **8**. Below-bar scenes are replanned up to 3 rounds; remaining below-bar scenes block the render until you approve anyway. The stop lists the weak shots with *Why?*, *Redraw this shot* and *Leave it* (see `avf-video-review-and-fix`).
14. **render**: Remotion in headless Chrome with chunk cache (resumes after crash), loudnorm to −14 LUFS. One render per machine at a time.
15. **package**: YouTube title, description with chapters (first at 0:00, ≥10 s apart, ≥3), tags, thumbnail text, 1280×720 thumbnail.
16. **short**: best 20–60 s as 9:16 (skipped for vertical episodes).
17. **review**: final frame review → lessons ledger (rules later episodes follow).

## CLI

```sh
pnpm ys episode new --topic "Ottoman coffeehouse bans" --lang en --minutes 3 --motion vector --budget 5 --manual
pnpm ys episode run <id> --until script      # script only, no media spend
pnpm ys episode show <id>
pnpm ys episode approve <id> script          # then: pnpm ys episode run <id>
pnpm ys episode approve <id> concept
pnpm ys episode approve <id> preview
pnpm ys episode run <id>                     # resumes; --from <stage> regenerates downstream (can cost)
```

`--look animation|drawing|realistic` fills motion, style and frame check in one step (animation = `mixed`, drawing = `vector`, realistic = `animated` with the photoreal style and the frame check on); an explicit `--motion` wins, realistic refuses a style pack that is not photoreal, and animation with a photoreal pack becomes realistic (every shot moves unless `--motion` says otherwise). `--motion-brief "only the journey scenes move, slow"` (up to 300 characters, not for `vector`) lets the director choose the moving shots; it cannot turn motion on in `still`. With a note and no `--budget`, the run stops once more before the first paid clip, with the real number of moving shots (`episode show` prints it, `approve-cost` continues). A clip service that reports no price is asked the same way; the question says the price is not reported.

Options: `--look`, `--motion-brief`, `--tier`, `--clips`, `--style`, `--style-pack`, `--line`, `--voice`, `--vertical`, `--series`, `--presenter <bankId>`, `--with <ids>`, `--card <charIds>`, `--side-views`, `--world`, `--heading-font`, `--caption-font`, `--caption-look`, `--no-captions`, `--no-qa`, `--no-realism`, `--no-reverse-views`, `--no-set-dressing`, `--manual`. Stage names: style story script voice shots keyframes clips timeline render. Without `--manual` the CLI auto-approves script and concept; the preview gate still waits if any scene is below 8.

## Dialogue video (ready lines, 1–4 speakers)

For content that is already written: the lines are used word for word, no agent rewrites them. Drawn videos only. The picture follows the lines: speakers in frame (all, close-up, split screen, card with speaker, or full-screen text), listeners look at the speaker in their resting pose. Optional `elements` (card, strip, list, label) are drawn with your exact words.

Use Studio (the Video tool's *Dialogue* source, `/?tool=video&source=dialogue[&seriesId=<id>]`: paste or type `Name: words` lines, pick 1–4 speakers from a series or the library), the CLI or MCP `episode_create` with `dialogue`. Before approval the Script stop edits lines, a line's speaker and producer note, the voice per speaker (only that speaker's lines are read again) and the on-screen elements.

A **series** (`/series`, `ys series`, MCP `series_*`; format in `avf-cli-and-mcp`) keeps cast, voices, look, language, aspect, setting, sound switches and pace; each episode gets a copy (`--series <series>` / `seriesId`), so changing the series never changes an episode.

```json
{
  "topic": "Morning chat",
  "lang": "en",
  "speakers": [
    { "name": "Ada", "character": "<bank id>" },
    { "name": "Narrator", "voice": { "providerId": "<tts provider id>", "voiceId": "<voice id>" } }
  ],
  "lines": [
    { "speaker": "Ada", "text": "Did you see this?", "note": "for the producer only" },
    { "speaker": "Narrator", "text": "She had not." }
  ]
}
```

- `character` is a bank character (`bank list`, at least 6 characters of the id); leave it out for an off-screen narrator, who then needs `voice`.
- Without `voice`, the character's default voice for the video's language is used (`bank voice`). If there is none, creation fails: ask the user which voice, never pick one.
- With one speaker, `speaker` may be left out of the lines. `scenes: [{ location?, lines }]` splits the dialogue into scenes; `lines` alone is one scene.
- Optional `elements`: `[{"text":"Exact text", "kind":"card", "items":["First"], "speaker":"Ada", "scene":"s1", "line":"l1", "note":"producer only"}]`. Kinds: `card`, `strip`, `list`, `label`; kind, items and references are optional; `speaker` accepts the speaker name or ID. IDs `e1…` are assigned by the application; scene and line IDs follow input order across scenes. Text and items are kept exactly. Notes are private. They are drawn with the style's palette and line, in the free area of the shot: each appears once (at its line or scene if given), long enough to read, never over a face or the captions. The director only picks the kind (when open), shot and moment; with `speaker` the element shows who owns it. Limit: 100 elements, 1000 characters per text or item, 20 items per element.
- Limits: 4 speakers, 40 scenes, 200 lines, 1000 characters per line. The video's length follows the lines (`--minutes` is not read).
- `pnpm ys episode new --dialogue dialogue.json [--topic …] [--lang en] [--manual]`, then `episode run <id>`.
- A speaker's voice: `episode voice <id> <service> [--voice <voice id>] --speaker sp1`. Only that speaker's lines are read again. Edit a line with MCP `episode_edit_narration` (`lineId`), or in Studio.

## Good practice

- Start with `--manual` (or Studio) and `run --until script`: reading the script is free of media cost.
- Keep the topic specific; add a style hint rather than a pack when unsure; check the style gallery for samples.
- For a series, reuse the same pack, presenter and voice.
- Raise budget only for raster modes; vector spend is mostly agent usage.
- Leave Reality check on for real people and objects.
- After approvals, long runs (3–30 min of render for a 3-min episode; hours for 14 min) should be monitored through the Details and log page, not restarted.


---

<!-- skill: avf-video-review-and-fix · Inspect, approve, repair, re-render and publish an AI Video Factory episode: the gates, the preview screen with its list of weak shots, re-creating shots with a note, redrawing, another picture for a shot, moving or still shots, switching captions/sfx/music/3D, replaying, outputs, deleting. -->

# Review, fix and publish an episode

Open `/videos/<id>`: it goes to the current stop, and the card above it says what is running or waiting. The stops are Script, Cast, Preview and Done; *Details and log* holds cost, time and activity.

## Script stop
- Edit each scene's narration (editor per scene; *Undo* takes back the last saved edit). Press a scene row for its *Source* card (paste a link, *Add*; a changed sentence turns it yellow); a row says how many of its claims have no source and the card marks each (informs only, approval is not blocked); *Rewrite from sources* re-writes the script from them (Claude usage, reopens approvals).
- *Write the script* if there is none; *Script is good, go to the cast* approves; *Reopen the script* takes the approval back while the cast is not approved.
- Footage and film episodes show their own edit/treatment here (see `avf-footage-youtube-film`).

## Cast stop (`/videos/<id>/cast`)
One card per person, place and thing: picture, kind, scene and, if it did not pass the check, one plain sentence why. The side column has the approval card, the style, the look and motion settings.
- A card that passed: *Change* (another candidate, or for a person a saved character) or *Redraw with a note* (only that one is drawn).
- A card that failed the check: *Redraw* or *Use it anyway*; *What was it drawn from?* shows scores, references, attempts and defects. A missing candidate blocks approval and the card says what to do; warnings do not block it.
- *Add something missing*: a person, place, thing or saved character. A name the script never mentions asks first. The director shows it in at least one shot, otherwise the Preview list says it is never seen.
- *Look* (drawn ↔ realistic redraws the cast, asks first), *How should it move?* (*All*, *Key moments*, *None*) with a motion note (the card shows the clip cost as "at most"; the exact amount is asked later), *Try the motion* (one short clip), *Draw from real references* (drawn videos), *Back to the script*.
- *Cast is good, make the video* approves and locks the settings. A human rejection draws a new derived key; the shared library is never overwritten.

## Preview stop (`/videos/<id>/preview`)
The player, a shot strip under it (weak shots carry a warning mark) and, beside them, the list of things to look at, a note box for the selected shot and the approval card. Watching is free and makes no video file: the browser draws the timeline, without the final loudness pass. A paused frame matches the render and the player's length is the video's length. A rendered video plays on the Done stop.

- **The list** is one list, worst first: shots below the 8 bar or not reviewed, frame-check failures, staging and voice findings, research claims that need a source, checks of the finished file. Three rows show; *All, {n}* opens the rest; small findings sit behind *{n} more small notes*. A row click seeks the player; *Why?* opens the score (x/10), likeness (x/10), the reasons in plain words and what the shot was meant to show.
- On a row: *Redraw this shot*, or *Leave it* (the row leaves the list; the approval bar and the scores do not change). A voice row has *Listen* and *Redo the voice*: it reads the scene again and fits the shot lengths to the new voice (plan, pictures and clips stay) and costs what a voice costs.
- The speech check starts by itself the first time the screen opens (free).
- **Note box** (*Note for shot {n}* → *Redraw this shot*). Drawing (vector) videos re-plan the whole scene with the note, so its other shots can change too; with no note and no findings the shot is only redrawn. Animated and realistic videos redraw that shot; the note is at most 300 characters.
- **Use another picture** (below the note box): *Archive* (search, with source and licence), *My library* or *Upload* → *Use in this shot*. The picture is used as it is (no cost). *Put the old one back* removes it.
- **Moving / Still** under each shot (animated and realistic only). Making a shot moving draws one clip; the price is on the button before you press it and above the approved amount it asks again. Making it still is free. A shot that shows a picture you chose cannot move.
- **Approval**: *Good as it is, make the video* starts the render. *Fix {n} weak shots at once* redraws (or re-plans) the listed shots with their findings.

The same actions outside the browser: MCP `episode_redraw` (`note` or `moving`), `episode_replan` (vector), `episode_approve`; CLI `pnpm ys episode redraw <id> --shots s1-sh1,s2-sh3 [--note "…" | --moving on|off]`. *Leave it* and *Redo the voice* exist only in Studio.

## Done stop (`/videos/<id>/done`)
- Player with a *Video* / *Vertical Short* switch and *Download video*, *Vertical Short* (or *Make a Short*), *Cover image*, *Subtitles*, *Share text*. *Ready for YouTube* has copy buttons (title, description, tags, Short title) and chapter buttons that seek the player.
- **Final check** (one line under the player): the finished file is measured by itself the first time the screen opens (free). Each finding is a time button that seeks. *Details* opens the full measurements (*Audit again*, report download), the style comparison (own style) and the quality issues. Averages, weak frames, lessons, script-doctor notes, times and sources are on **Details and log**.
- **Small change**: captions, music, and for drawing videos sound effects and 3D scene. Flip any number, then *Apply changes* once: one job, one re-render. Captions/music/sfx re-render without new approval and cost nothing; the 3D switch reopens the timeline, render, Short and review and needs a new preview approval. A Short cannot be turned off here (CLI/API `set-short`).
- **Fonts** (Preview and Done): the *Font* row shows the heading and caption fonts and why they were picked. *Change* picks others and the plain or bold caption look; voice and drawings stay. On Done the change joins *Apply changes* (one re-render, free); on Preview it shows in the player at once. An empty choice returns to the style's default; MCP `episode_set_options` `fontChoice` keeps what it omits. The cover image is not redrawn.
- *{n} shots did not come out moving* → *Try again* (draws those clips again; paid above the approved amount only after you approve).
- **Change the voice** (also on Script, Edit, Film and Preview): pick service, model and voice and listen to a sample made from the video's first sentence. Before voicing, only the choice is saved. On a planned video, finished ones included, *Apply* reads every scene again and the timings follow the new voice; drawings and shots stay, the preview needs a new approval and no render starts before it. The earlier video and its voice are kept. For a finished drawn or realistic video (not footage or film) *Copy with the new voice* instead leaves it alone and opens a copy with the same script, cast, shots and drawings (the voice is paid work of the copy). A chosen service is never swapped for another: if it fails, the job stops and you choose again. CLI `episode voice` and MCP `episode_set_voice` change the video in place; use `--copy` or `copy: true` to create a copy. Samples only in Studio. Switching back to an already produced voice is free: CLI `episode use-voice <id> <version>`; MCP `episode_use_voice` does the same. CLI `episode versions`, `restore-version`, `pin-version`, `unpin-version` and MCP `episode_versions`, `episode_restore_version`, `episode_pin_version`, `episode_unpin_version` manage saved versions. Preview and Done show **Voices**, **Versions** and **Videos**: listen to a voice with its saved draft, switch for free, view or restore a version, pin up to three, and watch or download retained MP4s and Shorts. A stale voice explains why it cannot be used.
- **A change that fails or is not produced yet:** the Preview stop keeps playing the last working draft (the Done stop keeps the last video) with a card: *Retry* / *Resume* continues, *Give up* goes back to it without producing anything (spent money does not come back, the render needs approval again). The kept draft cannot be approved. CLI `episode discard-change`, MCP `episode_discard_change`.
- **What next?**: *New video with the same character* (video panel filled in, topic empty), a new episode of the series or *Make this a series*, and *Take a picture from the video* (saves the current frame to the Library, linked to the video and its second; free).

## Typical repair recipes

| Problem | Fix |
|---|---|
| A drawing looks wrong or off-model | Cast stop → *Redraw with a note*; for a rendered video use the preview note box |
| A shot is boring, empty or cut off | Preview stop → select the shot → note about staging → *Redraw this shot* |
| Narration wording or facts | Script stop edit before approval; after render, ask the user first, then `episode run <id> --from voice` regenerates voice and everything after it (can cost) |
| Wrong pronunciation | Script stop: the *Reads as* line under the scene (or select the word, *Fix how it's read*), *Save*, then *Redo the voice*. Preview or Done: press the word under the player; *Redo the voice* to update in place; after rendering, *Copy with the new reading* is also available for supported videos |
| Subtitles/music/sfx wrong | Done stop → Small change → Apply; free re-render |
| Render died midway | `episode run <id>` again: finished chunks resume |
| Need another style | Create a new episode in the same series; do not mutate a rendered one |

## Delete
*Delete* in a card's menu (Studio feed, Library, project page) or `episode_delete`: asks first, removes state, video, Short, thumbnail, srt, render cache, stills, sfx, music. Library drawings, shared asset cache and cost ledger stay. Refused while a job runs.

## Outputs on disk
Each render and Short has its own folder, `.data/episodes/<id>/renders/<export>/`: `<id>.mp4` (with `<id>.srt`, `<id>.jpg`, `<id>.youtube.txt`) or `<id>.short.mp4`. Earlier folders are kept until the video is deleted. Videos made before this have the files directly in `.data/episodes/<id>/`. Do not guess paths: MCP `episode_outputs` returns the current ones, CLI `episode show` prints the video.


---

<!-- skill: avf-footage-youtube-film · The three non-topic video kinds in AI Video Factory: a vertical Short edited from the user's own clips/photos, Shorts mined from a YouTube video (yt-dlp analysis), and a motion-graphics film from a brief. Inputs, steps, gates, editing UI and CLI. -->

# Footage Short, YouTube analysis, motion-graphics film

All three are episodes created from the Studio video panel (`/?tool=video&source=footage|youtube|motion`; sources *My own footage*, *A YouTube video*, *Text and graphics*). They reuse voice, timeline, render, package and Short stages. Redrawing and shot re-create are off for them.

## 1. Short from your footage (`kind=footage`)

Always 1080×1920. Inputs: up to 20 videos/images (mp4, mov, webm, mkv, m4v, jpg, jpeg, png, webp; ≤1 GB each), optional brief, up to 8 on-screen texts (60 chars each, used verbatim; the editor adds hook and CTA itself), length 15–180 s (default 30), language, voice, budget; switches: AI narration, transcribe speech, burned-in subtitles, music, sfx.

Steps: **scan** (2–12 frames per video, ≤40 in total; word-timed transcript via local whisper.cpp if `YS_WHISPER`+`YS_WHISPER_MODEL`, else ElevenLabs Scribe ≈ $0.40/h) → **edit** (`footage-editor` agent sees frames + transcript: beats of 1–4 parts with source range, crop focus, `cover`/`contain` framing, sound original/ambient/mute; narration; texts) → ✋ **script gate** → voice → timing (fits target; never cuts through kept speech; narration beats duck original speech to ambient) → **cut** (FFmpeg, 9:16; a cheap vision agent checks each new part's crop and re-cuts if the subject is cut, one round) → timeline → ✋ **preview gate** → render + package (cover = a frame from the Short itself).

Edit stop (`/videos/<id>/edit`): one row per scene (frame, narration). Click a row or *Parts (n)* to open its part strip: start and end handles plus number fields (in/out, or image length), framing (focus and `cover`/`contain`), sound (silent sources locked), source, move left/right, remove. Scenes reorder by dragging or the arrow buttons; scene mood, add/remove scenes and parts; on-screen texts (kind, place, scene) in the side column. Edits stay local until *Save the edit* and lock *Edit is fine, preview it*; approving runs straight to the preview gate.

```sh
pnpm ys episode new --footage trip.mp4 --footage sunrise.jpg --sec 30 --topic "brief" --overlay "Best morning ever" --lang en --manual
```
Flags: `--no-narration --no-transcribe --no-captions --no-qa --voice --budget(5)`.

## 2. Shorts from a YouTube video (`kind=youtube`)

For videos the user owns or has rights to (the form requires a rights checkbox). Needs `yt-dlp` (`YS_YTDLP`) and FFmpeg; ≤90 min (`YS_YOUTUBE_MAX_MIN`), no live streams. Inputs: URL, note, candidates 1–12 (6), min/max Short length (20/60, within 15–180), language of report, transcribe switch, captions/music/sfx for Shorts.

Run: download once (kept in library) → captions (hand-written first, never machine translations) or STT → scene cuts, frames, silences → `youtube-analyst` per ~6 min window (contact sheets + words + replay-graph heatmap + chapters) → `youtube-curator` ranks → edges snapped to word boundaries. No gates and no render. Interrupted runs resume from finished windows.

Result is the **Analysis** stop (`/videos/<id>/analysis`): ranked candidates (hook, score, YouTube time links), scene log (energy/quality), cut suggestions. Tick candidates → **Make Shorts (N)** on the *Pick the Shorts* stop (`/videos/<id>/shorts`): each becomes a footage Short episode (original speech as captions, hook as text, own approval before render; with *Let me check the edits first* (`--review`) it stops at the Edit stop). Pressing the button again after a failed start continues the same Shorts instead of creating duplicates; a deleted Short makes its candidate selectable again. The *Add music* box starts from the analysis setting and overrides it either way (CLI: `--no-music` turns it off, without it the analysis setting applies; each CLI call creates new Shorts).

```sh
pnpm ys episode new --youtube https://youtu.be/<id> --count 6 --min 20 --max 60 --lang en
pnpm ys episode run <id>
pnpm ys episode show <id>
pnpm ys episode shorts <id> --candidates c1,c3 [--review] [--no-music]
```
Models for analyst/curator are set in Settings → Task models (under a task's *Expert* list); an ACP agent (e.g. `agy`) makes them free.

## 3. Motion-graphics film (`kind=motion`)

No people, no drawings. Inputs: **brief** (the only source of figures; any number not in the brief gets an "illustrative data" badge), length 10–180 s (30), 16:9 or 9:16, language, up to 6 brand colours (accent is one of them), up to 12 logo/screenshots (jpg/png/webp), narration off by default (then no voice and no paid API), music, sfx.

The `motion-director` agent writes the whole film as JSON in one call (bpm 88–140; rhythm sheet hook/build/stop/peak/resolve; scenes in beats, each a single language: kinetic type, data, diagram, grid/montage, field, object; transitions cut/flash/flip/flood/iris/whip/push; camera still/push/pull/drift/punch). Code never runs model code. Code normalizes (readable text, fit, palette contrast 4.5:1) and lints rhythm; findings go back to the director once. ✋ Script stop (`/videos/<id>/script`): one row per scene (frame, on-screen text, seconds, pace Fast/Medium/Slow), findings as plain sentences, colours, rhythm chart under *Rhythm and tempo*; **Rewrite with the note** sends a note to the director. Then timing, timeline, score and sfx, per-scene preview frames scored by `film-critic` (pass at 8; below-bar scenes revised once if narration is off), ✋ preview gate, render, package, Short from a 16:9 film.

```sh
pnpm ys episode new --film --topic "brief with real numbers" --sec 30 --color "#2563eb" --asset logo.png [--vertical] [--narration --voice <id>]
pnpm ys episode run <id>
```
Writing a good brief: say what the film claims, give exact figures with units, name sections (problem, solution, proof, call to action), list brand colours. Fixture without agents: `pnpm motion:film`.

## Which one to pick

| User has… | Use |
|---|---|
| Raw clips/photos and wants a vertical edit | Footage Short |
| A long YouTube video | YouTube analysis, then make Shorts |
| Only a message and some numbers/logo | Motion-graphics film |
| A subject to explain with illustration and voice | `avf-video-from-topic` |


---

<!-- skill: avf-media-studio-tools · AI Video Factory's Media Studio: projects, photos, character looks (realistic look and drawn look), game assets with atlas export, 3D models (GLB), the shared gallery and the character bank. Forms, stages, gates, budgets, CLI and MCP. -->

# Media Studio (projects, photo, character, game assets, 3D)

A **project** (`/projects`) groups productions, but none is required: without one a work goes to **No project** ("Projesiz üretimler", system record `projesiz`; Studio forms offer it, API `/api/projects/projesiz/works`; a new work may carry `request`, an id of 8–64 `A-Za-z0-9_-`: repeating it after a lost answer returns the first work instead of a second one; MCP `work_create` with `projectId: "projesiz"` or none, CLI `<kind> new projesiz`). Creating from `/?tool=<kind>&project=<id>` preselects a project. A **work** has stages, a lock (one run at a time), an optional USD cap for paid media (without it, a priced call waits for one *Spending approval* card on the work page), and outputs saved to the **shared gallery** (Studio `/library`, which also lists finished videos and characters; API `/api/gallery?kind=` for gallery items, `/api/gallery?view=library` for the Library's merged pages, `/api/gallery/zip?ids=<id>,video~<episodeId>,character~<characterId>` for one ZIP). A user picture enters the gallery through `POST /api/gallery/upload` (Studio only: raw PNG, JPEG or WebP body, name in `x-file-name`, optional `?project=<id>`, optional `?from=<itemId>` to record the picture as made from that output (the 3D angle on the result page), signature checked and fully decoded, a damaged file is refused, up to 20 MB); the record has `source.stage: "upload"` and can then be used as a reference by id. MCP and CLI keep taking local file paths. Every output has one result page, `/library/<itemId>`: the big picture with the same job's other results, "What should the video use?" (the person, which needs a character, or the picture as a scene; for a character picture "Make a video with this character"; for a 3D model "Use this angle in a video"), *Make one like this*, *Make a character from this*, *Download*, the description and the job log. A 3D model waiting for approval is approved there (*Looks good*) and can be rebuilt; a game asset shows its item grid and a download menu (this picture, single PNG, separate PNGs as ZIP, game engine file); if a redraw fails there, the items that are ready can still be approved without a new draw; a video output opens its video page. Failed or stalled works are never restarted automatically; use *Retry*/*Resume*. Work details (`/projects/<id>/works/<workId>?detail=1`) show live stage, model/provider, elapsed time, heartbeat; stalled after 15 min without heartbeat.

Budget rule: only paid image generation counts toward a work's cap; LLM agent costs are shown separately. Estimates show "~$ (capability) · provider" before running; no provider → "No suitable image provider found".

## Photo (Studio `/?tool=photo`; old `/create/photo` redirects there)

The photo panel sits beside Studio's job feed: What should it show? (*Add another* adds one more prompt, two or more make a batch; pasting several lines offers to split them), Who? (characters; one without a front view cannot be picked and shows *Complete the views*), Like this (gallery references), Format (16:9, 9:16, 1:1), style, *Advanced* (models with a backup, count, *Improve the description first*, *Stick closely to the style*, spending limit). The button names the count ("Make 3 photos") and the cost line under it says when a price is not reported instead of showing $0. One click starts one job.

Stages brief → prompt → generate → review. The panel fields: one or more descriptions (several make a batch; with one, *How many results?* makes variations), format (Landscape, Portrait, Square), size (Small, Medium, Large), style (*Stick closely to the style* locks its look), *Improve the description first* (art-director agent), up to 4 characters whose realistic look has a front view (an unapproved or incomplete look works, the form warns), up to 4 gallery reference photos (`i2i_multiref`), spending limit. Button *Make the photo* / *Make N photos*.
Saved own styles can be listed with `pnpm ys styles --custom` or MCP `styles_list` with `includeCustom: true`. Use `customStyleId` in `work_create` (photo, game asset, character or 3D model) or `--custom-style-id <id>` with the corresponding CLI `new` command. For game assets, it replaces `styleLockId` and `styleDescription`. The saved recipe guides the work prompt.

With a character, one picture gets three draws through the quality check; a normal resume keeps that count and draws nothing more. The work page then shows the price of one new picture and *Draw again*, a paid choice for the user (the CLI and MCP have no such option). Photo and game asset jobs are not started when the chosen model cannot take all the reference pictures the job sends (a character's views count); the panel says so.

CLI: `pnpm ys photo new <project> --prompt "…" --budget 1 [--mode variations|batch --count 3 --batch-prompt "…"] [--character id] [--ref itemId] [--dry-run]`, `photo run <project> <work>`.

## Character (`/characters`, Studio `/?tool=character`)
Shared character record: name, appearance/identity, distinctive features (comma separated), example photos, style. The **realistic look** (older name: identity card) = front/side/back views + 4 expressions + 4 poses. A person can approve it in Studio (*Approve the character* on the character's page), also while views, expressions or poses are still missing; approval is optional and lapses when a new image enters the card. Realistic video (`--card`), photo and game-asset work accept any look with a usable front view. When it is not approved or a right or back view is missing, the Studio forms, the CLI (on stderr) and MCP (`warnings` in `work_create`, `work_run` and `episode_create`) say the character may drift; pass the warning on to the user. Characters also have a **drawn look** (older name: video drawing, a vector SVG): *Also draw it for drawn videos* on the character's page. Example pictures added with only *Drawn video* on are inspiration for the drawing (clothes, colours, headwear, mood; the description wins; no likeness score). A drawing the quality check rejects stays at `/characters/drawing/<id>` (its job card opens it) with its picture, scores and notes: *Use it anyway* adds it to the bank, *Fix with a note* redraws it (a paid Claude call, so ask the user first). The Characters page is a library of cards showing both looks; creating a character (realistic look or bank drawing, presenter/mascot) happens in the Studio character panel (name, look, example photos, which views, style, where it will be used; a drawn-video-only character starts a single bank drawing). `GET /api/characters/all` adds a `summary` per character (`photo` state, `vector` state, `approved`, `usable`, `missing` views, unfinished `work`).
Only one job per character runs at a time (Studio, MCP `work_create`/`work_run` and the CLI all refuse a second one with a "busy" error; wait or cancel the first). A view that does not pass the check no longer stops the job: once its draws are used up, the best attempt goes on the card marked with an issue (`no_face`, `wrong_person`, `cut_off`, `wrong_view`, or `low_score` for a low score without a code), the next view is drawn, and a marked view is not used as a reference until the user accepts it or redraws it. The exception is the front view of a work without `slots`: it carries the identity, so when it fails the job stops with the old quality-gate error and draws nothing more; start a new work to try it again. A new work without `slots` also redraws views an earlier work left marked and not accepted. When a paid picture request was accepted but its result never came back, nothing is resent: that picture is held, the work stops with the job id, and only an explicit resume (Studio *Resume*, MCP `work_run`, CLI `character run --retry-unknown`, or redrawing that picture) sends a new paid request; ask the user first. A redraw from an old finished work draws from the card's current main picture, never putting its own old one back (`mainMoved` in the answer). Directions are written relative to the frame: in the right view the face points to the right edge of the image.
**Stepped character work.** A work opened with `slots` (even an empty list) stops at three steps, `waitingFor`: `main` (two main picture candidates are drawn; pick one), `views` (choose the boxes), `review` (approve). Without `slots` (old CLI, MCP and works) it draws the full 11-image set without stopping, as before. Boxes: `right`, `left`, `back`, `expression-1..4`, `pose-1..4`, `custom-N` (front is the main picture). `mainItemId` at creation uses an existing gallery image as the main picture and draws no candidates. Actions (each under the work lock; a second one at the same time gets "busy"): `select-main {itemId}`, `redraw-main {note?}` (two more candidates, the old ones stay), `generate-slots {slots}` (draws only those), `redraw-slots {slots, note?}` (one request per box; the old image stays in the gallery, the draw allowance starts again), `add-slot {label ≤40, description ≤200}` (at most 6 custom views; draws nothing), `accept-slot {slotId}` (keeps a marked view as it is; only the card changes, so it also works while the work is drawing), `approve` (also with a partial set; front view required). Studio sends them to `POST /api/projects/<p>/works/<w>` as `{action, …}`, MCP `work_approve` takes the same fields. Approving the card on the character page also ends a work waiting at `views` or `review`. After `redraw-main`, `select-main` also takes the card's current front view, so the user can go back to the old main picture.
**From a photo.** With example photos and an empty description, the likeness agent writes the appearance into the character record (English; the user can change it). It never names the person and refuses a possible minor: the job stops with "A character cannot be built from this photo. You can write the description yourself." If several people are visible it asks which one: write it in the description (for example "the woman on the left") and press *Continue*; the appearance is then written for that person.
**Character screens.** `/characters/<id>/build` sets a character up: *Describe* (name and description), *Pick the main picture*, *Pick the looks* (the step follows the state of the work, so reloading opens the same one; `?step=describe|main|views` asks for one). Looks: presets *Angles only* (4), *Full set* (12) or *I'll choose*, plus up to 6 written looks; *Front* is the main picture and cannot be turned off; *Make N looks* draws only the new ones. `/characters/<id>` approves them: looks with a problem show why and are redrawn together or one by one (with an optional note; requests made while a drawing runs are queued in that tab), a large view offers *Use this one* and *Download*, *Approve the character* warns once when looks are missing, and *Add a new look* writes one more. Below: draw it for drawn videos (pick the style, the price is shown), edit the description, make it the face of a series (needs the drawn look), example photos, its jobs and where it is used. A page opened with `?return=<tool|project-<id>|cast-<videoId>>&project=<id>` goes back there with the character selected. **Drawn characters** (the accepted bank drawing is the character): the page shows the drawing with *Make a video with this character*, *Change the drawing* (the Character panel with drawn on) and, separately, *Make a photo look*, which names the image service, the picture count and the price and draws nothing until confirmed (drawing's style or realistic). Once confirmed, the drawing is sent as the identity reference for the main picture in both looks (without it when no service takes references; the confirmation says so). *Remove the photo look* detaches the photo identity card and closes its waiting work; the drawing and gallery pictures stay. CLI `character new` then needs `--photo-look drawing|realistic`, MCP `work_create` needs `photoLook`; ask the user before passing either, pictures are made by a possibly paid image service. **Style:** a new character work that names no style uses the character's saved one (custom style included); the first style chosen for a character without one is saved on it. The Photo and Game asset panels preselect the picked character's style, the user's own choice wins. In a video that is not a drawn video a series' drawn character is left out of the cast and Studio, CLI (stderr) and MCP (`warnings`) say so; do not make a photo look for it unasked.

CLI: `character list`, `character create --name "Mina" --desc "short dark hair, blue jacket"`, `character edit <character> [--name "…"] [--desc "…"]`, `character new <project> --character <id> --budget 2 [--slot right --slot back] [--photo-look drawing|realistic]` (with `--slot`, stepped; `--photo-look` required for a drawn character), `character run <project> <work> [--retry-unknown]`, `character select <project> <work> --item <candidate>`, `character views <project> <work> --slot right --slot back`, `character redraw <project> <work> [--slot id]... [--note "…"]` (no `--slot`: new main candidates), `character add-view <project> <work> --label "…" [--desc "…"]` (adds and draws), `character accept <project> <work> --slot id [--item id]`, `character approve <project> <work>`; bank: `bank list`, `bank add --name --desc --pack <pack> [--line --role --reference]` (Claude ≈ $0.15–0.35, gate-checked), `bank fix <drawing> [--note "…"]` (redraws a rejected drawing from its last attempt and faults; same cost), `bank mascot <id> --series "S" [--remove]`, `bank import <file.svg> --name --desc --pack <pack>` (a ready rigged drawing: viewBox `0 0 400 800` with the rig parts; same quality gate, paid Claude call), `bank voice <id> --lang <code> (--voice-service <service> [--voice <voice id>] | --remove)` (default voice per language, used by dialogue videos), `library [--backfill]`.

## Game assets (Studio `/?tool=game-asset`)
Stages brief → prompt → generate → transparency → review → atlas → export. Fields: asset names (one per line, 1–30), set description, type (icon, item, tile, ui), item count, **style source** (a style description OR a style lock; required, no default), optional character with a realistic look (front view required), chroma-key colour (magenta default), padding (2 px), atlas size (default 2048, max 4096 single page), budget cap.
Studio result page: each item has a checkbox (flawed ones start unchecked) and *Redraw*; *Approve selected, N* puts only the checked items on the sheet (`POST /api/projects/<p>/works/<w>` `{action: "approve-items", indices}`, then resume the work). MCP `work_approve` with `action: "approve-items", indices` does the same.
Flow: generation → code removes background (transparent PNGs) with QC flags → ✋ **review approval** in Studio (accepting also accepts QC-flagged items, recorded `userAccepted`; failed/unknown items without usable PNG block export by name) → deterministic MaxRects BSSF atlas → files `manifest.json` (TexturePacker/Phaser compatible), `sheet.png`, `preview.png`.
Unknown results stay blocked until explicitly retried by item index; the choice survives a spending approval, and other unknown items are never sent with it.
CLI: `game-asset new <project> --asset-name "Potion" --style "pixel art" --max-cost-usd 2 --count 30 [--dry-run]` (dry-run creates nothing and calls nothing), `game-asset run <project> <work> [--retry-item 0]`, `game-asset export <project> <work> --output-dir dir` (no paid calls, approved atlas only).

## 3D model (Studio `/?tool=model3d`)
Stages plan → build → review. Re-creating keeps the earlier model in the gallery as its own item; when the job cannot start, the earlier approval and output stay. One prompt for one simple object, optional style (built-in or own; an own style wins over the character's)/character style/palette from a photo. `model3d-designer` agent returns a bounded JSON recipe (≤64 parts, ≤16 groups; box, cylinder, sphere, cone, torus; colour, roughness, metalness). Model code never runs; code builds the three.js scene and exports binary **GLB** in Node. No paid media call. Work waits at the **preview gate**: rotatable preview (drag, scroll, *Reset camera*), *Download GLB*, then approval on the result page (*Looks good*, *Build again*) or the work page (*Approve model*). Aim is shape/colour/proportion for simple objects, not photorealism.
Approval counts for the model that was shown: if it was rebuilt in the meantime, Studio refuses and shows the new one; MCP `work_approve` takes the optional output `fileKey` for the same check. CLI: `model3d new <project> --prompt "wooden treasure chest with brass bands" [--style-pack id | --custom-style-id id] [--approve]`, `model3d run|approve <project> <work>`.

## Video from the same projects
The Studio video panel (`/?tool=video`) creates a `video` work linked to the episode, in the chosen project or in No project (no project is created automatically); the selected approved characters carry their style into the cast. Old auto-created video projects stay on disk, are hidden from the lists and their videos count as No project. A gallery picture can become a scene of the video (`/?tool=video&ref=<itemId>`, several with `refs=a,b`; see avf-video-from-topic). For videos made before projects, the Projects page offers *Add them* (to No project), with *Undo*.

## Project defaults for videos
A project can hold video defaults: `PATCH /api/projects/<id>` `{defaults: {lang, voiceId, aspect, look}, defaultStylePackId, defaultCharacterIds}`; only the given fields change, `null` clears one, and a wrong value is refused as a whole with the old ones kept. A video created in that project takes every field its request leaves out (request > series' last episode > project > app default), the project's default style included: `episode_create` without `stylePack` uses it instead of `auto`. A broken field in a hand-edited project record is skipped, the others apply; characters are a suggestion for the form, not added by the server. The same `PATCH` takes `{cover: <galleryItemId>}` to pick the project card's cover (it must be a picture, image or SVG, linked to that project; anything else is refused with a message), or `{cover: null}` to go back to the newest pictures; No project has no cover. The project summary (`/api/projects?summary=1`) gives each project its newest four pictures (`images`, gallery pictures and video thumbnails) and the chosen `cover`.

## One production in several projects, and deleting a project
A work, a gallery output or a character can be in several projects; adding or removing changes membership only, no file is copied or deleted (CLI `project link|unlink`, MCP `links_set`, API `POST /api/links` `{targets, add, remove}`).
Deleting a project always needs a choice, there is no default: **keep** (productions move to No project; those also in another project stay there) or **with-works** (works, outputs and videos that no other project uses are deleted for good; the rest stay, and images named in a character record or card are always kept; if one of those files cannot be read, `with-works` deletes nothing and names it). Running work blocks both, and every video is locked before the first one is deleted. A link requested while a deletion runs waits for it (or answers "try again"). CLI `project delete <id> --mode keep|with-works` (without `--mode` it prints both options with counts and deletes nothing), MCP `project_delete {projectId, mode}`, API `DELETE /api/projects/<id>?mode=` with counts from `?impact=1`. **Ask the user which mode before deleting.**

## Gallery and character bank use
Gallery items carry tags (`game-asset`, `atlas:<id>`, kind, QC); processed PNGs are separate items with a parent link to the source. Use gallery items as photo references by selecting them in the form.

## MCP twins
`work_create` (kind + fields, `startRun`), `work_run`, `work_approve`, `work_cancel`, `work_outputs` (can export atlas into an allowed dir), `work_list/show`, `work_logs`, `gallery_list` (`project: "none"` = in no project), `links_set`, `project_delete`, `gallery_get_image`, `bank_list/show/add`, `styles_list`. See `avf-cli-and-mcp`.


---

<!-- skill: avf-settings-and-models · Configure AI Video Factory: the Connections and Task models settings (providers, OpenAI-compatible/OmniRoute, ACP agents, model catalog, task routing, per-agent models), keys and env, pricing, costs, rules, lessons. Use before the first run and when a model or provider is missing. -->

# Settings and model configuration

Precedence for every setting: **shell env > Studio panel > `.env` > code defaults** (per-field reset back). Keys entered in the panel go to `.data/secrets.json` (0600), are write-only, never shown again, and can be disabled with `YS_STUDIO_ALLOW_SECRETS=0`. **Never ask the user to paste a secret into chat or write one into a repo file.**

## Pages
| Page | Purpose |
|---|---|
| `/settings/connections` (Connections) | One list of AI services with state and cost, things to fix on top, *Add a service*, *Edit*, *Test*; ComfyUI job files; *This computer* (render, local programs, limits, terminal settings). `?service=<provider id>` highlights one service |
| `/settings/models` (Task models) | One page: every task in three groups (main model + fallbacks), one paid-fallback switch, group assign, *See all models* window (catalog, CLI model refresh) |
| `/settings/mcp` (MCP) | Whether the MCP server starts (*Test*), whether Claude Code and Codex have it, who used it last, the commands to add it (Claude Code, Codex, Cursor, other, by address), installed skills, the tool list (marks tools that can spend). Read-only: it changes no other program's settings |
| `/settings/pricing` | Provider prices (integer micro-dollars internally) |
| `/settings/costs` | Spend ledger (paid media vs agent usage; orphan entries listed) |
| `/settings/rules` | Quality constants read from the code (gate thresholds, review bar, limits) |
| `/settings/lessons` | The learned rule book the agents follow |
| `/settings/dev-tools` | Installs optional 3D skills/MCP for coding sessions (not used by video production) |

## Agents vs providers
- **Agents** (LLM roles: screenwriter, director, vector-designer, asset-gate, scene-critic, packager…) run on Claude (Agent SDK, uses Claude Code login or `ANTHROPIC_API_KEY`), on an **ACP agent** (`acp:<backend>:<model>`: Antigravity `agy acp`, Codex CLI app server, OpenCode, claude-code-acp), or on an OpenAI-compatible chat model (`openai:<instance>:<model>`). Tiers: `YS_MODEL_CREATIVE/FAST/CHEAP`.
- **Media providers** produce pixels/audio: fal (FLUX, Kontext, Seedream, Kling, MiniMax, Seedance…), Gemini (image, TTS), ElevenLabs (voice, sfx, music, Scribe STT), VoysLity (narration only: `voyslity:<model>`, ElevenLabs voices on lira credit packages; one key `VOYSLITY_API_KEY`, one account per person; voice picked in Studio from a searchable list with free samples (*Choose from the voice list* on a video's voice change, dialogue speakers and series cast; at most 10 list requests a minute) or typed as an ID, no CLI/MCP voice search; no word timings; `VOYSLITY_USD_PER_1K_CHARS` sets your package's price; unverified), local ComfyUI, Codex CLI image (`YS_IMAGE_CLI=codex`, subscription quota, up to 4 refs), local macOS `say` TTS (`YS_TTS_LOCAL=say`), local whisper.cpp STT, OpenAI-compatible instances (t2i, i2i `/v1/images/edits`, tts, video). A provider without a key is disabled.
- Agents write prompts and plans; providers generate media. Claude is text-only for raster work.

## Connections
- *Add a service* asks for the kind, then the address or key. *Save and test* on a new OpenAI-compatible service first fetches its models; pick the ones to use and press it again (kinds with no model picked stay off). The short name cannot change after saving. Removing a service keeps its saved key on disk.
- Warnings with one button: takes one example picture (*Set limit to 1* writes `i2iMaxRefs: 1`), key rejected, signed out, address unreachable, no price, old OmniRoute setup, Studio open to the network. They come from today's jobs; a passing test clears what it proves.
- **OpenAI-compatible instance** (Ollama, LM Studio, OmniRoute, OpenAI, OpenRouter, Groq, Together): id, base URL, billing `free` (local/subscription), `paid` with explicit unit prices (required for image, speech and video; a record without them stays off and is never called until you add the price or choose `unknown`), or `unknown` (price not reported, the OmniRoute preset: pick it when you do not know the price; never shown as $0; every job asks before its first call to it; a record with no billing information counts as `unknown`), capabilities chat / t2i / i2i / tts (`ttsVoice` optional; empty = the server picks the model's default voice) / video, **Most example pictures per request** (`i2iMaxRefs`, default 3; use 1 for servers that take one image so the character sheet merges into one image). *Get the models* calls free `GET /v1/models`; it never guesses capabilities. Keys: `OPENAI_COMPAT_KEY__<ID>`.
- Network safety: loopback accepts http/https; remote needs HTTPS on 443 and an allow-listed host or `YS_ALLOWED_REMOTE_HOSTS` / `YS_ALLOW_REMOTE_URLS=1`. `OMNIROUTE_URL` and `COMFYUI_URL` must be loopback unless `YS_ALLOW_REMOTE_URLS=1`.
- Legacy `OMNIROUTE_URL/KEY/IMAGE_MODEL/I2I_ENABLED` still work; Connections offers a one-click move to an OpenAI-compatible instance that carries the key.
- **Test** and *Test all* make no paid generation calls (versions, loopback/metadata only). Same check from terminal: `pnpm ys doctor`, `pnpm ys providers`.

## ACP agents
Connections → *Add a service* → *Command line program*: Antigravity (agy), Codex, OpenCode, or any command. A non-preset command runs only if its full command line is in `YS_ACP_COMMANDS` (semicolon separated) in the environment that starts Studio/CLI; permission-bypass flags (`--yolo`, `--dangerously-skip-permissions`, `--auto-approve`) are always refused. *Get the models* reads models, thinking levels and image support from the agent itself (no prompt). The Codex preset uses the installed Codex CLI 0.180.0 or later with the existing `acp:codex:<model>` selection; restart Studio after updating. Codex failures name their reason (quota, rate limit, login, unsupported model, outage); *Test* on the Codex row only checks the installed CLI version, with no model request. Runs happen in an empty temp folder, tool permission requests are refused, any tool call ends the call. Cost recorded as 0 (uses the agent's own quota). Image-reading roles need an agent that "takes images".

## Task routing (Task models)
Every step is a plain-language *task* in one of three groups. Writing (`text`): story, script, cast, and under *Other tasks* style, pronounce, drawing, shot-plan, package, footage-edit, youtube-analysis, motion-film, model3d. Checking (`check`): asset-check, frame-review. Image/audio/video (`media`): image t2i, image-ref i2i_multiref, speech tts, and under *Other tasks* transcribe stt, clip i2v. Open a row (*Change*) and pick a **main model** + up to four **fallbacks** from the catalog; changes save immediately. LLM tasks try fallbacks in order on failure; media tasks use the list as provider order. A manual order is final: an unlisted service is never tried, a disconnected one stays saved (marked *not connected*) and is skipped, and an order with no connected service (or an unreadable `routing.json`) is an error, not a fall-back to automatic. A task with no order is automatic.

- **Also fall back to paid services** (one switch, default off) writes the setting for every task; "mixed" when tasks differ. Off = fallbacks that are paid or report no price are skipped, in writing and media tasks (marked *paid, off* / *price not reported, off*). A connected main model or a service explicitly pinned as the job’s primary remains allowed; the switch also filters the job’s own paid or unpriced backups, even if its primary is disconnected. If nothing usable remains, the job fails naming the task: connect a service, change the order, or enable paid fallbacks.
- **Give all the same model** (per group) sets one main model, lists tasks that cannot take it, shows how many written orders and separate picks change, and offers *Undo*. *Automatic* clears them.
- **Expert: choose sub-tasks separately** (inside a row) picks a model for one agent of that task.

Precedence: the job's own choice > one agent's model (*Expert*) > the task's order > tier default. Tasks that need image reading only offer vision-capable models. Saved in `settings/routing.json`; per-agent picks in `settings/models.json`. *Refresh all models* (in *See all models*) refetches CLI model lists (no quota); choices no longer listed stay in task orders (skipped), separate agent picks fall back to defaults.

## Budget thinking
- Free: vector video agents on ACP, motion film without narration on ACP, game-asset/photo only through subscription or local providers priced 0, music/sfx/Short/thumbnail/render.
- Paid: ElevenLabs and VoysLity voice, fal/Gemini images and clips, STT via Scribe.
- `pnpm ys plan --cap t2i|i2i_multiref|i2v|tts|stt --duration 5` shows router ranking without spending.
- Costs are integer micro-dollars; the budget cap blocks only paid media; agent usage never stops a call.
- A spending limit is optional. Without one, a priced media call is never made: the job stops with `waitingFor: "cost"` and asks once ("about $0.40, continue?"). Approval sets a ceiling of 1.25× the estimate (rounded up); going over it asks again. A written limit is itself the approval. A service that does not report its price (`priceKnown: false`, listed in `unknownProviders`) is never called without an approval, with or without a written limit: the job stops with `waitingFor: "cost"`, names it and says the price is unknown (never $0). One approval covers the named services for that job; a newly chosen one asks again. This covers images, speech, transcription and clips; text (LLM) calls are not asked.

## Typical setups
1. **No paid media**: Claude login (or ACP agy) for agents, vector mode, Gemini TTS or macOS `say` or local OmniRoute `tts`, no keys.
2. **OmniRoute everywhere**: instance with chat, t2i, i2i (limit 1 example picture if needed), tts; route tasks to it; keep paid fallbacks off.
3. **Photoreal**: image provider key + still/mixed mode + realistic looks (identity cards).
4. **Render browser**: if Remotion's Chromium hangs at start, set `YS_BROWSER_EXECUTABLE` to a Chrome/Chrome-for-Testing/Chromium-based binary (macOS 26.5 issue).


---

<!-- skill: avf-cli-and-mcp · Drive AI Video Factory without the browser: every `pnpm ys` command and the 54 MCP tools (`pnpm mcp`), how to start detached jobs, wait, approve gates, read outputs, and which safety limits apply. -->

# CLI and MCP reference

Run from the repo root. `pnpm ys --help` prints everything (Turkish). The CLI prints Turkish; Studio can show either language. Jobs started by the Studio run as detached CLI children and survive Studio restarts; CLI runs show up live in Studio.

## Setup and checks (free)
```sh
pnpm install; cp .env.example .env
pnpm ys doctor [--json] [--check-local]   # tools and effective settings, no secrets, no spend
pnpm ys providers                          # active/skipped providers
pnpm ys plan --cap t2i --duration 5        # router ranking, no spend
pnpm ys styles                             # 77 packs; styles samples [pack…] draws missing samples (paid, ~$0.2–0.3/pack)
pnpm ys cost [--episode id]
pnpm ys backup                             # .data/backups/<date>.tar.gz of records; no secrets.json/.env, no image/audio/video/3D files
pnpm ys version
pnpm ys render-demo                        # local Remotion test, no API
pnpm studio                                # UI on :3100
```

## Episodes
```sh
pnpm ys episode new --topic "…" [--lang tr --minutes 3 --look animation|drawing|realistic --motion vector|still|mixed|animated --motion-brief "which shots move" --tier economy [--budget 10] --clips 0.2 --style "…" --style-pack auto --line flat --voice <id> --vertical --series "S" --presenter <bankId> --with a,b --card c1,c2 --manual --no-qa --no-realism --side-views --world --no-reverse-views --no-set-dressing --no-captions --heading-font <name> --caption-font <name> --caption-look plain|bold --scene-image <galleryId>[=where]...]
pnpm ys episode new --footage a.mp4 --footage b.jpg [--sec 30 --topic … --overlay "…" --no-narration --no-transcribe]
pnpm ys episode new --youtube <url> [--count 6 --min 20 --max 60 --no-transcribe]
pnpm ys episode new --film --topic "…" [--sec 30 --vertical --color "#hex" --asset logo.png --narration --voice id]
pnpm ys episode new --dialogue dialogue.json [--topic … --lang en --vertical --budget 5 --manual]   # ready lines and optional on-screen elements for 1–4 speakers (format in avf-video-from-topic; elements are drawn as cards, strips, lists and labels)
pnpm ys episode run <id> [--until <stage>] [--from <stage>] [--only <stage>]   # stages: style story script voice shots keyframes clips timeline render
pnpm ys episode run <id> --retry-unknown        # ask the user first; only reached items sent again lose their hold (also `episode preview`, `photo run`)
pnpm ys episode show <id>                  # status, gates, scenes below the 8 bar
pnpm ys episode approve <id> script|concept|preview [--seen <digest>]   # --seen (printed by `episode show`) refuses the approval if that content changed
pnpm ys episode discard-change <id>        # give up a change that has not reached the draft: back to the last working one, nothing is produced
pnpm ys episode approve-cost <id>          # approve once (a priced call of an episode without --budget, or any service that reports no price; with a motion note the clips are asked again when the shots are known)
pnpm ys photo|character|game-asset approve-cost <project> <work>
pnpm ys episode select <id> c1=2           # pick concept candidate
pnpm ys episode redraw <id> --shots s1-sh1,s2-sh3 [--note "…" | --moving on|off]   # redraw shots (note: animated/mixed/still, ≤300 characters) or make them moving/still without redrawing; then the episode runs on (new pictures and clips can cost)
pnpm ys episode versions <id>
pnpm ys episode restore-version|pin-version|unpin-version <id> <version>
pnpm ys episode use-voice <id> <version>  # switch to the voice already produced for that version (free, no voice or agent call; the preview waits for approval, no render starts). Version numbers: Studio GET /api/episodes/<id>/versions
pnpm ys episode voice <id> <service|auto> [--voice <name>] [--speaker <id>] [--copy]   # --speaker: dialogue videos, and required there. change the video's voice (service = the voice provider id, e.g. openai:<id>:<model>, elevenlabs:tts, voyslity:eleven_v4, local:say). Before voicing it only saves the choice; after it, the video is read again and runs on (drawings stay); changes in place; --copy creates a copy and the copy's id is printed
pnpm ys episode preview <id> [--trial]     # test frames from the selected references; --trial: one short test clip (motion notes require separate clip cost approval)
pnpm ys episode redraw-cast <id> <cast id> [--note "…"]   # cast stop: only that person, place or thing
pnpm ys episode add-cast <id> person|place|thing --name "…" --desc "…"   # or: character --character <card id or library key>
pnpm ys episode rewrite-script <id> [--note "…"]   # script with sources (Claude); a note goes to the screenwriter, the current text is the starting point, approval and hand edits are dropped
pnpm ys episode set-lang <id> <lang>      # rewrites the script in another language (story and hand-written pronunciations kept) and stops at the script gate; refused once the script is approved. `approve <id> script` is refused while a rewrite is unfinished: run the episode until the script first
pnpm ys episode shorts <id> --candidates c1,c2 [--review] [--no-music]
pnpm ys episode audit|audit-voice|compare-style <id>   # free audits of existing output
pnpm ys lessons [--curate]
```
Resume = run again. `--from` regenerates a stage and everything after it (may cost) and drops the approvals of what it regenerates, so those gates ask again (`--from render` keeps a preview approval); `--only` does the same for the gates after that stage. `--only render` renders alone. A run lock allows one run per episode; a stale lock is taken over only if its owner is provably dead.

## Projects
A project is optional: use `projesiz` (No project) as `<project>` in the commands below.
```sh
pnpm ys project list
pnpm ys project link|unlink <project> [--work id]... [--item id]... [--character id]   # membership only, no file is deleted
pnpm ys project delete <project> --mode keep|with-works   # mode required: ask the user; without it nothing is deleted
```

## Dialogue proposals

`pnpm ys dialogue write --file request.json > dialogue.json` composes; `pnpm ys dialogue revise --file request.json > dialogue.json` revises. `--note`, `--lang`, `--sec` and `--series` override file values. MCP `dialogue_assist` accepts the same request plus `mode: compose|revise`.

Request: `request` (what the user wants), `noteLang`, `targetSec`, `lang`, `speakers` (id, name, optional role and voice); revise also sends `lines` (stable id, speaker, text, optional note). Optional: `location`, `tempo`, `elements` (on-screen texts already there), `keepLines` (no line is added or removed, only words and notes) and `selectedIds` (only these lines may change and no line is added; an empty list changes no line).
With `seriesId`: given `speakers` are kept (each must be in the series cast; missing role and voice come from the series), without them the first four active members are used; `lang`, `location` and `tempo` written in the request win over the series.

Result: `suggestions` in document order (`unchanged`, `changed`, `note` for a new producer note on the same words, `removed`, `added`, each change with a `reason`), `elements` (new on-screen texts only; existing ones are never changed), `dialogue` (the lines if everything is accepted), estimated `seconds` and the LLM cost. This calls a model; show the proposal to the user before using it. The CLI writes suggestions, elements and cost to stderr, and dialogue JSON to stdout for `episode new --dialogue` after voices are chosen. No episode or series is changed.

## Series (saved setups for dialogue videos; free)
```sh
pnpm ys series [list]; series show <series>; series delete <series>                 # <series> = id or name; delete removes only the setup record
pnpm ys series new --file series.json; series edit <series> --file changes.json     # {name, cast:[{characterId,name,role?,voices?,active?}], lang?, aspect?, setting?, captions?, music?, sfx?, format?{tempo,layout}, fontChoice?}
pnpm ys episode new --dialogue dialogue.json --series <series>                      # cast, voices, language, aspect, setting and sound switches are copied into the episode
```
Editing takes only the given fields. A cast member left out becomes inactive and keeps the voice. Later changes never touch existing episodes.

## Media Studio
```sh
pnpm ys photo new <project> --prompt "…" [--budget 1] [--dry-run --mode variations|batch --count 3 --batch-prompt "…" --character id --ref itemId]
pnpm ys photo run <project> <work>
pnpm ys character list|create --name --desc|new <project> --character <id> [--budget 2] [--slot id]...|run <project> <work>
pnpm ys character new <project> --character <id> --budget 2 [--photo-look drawing|realistic]   # --photo-look is required for a drawn bank character (a paid image service makes the pictures)
pnpm ys character select|views|redraw|add-view|accept|approve <project> <work> [--item id] [--slot id]... [--note "…"] [--label "…" --desc "…"]   # stepped character work (see avf-media-studio-tools); accept also works while the work is drawing and takes `--item id` (the picture you saw); the answer names the accepted picture
pnpm ys character edit <character-id> [--name "…"] [--desc "…"]   # rename / re-describe; drawn pictures stay
pnpm ys game-asset new <project> --asset-name "…" --style "…" [--max-cost-usd 2] [--count 30 --dry-run]
pnpm ys game-asset run <project> <work> [--retry-item 0]; pnpm ys game-asset export <project> <work> --output-dir dir
pnpm ys model3d new <project> --prompt "…" [--style-pack id | --custom-style-id id] [--approve]; model3d run|approve <project> <work>
pnpm ys bank [list]; bank add --name --desc --pack [--line --role --reference]; bank fix <drawing> [--note "…" (≤2000 characters)]; bank mascot <id> --series "S" [--remove]
pnpm ys bank import <file.svg> --name … --desc … --pack <pack> [--line --role --height 1.7 --voice-service <service> --lang-voice en=<voice id>...]   # a ready rigged drawing; goes through the quality gate (paid Claude call)
pnpm ys bank voice <id> --lang en (--voice-service <service> [--voice <voice id>] | --remove)   # the character's default voice for one language (free)
pnpm ys library [--backfill]
pnpm ys image|video|tts|sfx|music …        # raw gateway calls (paid unless provider is free); use --provider to pin. video --episode of a motion-note episode needs its clip approval or --budget; a service with no price needs --allow-unpriced <provider-id> (--budget does not cover it)
pnpm ys skills [list|install]              # optional 3D skills for coding sessions
pnpm ys skills avf [list|install] --agent claude,codex,opencode,antigravity|all [--project] [--dir path]   # installs THESE skills (skills/) into the chosen agent tools
```
Common options: `--tier ultra|economy|standard|premium`, `--quality draft|standard|hero`, `--aspect 16:9|9:16|1:1`, `--episode`, `--budget`, `--no-cache`, `--no-local`, `--provider`.

`pnpm ys log <id> [--errors]` reads redacted attempts and activity as JSON.

To continue a failed video with another model: `pnpm ys episode run <id> --provider <clip service id> --models '{"screenwriter":"claude-sonnet-5-5"}'` (either flag is optional; both are saved on the episode, and `--provider` must be an image-to-video service). MCP: `episode_run` and `work_run` take `providerId` and `agentModels` the same way (for works `providerId` is an image service; a game-asset work that already has items keeps its service, start a new work to change it).

## MCP server
Start: `pnpm mcp` (stdio default). Optional Streamable HTTP: `--http` or `YS_MCP_HTTP=1`, bound to `127.0.0.1:${YS_MCP_HTTP_PORT:-8765}` with Host/Origin allow-list (`YS_MCP_HOSTS`) and bearer token `YS_MCP_HTTP_TOKEN`. Register it (replace the path; Windows: `cmd /c` before `pnpm`):
```sh
claude mcp add --scope user ai-video-factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
codex mcp add ai_video_factory -- pnpm --silent --dir /abs/path/to/AI-Video-Factory mcp
```
Studio → Settings → MCP (`/settings/mcp`) shows the same commands with the real folder (and Cursor/other JSON), tests that the server starts (`POST /api/mcp/test`: initialize + tools/list, no tool is run), shows whether Claude Code and Codex have it, who used it last and which installed skills are stale. Each tool call records program, tool, time and result (never input or response) under `.data/mcp/activity/`, last 20 sessions.

Safety limits (shell env only): `YS_MCP_ALLOWED_DIRS` (local inputs, bank reference images, atlas exportDir), `YS_FOOTAGE_MAX_MB`, `YS_MCP_MAX_BUDGET_USD` (cap across episodes and paid works; MCP keeps limits required and cannot approve a cost: a run stopped at `waitingFor: "cost"` needs Studio or `approve-cost`; `settings_providers_get` reports `priceKnown`), `YS_MCP_LOCALE` (en|tr). Secrets are never returned (`hasKey` booleans only). Tools take an optional `wait` (seconds) with progress notifications; detached runs use a cleaned env.

| Area | Tools |
|---|---|
| Episodes | `episode_list`, `episode_show`, `episode_status`, `episode_estimate` (free; with `motionBrief` the clip amount is an upper bound, `clipUpperUsd`), `episode_create` (`look`, `motionMode`, `motionBrief`, `aiClipRatio`, `aspect`, `sceneImages`, `fontChoice`, `dialogue` = ready lines and optional on-screen elements for 1–4 speakers; `seriesId` = a saved series), `episode_create_footage`, `episode_create_motion`, `episode_create_youtube`, `episode_make_shorts`, `episode_run` (until/from/only, `providerId`, `agentModels`), `episode_approve` (gate, select candidate, `force` for below-bar preview, optional `seen` = that gate's value in `episode_show` `gateDigests`), `episode_replan` (vector), `episode_redraw` (`note` for animated/mixed/still, or `moving` true/false without redrawing), `episode_redraw_cast` (`castId`, `note`), `episode_add_cast` (`kind` person/place/thing/character), `episode_set_voice` (`providerId`, `voiceId`; empty `providerId` is the automatic order in Settings; changes in place; `copy: true` creates a copy; `speaker` for dialogue videos), `episode_versions` (list saved versions, ready voices and renders), `episode_restore_version`, `episode_pin_version`, `episode_unpin_version`, `episode_use_voice` (switch to a ready voice without TTS), `episode_discard_change` (back to the last working draft when a change has not reached it; `episode_show` marks it with `keptDraft`), `episode_edit_narration` (dialogue videos: `lineId`, with `narration` as the line's text, plus `speaker`/`note`), `episode_rewrite_script` (optional `note`), `episode_set_lang` (`lang`; story kept, script and later stages reopen), `episode_set_options` (captions, sfx, music, short, world, `fontChoice`; `world` applies to drawn videos only, the returned `options` show what is now set, with the font names), `episode_delete`, `episode_cancel`, `episode_get_image`, `episode_outputs` |
| Dialogue | `dialogue_assist` (paid LLM proposal; compose or revise without saving) |
| Series | `series_list`, `series_show` (by id or name, with its episodes), `series_save` (create, or change with `id` + the `version` you read), `series_delete` (setup record only); `episode_create` takes `seriesId` with `dialogue` |
| Bank/gallery | `bank_list`, `bank_show`, `bank_add`, `gallery_list` (`project: "none"`, `work`, `sort`), `gallery_get_image` |
| Projects | `links_set` (add/remove productions to projects), `project_delete` (`mode: keep|with-works` required; ask the user) |
| Works | `work_list`, `work_show`, `work_logs`, `work_create` (`startRun` false by default; a spending limit is required: `budgetUsd` for photo and character, also accepted as `maxCostUsd`, which game assets use; 3D models make no paid media call), `work_run` (optional `providerId`, `agentModels`), `work_approve` (character steps: `select-main`, `redraw-main`, `generate-slots`, `redraw-slots`, `add-slot`, `accept-slot`, `approve`, `confirm-photo-look` with `look`; a new character work for a drawn bank character needs `photoLook` `drawing` or `realistic`, ask the user first; game asset: `approve-items` with `indices`), `work_cancel`, `work_outputs` |
| Settings | `styles_list`, `settings_models_get`, `settings_models_set` (`merge`), `settings_providers_get` |
| Resources | `ys://episodes`, `ys://episodes/{id}`, `ys://bank`, `ys://gallery`, `ys://works/{id}` |

`settings_models_set` reports rejected input roles in `ignoredKeys`. With `merge: true`, existing selections survive even if their service is disconnected; an invalid replacement leaves the previous selection intact.

`episode_create` does not start production unless `startRun: true` (then runs `--until script`). Prefer: estimate → create → run until script → show → (user approves) → approve → run.

## Agent playbook (same on every surface)
1. `doctor` and `providers` once per session.
2. Estimate and state cost; confirm the cap.
3. Create with manual gates; run to script; show the script to the user.
4. Approve a gate only on the user's word; run; poll status (`episode show` / `episode_status`).
5. Fix with re-create or switches; fetch outputs and report absolute paths.


---

<!-- skill: avf-troubleshooting · Diagnose AI Video Factory problems: stuck or stalled runs, locks, render crashes, browser/Chrome errors, missing ffmpeg/yt-dlp/Manim, provider and quota errors, scenes below the review bar, Studio not loading, and what to check first. -->

# Troubleshooting

Start from the **Jobs** page (`/jobs`): it lists every job; picking one shows why it failed, each attempt (step, model, service, code, message, duration) and the technical log, with *Try again* and *Try another model*; *All logs* shows every job (a process that died shows as Stopped at once). Read the redacted technical record with `pnpm ys log <id> --errors` or MCP `work_logs`. Pass `workId` (and optionally `projectId`) or `episodeId`, plus `errors: true` to filter. Attempts include the stage, service, model, HTTP or connection code, duration and fallback. A legacy record has `attempts: null` and shows its activity. Run `pnpm ys doctor` (free) to check the local setup.

| Symptom | Cause and action |
|---|---|
| Studio page won't load / "Host not allowed" | Studio binds 127.0.0.1 and accepts only localhost, 127.0.0.1, [::1] or `YS_STUDIO_HOSTS`. Start with `pnpm studio` |
| Status "Stalled" | A Media Studio work whose process died shows Stalled at once; an episode shows it after no heartbeat for 15 min: process died or PC slept. Nothing restarts automatically. Check the lock is gone, then run again (`episode run <id>` or *Resume*); finished work is kept |
| "no result (job …); it may have been charged, nothing was resent" | A paid video, picture or voice request was accepted but its result never came. It is held until the user asks: *Resume*, redrawing that item, MCP `episode_run`/`work_run`, or CLI `--retry-unknown`. A retry may send a new paid request, so ask the user first. For `--retry-unknown`, unrelated, rejected and cached items keep their holds |
| "A run is already active" / lock error | A live run holds the per-episode lock. Wait, cancel the job (Studio job cancel / `episode_cancel`), or if the owner is dead it is taken over; an unreadable lock file refuses runs (`err.lock.invalid`) |
| Action refused with busy | Every state change is refused while a job runs; wait for it to end |
| Render dies at X % | Chrome crash or memory: render retries once (half concurrency, or software GL); just run again and finished chunks resume. Stall of 5 min without progress is cancelled and retried |
| `browser has disconnected`, `Target closed`, Chromium never renders | Set `YS_BROWSER_EXECUTABLE` to a working Chrome/Chrome for Testing/Chromium-based browser; error `err.render.browser` names the variable |
| 3D figures or 3D scene fail, WebGL error | Needs GPU GL (`YS_RENDER_GL=angle`, default); retried once with `swangle`. Playing in Studio falls back to flat |
| Two renders at once crash | Only one Remotion job per machine; wait |
| `spawn ffprobe ENOENT` | ffmpeg not on PATH; install FFmpeg (the Remotion copy lacks the fps filter, clip normalization fails clearly) |
| YouTube: yt-dlp missing, HTTP 403 | Install yt-dlp or set `YS_YTDLP`; 403 is retried once; live or >90 min videos are refused |
| Manim boards missing | Optional: Manim + LaTeX not installed (`YS_MANIM`, `YS_LATEX_BIN`); shots just have no board |
| Provider disabled / "No suitable image provider" | Key missing or capability not enabled. Settings → Connections; `pnpm ys providers`; for OmniRoute enable the capability on the instance |
| i2i fails or references ignored | Provider takes fewer references: on Connections press *Set limit to 1*, or edit the service and set *Most example pictures per request* (1 merges the character sheet into one image) |
| 429 / 5-hour usage limit | Agent quota exhausted. A review where every batch failed is "unreviewed" (`err.review.unreviewed`): wait for quota and rerun; the stage stays open |
| Render waits though preview looks fine | Scenes below the 8 bar or unreviewed frames: list under *shots.below*; re-create them or *Approve anyway* |
| Final review "incomplete" | Missed frames get one more pass; rerun the review stage |
| Script in the wrong language / names mispronounced | Language can change only until the script is approved (*Language* on the Script stop, `set-lang`); after that start a new video. For a name, fix it in the scene's *Reads as* line on the Script stop (or select it, *Fix how it's read*), then *Redo the voice*; on Preview and Done press the word under the player |
| Words on screen cut by subtitle band | Intended zones: top-left info card, name tags near heads, captions bottom (vertical safe zone 250/420 px) |
| Drawing keeps failing the gate | Reject with a note, or turn Reality check off for stylised subjects (accepts fidelity-only failures) |
| Budget stops media | Cap reached; raise the cap or switch to vector. Agent calls never stop for budget |
| Episode missing in list | Index warning "records could not be read": refresh; broken JSON episodes are skipped |

## Recovery rules
- Rerun first, regenerate second. `--from <stage>` discards downstream results and may spend.
- To clear failed, stopped or abandoned jobs, use **Jobs** → *Select* → tick them → *Delete selected* (only on explicit request). Never delete `.data/` pieces by hand; use Studio delete (keeps library/ledger) or the delete tool.
- Asset library entries are content-addressed and shared: one episode's rejection creates a new derived key; it never edits shared drawings.
- When reporting a failure to the user, give: job or episode id, stage, the HTTP or connection code, and what you already retried. Use the redacted technical record when sharing logs.

