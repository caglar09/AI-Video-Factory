---
name: avf-settings-and-models
description: Configure AI Video Factory: the Models and providers page (providers, OpenAI-compatible/OmniRoute, ACP agents, model catalog, task routing, per-agent models), keys and env, pricing, costs, rules, lessons. Use before the first run and when a model or provider is missing.
---

# Settings and model configuration

Precedence for every setting: **shell env > Studio panel > `.env` > code defaults** (per-field reset back). Keys entered in the panel go to `.data/secrets.json` (0600), are write-only, never shown again, and can be disabled with `YS_STUDIO_ALLOW_SECRETS=0`. **Never ask the user to paste a secret into chat or write one into a repo file.**

## Pages
| Page | Purpose |
|---|---|
| `/settings/connections` (Connections) | One list of AI services with state and cost, things to fix on top, *Add a service*, *Edit*, *Test*; ComfyUI job files; *This computer* (render, local programs, limits, terminal settings). `?service=<provider id>` highlights one service |
| `/settings/models` (Task models) | Tabs: 1 Task routing → 2 Model catalog → 3 Models step by step (per-agent models, CLI model refresh) |
| `/settings/mcp` (MCP) | Whether the MCP server starts (*Test*), whether Claude Code and Codex have it, who used it last, the commands to add it (Claude Code, Codex, Cursor, other, by address), installed skills, the tool list (marks tools that can spend). Read-only: it changes no other program's settings |
| `/settings/pricing` | Provider prices (integer micro-dollars internally) |
| `/settings/costs` | Spend ledger (paid media vs agent usage; orphan entries listed) |
| `/settings/rules` | Quality constants read from the code (gate thresholds, review bar, limits) |
| `/settings/lessons` | The learned rule book the agents follow |
| `/settings/dev-tools` | Installs optional 3D skills/MCP for coding sessions (not used by video production) |

## Agents vs providers
- **Agents** (LLM roles: screenwriter, director, vector-designer, asset-gate, scene-critic, packager…) run on Claude (Agent SDK, uses Claude Code login or `ANTHROPIC_API_KEY`), on an **ACP agent** (`acp:<backend>:<model>`: Antigravity `agy acp`, Codex `codex-acp`, OpenCode, claude-code-acp), or on an OpenAI-compatible chat model (`openai:<instance>:<model>`). Tiers: `YS_MODEL_CREATIVE/FAST/CHEAP`.
- **Media providers** produce pixels/audio: fal (FLUX, Kontext, Seedream, Kling, MiniMax, Seedance…), Gemini (image, TTS), ElevenLabs (voice, sfx, music, Scribe STT), local ComfyUI, Codex CLI image (`YS_IMAGE_CLI=codex`, subscription quota, up to 4 refs), local macOS `say` TTS (`YS_TTS_LOCAL=say`), local whisper.cpp STT, OpenAI-compatible instances (t2i, i2i `/v1/images/edits`, tts, video). A provider without a key is disabled.
- Agents write prompts and plans; providers generate media. Claude is text-only for raster work.

