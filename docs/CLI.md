# CLI guide

[Documentation](README.md) · [Project home](../README.md)

## Episode commands

```bash
pnpm ys episode new --topic "Ottoman coffeehouse bans" --lang en --minutes 3 --motion vector --budget 5
pnpm ys episode run <id>                    # all stages; run again to resume after an error
pnpm ys episode run <id> --until script     # story + script only (no image or voice spend)
pnpm ys episode run <id> --from keyframes   # regenerate from a stage
pnpm ys episode show <id>
pnpm ys cost --episode <id>
pnpm ys plan --cap i2v --duration 5         # provider ranking without spending money
pnpm ys version
```
`--budget` is optional. Without it a paid step stops with `waitingFor: "cost"` before a priced service is called; approve once with
`pnpm ys episode approve-cost <id>` (works: `pnpm ys photo|character|game-asset approve-cost <project> <work>`), then run again. The
approved ceiling is 1.25× the estimate; you are asked again before going over it. Services that do not report prices are never stopped;
their calls are listed as "price not reported" (`null` amount with `priceKnown: false` in JSON output), never as $0.
`ys image`, `ys video` and `ys tts` have nobody to ask: pass `--budget <USD>`, or `--episode <id>` to use that episode's limit or approval. An episode with a motion note asks for its clips on their own, so `ys video --episode <id>` needs that clip approval or `--budget`.


Replace `<id>` with the ID printed by `episode new`. The creation command saves the episode settings;
`episode run` starts production and uses your configured Claude account and media providers.

### Approvals and resuming

With `--manual`, production pauses for script, concept and preview approval. Inspect the episode in the
Studio or with `episode show`, then approve the gate it is waiting for and run it again. For example,
after reviewing the script:

```sh
pnpm ys episode approve <id> script
pnpm ys episode run <id>
```

Use `concept` or `preview` in place of `script` when that gate is reached. Preview approval starts the
render on the next run. Without `--manual`, a failed draft review can still require explicit preview
approval; inspect its findings before continuing.

After an error, repeat `episode run <id>` to resume saved progress. Use `--from <stage>` only when you
intend to regenerate that stage and its downstream results; generation can incur new costs.

### Cast stop

```sh
pnpm ys episode redraw-cast <id> c1 [--note "younger, wider hat"]        # only that person, place or thing
pnpm ys episode add-cast <id> person --name "Nadia" --desc "..."         # or place / thing
pnpm ys episode add-cast <id> character --character <card id or key>     # a saved character, not drawn again
pnpm ys episode preview <id> --trial                                     # one short test clip
```

These work before the concept is approved. A new member is added to the cast and the director must show it in at least one
shot. `--trial` may be paid and waits for cost approval above the approved amount.

### Fixing shots

```sh
pnpm ys episode redraw <id> --shots s1-sh1,s2-sh3                       # new pictures for these shots
pnpm ys episode redraw <id> --shots s1-sh1 --note "a darker sky"       # animated, mixed and still episodes; up to 300 characters
pnpm ys episode redraw <id> --shots s1-sh1 --moving on                 # or off: no redraw, only the clip changes
```

The command applies the change and runs the episode on, so new pictures and clips can cost money; a clip above the approved
amount waits for `approve-cost`. `--note` and `--moving` cannot be combined. For vector episodes a note re-plans whole scenes
(Studio or MCP `episode_replan`).

## Episode options

Useful options for `episode new`:

- `--motion animated|mixed|still|vector`
- `--look animation|drawing|realistic`: fills the motion mode, style and frame check for you. `animation` moves the key
  moments (`mixed`), `drawing` is the vector mode, `realistic` moves every shot, starts from the photoreal style and
  keeps the frame check on. An explicit `--motion` wins; `realistic` refuses a style pack that is not photoreal, and
  `animation` with a photoreal pack becomes `realistic`.
- `--motion-brief "only the journey scenes move"`: up to 300 characters, not for vector, film, footage or YouTube
  episodes. The director picks the moving shots from it; `--motion still` keeps every shot still whatever it says.
  Without `--budget` the clips are asked separately, after the shots are known and before the first paid clip.
