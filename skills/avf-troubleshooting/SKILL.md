---
name: avf-troubleshooting
description: Diagnose AI Video Factory problems: stuck or stalled runs, locks, render crashes, browser/Chrome errors, missing ffmpeg/yt-dlp/Manim, provider and quota errors, scenes below the review bar, Studio not loading, and what to check first.
---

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
