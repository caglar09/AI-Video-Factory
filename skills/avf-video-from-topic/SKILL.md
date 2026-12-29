---
name: avf-video-from-topic
description: Make a narrated, illustrated video from a topic with AI Video Factory (Studio form or CLI). Every field and switch, the four motion modes, styles, characters, costs, the 14 stages, and what each stage produces.
---

# Episode from a topic

The main product: a narrated video on any subject, 16:9 or 9:16, with script, voice-over, drawn or generated pictures, music, effects, subtitles, a thumbnail, a YouTube package and a vertical Short.

## Choose the motion mode first (it drives cost and look)

| Mode | `--motion` | How it looks | Paid APIs |
|---|---|---|---|
| **Vector drawing (agent only)** | `vector` | A Claude agent draws characters, places and props as SVG; code rigs and animates them (gestures, lip sync, camera, transitions). Most controllable, no image or video API | none for pictures; TTS only |
| **Living stills + effects** | `still` (default if `--clips` is 0) | Generated images with Ken Burns motion and ambience layers (rain, fog, dust, light) | image API |
| **Mixed** | `mixed` (`--clips 0.2` = 20 % clips) | Stills plus AI video clips on key moments | image + video API |
| **Fully animated** | `animated` | An AI clip for every shot | image + video API |

Default to **vector** unless the user wants photoreal pictures. Vector-only features: line shape, side views, reverse angles, set dressing, 3D scene, bank characters. Raster-only: characters with a realistic look (`--card`).

## Studio panel (`/?tool=video`)

The video panel opens beside the job feed (`/create/video`, `/tools/video` and `/episodes/new` redirect there). Four sources share one draft: *A topic*, *My own footage*, *A YouTube video*, *Text and graphics*. For a topic the visible rows are: what to tell, length (1, 3, 5 or 10 min), look (*Animated*, *Drawn*, *Realistic*), moving shots with an optional note, people, *Use your own picture as a scene*, style; everything else is under *Advanced*. *Animated* opens with *Key moments*, *Realistic* with *All*; *Drawn* has no moving-shots row. The clip amount is written on its own line and the total, time and breakdown sit under the button; a priced service that is not connected is said before you start. Text stays in the browser as a draft per project. After starting, a card joins the feed. An estimate starts nothing.