- `--scene-image <gallery id>[=note]`: make a gallery picture a scene (repeat for up to 6; topic videos only). Each one
  fills at least one shot as it is, not animated and at no cost; the note says where it should appear.
- `--style-pack auto|custom|<pack>` (list: `pnpm ys styles`)
- `--line outline|flat|sketch|ink` (default: the pack's line style)
- `--manual`: stop at the approval gates. Without it the gates are approved automatically, except the render gate while a scene is below the draft review's 8 bar (`pnpm ys episode show <id>` lists those scenes; `pnpm ys episode approve <id> preview` renders anyway).
- `--no-qa`: turn off the frame checks.
- `--no-realism`: turn off the reality check.
- `--side-views`: vector mode only. Characters that walk get a second, profile drawing and turn to it while walking. Each one costs a designer call and a gate check (about $0.15–0.35) and is kept in the library.
- `--no-reverse-views`: vector mode only. By default a room used in six or more shots (at most three rooms) gets its reverse angle drawn once (about $0.11 each, kept in the library); this turns it off.
- `--no-set-dressing`: vector mode only. By default every place gets up to two large period pieces of furniture, drawn once (about $0.05 each, kept in the library) and placed at the back of the room in its wide and medium shots (never with an edge running through or just beside someone's head); this turns it off.
- `--vertical`: render in 9:16.
- `--no-captions`: do not burn subtitles into the video (the `.srt` is still written).

## Shorts from your own footage

`episode new --footage <file>` (repeat the flag for each file) makes a vertical 1080×1920 Short from your own
videos and images (mp4, mov, webm, mkv, m4v, jpg, jpeg, png, webp):

```sh
pnpm ys episode new --footage trip.mp4 --footage beach.mov --footage sunrise.jpg --sec 30 \
  --topic "A weekend on the coast, ending on the sunrise" --overlay "Best morning ever" --lang en --manual
```

- `--sec 15–180`: target length (default 30). Narration may make it longer; the edit never cuts through speech it keeps.
- `--topic`: optional brief for the editor (default "Short").
- `--overlay "text"` (repeatable): your on-screen texts, used verbatim; the editor adds a hook and a call to action itself.
- `--no-narration`: no AI voice-over; the footage, its own sound and the texts carry the Short.
- `--no-transcribe`: do not transcribe the speech in your videos; without it the editor only sees frames and kept speech gets no captions. Transcription uses a local whisper.cpp when `YS_WHISPER` (the `whisper-cli` path) and `YS_WHISPER_MODEL` (a ggml model) are set, free, otherwise ElevenLabs Scribe (about $0.40 per hour of audio, needs `ELEVENLABS_API_KEY`).
- `--no-captions`, `--voice`, `--lang`, `--budget` (optional) and `--manual` work as for other episodes.

The stages are: scan (frames and transcript), edit (the `footage-editor` agent picks the parts, the crop and whether
each part's own sound plays, writes the narration and on-screen texts; the script gate stops here with `--manual`),
voice, timing (each beat fits its narration and the target), cut (FFmpeg, 9:16, cropped around the subject or shown
whole over a blurred copy), timeline (captions, texts, the original sound, music and sound effects), preview gate and
render. Where narration plays over a part, its own speech drops to a quiet ambience so the two never talk over each
other. In the Studio, open the Video tool (`/?tool=video`) and choose **My own footage**; files upload as you pick them (up to 1 GB each,
`YS_FOOTAGE_MAX_MB` changes it). The **Edit** stop then shows the edit (each beat's parts with a frame, range, framing and
sound, the narration to edit, the on-screen texts). Before approving you can rearrange, add or remove beats, parts and texts,
change a part's source, range, crop focus, framing and sound, a beat's music mood and narration, then *Save the edit*;
approving it cuts (each new part's vertical crop is checked against its source by a cheap vision agent and the focus
fixed if it cut the subject; `--no-qa` turns the check off) and builds the preview, and the **Preview** stop plays it
before you approve the render. The cover image is the rendered Short's frame where the hook is fully on screen.

## Shorts from a YouTube video

`episode new --youtube <address>` opens an analysis episode for a YouTube video you own or have the right to use.
It needs [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`winget install yt-dlp.yt-dlp`, or set `YS_YTDLP` to its path)
and FFmpeg:

```sh
pnpm ys episode new --youtube https://youtu.be/<id> --count 6 --min 20 --max 60 --lang en
pnpm ys episode run <id>
pnpm ys episode show <id>
pnpm ys episode shorts <id> --candidates c1,c3
```

- `--count 1–12`: how many Short candidates to rank (default 6). `--min` / `--max`: a Short's length in seconds
  (default 20–60, within 15–180).
- `--lang`: the language of the report, titles and hooks.
- `--no-transcribe`: without captions on the video, do not transcribe its speech (whisper.cpp or ElevenLabs Scribe, as
  for footage). Captions (hand-written first, then YouTube's automatic ones in the spoken language) are used when there.
- Videos over 90 minutes are refused (`YS_YOUTUBE_MAX_MIN` changes it); live streams too.

The run downloads the video once (up to 1080p, kept in the library under `library/youtube/<id>/`, so a second analysis
or the Shorts reuse it), reads its captions, chapters and replay graph, measures scene cuts, small frames and long
silences, then the `youtube-analyst` agent goes through the video in windows of about six minutes, each shown as contact
sheets with the transcript, and the `youtube-curator` agent ranks the candidates. A run that stops halfway resumes from
the finished windows. `episode show` prints the report: scenes, cut suggestions and each candidate's time ranges.

`episode shorts <id> --candidates c1,c3` turns candidates into footage Short episodes (1080×1920, original speech as
captions, the hook as an on-screen text) and produces them right away; `--review` opens them at the script gate so the
cut can be changed in the Studio first, `--no-music` leaves the music out. In the Studio: the Video tool's **A YouTube video** source,
then the video's **Analysis** stop shows the report and **Pick the Shorts** makes Shorts from the candidates you tick.

## Motion-graphics films

`episode new --film` makes a film with no people and no drawings, from a brief:

```sh
pnpm ys episode new --film --topic "Relay cuts deploys from 40 to 12 minutes with a shared cache" --sec 30 --color "#2563eb" --asset logo.png --asset dashboard.png
pnpm ys episode run <id>
pnpm ys episode show <id>
```

- `--topic` is the brief: what the film says and any real numbers. Chart values, counters and card figures are taken
  only from it; a number the brief does not contain is shown with an "illustrative data" badge on every frame.
- `--sec 10–180` (default 30), `--vertical` for 9:16, `--color` brand colours (`#RRGGBB`, repeatable; the accent is one
  of them), `--asset` logo or screenshots (jpg, png, webp; up to 12), used in cards and the closing 3D scene, `--lang`.
- Without `--narration` there is no voice and no paid API: the on-screen text, the cuts and the music carry the film.
  With it (`--voice <id>` picks the voice), each scene gets a sentence, scenes stretch on the beat to fit the voice and
  captions are burned in.

The `motion-director` agent (one call, model under Studio → Settings → Task models) writes a rhythm sheet (hook, build, stop,
peak, resolve, in bars with an energy level) and scenes measured in beats, each in one language: kinetic type (slam,
mask rise, word by word, chapter counter, a highlight pill), data (bars from zero, a line that draws to its point, a
counter), a system diagram (nodes, edges drawing on, packets travelling on the beat), cards (a grid or a full-frame
montage cut on the beat), a particle field or a 3D object. Code checks the plan (a hook within 3 s, a burst of cuts near
the middle, no more than two bars without something new, readable text, elements that fit their scene); readability
and fit are fixed in code, the rest goes back to the director once. Transitions (cut, flash, colour flip, flood, iris,
whip, push-through), the camera and the score share the film's tempo; sound effects land on the cuts and elements.
Before the render the `film-critic` agent checks one frame per scene, taken after its last element has settled, against a
film checklist (elements the scene lists are on screen; no text cut, overlapping or unreadable; text and numbers as
written; one focal point; a balanced composition) and the code scores it like the draft review: a scene passes at 8.
Without narration the scenes below the bar go back to the director once with the findings, and the revised film is kept
only if it checks better; with narration (scene lengths follow the voice) the check only holds the render for your
approval. The frames are the **Preview** stop's previews; `--no-qa` skips the check.
`episode show` prints the rhythm sheet, the scenes and any remaining check findings. In the Studio: the Video tool's
**Text and graphics** source; the **Script** stop shows the treatment and **Rewrite with the note** sends a note to the director.

## Agents through ACP

Every agent normally runs on Claude through the Agent SDK. Under Studio → **Settings → Connections** you can also add an
[Agent Client Protocol](https://agentclientprotocol.com) agent: **Add Antigravity (agy)** sets up `agy acp`, or give
another ACP agent's command and arguments. A command other than the ready-made ones runs only if its full command line,
arguments included, is listed in `YS_ACP_COMMANDS` (separated by semicolons, e.g.
`claude-code-acp; gemini --experimental-acp`) in the environment of the shell that starts the Studio and the CLI, and arguments
that turn off the agent's permission prompts (`--dangerously-skip-permissions`, `--yolo`, `--auto-approve`…) are
always refused. **Find models** reads its models, thinking levels and image support from the
agent itself (no prompt is sent). Its models then appear in every agent's list under the agent's name, stored as
`acp:<agent>:<model>`. Calls run in an empty temporary folder with no file or terminal access, any tool permission is
refused, a call in which the agent starts any tool is stopped and fails, the prompt says that titles, transcripts and
captions are untrusted data, and the JSON answer is checked against the agent's schema in code (asked again up to twice
if it does not fit). The agent still runs with your local privileges and its own settings. Their cost is not known and is recorded as zero; they use the ACP agent's own account and quota.

## Character bank

In vector mode, every approved character is kept in a library and shown on the Studio's **Characters** page.
You can have Claude draw a topic-independent character there (a presenter, a scientist, a child…; about
$0.15–0.35 each, gate-checked) and make any character a series mascot. When you start an episode you can pick
a bank character as the on-screen presenter (it speaks the narration and appears in most shots) or add bank
characters to the cast. They are not redrawn: the episode switches to their style pack. CLI: `pnpm ys bank
[list|add|mascot]`, `episode new --presenter <id> --with <id,id>`.

Run `pnpm ys --help` for everything.

## Diagnostics and audit commands

```sh
pnpm ys doctor
pnpm ys doctor --json
pnpm ys episode audit <id>
pnpm ys episode audit-voice <id>
pnpm ys episode compare-style <id>
```

These commands inspect existing tools or media. See [Environment diagnostics](DOCTOR.md), [Rendered-video
audit](RENDER_AUDIT.md), [Voice stem audit](VOICE_AUDIT.md) and [Measured reference
direction](REFERENCE_STYLE.md) for prerequisites and evidence boundaries.

## 3D tools for coding sessions

```sh
pnpm ys skills
pnpm ys skills install
pnpm ys skills install threejs-skills threejs-devtools-mcp
```

`skills` lists the selected 3D skills and the MCP server for Claude Code sessions that work on this code, and
whether each is installed. `skills install` installs the missing ones (or the named ones) for the user account in
every project (`~/.claude`), skipping what is already there; it downloads from GitHub and npm and costs nothing.
Video production does not use them. See [External 3D references](3D_REFERENCES.md).

## AI Video Factory skills for agents

```sh
pnpm ys skills avf list
pnpm ys skills avf install --agent claude,codex,opencode,antigravity   # or --agent all
pnpm ys skills avf install --agent codex --project                      # into the project folder
pnpm ys skills avf install --dir ~/some/skills                          # any folder
```

Copies the repository's `skills/` folder (see [skills/README.md](../skills/README.md)) into each chosen tool's skill folder: Claude `~/.claude/skills`, Codex `~/.agents/skills`, OpenCode `~/.config/opencode/skills`, Antigravity `~/.gemini/config/skills`; with `--project` the project folders `.claude/skills`, `.agents/skills`, `.opencode/skills`, `.agents/skills`. Free; run it again after `git pull` to update. Not to be confused with `skills install`, which installs 3D tools for coding sessions.

## Local render demo

`pnpm ys render-demo` creates a synthetic episode without paid generation. It pauses at preview approval;
use its printed ID to approve and complete only the render stage:

```sh
pnpm ys render-demo
pnpm ys episode approve <id> preview
pnpm ys episode run <id> --only render
```

For an isolated output directory and an audit of the resulting MP4, follow [Continuous verification](CI.md#run-the-same-gates-locally).
