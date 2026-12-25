---
name: avf-video-review-and-fix
description: Inspect, approve, repair, re-render and publish an AI Video Factory episode: the gates, the preview screen with its list of weak shots, re-creating shots with a note, redrawing, another picture for a shot, moving or still shots, switching captions/sfx/music/3D, replaying, outputs, deleting.
---

# Review, fix and publish an episode

Open `/videos/<id>`: it goes to the current stop, and the card above it says what is running or waiting. The stops are Script, Cast, Preview and Done; *Details and log* holds cost, time and activity.

## Script stop
- Edit each scene's narration (editor per scene; *Undo* takes back the last saved edit). Press a scene row for its *Source* card (paste a link, *Add*; a changed sentence turns it yellow); a row says how many of its claims have no source and the card marks each (informs only, approval is not blocked); *Rewrite from sources* re-writes the script from them (Claude usage, reopens approvals).
- *Write the script* if there is none; *Script is good, go to the cast* approves; *Reopen the script* takes the approval back while the cast is not approved.
- Footage and film episodes show their own edit/treatment here (see `avf-footage-youtube-film`).

## Cast stop (`/videos/<id>/cast`)
One card per person, place and thing: picture, kind, scene and, if it did not pass the check, one plain sentence why. The side column has the approval card, the style, the look and motion settings.
- A card that passed: *Change* (another candidate, or for a person a saved character) or *Redraw with a note* (only that one is drawn).
- A card that failed the check: *Redraw* or *Use it anyway*; *What was it drawn from?* shows scores, references, attempts and defects. A missing candidate blocks approval and the card says what to do; warnings do not block it.
- *Add something missing*: a person, place, thing or saved character. A name the script never mentions asks first. The director shows it in at least one shot, otherwise the Preview list says it is never seen.
- *Look* (drawn ↔ realistic redraws the cast, asks first), *How should it move?* (*All*, *Key moments*, *None*) with a motion note (the card shows the clip cost as "at most"; the exact amount is asked later), *Try the motion* (one short clip), *Draw from real references* (drawn videos), *Back to the script*.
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

## Done stop (`/videos/<id>/done`)
- Player with a *Video* / *Vertical Short* switch and *Download video*, *Vertical Short* (or *Make a Short*), *Cover image*, *Subtitles*, *Share text*. *Ready for YouTube* has copy buttons (title, description, tags, Short title) and chapter buttons that seek the player.
- **Final check** (one line under the player): the finished file is measured by itself the first time the screen opens (free). Each finding is a time button that seeks. *Details* opens the full measurements (*Audit again*, report download), the style comparison (own style) and the quality issues. Averages, weak frames, lessons, script-doctor notes, times and sources are on **Details and log**.
- **Small change**: captions, music, and for drawing videos sound effects and 3D scene. Flip any number, then *Apply changes* once: one job, one re-render. Captions/music/sfx re-render without new approval and cost nothing; the 3D switch reopens the timeline, render, Short and review and needs a new preview approval. A Short cannot be turned off here (CLI/API `set-short`).
- **Fonts** (Preview and Done): the *Font* row shows the heading and caption fonts and why they were picked. *Change* picks others and the plain or bold caption look; voice and drawings stay. On Done the change joins *Apply changes* (one re-render, free); on Preview it shows in the player at once. An empty choice returns to the style's default; MCP `episode_set_options` `fontChoice` keeps what it omits. The cover image is not redrawn.
- *{n} shots did not come out moving* → *Try again* (draws those clips again; paid above the approved amount only after you approve).
- **Change the voice** (also on Script, Edit, Film and Preview): pick service, model and voice and listen to a sample made from the video's first sentence. Before voicing, only the choice is saved. On a planned video, finished ones included, *Apply* reads every scene again and the timings follow the new voice; drawings and shots stay, the preview needs a new approval and no render starts before it. The earlier video and its voice are kept. For a finished drawn or realistic video (not footage or film) *Copy with the new voice* instead leaves it alone and opens a copy with the same script, cast, shots and drawings (the voice is paid work of the copy). A chosen service is never swapped for another: if it fails, the job stops and you choose again. CLI `episode voice` and MCP `episode_set_voice` change the video in place; use `--copy` or `copy: true` to create a copy. Samples only in Studio. Switching back to an already produced voice is free: CLI `episode use-voice <id> <version>`; MCP `episode_use_voice` does the same. CLI `episode versions`, `restore-version`, `pin-version`, `unpin-version` and MCP `episode_versions`, `episode_restore_version`, `episode_pin_version`, `episode_unpin_version` manage saved versions. Preview and Done show **Voices**, **Versions** and **Videos**: listen to a voice with its saved draft, switch for free, view or restore a version, pin up to three, and watch or download retained MP4s and Shorts. A stale voice explains why it cannot be used.
- **A change that fails or is not produced yet:** the Preview stop keeps playing the last working draft (the Done stop keeps the last video) with a card: *Retry* / *Resume* continues, *Give up* goes back to it without producing anything (spent money does not come back, the render needs approval again). The kept draft cannot be approved. CLI `episode discard-change`, MCP `episode_discard_change`.
- **What next?**: *New video with the same character* (video panel filled in, topic empty), a new episode of the series or *Make this a series*, and *Take a picture from the video* (saves the current frame to the Library, linked to the video and its second; free).

## Typical repair recipes

| Problem | Fix |
|---|---|
| A drawing looks wrong or off-model | Cast stop → *Redraw with a note*; for a rendered video use the preview note box |
| A shot is boring, empty or cut off | Preview stop → select the shot → note about staging → *Redraw this shot* |
| Narration wording or facts | Script stop edit before approval; after render, ask the user first, then `episode run <id> --from voice` regenerates voice and everything after it (can cost) |
| Wrong pronunciation | Script stop: the *Reads as* line under the scene (or select the word, *Fix how it's read*), *Save*, then *Redo the voice*. Preview or Done: press the word under the player; *Redo the voice* to update in place; after rendering, *Copy with the new reading* is also available for supported videos |
| Subtitles/music/sfx wrong | Done stop → Small change → Apply; free re-render |
| Render died midway | `episode run <id>` again: finished chunks resume |
| Need another style | Create a new episode in the same series; do not mutate a rendered one |

## Delete
*Delete* in a card's menu (Studio feed, Library, project page) or `episode_delete`: asks first, removes state, video, Short, thumbnail, srt, render cache, stills, sfx, music. Library drawings, shared asset cache and cost ledger stay. Refused while a job runs.

## Outputs on disk
Each render and Short has its own folder, `.data/episodes/<id>/renders/<export>/`: `<id>.mp4` (with `<id>.srt`, `<id>.jpg`, `<id>.youtube.txt`) or `<id>.short.mp4`. Earlier folders are kept until the video is deleted. Videos made before this have the files directly in `.data/episodes/<id>/`. Do not guess paths: MCP `episode_outputs` returns the current ones, CLI `episode show` prints the video.
