---
name: avf-video-review-and-fix
description: Inspect, approve, repair, re-render and publish an AI Video Factory episode: the gates, the Shots review workspace, re-creating shots with a note, redrawing, switching captions/sfx/music/3D, replaying, outputs, deleting.
---

# Review, fix and publish an episode

Open `/episodes/<id>`. The **next-action panel** above the stage rail says what is waiting. Tabs: Overview, Script, Cast & concept, Shots, Cost & time, Activity.

## Script tab
- Edit each scene's narration (editor per scene; *undo narration edit* exists). Toggle research sources; *Rewrite with sources* re-writes the script from collected claims (Claude usage, reopens approvals).
- *Generate script* if none; *Script OK → Go to concept* approves; *Revoke approval* reopens.
- Footage and film episodes show their own edit/treatment here (see `avf-footage-youtube-film`).

## Cast & concept tab
- Shows chosen candidate per character/place, quality-gate panel (recognisable x/10, fidelity x/10, limbs x/10, attempts, what a blind viewer saw, references, plan, defects).
- Per drawing: *Use anyway* (accept a rejected one), *Reject and redraw* (optionally with a note for the illustrator, e.g. "horse on four legs, side view"), *Reuse character from library*. A human rejection draws a new derived key; the shared library is never overwritten.
- Toggle *Reality check*; episode-level voice and motion can be changed here before approval.
- *Generate new candidates*, *Generate test frames with selections* (raster).
- *Concept OK → Produce the video* approves.

## Shots tab (the review workspace)
- Shot cards with preview frames, scores, issues. Vector frames appear as soon as a shot's props are drawn.
- **Viewing source**: Code preview (current timeline, no loudness pass), Main video, Short. Findings seek their own export; Short times are not mapped to the full episode.
- Quality issue board: Open / Needs a fix / Reviewed / Accepted; previous/next unresolved; *Inspect issue*; *Select shot for correction* only prepares a selection and a note, nothing is queued.
- Shot details: checklist with evidence (failures first), refs sent (`References`, one image per character vs character sheet), identity score, description, camera.
- **Waiting banner**: "Waiting for your render approval". If scenes are below the 8 bar it lists them with worst frame score or unreviewed count; options: re-create them, or *Approve anyway and render*.
- *Select weak shots* then *Re-create*: fixes in bulk with no note (the review findings go along automatically). Shift-click selects a range.
- **Re-create with a note** (vector only; before or after render): write the change ("the map should show 1453 with Ottoman and Byzantine states highlighted"), press *Re-create*. The director re-plans only those scenes, sees the current frames, new props are drawn, re-planned scenes are reviewed once, only changed scenes re-render. A changed look needs a new prop id (the app handles it). Revokes preview approval.
- *Redraw* (new seed) for selected frames in raster modes.
- *Play without rendering*: browser playback of the whole timeline, free.
- *Approve and render* starts the render job.

## Overview tab
- Facts, player, *Download MP4*, subtitles, thumbnail, vertical Short, YouTube package (copy buttons), quality review (average score, weak frames, most common issues, lessons), script-doctor notes.
- Switches on a rendered episode: **Subtitles in the video** (`set-captions`), **Sound effects** (`set-sfx`), **Music** (`set-music`), **3D scene** (`set-world`), vertical Short (`set-short`), *Render again*. Captions/sfx/music/Short re-render without new approval and cost nothing; the 3D switch reopens the timeline, render, Short and review, removes preview approval and needs a fresh approval.
- Audit buttons: audit render, audit voice, compare style (free).

## Typical repair recipes

| Problem | Fix |
|---|---|
| A drawing looks wrong or off-model | Cast & concept → Reject and redraw with a note, then re-run; for a rendered video use Shots re-create |
| A shot is boring, empty or cut off | Shots → select shot → Re-create with a note about staging |
| Narration wording or facts | Script tab edit before approval; after render, ask the user first, then `episode run <id> --from voice` regenerates voice and everything after it (can cost) |
| Wrong pronunciation | Pronunciation panel (pronunciation dictionary) then re-run voice |
| Subtitles/music/sfx wrong | Overview switches; free re-render |
| Render died midway | `episode run <id>` again: finished chunks resume |
| Need another style | Create a new episode in the same series; do not mutate a rendered one |

## Delete
Trash on an episode card or `episode_delete`: asks first, removes state, video, Short, thumbnail, srt, render cache, stills, sfx, music. Library drawings, shared asset cache and cost ledger stay. Refused while a job runs.

## Outputs on disk
`.data/episodes/<id>/` has `<id>.mp4`, `<id>.short.mp4`, `<id>.jpg`, `<id>.srt`, `<id>.youtube.txt`.
