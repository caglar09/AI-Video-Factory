---
name: avf-settings-and-models
description: Configure AI Video Factory: the Connections and Task models settings (providers, OpenAI-compatible/OmniRoute, ACP agents, model catalog, task routing, per-agent models), keys and env, pricing, costs, rules, lessons. Use before the first run and when a model or provider is missing.
---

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
