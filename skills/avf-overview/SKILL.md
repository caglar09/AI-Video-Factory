---
name: avf-overview
description: Start here for anything about AI Video Factory (Studio, `pnpm ys` CLI, MCP). A map of what the app can make, how work flows through approval gates, what costs money, and which other avf-* skill to open next.
---

# AI Video Factory: overview and router

AI Video Factory (AVF) is a local app that turns a topic, your own footage, a YouTube link or a brief into finished media. It runs on the user's machine: a web UI called **Studio** (default `http://localhost:3100`), a CLI (`pnpm ys …`) and an optional MCP server (`pnpm mcp`). All three drive the same pipeline and the same data folder (`.data/`), so something started in one shows up in the others.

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
| Episode from a topic (vector, still, mixed, animated; 16:9 or 9:16) | Create → Video → *Video from a topic* | `episode new --topic` |
| Short from the user's own videos and images (1080×1920, 15–180 s) | Create → Video → *Short from your footage* | `episode new --footage` |
| Shorts found inside a YouTube video (analysis, then Shorts) | Create → Video → *From YouTube* | `episode new --youtube` |
| Motion-graphics film (no people, no drawings; kinetic type, charts, diagrams, 3D object) | Create → Video → *Motion-graphics film* | `episode new --film` |
| Photo (single, variations, batch) | Create → Photo | `photo new` |
| Character identity card (front/side/back, 4 expressions, 4 poses) | Create → Character or Characters page | `character create/new` |
| Game assets (1–30 icons/items/tiles/UI, transparent PNG, atlas) | Create → Game asset | `game-asset new` |
| 3D model (primitive recipe to GLB, rotatable preview) | Create → 3D model | `model3d new` |
| Character bank (reusable drawn presenters/mascots for vector video) | Characters page | `bank add` |

Every episode also yields: `.srt` subtitles, a 1280×720 thumbnail, a YouTube package text file (title, description with chapters, tags), and, from a horizontal video, a 9:16 Short.

## The core model

- **Episode** = one video production, stored under `episodes/<id>`; rendered files under `.data/episodes/<id>/`. IDs are printed by `episode new`, shown in the Studio URL `/episodes/<id>` and on cards.
- **Work** = a Media Studio production record (photo, character, game-asset, model3d, video link) inside a **Project**. A video "work" just links an episode to a project.
- **Stages** of a video, in order: style → story → script → (approval) → cast → concept → (approval) → voice → shots → keyframes → clips → timeline → (preview approval) → render → package → short → review. Each stage is idempotent and saves after every sub-step, so rerunning resumes where it stopped.
- **Approval gates**: *script* (before cast), *concept* (before voice), *preview* (before render). Studio always waits at them. CLI waits only with `--manual`, except the preview gate always waits while any scene scores below 8/10 on the draft review. **Never approve a gate on the user's behalf unless they told you to.** Approving moves to the next, often paid, step.
- **Budget cap** counts only paid image/voice/video APIs. Claude/agent (LLM) cost is tracked separately and does not stop a run.

## Cost rules to respect

- Vector mode uses no image or video API: only agents plus TTS. It is the cheapest mode.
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
