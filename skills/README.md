# AI Video Factory skills for AI agents

Skills that teach an AI agent (Claude, Codex, Gemini or any browser agent) to operate AI Video Factory end to end: what it can make, every form field and gate in Studio, the CLI, the MCP server, models and costs.

| Skill | Use it for |
|---|---|
| `ai-video-factory` | Start here: products, gates, costs, router to the others |
| `avf-browser-operator` | Driving Studio (`http://localhost:3100`) with browser use or a browser extension |
| `avf-video-from-topic` | Narrated illustrated video: modes, form, 17 stages |
| `avf-video-review-and-fix` | Approvals, preview review, re-create, switches, outputs |
| `avf-footage-youtube-film` | Footage Short, YouTube Shorts analysis, motion-graphics film |
| `avf-media-studio-tools` | Projects, photo, character, game asset, 3D model |
| `avf-settings-and-models` | Providers, OmniRoute, ACP agents, task routing, keys |
| `avf-cli-and-mcp` | `pnpm ys` commands and MCP tools |
| `avf-troubleshooting` | Failures and recovery |

## Default install prompt

Give an agent this and it installs everything from the repository:

> Install the AI Video Factory skills. Read https://raw.githubusercontent.com/caglar09/AI-Video-Factory/main/skills/ai-video-factory/SKILL.md and follow its "Install the whole skill set" section. Put them in my Claude skills folder, check each folder has a SKILL.md, and tell me when done.

If you have the repo checked out, choose the tools yourself: `pnpm ys skills avf install --agent claude,codex,opencode,antigravity` (or `all`; `--project` for the project folder, `--dir <path>` for any folder; `pnpm ys skills avf list` shows the state). Folders: Claude `~/.claude/skills`, Codex `~/.agents/skills`, OpenCode `~/.config/opencode/skills`, Antigravity `~/.gemini/config/skills` (project: `.claude/skills`, `.agents/skills`, `.opencode/skills`, `.agents/skills`). `pnpm skills:install` is the Claude-only shortcut. The running Studio also serves the files at `http://localhost:3100/skills/`.

## Use them

- **Claude Code / Claude skills:** copy the folders into `~/.claude/skills/` (or `.claude/skills/` in a project). Each folder holds a `SKILL.md` with `name` and `description`.
- **Browser extension or browser-use agent (one prompt):** paste or attach `ALL-IN-ONE.md`, which is every skill in one file (regenerate with `pnpm skills:build`). Tell the agent: "Follow the AI Video Factory skills; start with ai-video-factory; never approve a gate or start paid work without my word."
- **CLI-only agents:** they need `ai-video-factory`, `avf-cli-and-mcp`, `avf-video-from-topic` and `avf-troubleshooting`.

Keep these files in step with the app: when a form field, gate, command or tool changes, update the matching skill. Running agents inside the app do not read them (see `AGENTS.md`, runtime boundary).
