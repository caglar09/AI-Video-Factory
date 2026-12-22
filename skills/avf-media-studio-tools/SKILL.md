---
name: avf-media-studio-tools
description: AI Video Factory's Media Studio: projects, photos, character looks (realistic look and drawn look), game assets with atlas export, 3D models (GLB), the shared gallery and the character bank. Forms, stages, gates, budgets, CLI and MCP.
---

# Media Studio (projects, photo, character, game assets, 3D)

A **project** (`/projects`) groups productions, but none is required: without one a work goes to **No project** ("Projesiz üretimler", system record `projesiz`; Studio forms offer it, API `/api/projects/projesiz/works`, MCP `work_create` with `projectId: "projesiz"` or none, CLI `<kind> new projesiz`). Creating from `/create/<kind>?project=<id>` preselects a project. A **work** has stages, a lock (one run at a time), an optional USD cap for paid media (without it, a priced call waits for one *Spending approval* card on the work page), and outputs saved to the **shared gallery** (`/library`, filters all/photo/character/game-asset/model3d; API `/api/gallery?kind=`). Failed or stalled works are never restarted automatically; use *Retry*/*Resume*. Work details (`/projects/<id>/works/<workId>?detail=1`) show live stage, model/provider, elapsed time, heartbeat; stalled after 15 min without heartbeat.

Budget rule: only paid image generation counts toward a work's cap; LLM agent costs are shown separately. Estimates show "~$ (capability) · provider" before running; no provider → "No suitable image provider found".

## Photo (`/create/photo`)

Every creation form (photo, game asset, 3D model, footage Short) shows a step strip at the top: photo = What should it show? → Add a character (optional) → Look like this (optional) → Generate; game asset = List and style → Generate → Approve → Atlas; 3D = Describe the object → Rotate and inspect → Approve → GLB; footage = Upload files → Approve the edit → Approve the preview → Short. The model choice sits after the fields, right before the button. Photo reference choices show thumbnails.
Stages brief → prompt → generate → review. Fields: mode (single, variations, batch), image prompt, batch prompts (one per line), count, aspect ratio (16:9, 9:16, 1:1), size preset (currently Medium is used), style + *Lock the selected style's look*, *Improve the prompt before generation* (art-director agent), up to 4 characters whose realistic look has a front view (an unapproved or incomplete look works, the form warns), up to 4 gallery reference photos (`i2i_multiref`), budget cap. Button *Create*.
CLI: `pnpm ys photo new <project> --prompt "…" --budget 1 [--mode variations|batch --count 3 --batch-prompt "…"] [--character id] [--ref itemId] [--dry-run]`, `photo run <project> <work>`.

## Character (`/characters`, `/create/character`)
Shared character record: name, appearance/identity, distinctive features (comma separated), example photos, style. The **realistic look** (older name: identity card) = front/side/back views + 4 expressions + 4 poses. A person can approve it in Studio (*Approve realistic look*), also while views, expressions or poses are still missing; approval is optional and lapses when a new image enters the card. Realistic video (`--card`), photo and game-asset work accept any look with a usable front view. When it is not approved or a right or back view is missing, the Studio forms, the CLI (on stderr) and MCP (`warnings` in `work_create`, `work_run` and `episode_create`) say the character may drift; pass the warning on to the user. Characters also have a **drawn look** (older name: video drawing, a vector SVG): *Create drawn look from realistic look*. The Characters page shows both and the character bank (presenter/mascot).
Only one job per character runs at a time (Studio, MCP `work_create`/`work_run` and the CLI all refuse a second one with a "busy" error; wait or cancel the first). An image whose draw allowance is used up is not drawn again by *Continue*: start a new job.
CLI: `character list`, `character create --name "Mina" --desc "short dark hair, blue jacket"`, `character new <project> --character <id> --budget 2`, `character run <project> <work>`; bank: `bank list`, `bank add --name --desc --pack <pack> [--line --role --reference]` (Claude ≈ $0.15–0.35, gate-checked), `bank mascot <id> --series "S" [--remove]`, `library [--backfill]`.

## Game assets (`/create/game-asset`)
Stages brief → prompt → generate → transparency → review → atlas → export. Fields: asset names (one per line, 1–30), set description, type (icon, item, tile, ui), item count, **style source** (a style description OR a style lock; required, no default), optional character with a realistic look (front view required), chroma-key colour (magenta default), padding (2 px), atlas size (default 2048, max 4096 single page), budget cap.
Flow: generation → code removes background (transparent PNGs) with QC flags → ✋ **review approval** in Studio (accepting also accepts QC-flagged items, recorded `userAccepted`; failed/unknown items without usable PNG block export by name) → deterministic MaxRects BSSF atlas → files `manifest.json` (TexturePacker/Phaser compatible), `sheet.png`, `preview.png`.
Unknown results stay blocked until explicitly retried by item index.
CLI: `game-asset new <project> --asset-name "Potion" --style "pixel art" --max-cost-usd 2 --count 30 [--dry-run]` (dry-run creates nothing and calls nothing), `game-asset run <project> <work> [--retry-item 0]`, `game-asset export <project> <work> --output-dir dir` (no paid calls, approved atlas only).

## 3D model (`/create/model3d`)
Stages plan → build → review. One prompt for one simple object, optional style/character style/palette from a photo. `model3d-designer` agent returns a bounded JSON recipe (≤64 parts, ≤16 groups; box, cylinder, sphere, cone, torus; colour, roughness, metalness). Model code never runs; code builds the three.js scene and exports binary **GLB** in Node. No paid media call. Work waits at the **preview gate**: rotatable preview (drag, scroll, *Reset camera*), *Download GLB*, *Rebuild*, *Approve model*. Aim is shape/colour/proportion for simple objects, not photorealism.
CLI: `model3d new <project> --prompt "wooden treasure chest with brass bands" [--style-pack id] [--approve]`, `model3d run|approve <project> <work>`.

## Video from the same projects
`/create/video` with a platform preset creates a `video` work linked to the episode, in the chosen project or in No project (no project is created automatically); the selected approved characters carry their style into the cast. Old auto-created video projects stay on disk, are hidden from the lists and their videos count as No project. *Place existing videos in projects* migration (target: No project) has preview/apply/undo.

## Project defaults for videos
A project can hold video defaults: `PATCH /api/projects/<id>` `{defaults: {lang, voiceId, aspect, look}, defaultStylePackId, defaultCharacterIds}`; only the given fields change, `null` clears one, and a wrong value is refused as a whole with the old ones kept. A video created in that project takes every field its request leaves out (request > series' last episode > project > app default), the project's default style included: `episode_create` without `stylePack` uses it instead of `auto`. A broken field in a hand-edited project record is skipped, the others apply; characters are a suggestion for the form, not added by the server.

## One production in several projects, and deleting a project
A work, a gallery output or a character can be in several projects; adding or removing changes membership only, no file is copied or deleted (CLI `project link|unlink`, MCP `links_set`, API `POST /api/links` `{targets, add, remove}`).
Deleting a project always needs a choice, there is no default: **keep** (productions move to No project; those also in another project stay there) or **with-works** (works, outputs and videos that no other project uses are deleted for good; the rest stay, and images named in a character record or card are always kept; if one of those files cannot be read, `with-works` deletes nothing and names it). Running work blocks both, and every video is locked before the first one is deleted. A link requested while a deletion runs waits for it (or answers "try again"). CLI `project delete <id> --mode keep|with-works` (without `--mode` it prints both options with counts and deletes nothing), MCP `project_delete {projectId, mode}`, API `DELETE /api/projects/<id>?mode=` with counts from `?impact=1`. **Ask the user which mode before deleting.**

## Gallery and character bank use
Gallery items carry tags (`game-asset`, `atlas:<id>`, kind, QC); processed PNGs are separate items with a parent link to the source. Use gallery items as photo references by selecting them in the form.

## MCP twins
`work_create` (kind + fields, `startRun`), `work_run`, `work_approve`, `work_cancel`, `work_outputs` (can export atlas into an allowed dir), `work_list/show`, `work_logs`, `gallery_list` (`project: "none"` = in no project), `links_set`, `project_delete`, `gallery_get_image`, `bank_list/show/add`, `styles_list`. See `avf-cli-and-mcp`.
