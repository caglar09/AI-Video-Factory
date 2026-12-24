---
name: avf-footage-youtube-film
description: The three non-topic video kinds in AI Video Factory: a vertical Short edited from the user's own clips/photos, Shorts mined from a YouTube video (yt-dlp analysis), and a motion-graphics film from a brief. Inputs, steps, gates, editing UI and CLI.
---

# Footage Short, YouTube analysis, motion-graphics film

All three are episodes created from the Studio video panel (`/?tool=video&source=footage|youtube|motion`; sources *My own footage*, *A YouTube video*, *Text and graphics*). They reuse voice, timeline, render, package and Short stages. Redrawing and shot re-create are off for them.

## 1. Short from your footage (`kind=footage`)

Always 1080×1920. Inputs: up to 20 videos/images (mp4, mov, webm, mkv, m4v, jpg, jpeg, png, webp; ≤1 GB each), optional brief, up to 8 on-screen texts (60 chars each, used verbatim; the editor adds hook and CTA itself), length 15–180 s (default 30), language, voice, budget; switches: AI narration, transcribe speech, burned-in subtitles, music, sfx.

Steps: **scan** (2–12 frames per video, ≤40 in total; word-timed transcript via local whisper.cpp if `YS_WHISPER`+`YS_WHISPER_MODEL`, else ElevenLabs Scribe ≈ $0.40/h) → **edit** (`footage-editor` agent sees frames + transcript: beats of 1–4 parts with source range, crop focus, `cover`/`contain` framing, sound original/ambient/mute; narration; texts) → ✋ **script gate** → voice → timing (fits target; never cuts through kept speech; narration beats duck original speech to ambient) → **cut** (FFmpeg, 9:16; a cheap vision agent checks each new part's crop and re-cuts if the subject is cut, one round) → timeline → ✋ **preview gate** → render + package (cover = a frame from the Short itself).

Edit stop (`/videos/<id>/edit`): one row per scene (frame, narration). Click a row or *Parts (n)* to open its part strip: start and end handles plus number fields (in/out, or image length), framing (focus and `cover`/`contain`), sound (silent sources locked), source, move left/right, remove. Scenes reorder by dragging or the arrow buttons; scene mood, add/remove scenes and parts; on-screen texts (kind, place, scene) in the side column. Edits stay local until *Save the edit* and lock *Edit is fine, preview it*; approving runs straight to the preview gate.

```sh
pnpm ys episode new --footage trip.mp4 --footage sunrise.jpg --sec 30 --topic "brief" --overlay "Best morning ever" --lang en --manual
```
Flags: `--no-narration --no-transcribe --no-captions --no-qa --voice --budget(5)`.

## 2. Shorts from a YouTube video (`kind=youtube`)

For videos the user owns or has rights to (the form requires a rights checkbox). Needs `yt-dlp` (`YS_YTDLP`) and FFmpeg; ≤90 min (`YS_YOUTUBE_MAX_MIN`), no live streams. Inputs: URL, note, candidates 1–12 (6), min/max Short length (20/60, within 15–180), language of report, transcribe switch, captions/music/sfx for Shorts.

Run: download once (kept in library) → captions (hand-written first, never machine translations) or STT → scene cuts, frames, silences → `youtube-analyst` per ~6 min window (contact sheets + words + replay-graph heatmap + chapters) → `youtube-curator` ranks → edges snapped to word boundaries. No gates and no render. Interrupted runs resume from finished windows.

Result is the **Analysis** stop (`/videos/<id>/analysis`): ranked candidates (hook, score, YouTube time links), scene log (energy/quality), cut suggestions. Tick candidates → **Make Shorts (N)** on the *Pick the Shorts* stop (`/videos/<id>/shorts`): each becomes a footage Short episode (original speech as captions, hook as text, own approval before render; with *Let me check the edits first* (`--review`) it stops at the Edit stop). Pressing the button again after a failed start continues the same Shorts instead of creating duplicates; a deleted Short makes its candidate selectable again. The *Add music* box starts from the analysis setting and overrides it either way (CLI: `--no-music` turns it off, without it the analysis setting applies; each CLI call creates new Shorts).

```sh
pnpm ys episode new --youtube https://youtu.be/<id> --count 6 --min 20 --max 60 --lang en
pnpm ys episode run <id>
pnpm ys episode show <id>
pnpm ys episode shorts <id> --candidates c1,c3 [--review] [--no-music]
```
Models for analyst/curator are set in Settings → Task models (under a task's *Expert* list); an ACP agent (e.g. `agy`) makes them free.

## 3. Motion-graphics film (`kind=motion`)

No people, no drawings. Inputs: **brief** (the only source of figures; any number not in the brief gets an "illustrative data" badge), length 10–180 s (30), 16:9 or 9:16, language, up to 6 brand colours (accent is one of them), up to 12 logo/screenshots (jpg/png/webp), narration off by default (then no voice and no paid API), music, sfx.

The `motion-director` agent writes the whole film as JSON in one call (bpm 88–140; rhythm sheet hook/build/stop/peak/resolve; scenes in beats, each a single language: kinetic type, data, diagram, grid/montage, field, object; transitions cut/flash/flip/flood/iris/whip/push; camera still/push/pull/drift/punch). Code never runs model code. Code normalizes (readable text, fit, palette contrast 4.5:1) and lints rhythm; findings go back to the director once. ✋ Script stop (`/videos/<id>/script`): one row per scene (frame, on-screen text, seconds, pace Fast/Medium/Slow), findings as plain sentences, colours, rhythm chart under *Rhythm and tempo*; **Rewrite with the note** sends a note to the director. Then timing, timeline, score and sfx, per-scene preview frames scored by `film-critic` (pass at 8; below-bar scenes revised once if narration is off), ✋ preview gate, render, package, Short from a 16:9 film.

```sh
pnpm ys episode new --film --topic "brief with real numbers" --sec 30 --color "#2563eb" --asset logo.png [--vertical] [--narration --voice <id>]
pnpm ys episode run <id>
```
Writing a good brief: say what the film claims, give exact figures with units, name sections (problem, solution, proof, call to action), list brand colours. Fixture without agents: `pnpm motion:film`.

## Which one to pick

| User has… | Use |
|---|---|
| Raw clips/photos and wants a vertical edit | Footage Short |
| A long YouTube video | YouTube analysis, then make Shorts |
| Only a message and some numbers/logo | Motion-graphics film |
| A subject to explain with illustration and voice | `avf-video-from-topic` |
