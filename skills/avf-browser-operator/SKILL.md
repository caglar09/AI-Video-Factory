---
name: avf-browser-operator
description: How to operate the AI Video Factory Studio web UI through browser automation or a browser extension: URLs, navigation, the exact labels of buttons and tabs, how to wait for jobs, and where the app stops for human approval.
---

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
