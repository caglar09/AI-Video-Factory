---
name: ai-video-factory
description: Single entry point and installer for the AI Video Factory skill set. Start here for anything about AI Video Factory (Studio, `pnpm ys` CLI, MCP). A map of what the app can make, how work flows through approval gates, what costs money, and which other avf-* skill to open next.
---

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
