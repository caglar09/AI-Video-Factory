# Example inputs

These examples use the current CLI syntax. Create or select a project in Studio first and replace `<project-id>` with its ID. Provider work can use paid quota; review the estimates and your provider settings before running a generation command. `--dry-run` is available for game-asset estimates only.

## Photo work

Input: [`photo.md`](photo.md)

```sh
pnpm ys photo new <project-id> --prompt "A red bicycle leaning against a sunlit brick wall" --aspect 1:1 --budget 1
```

The budget is required and caps paid image-generation spend for the work.

## Game asset icon

Input: [`game-asset-icon.md`](game-asset-icon.md)

```sh
pnpm ys game-asset new <project-id> --asset-name "Moonberry Potion" --desc "A tiny glass vial with a glowing purple berry" --asset-type icon --style "hand-painted fantasy game icon, clear silhouette" --max-cost-usd 2 --dry-run
```

Remove `--dry-run` to create and run the work. Studio review approval is needed before atlas packing.

## Video preset: vertical footage Short

Input: [`video-short.md`](video-short.md)

```sh
pnpm ys episode new --footage ./trip.mp4 --topic "A quiet morning by the lake" --sec 30 --lang en --manual
```

This is the current CLI path for the vertical footage Short preset. It uses the selected video, editing agent and any configured narration/transcription providers; `episode run <id>` starts the work. This command has no dry-run option.

## 3D model

Input: [`model3d.md`](model3d.md)

```sh
pnpm ys model3d new <project-id> --prompt "A small oak treasure chest with iron corner bands"
pnpm ys model3d run <project-id> <work-id>
pnpm ys model3d approve <project-id> <work-id>
```

`model3d new` starts the work; copy `<work-id>` from its JSON output for the next commands. The agent creates a bounded primitive recipe and the local pipeline exports a GLB. Approval closes the preview gate; this tool does not call an image provider, but the agent may use configured agent quota.
