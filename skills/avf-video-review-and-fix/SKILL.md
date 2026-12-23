---
name: avf-video-review-and-fix
description: Inspect, approve, repair, re-render and publish an AI Video Factory episode: the gates, the preview screen with its list of weak shots, re-creating shots with a note, redrawing, another picture for a shot, moving or still shots, switching captions/sfx/music/3D, replaying, outputs, deleting.
---

# Review, fix and publish an episode

Open `/videos/<id>`. The **next-action panel** above the stage rail says what is waiting. Tabs: Overview, Script, Cast & concept, Shots, Cost & time, Activity.

## Script stop
- Edit each scene's narration (editor per scene; *undo narration edit* exists). Toggle research sources; *Rewrite with sources* re-writes the script from collected claims (Claude usage, reopens approvals).
- *Generate script* if none; *Script OK → Go to concept* approves; *Revoke approval* reopens.
- Footage and film episodes show their own edit/treatment here (see `avf-footage-youtube-film`).

## Cast stop (`/videos/<id>/cast`)
One card per person, place and thing: picture, kind, scene and, if it did not pass the check, one plain sentence why. The side column has the approval card, the style, the look and motion settings.
- A card that passed: *Change* (another candidate, or for a person a saved character) or *Redraw with a note* (only that one is drawn).
- A card that failed the check: *Redraw* or *Use it anyway*; *What was it drawn from?* shows scores, references, attempts and defects. A missing candidate blocks approval and the card says what to do; warnings do not block it.
- *Add something missing*: a person, place, thing or saved character. A name the script never mentions asks first. The director shows it in at least one shot, otherwise the Preview list says it is never seen.
- *Look* (drawn ↔ realistic redraws the cast, asks first), *Motion shot* with a motion note (the card shows the clip cost as "at most"; the exact amount is asked later), *Try the motion* (one short clip), *Draw from real references* (drawn videos), *Back to the script*.
- *Cast is good, make the video* approves and locks the settings. A human rejection draws a new derived key; the shared library is never overwritten.

## Preview stop (`/videos/<id>/preview`)
The player, a shot strip under it (weak shots carry a warning mark) and, beside them, the list of things to look at, a note box for the selected shot and the approval card. Watching is free and makes no video file: the browser draws the timeline, without the final loudness pass. A paused frame matches the render and the player's length is the video's length. A rendered video plays on the Done stop.

- **The list** is one list, worst first: shots below the 8 bar or not reviewed, frame-check failures, staging and voice findings, research claims that need a source, checks of the finished file. Three rows show; *All, {n}* opens the rest; small findings sit behind *{n} more small notes*. A row click seeks the player; *Why?* opens the score (x/10), likeness (x/10), the reasons in plain words and what the shot was meant to show.
- On a row: *Redraw this shot*, or *Leave it* (the row leaves the list; the approval bar and the scores do not change). A voice row has *Listen* and *Redo the voice*: it reads the scene again and fits the shot lengths to the new voice (plan, pictures and clips stay) and costs what a voice costs.
- The speech check starts by itself the first time the screen opens (free).
- **Note box** (*Note for shot {n}* → *Redraw this shot*). Drawing (vector) videos re-plan the whole scene with the note, so its other shots can change too; with no note and no findings the shot is only redrawn. Animated and realistic videos redraw that shot; the note is at most 300 characters.
- **Use another picture** (below the note box): *Archive* (search, with source and licence), *My library* or *Upload* → *Use in this shot*. The picture is used as it is (no cost). *Put the old one back* removes it.
- **Moving / Still** under each shot (animated and realistic only). Making a shot moving draws one clip; the price is on the button before you press it and above the approved amount it asks again. Making it still is free. A shot that shows a picture you chose cannot move.
- **Approval**: *Good as it is, make the video* starts the render. *Fix {n} weak shots at once* redraws (or re-plans) the listed shots with their findings.

The same actions outside the browser: MCP `episode_redraw` (`note` or `moving`), `episode_replan` (vector), `episode_approve`; CLI `pnpm ys episode redraw <id> --shots s1-sh1,s2-sh3 [--note "…" | --moving on|off]`. *Leave it* and *Redo the voice* exist only in Studio.

## Done stop
- Facts, player, *Download MP4*, subtitles, thumbnail, vertical Short, YouTube package (copy buttons), quality review (average score, weak frames, most common issues, lessons), script-doctor notes.
- Switches on a rendered episode: **Subtitles in the video** (`set-captions`), **Sound effects** (`set-sfx`), **Music** (`set-music`), **3D scene** (`set-world`), vertical Short (`set-short`), *Render again*. Captions/sfx/music/Short re-render without new approval and cost nothing; the 3D switch reopens the timeline, render, Short and review, removes preview approval and needs a fresh approval.
- Audit buttons: audit render, audit voice, compare style (free).

## Typical repair recipes

| Problem | Fix |
|---|---|
| A drawing looks wrong or off-model | Cast stop → Reject and redraw with a note, then re-run; for a rendered video use the preview note box |
| A shot is boring, empty or cut off | Preview stop → select the shot → note about staging → *Redraw this shot* |
| Narration wording or facts | Script stop edit before approval; after render, ask the user first, then `episode run <id> --from voice` regenerates voice and everything after it (can cost) |
| Wrong pronunciation | Pronunciation panel (pronunciation dictionary) then re-run voice |
| Subtitles/music/sfx wrong | Overview switches; free re-render |
| Render died midway | `episode run <id>` again: finished chunks resume |
| Need another style | Create a new episode in the same series; do not mutate a rendered one |

## Delete
Trash on an episode card or `episode_delete`: asks first, removes state, video, Short, thumbnail, srt, render cache, stills, sfx, music. Library drawings, shared asset cache and cost ledger stay. Refused while a job runs.

## Outputs on disk
`.data/episodes/<id>/` has `<id>.mp4`, `<id>.short.mp4`, `<id>.jpg`, `<id>.srt`, `<id>.youtube.txt`.