Address fields (used once): `project`, `source` (`topic`, `footage`, `youtube`, `motion`, `dialogue` with optional `seriesId`; old `kind` works too), `example=1`, `characterId` / `characters` / `pick` (character or drawing ids), `ref` / `refs` (gallery picture ids; scenes of the video, or footage files when `source=footage`), `series`, `from=<video id>` (same settings and people, no topic or note), `again=<work id>&project=<id>` (everything, like the old form's retry).

| Field | Notes |
|---|---|
| Topic (required) | Be concrete: subject, angle, audience. Real people, places and objects are drawn from online references |
| Series | Typing an existing series name copies the last episode's settings (they win over the project's); a drawn series also brings its characters |
| Where it will be published | YouTube 16:9; YouTube Shorts / Instagram Reels / TikTok 9:16 (vertical, captions on, extra Short off) |
| Style (CLI: style pack) | *Automatic* (cheap agent picks from 77 styles by topic), a style from the gallery, or *Custom* (art director designs from the style hint). The style fixes palette, drawing rules, line shape and a texture (paper, halftone, grain…). Same-style episodes can reuse each other's characters |
| Style hint | Optional free text, e.g. "Ghibli-style watercolor" |
| Line shape (advanced) | outline, flat, sketch, ink (vector only; default = the style's own) |
| People, *Drawn* | Characters that have a drawing: a narrator (*Who narrates?*) + up to 5 others. They are not redrawn and bring their style; drawings in different styles can't be mixed. Series mascots join automatically |
| Pictures as scenes | Up to 6 gallery pictures, each with an optional "where should it appear?" note. Each fills at least one shot exactly as it is: not animated, not checked, no cost. CLI `--scene-image <gallery id>[=note]` (repeatable), MCP `episode_create.sceneImages`. In the shot list a picture can be put into or removed from one shot (episode actions `use-image {shotId, itemId}`, `remove-image {shotId}`) |
| Moving shots | *All*, *Key moments* (share under *Advanced*, default 20 %; CLI `--clips`, MCP `aiClipRatio`) or *None*; the note says which shots move and how, up to 300 characters |
| People, *Animated* and *Realistic* | Up to 4 characters with a realistic look: they join the cast and become references in every frame. A character whose realistic look is only a draft (not approved) can be used if it has at least a front view; the panel shows a warning because the character may vary between frames. Approval is optional |
| Language | tr, en, es, pt-BR, de, fr, ar, hi, ja, id. Narration follows it |
| Length | 1–20 min (panel default 1, CLI default 3) |
| Narrator voice | ElevenLabs voices (George, Brian, Daniel, Alice, Matilda) or Gemini TTS (cheapest, timings estimated then aligned to the audio). Local macOS `say` if `YS_TTS_LOCAL=say`. With VoysLity connected, choose it as the voice's service (or first under Task models → Narrator voice); on a video's voice change, a dialogue speaker or a series cast, pick from *Choose from the voice list* or type the voice ID |
| Fonts | The planner picks a heading and a caption font (Google Fonts catalogue; a series keeps them). To choose: Studio *Change* on the *Font* row, CLI `--heading-font`, `--caption-font`, `--caption-look plain\|bold`, MCP `fontChoice`; only catalogue names are accepted |
| Quality tier | ultra (cheapest), economy (default), standard, premium; ranks media providers |
| Budget cap ($) | Paid image/voice/video only. Production stops at the cap |
| Vertical (9:16) | 1080×1920 canvas |
| Burn subtitles | Off still writes `<id>.srt` |
| Frame check (QA) | Draft and final review; also the identity check. Always on for *Realistic* and when a character is picked |
| Reality check | Keep drawings faithful to online references; off = only recognisability is required (stylised stories) |
| Music / Sound effects / Vertical Short | Free, synthesized in code. SFX are vector-only |
| Vector extras | Side view when walking (~$0.15–0.35 per character), reverse angle of rooms used ≥6 times (~$0.11 per room, max 3), set dressing (≤2 big period pieces per place, ~$0.05 each), 3D scene (experimental) |

Submit button: **Write the script**. It starts only the story and script stages.

## Stages and what they do

1. **style**: pack picked (agent) or custom art direction.
2. **story**: research and story skeleton (with online sources where it helps).
3. **script**: screenwriter + script doctor write narration per scene. Numbers/names rules: digits in the language's convention, foreign names kept original; the voice stage respells for pronunciation (e.g. Turkish "C++" → "si pılas pılas") while captions keep the written form.
4. ✋ **Script approval.** Edit narration per scene in place first (Script stop, `/videos/<id>/script`); *Rewrite with the note* rewrites from the current text with a note, the *Language* select rewrites in another language (both ask first when hand edits would be lost), *Rewrite from sources* is under the note card once a source has an excerpt. Each scene row also has a *Reads as* line (click a word, or select text and *Fix how it's read*: spoken form, *Listen*, *In this video* / *In every video*) and its sources (press the row: *Source* card, paste a link and *Add*; the page is never fetched); approval can be revoked with *Reopen the script* until the cast is approved. If a rewrite or language change stops halfway, the old text can't be approved: continue the writing first, then approve the new script.
5. **cast**: casting agent picks people/places/objects. Reuses approved library characters in the same style. Devices are objects; acting robots/mascots with limbs are people.
6. **concept**: every character, place and prop is drawn then goes through the **quality gate**: planner studies references → blind reviewer says what it sees → gate scores recognisability, fidelity (and `limbs` for characters; for places the floor must read as a floor). Failures are redrawn with the defect list; key props get one simpler retry; a still-failing object is dropped and its scenes are replanned. For real people a likeness sheet (face shape, brows, hair, build, hex colours) is measured once from photos.
7. ✋ **Concept approval.** The Cast stop shows one card per person, place and thing: *Change*, *Redraw with a note*, *Use it anyway*, *Add something missing*, *Try the motion*; approve with *Cast is good, make the video* (details in `avf-video-review-and-fix`).
8. **voice**: TTS per scene, word timings (provider timestamps or aligned from audio silences), pronunciation respelling.
9. **shots**: director splits scenes into shots (who stands where, gesture, expression, camera, on-screen text, optional screen content, speech bubbles, map/flag/formula recipes). Code then fixes staging (physics of gestures, framing, name tags on first appearance, shot-size variety).
10. **keyframes**: vector: draw props/backgrounds not yet drawn, then animation lint → replans scenes with defects; draft frame review. Raster: generate images.
11. **clips** (mixed/animated): AI video per shot. Clip identity check for characters with a realistic look.
12. **timeline**: assemble visuals, voice, captions, music, sfx, transitions. 
13. ✋ **Preview approval** (Preview stop). Draft review scores every frame against a checklist: score = 10 − 3 per major failure − 1 per minor; a scene passes at **8**. Below-bar scenes are replanned up to 3 rounds; remaining below-bar scenes block the render until you approve anyway. The stop lists the weak shots with *Why?*, *Redraw this shot* and *Leave it* (see `avf-video-review-and-fix`).
14. **render**: Remotion in headless Chrome with chunk cache (resumes after crash), loudnorm to −14 LUFS. One render per machine at a time.
15. **package**: YouTube title, description with chapters (first at 0:00, ≥10 s apart, ≥3), tags, thumbnail text, 1280×720 thumbnail.
16. **short**: best 20–60 s as 9:16 (skipped for vertical episodes).
17. **review**: final frame review → lessons ledger (rules later episodes follow).

## CLI

```sh
pnpm ys episode new --topic "Ottoman coffeehouse bans" --lang en --minutes 3 --motion vector --budget 5 --manual
pnpm ys episode run <id> --until script      # script only, no media spend
pnpm ys episode show <id>
pnpm ys episode approve <id> script          # then: pnpm ys episode run <id>
pnpm ys episode approve <id> concept
pnpm ys episode approve <id> preview
pnpm ys episode run <id>                     # resumes; --from <stage> regenerates downstream (can cost)
```

`--look animation|drawing|realistic` fills motion, style and frame check in one step (animation = `mixed`, drawing = `vector`, realistic = `animated` with the photoreal style and the frame check on); an explicit `--motion` wins, realistic refuses a style pack that is not photoreal, and animation with a photoreal pack becomes realistic (every shot moves unless `--motion` says otherwise). `--motion-brief "only the journey scenes move, slow"` (up to 300 characters, not for `vector`) lets the director choose the moving shots; it cannot turn motion on in `still`. With a note and no `--budget`, the run stops once more before the first paid clip, with the real number of moving shots (`episode show` prints it, `approve-cost` continues). A clip service that reports no price is asked the same way; the question says the price is not reported.

Options: `--look`, `--motion-brief`, `--tier`, `--clips`, `--style`, `--style-pack`, `--line`, `--voice`, `--vertical`, `--series`, `--presenter <bankId>`, `--with <ids>`, `--card <charIds>`, `--side-views`, `--world`, `--heading-font`, `--caption-font`, `--caption-look`, `--no-captions`, `--no-qa`, `--no-realism`, `--no-reverse-views`, `--no-set-dressing`, `--manual`. Stage names: style story script voice shots keyframes clips timeline render. Without `--manual` the CLI auto-approves script and concept; the preview gate still waits if any scene is below 8.

## Dialogue video (ready lines, 1–4 speakers)

For content that is already written: the lines are used word for word, no agent rewrites them. Drawn videos only. The picture follows the lines: speakers in frame (all, close-up, split screen, card with speaker, or full-screen text), listeners look at the speaker in their resting pose. Optional `elements` (card, strip, list, label) are drawn with your exact words.

Use Studio (the Video tool's *Dialogue* source, `/?tool=video&source=dialogue[&seriesId=<id>]`: paste or type `Name: words` lines, pick 1–4 speakers from a series or the library), the CLI or MCP `episode_create` with `dialogue`. Before approval the Script stop edits lines, a line's speaker and producer note, the voice per speaker (only that speaker's lines are read again) and the on-screen elements.

A **series** (`/series`, `ys series`, MCP `series_*`; format in `avf-cli-and-mcp`) keeps cast, voices, look, language, aspect, setting, sound switches and pace; each episode gets a copy (`--series <series>` / `seriesId`), so changing the series never changes an episode.

```json
{
  "topic": "Morning chat",
  "lang": "en",
  "speakers": [
    { "name": "Ada", "character": "<bank id>" },
    { "name": "Narrator", "voice": { "providerId": "<tts provider id>", "voiceId": "<voice id>" } }
  ],
  "lines": [
    { "speaker": "Ada", "text": "Did you see this?", "note": "for the producer only" },
    { "speaker": "Narrator", "text": "She had not." }
  ]
}
```

- `character` is a bank character (`bank list`, at least 6 characters of the id); leave it out for an off-screen narrator, who then needs `voice`.
- Without `voice`, the character's default voice for the video's language is used (`bank voice`). If there is none, creation fails: ask the user which voice, never pick one.
- With one speaker, `speaker` may be left out of the lines. `scenes: [{ location?, lines }]` splits the dialogue into scenes; `lines` alone is one scene.
- Optional `elements`: `[{"text":"Exact text", "kind":"card", "items":["First"], "speaker":"Ada", "scene":"s1", "line":"l1", "note":"producer only"}]`. Kinds: `card`, `strip`, `list`, `label`; kind, items and references are optional; `speaker` accepts the speaker name or ID. IDs `e1…` are assigned by the application; scene and line IDs follow input order across scenes. Text and items are kept exactly. Notes are private. They are drawn with the style's palette and line, in the free area of the shot: each appears once (at its line or scene if given), long enough to read, never over a face or the captions. The director only picks the kind (when open), shot and moment; with `speaker` the element shows who owns it. Limit: 100 elements, 1000 characters per text or item, 20 items per element.
- Limits: 4 speakers, 40 scenes, 200 lines, 1000 characters per line. The video's length follows the lines (`--minutes` is not read).
- `pnpm ys episode new --dialogue dialogue.json [--topic …] [--lang en] [--manual]`, then `episode run <id>`.
- A speaker's voice: `episode voice <id> <service> [--voice <voice id>] --speaker sp1`. Only that speaker's lines are read again. Edit a line with MCP `episode_edit_narration` (`lineId`), or in Studio.

## Good practice

- Start with `--manual` (or Studio) and `run --until script`: reading the script is free of media cost.
- Keep the topic specific; add a style hint rather than a pack when unsure; check the style gallery for samples.
- For a series, reuse the same pack, presenter and voice.
- Raise budget only for raster modes; vector spend is mostly agent usage.
- Leave Reality check on for real people and objects.
- After approvals, long runs (3–30 min of render for a 3-min episode; hours for 14 min) should be monitored through the Details and log page, not restarted.
