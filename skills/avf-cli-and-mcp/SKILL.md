---
name: avf-cli-and-mcp
description: Drive AI Video Factory without the browser: every `pnpm ys` command and the 54 MCP tools (`pnpm mcp`), how to start detached jobs, wait, approve gates, read outputs, and which safety limits apply.
---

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
