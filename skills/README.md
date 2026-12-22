# AI Video Factory skills for AI agents

Skills that teach an AI agent (Claude, Codex, Gemini or any browser agent) to operate AI Video Factory end to end: what it can make, every form field and gate in Studio, the CLI, the MCP server, models and costs.

| Skill | Use it for |
|---|---|
| `avf-overview` | Start here: products, gates, costs, router to the others |
| `avf-browser-operator` | Driving Studio (`http://localhost:3100`) with browser use or a browser extension |
| `avf-video-from-topic` | Narrated illustrated video: modes, form, 17 stages |
| `avf-video-review-and-fix` | Approvals, Shots review, re-create, switches, outputs |
| `avf-footage-youtube-film` | Footage Short, YouTube Shorts analysis, motion-graphics film |
| `avf-media-studio-tools` | Projects, photo, character, game asset, 3D model |
| `avf-settings-and-models` | Providers, OmniRoute, ACP agents, task routing, keys |
| `avf-cli-and-mcp` | `pnpm ys` commands and MCP tools |
| `avf-troubleshooting` | Failures and recovery |

## Use them

- **Claude Code / Claude skills:** copy the folders into `~/.claude/skills/` (or `.claude/skills/` in a project). Each folder holds a `SKILL.md` with `name` and `description`.
- **Browser extension or browser-use agent (one prompt):** paste or attach `ALL-IN-ONE.md`, which is every skill in one file (regenerate with `node scripts/build-skills-bundle.mjs`). Tell the agent: "Follow the AI Video Factory skills; start with avf-overview; never approve a gate or start paid work without my word."
- **CLI-only agents:** they need `avf-overview`, `avf-cli-and-mcp`, `avf-video-from-topic` and `avf-troubleshooting`.

Keep these files in step with the app: when a form field, gate, command or tool changes, update the matching skill. Running agents inside the app do not read them (see `AGENTS.md`, runtime boundary).
