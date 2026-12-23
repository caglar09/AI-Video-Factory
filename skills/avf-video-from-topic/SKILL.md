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

## Studio form (Create → Video → *Video from a topic*, `/create/video`)

The form is a five-step wizard with *Back* and *Next* (step buttons at the top also work; every value is kept across steps): **1 Topic** (topic is required, series, platform preset), **2 Look** (the four motion modes, opening on *Fully animated* (realistic video); style pack, style hint and line style sit under the collapsed *Appearance and style options*), **3 Characters** (three paths: *Choose automatically* (default), *Pick from my characters*, *Create a new character* (opens `/characters?new=1`; the form's text is kept in the browser and restored when you come back, because a realistic look needs image generation that happens on the Characters page)), **4 Voice and length** (language, minutes, narrator voice, quality tier), **5 Summary** (topic, look, characters, language and length; collapsed *Model settings (advanced)* and *Budget and checks*; the *Write the script* button only appears here). Characters you do not pick on step 3 are not sent. A cost panel on the right updates live (per mode and per stage). Previewing an estimate starts nothing.

| Field | Notes |
|---|---|
| Topic (required) | Be concrete: subject, angle, audience. Real people, places and objects are drawn from online references |
| Series | Picking an existing series copies the previous episode's settings and offers the series' characters first. Recent-series buttons apply settings only |
| Platform preset (when created through the video work flow) | YouTube 16:9; YouTube Shorts / Instagram Reels / TikTok 9:16 (vertical, captions on, extra Short off) |
| Style (CLI: style pack) | *Automatic* (cheap agent picks from 64 styles by topic), a style from the gallery, or *Custom* (art director designs from the style hint). The style fixes palette, drawing rules, line shape and a texture (paper, halftone, grain…). Same-style episodes can reuse each other's characters |
| Style hint | Optional free text, e.g. "Ghibli-style watercolor" |
| Line shape (advanced) | outline, flat, sketch, ink (vector only; default = the style's own) |
| Bank characters | One presenter + up to 5 cast (vector). They are not redrawn and force their style. Series mascots join automatically |
| Characters with a realistic look | Raster modes only, up to 4: they join the cast and become references in every frame. A character whose realistic look is only a draft (not approved) can be used if it has at least a front view; the form shows a warning because the character may vary between frames. Approval is optional |
| Language | tr, en, es, pt-BR, de, fr, ar, hi, ja, id. Narration follows it |
| Length | 1–20 min (default 3) |
| Narrator voice | ElevenLabs voices (George, Brian, Daniel, Alice, Matilda) or Gemini TTS (cheapest, timings estimated then aligned to the audio). Local macOS `say` if `YS_TTS_LOCAL=say` |
| Quality tier | ultra (cheapest), economy (default), standard, premium; ranks media providers |
| Budget cap ($) | Paid image/voice/video only. Production stops at the cap |
| Vertical (9:16) | 1080×1920 canvas |
| Burn subtitles | Off still writes `<id>.srt` |
| Frame check (QA) | Draft and final review; also the identity check |
| Reality check | Keep drawings faithful to online references; off = only recognisability is required (stylised stories) |
| Music / Sound effects / Vertical Short | Free, synthesized in code. SFX are vector-only |
| Vector extras | Side view when walking (~$0.15–0.35 per character), reverse angle of rooms used ≥6 times (~$0.11 per room, max 3), set dressing (≤2 big period pieces per place, ~$0.05 each), 3D scene (experimental) |

Submit button: **Write the script**. It starts only the story and script stages.

## Stages and what they do

1. **style**: pack picked (agent) or custom art direction.
2. **story**: research and story skeleton (with online sources where it helps).
3. **script**: screenwriter + script doctor write narration per scene. Numbers/names rules: digits in the language's convention, foreign names kept original; the voice stage respells for pronunciation (e.g. Turkish "C++" → "si pılas pılas") while captions keep the written form.
4. ✋ **Script approval.** Edit narration per scene in place first (Script stop, `/videos/<id>/script`); *Rewrite with the note* rewrites from the current text with a note, the *Language* select rewrites in another language (both ask first when hand edits would be lost), *Rewrite with sources* is under *Sources, pronunciation and voice check*; approval can be revoked with *Reopen the script* until the cast is approved. If a rewrite or language change stops halfway, the old text can't be approved: continue the writing first, then approve the new script.
5. **cast**: casting agent picks people/places/objects. Reuses approved library characters in the same style. Devices are objects; acting robots/mascots with limbs are people.
6. **concept**: every character, place and prop is drawn then goes through the **quality gate**: planner studies references → blind reviewer says what it sees → gate scores recognisability, fidelity (and `limbs` for characters). Failures are redrawn with the defect list; key props get one simpler retry; a still-failing object is dropped and its scenes are replanned. For real people a likeness sheet (face shape, brows, hair, build, hex colours) is measured once from photos.
7. ✋ **Concept approval.** The Cast stop shows each drawing with scores, references, defects, drawing plan; actions: *Use anyway*, *Reject and redraw*, *Redraw with a note*, *Generate new candidates*, *Use from library*, *Generate test frames with selections*.
8. **voice**: TTS per scene, word timings (provider timestamps or aligned from audio silences), pronunciation respelling.
9. **shots**: director splits scenes into shots (who stands where, gesture, expression, camera, on-screen text, optional screen content, speech bubbles, map/flag/formula recipes). Code then fixes staging (physics of gestures, framing, name tags on first appearance, shot-size variety).
10. **keyframes**: vector: draw props/backgrounds not yet drawn, then animation lint → replans scenes with defects; draft frame review. Raster: generate images.
11. **clips** (mixed/animated): AI video per shot. Clip identity check for characters with a realistic look.
12. **timeline**: assemble visuals, voice, captions, music, sfx, transitions. 
13. ✋ **Preview approval** (Preview stop). Draft review scores every frame against a checklist: score = 10 − 3 per major failure − 1 per minor; a scene passes at **8**. Below-bar scenes are replanned up to 3 rounds; remaining below-bar scenes block the render until you approve anyway.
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

`--look animation|drawing|realistic` fills motion, style and frame check in one step (animation = `mixed`, drawing = `vector`, realistic = `animated` with the photoreal style and the frame check on); an explicit `--motion` wins, realistic refuses a style pack that is not photoreal, and animation with a photoreal pack becomes realistic (every shot moves unless `--motion` says otherwise). `--motion-brief "only the journey scenes move, slow"` (up to 300 characters, not for `vector`) lets the director choose the moving shots; it cannot turn motion on in `still`. With a note and no `--budget`, the run stops once more before the first paid clip, with the real number of moving shots (`episode show` prints it, `approve-cost` continues).

Options: `--look`, `--motion-brief`, `--tier`, `--clips`, `--style`, `--style-pack`, `--line`, `--voice`, `--vertical`, `--series`, `--presenter <bankId>`, `--with <ids>`, `--card <charIds>`, `--side-views`, `--world`, `--no-captions`, `--no-qa`, `--no-realism`, `--no-reverse-views`, `--no-set-dressing`, `--manual`. Stage names: style story script voice shots keyframes clips timeline render. Without `--manual` the CLI auto-approves script and concept; the preview gate still waits if any scene is below 8.

## Good practice

- Start with `--manual` (or Studio) and `run --until script`: reading the script is free of media cost.
- Keep the topic specific; add a style hint rather than a pack when unsure; check the style gallery for samples.
- For a series, reuse the same pack, presenter and voice.
- Raise budget only for raster modes; vector spend is mostly agent usage.
- Leave Reality check on for real people and objects.
- After approvals, long runs (3–30 min of render for a 3-min episode; hours for 14 min) should be monitored through the Details and log page, not restarted.
