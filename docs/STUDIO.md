# Studio guide

[Documentation](README.md) · [Project home](../README.md)

## Start and access

```bash
pnpm studio                   # development: http://localhost:3100
pnpm studio:build && pnpm studio:start   # production build, same port
```

The Studio has no login, so it listens on this machine only (`127.0.0.1`) and answers only requests addressed
to `localhost`, `127.0.0.1` or `[::1]`. To open it from another device on a network you trust, start Next.js
on the other interface yourself and name the address the browser will use (comma-separated, set in the shell
that starts the Studio):

```sh
YS_STUDIO_HOSTS=192.168.1.20 pnpm --filter @ys/studio exec next dev -p 3100 -H 0.0.0.0
```

For PowerShell, set the variable before starting Next.js:

```powershell
$env:YS_STUDIO_HOSTS = "192.168.1.20"
pnpm --filter @ys/studio exec next dev -p 3100 -H 0.0.0.0
```

Anyone who can reach that address can start paid jobs and delete videos.

## Where things are

The top menu has **Studio**, **Projects**, **Characters**, **Library**, **Jobs** (with counters for running,
waiting and failed jobs), **Settings** and the TR/EN switch.

| Screen | Address | What you do there |
|---|---|---|
| Studio | `/` | Pick a tool (video, photo, character, game asset, 3D model) and follow the job feed |
| Video | `/videos/<id>` | Take one video through its stops |
| Result | `/library/<item>` | One output: download it, use it in a video, approve a 3D model or a game asset |
| Library | `/library` | Every output, finished video and character; search, filter, link to projects, download as ZIP, delete videos |
| Jobs | `/jobs` | What is waiting for you, running or done; retry, try another model, read logs |
| Characters | `/characters` | Character cards, set-up steps and approval |
| Projects | `/projects` | Group productions and set project defaults |
| Settings | `/settings/…` | Connections, task models, MCP, pricing, costs, rules, lessons, developer tools |

Old addresses (`/create/…`, `/videos`, `/episodes/<id>`, `/gallery`, `/models`, `/pricing` and others)
redirect to the screens above.

## Make something

The **Studio** rail opens one panel per tool (`/?tool=video`, `photo`, `character`, `game-asset`, `model3d`)
beside the feed. The video panel has four sources: a topic, your own footage, a YouTube video, or text and
graphics. A project is optional. The button or the line under it shows the estimated cost; a service that does
not report a price is named as such, never as $0. Without a spending limit, a priced step stops and asks once
before it calls the service.

The feed holds the newest jobs, filtered by *All*, *Running*, *Waiting for approval* and *Done*. Each card has
one main button (stop, resume, retry, read the script, open the video and so on) and a menu to download,
rename, add to a project, make one like it or delete.

## A video

A video is a row of stops; `/videos/<id>` opens the current one. The card above the stop says what is running
(with *Stop*), asks for a spending approval, or explains an error. *Details and log* lists every step with its
time, model and cost, the cost table, the attempts and the technical log.

| Kind | Stops |
|---|---|
| From a topic | Script, Cast, Preview, Done |
| From your footage | Edit, Preview, Done |
| Motion-graphics film | Script, Preview, Done |
| YouTube video | Analysis, Pick the Shorts |

### Script

Read and edit each scene's text in place: *Save* keeps a change, *Undo* takes back the last saved one. Add a
source link to a sentence, fix how a word is read, rewrite with a note or rewrite from the sources. *Script is
good, go to the cast* approves; *Reopen the script* takes the approval back while the cast is not approved.

### Cast

One card per person, place and thing, with the reason in one sentence when a drawing did not pass the check.
Change or redraw a card, use a failed one anyway, or add something that is missing. The look and the motion
setting are chosen here. *Cast is good, make the video* approves and starts voice-over, shot plan, pictures and
timeline.

### Preview

Production stops here before the render. The player draws the timeline in the browser, so watching costs
nothing and makes no file. A paused frame matches the render; the audio lacks the final loudness pass, and
playback is smooth only in the production build (`pnpm studio:build && pnpm studio:start`).

Beside the player is one list of things to look at, worst first: shots below the 8 bar or not reviewed, voice
and staging findings, claims without a source and checks of the file. *Why?* explains a score. For a row or a
selected shot you can:

- *Redraw this shot*, with a note if you want (in a drawing video the whole scene is planned again);
- *Leave it*, which removes the row from the list and changes no score;
- *Redo the voice* for a voice finding;
- use another picture from the archive, your library or your computer;
- make a shot moving or still (animated and realistic videos; a new clip is priced first).

*Good as it is, make the video* starts the render. *Fix N weak shots at once* redraws the listed shots first.

### Done

Player with a *Video* / *Vertical Short* switch and downloads for the video, the Short, the cover image, the
subtitles and the share text; YouTube title, description, chapters and tags with copy buttons. A free final
check measures the finished file. *Small change* switches captions, music, sound effects or the 3D scene and
applies them in one job (captions, music and effects need no new approval). *What next?* starts a related video
or saves a frame to the Library. A Short is picked from the best 20–60 seconds and rendered locally as 9:16.

## Delete

Delete a video from its card in the Studio feed, the Library, a project or a work page. It asks first, then
removes the video's state, video, Short, thumbnail, subtitles, render cache, review frames, sound effects and
music. Drawings in the library, the shared generation cache and the cost ledger stay. A video with a running
job cannot be deleted until the job stops.

## On-screen text

On-screen text follows one layout: place, date and event lines sit in a fixed info card at the top-left, and
name tags stay next to their person, all in one typeface and one plate style. The card never covers a face, a
name tag or the text on a screen or board: when people or a board stand in the top corners it moves to the
other corner or into the gap between them, and it keeps that place for the whole shot.

## Settings

- **Connections:** AI services, keys, local tools and this computer's limits.
- **Task models:** the model and fallbacks for each step; one agent's own model under *Expert*.
- **MCP:** register this app with coding agents and test the server.
- **Pricing**, **Costs:** provider prices and the spend ledger.
- **Rules**, **Lessons:** the quality constants and the learned rule book.
- **Developer tools:** installs the selected 3D skills and MCP server for Claude Code sessions that work on this
  code. See [External 3D references](3D_REFERENCES.md).

When a newer release exists, Settings carries a dot and its menu shows the update command.

Heavy work runs in a separate CLI process, not in the Studio server, so CLI runs also appear live in the
Studio.

## Editorial and quality tools

See the [documentation index](README.md#editing-and-quality) for narration edits, claim sources, pronunciation
dictionaries, render/voice audits and export-specific review decisions.