## Connections
- *Add a service* asks for the kind, then the address or key. *Save and test* on a new OpenAI-compatible service first fetches its models; pick the ones to use and press it again (kinds with no model picked stay off). The short name cannot change after saving. Removing a service keeps its saved key on disk.
- Warnings with one button: takes one example picture (*Set limit to 1* writes `i2iMaxRefs: 1`), key rejected, signed out, address unreachable, no price, old OmniRoute setup, Studio open to the network. They come from today's jobs; a passing test clears what it proves.
- **OpenAI-compatible instance** (Ollama, LM Studio, OmniRoute, OpenAI, OpenRouter, Groq, Together): id, base URL, billing `free` (local/subscription), `paid` with explicit unit prices (required for image, speech and video; a record without them stays off and is never called until you add the price or choose `unknown`), or `unknown` (price not reported, the OmniRoute preset: pick it when you do not know the price; never shown as $0, not stopped by limits), capabilities chat / t2i / i2i / tts (`ttsVoice` optional; empty = the server picks the model's default voice) / video, **Most example pictures per request** (`i2iMaxRefs`, default 3; use 1 for servers that take one image so the character sheet merges into one image). *Get the models* calls free `GET /v1/models`; it never guesses capabilities. Keys: `OPENAI_COMPAT_KEY__<ID>`.
- Network safety: loopback accepts http/https; remote needs HTTPS on 443 and an allow-listed host or `YS_ALLOWED_REMOTE_HOSTS` / `YS_ALLOW_REMOTE_URLS=1`. `OMNIROUTE_URL` and `COMFYUI_URL` must be loopback unless `YS_ALLOW_REMOTE_URLS=1`.
- Legacy `OMNIROUTE_URL/KEY/IMAGE_MODEL/I2I_ENABLED` still work; Connections offers a one-click move to an OpenAI-compatible instance that carries the key.
- **Test** and *Test all* make no paid generation calls (versions, loopback/metadata only). Same check from terminal: `pnpm ys doctor`, `pnpm ys providers`.

## ACP agents
Connections → *Add a service* → *Command line program*: Antigravity (agy), Codex, OpenCode, or any command. A non-preset command runs only if its full command line is in `YS_ACP_COMMANDS` (semicolon separated) in the environment that starts Studio/CLI; permission-bypass flags (`--yolo`, `--dangerously-skip-permissions`, `--auto-approve`) are always refused. *Get the models* reads models, thinking levels and image support from the agent itself (no prompt). Runs happen in an empty temp folder, tool permission requests are refused, any tool call ends the call. Cost recorded as 0 (uses the agent's own quota). Image-reading roles need an agent that "takes images".

## Task routing (Task models, tab 1)
Every step is a plain-language *task* (style, story, script, cast, pronounce, drawing, asset-check, shot-plan, frame-review, package, footage-edit, youtube-analysis, motion-film, model3d; media: image t2i, image-ref i2i_multiref, speech tts, transcribe stt, clip i2v). Pick a **main model** + up to two **fallbacks** from the catalog. LLM tasks try fallbacks in order on failure; media tasks use the list as provider order. **Paid fallbacks are skipped unless the task's "also try paid fallbacks" switch is on (default off)**; the main model and services with unknown price are always allowed. A manual order is final: an unlisted service is never tried, and an order with no connected service (or an unreadable `routing.json`) is an error, not a fall-back to automatic. Precedence: the job's own choice > one agent's model (*Models step by step*) > task routing > tier default. Tasks marked *needs image reading* must use a vision-capable model. Terms explained in the UI: t2i = text to image, i2i_multiref = image from reference images, tts = text to speech, stt = speech to text, i2v = image to video. Saved in `settings/routing.json`.

## Per-agent models (Task models, tab 3)
Every agent has a default tier. The list is grouped (Story and script, Vector drawing, Checks and learning, Image mode, Publishing, Footage, YouTube, Motion film, 3D model). Header pickers apply to a group; *Apply one model to everything*; *Reset all to defaults*. Changes save immediately and apply from the next run. *Refresh all models* refetches CLI model lists (no quota); selections removed from a CLI fall back to defaults.

## Budget thinking
- Free: vector video agents on ACP, motion film without narration on ACP, game-asset/photo only through subscription or local providers priced 0, music/sfx/Short/thumbnail/render.
- Paid: ElevenLabs voice, fal/Gemini images and clips, STT via Scribe.
- `pnpm ys plan --cap t2i|i2i_multiref|i2v|tts|stt --duration 5` shows router ranking without spending.
- Costs are integer micro-dollars; the budget cap blocks only paid media; agent usage never stops a call.
- A spending limit is optional. Without one, a priced media call is never made: the job stops with `waitingFor: "cost"` and asks once ("about $0.40, continue?"). Approval sets a ceiling of 1.25× the estimate (rounded up); going over it asks again. A written limit is itself the approval. Services that do not report prices (`priceKnown: false`, listed in `unknownProviders`) cannot be limited.

## Typical setups
1. **No paid media**: Claude login (or ACP agy) for agents, vector mode, Gemini TTS or macOS `say` or local OmniRoute `tts`, no keys.
2. **OmniRoute everywhere**: instance with chat, t2i, i2i (limit 1 example picture if needed), tts; route tasks to it; keep paid fallbacks off.
3. **Photoreal**: image provider key + still/mixed mode + realistic looks (identity cards).
4. **Render browser**: if Remotion's Chromium hangs at start, set `YS_BROWSER_EXECUTABLE` to a Chrome/Chrome-for-Testing/Chromium-based binary (macOS 26.5 issue).
