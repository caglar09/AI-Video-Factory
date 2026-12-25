# Changelog

Releases are cut with `pnpm release`. The Studio marks **Settings** with a dot when a newer GitHub release exists.

## Unreleased

- **Dialogue videos (first step).** A drawn video can be made from a ready dialogue of 1 to 4 speakers, each a bank character or an off-screen narrator with its own voice; the lines are used word for word. Each line is voiced on its own (changing one line or one voice reads only those lines again, and a failing voice is never swapped for another), lines are brought to the same loudness and joined, only the speaker's mouth moves while the others turn to them, and captions change with the speaker. CLI `episode new --dialogue`, `episode voice --speaker`; MCP `episode_create` `dialogue`, `episode_set_voice` `speaker`, `episode_edit_narration` `lineId`. The Studio's Script stop shows and edits the lines; there is no creation form yet.
- **Bring your own character into the bank.** `bank import` takes a ready rigged SVG through the sanitizer and the quality gate, and `bank voice` gives a character a default voice per language.
- **Photo, game asset and character guards.** A tool panel waits for a picture that is still uploading before it sends the job. A photo resumed while a candidate waits for its likeness score picks the same result as an uninterrupted run, with no extra draw. Game asset approval counts only for the pictures the screen showed (else 409; CLI and MCP approve the current list). Production reads only the gallery records of its own work. Deleting a character and writing its identity card wait for each other; the card goes with the character and a leftover card is not served or approved.
- Seeking in the Studio player reads only the requested bytes from the store (local and S3) instead of the whole clip.
- A failed local write (full disk, too many open files) no longer leaves a temporary file behind, and the original error is reported.
- **The media cache keeps both results of a concurrent generation.** The cache index is merged with the current record when it is written, so two providers finishing the same request no longer drop each other's entry. If the index cannot be written, the paid result is still returned (and logged) instead of failing the item.
- **Agent spend of a failed model is no longer lost.** When a backup model answers, or every model fails, the cost of each tried model is added to the total once and written to the ledger under that model. It still does not count against the media budget.
- **A failing model is no longer tried again as its own backup.** When an agent has its own model and that model is also in the task's order, it is removed from the backups; Settings → Task models shows the same list.
- **MCP no longer starts one video twice.** Two `episode_run` (or work run) calls arriving together for the same item now open one process; the other is told it is busy.
- **A film re-rendered after turning subtitles on or off no longer keeps silent scenes in the old layout.** Cached parts of a motion film are now redrawn when subtitles or the language change.
- **Two renders can no longer start at once after a crash.** When a render process died and left its lock behind, two waiting jobs could both take it over. Now exactly one does.
- **An approval now counts only for what you saw.** Script, cast and preview approval check that the content has not changed since the screen was drawn; if it has, nothing is written and you are asked to look again (your own saved edits are not counted against you). A spending approval is refused when the question changed, even if the amount is the same (other service, shots or stage). A 3D model is approved only if the model on screen is still the current one. CLI `episode approve … --seen`, MCP `episode_approve` `seen` and `work_approve` `fileKey` are optional: without them the current record is approved, as before.
- **One failed read no longer drops a picture from the gallery for good.** When the gallery list is rebuilt and a record cannot be read, the rebuild now stops with a message and nothing is saved; the next visit tries again. Before, the list was saved without that record and it stayed out of the gallery, its search and its counts although the file was still there. A damaged record is still skipped (and written to the log), so it cannot lock the whole gallery.
- **A retry after a lost answer no longer opens a second job.** The photo, character, game asset and 3D model panels send one request id per submission. When the answer is lost (network drop, proxy error) and you press the button again without changing anything, the server returns the first job instead of creating and starting another one. A changed input, or a new submission after a successful one, is a new job. The id lives in the open panel, so it is not kept across a reload.
- **An old settings tab no longer overwrites newer model settings.** Settings → Task models now saves and undoes against the version it read. When the setting changed in the meantime (another tab, MCP), nothing is written, the screen loads the current setting and says the change was not saved, so paid backups switched off elsewhere stay off. `PUT /api/settings/routing` and `PUT /api/settings/models` now require the `x-settings-revision` header and answer 409 otherwise.
- **Protect jobs and paid retries from stale state.** Bulk deletion rechecks each job under its lock and reports jobs that began running or waiting for approval. CLI episode approvals and selections use the same locked, versioned state update as Studio. An explicit `--retry-unknown` clears a paid-request hold only when that item is actually sent again; rejected requests, unrelated items and cached results keep their holds.
- Paid or unpriced job-specific media fallbacks now obey the paid-fallback switch, even when a pinned primary is disconnected. An OpenAI-compatible image download failure holds the paid request as an unknown result and records its estimated charge. Long-lived workers refresh their provider connections for each job.

- **Switch back to a voice you already made, at no cost.** The voices produced for a video are kept, and the engine can switch the whole video to one of them without calling a voice service or an agent: shot lengths, subtitles, sound effects and music follow that voice, the preview plays at once, and a render starts only when you approve it. Switching back to the voice of an earlier video brings that video back when nothing else changed. A voice made before the narration, a pronunciation or the shot plan changed is marked out of date and is not applied. A video can also go back to an earlier version as a whole, and up to 3 versions can be pinned so they are never pruned. **Change the voice** now works on a finished video in place (every MP4 and the old voice are kept); copying with the new voice stays as a second button. Preview and Done now show Voices, Versions and Videos tabs. A ready voice can be heard with its saved draft and switched without TTS; versions can be viewed, restored or pinned, and saved MP4s and Shorts watched or downloaded. CLI and MCP expose the same version operations; voice changes work in place, with copying as an explicit option.
- **Earlier versions and videos are no longer overwritten.** Every render and Short is written to its own folder (`.data/episodes/<id>/renders/<…>/`, with its subtitles and source files), so an earlier MP4 stays on disk and keeps playing until the video is deleted. When the voice, the drawings, the plan or a text of a draft changes, the previous draft is recorded as a version: the last 10 are kept, and the voice, sound and picture files they use are not removed. **Give up** and the Versions tab use them. Old MP4s take disk space. A new Short that fails now keeps the previous one, and the Done stop says when a Short belongs to the previous video. Videos made before this version keep their files where they are and get no invented history.
- **A voice service that only speaks MP3 now works.** An OpenAI-compatible connection still asks for WAV first; when the server refuses that format (HTTP 400/422), the same request is sent once more as MP3 and the service is remembered until Studio restarts. No other error is retried. A format refusal no longer suggests entering a voice name, and provider errors no longer end in a double full stop.
- **A failed change no longer takes the preview away.** When a change to a finished draft (another voice, an edited narration, a redraw, a sound or music switch) has not produced a new draft yet, the last working one is kept and still plays on the Preview stop, with a card saying what happened. **Retry** continues the production; **Give up** goes back to the previous draft, or the previous video, without producing anything (money already spent does not come back, and a render still needs approval). A draft kept this way cannot be approved or rendered. A new draft is published only when it is complete, and a render that fails no longer overwrites the last MP4 or its subtitle file. CLI `episode discard-change`, MCP `episode_discard_change` (`episode_show` reports `keptDraft`). Videos changed before this version have no kept draft.
- **The frame check knows what the drawn objects are.** The story check is now told the names and descriptions of the objects drawn in a frame (not the set pieces or ordinary furniture), so a thing shown before the story tells it is caught even when it looks generic.
- **Floors must read as floors.** New backgrounds draw a rug or mat flat on the ground, and the quality check fails a place whose floor shapes stand upright like panels or doors. Characters and objects are not asked. Pictures already in the library are not redrawn or checked again.
- **Claims without a source are marked on the Script stop.** A scene shows how many of its claims have no source, and the *Source* card marks each one. It only informs: approval is not blocked and no text is removed. The screenwriter and the script doctor now list claims even when no research was supplied (the same call, no extra cost).
- **The frame check judges a drawn frame against the story, not against the director's plan.** A second cheap vision call now reads what has been told before the frame, during it and not yet, with the place it draws (frame review costs about 1.7× as much); what the picture check already failed still fails. A thing shown before the story tells it, a scene still set in a place the story has left (a new check, *left behind*), a speech bubble on a hat or turban, and a narrated action that is nowhere in the picture now count against the frame, so more scenes can fall below 8 and be planned again. The screenwriter, the script doctor and the director are told what the drawings can act out and what to use for the rest (sleeping, riding, writing while walking). A newly drawn horse or vehicle faces the way it travels, a small object handed to a pointing character is held at chest height, and the mouth follows the reading of a word the voice says differently.
- **Change the voice of a video.** The video screen has a **Change the voice** section: pick service, model and voice (or type the voice name where a service gives no list) and listen to a short sample of the video's own sentence, with the price shown first. Before voicing, only the choice is saved. On a planned video every scene is read again while drawings and shots stay and the timings follow the new voice. A finished video changes in place; a separate copy can also keep its shot plan and drawings. The chosen service is used for the whole video and never swapped for another; if it fails, the job stops and says so. An OpenAI-compatible connection now uses the voice chosen for a video instead of its saved `ttsVoice`. CLI `episode voice`, MCP `episode_set_voice`.
- **The preview player no longer loses the background in development mode.** A shot with particles (dust, snow, sparks) could be covered by an empty layer when Studio ran with `pnpm studio` in development. Production Studio and rendered videos were not affected. A particle layer whose WebGL context is lost now stays transparent.
- **Drawn videos follow the narration more closely.** After you edit a scene's narration in a way that changes what it says, the old visual plan is no longer given to the director. On-screen text waits for the word it shows (a text whose word comes only in a later scene is dropped). Subtitle pages end with the sentence and never run into the next scene. A speech bubble stays clear of turbans and hats. A person placed on a horse or a cart walks beside it for the whole shot instead of sitting on the ground while it leaves. A small object the character points at no longer hangs in mid-air: it is in their hand, and one that cannot be taken is reported in the checks. Videos made earlier get the subtitle and text changes when their timeline is built again.
- **A character keeps the look you chose.** A new character work that names no style now uses the style saved on the character, a custom style included, and the first style chosen for a character without one is saved on it. After the photo look confirmation, a drawn character's drawing is sent to the image service as the identity reference for the main picture (drawing and realistic alike), and the confirmation names the service and price that will really be used, or says that no service takes references. The photo and game asset panels preselect the picked character's style, a drawn character without a photo look links to that step, and the Character panel opened from an old job starts with "drawing" selected. A video that is not a drawn video now says that a series' drawn character is left out (Studio, job log, CLI, MCP). In realistic video, a photo card no longer gets the character's drawing style in the frame prompt; frames of an unfinished video drawn from now on follow this. Jobs made before this version run as before.
- **A service with no known price is no longer called without asking.** Photo, character, game asset and video jobs (images, speech, transcription, clips) stop before the first call, name the service and say the price is unknown; a written budget does not count as approval, since it cannot hold an unknown price. One approval covers the named services for that job; another such service asks again. An OpenAI-compatible connection with no billing information now counts as "Price not reported"; one set to free stays free. CLI raw calls take `--allow-unpriced <provider-id>`.
- **A rejected character drawing can be seen and used.** When the quality check turns a drawn-video character down, its card shows the picture instead of an empty box, and **Open** goes to a page with the picture, the scores and the checker's notes. **Use it anyway** adds it to the character bank as accepted by a person; **Fix with a note** redraws it from the last drawing and its faults (a note is optional). Drawings rejected before this version are listed too, without reasons. The quality limits are unchanged.
- **Example pictures now reach the character drawing.** With only *Drawn video* on, the added pictures were dropped. They are now used as inspiration (clothes, colours, headwear, mood): the written description wins, and the drawing is never marked down for not looking like them. For a real person, the web references still define the face and build.
- **The character form keeps its step models together.** Under **Advanced**, the models that plan, draw, check and describe the pictures now sit next to each other, and each says which step it covers and that an empty one uses the model of its task in Settings → Task models. The planning and drawing models still show only for the drawn video.
- **Claude errors say what went wrong.** A failed agent call showed "details hidden; see the job's raw process output", and there was nothing more to see. Claude Code's own `API Error:` line (for example `Connection refused … (ECONNREFUSED)`, or an HTTP error) is now shown in the job log and the CLI, with keys, tokens and address credentials masked; other unrecognised text stays hidden. When the API cannot be reached and `ANTHROPIC_BASE_URL` is set (in `.env`, the shell or Studio), the line names that address (host and port only), since a gateway that is not running there stops every Claude call.
- **The Studio feed can be filtered by content type.** Next to the project selector, **Type** shows all jobs or only video, photo, character, game asset or 3D model ones. It works together with the project and the status filter, looks through all jobs before the newest-60 limit, and stays in the address (`/?type=photo`), so it survives a reload and Back.
- **3D models have a picture on their cards, and feed cards are clickable.** The Studio feed, Library, project page and project covers showed an empty box or plain text for a 3D model. They now show a still picture, drawn once on the server (no WebGL in the list, no model call) and saved; models made earlier get theirs the first time they are listed. Pressing anywhere on a feed card opens its page (the same place as **Open**); the card's buttons and menu work as before.
- **The Claude model list now comes from your own Claude Code.** It was asked from the Claude Code bundled inside the Agent SDK, which is older than the installed one, so new models (Opus 5.6, Sonnet 5.6) were missing. Studio now asks the `claude` on `PATH` (or `~/.local/bin`) and falls back to the bundled one; the Agent SDK is updated to 0.3.358, and the built-in fallback list has the 5.6 models. Default models are unchanged (restart Studio or press **Refresh all models** to update the list). A saved Claude model that is not in the list is no longer shown as "not connected".
- **Unfinished jobs can be deleted where you see them.** In the Studio feed every card except a running one now has **⋯ → Delete** (failed, stopped and waiting cards had no menu), the video page has **Delete video** while the video is not finished, the character drawing page offers to delete a failed or stopped job, and the Jobs screen can also delete a single job that waits for approval. A running job has to be stopped first. The confirmation says what goes: a video goes with all its files; for other jobs the job record goes and the pictures and models stay in the Library (a game asset also loses the atlas files in its work folder).
- Jobs shows the live process log of a character bank drawing (it showed nothing). A fallback model is no longer rejected for agents such as `asset-planner:character`, and the retry and fallback log lines carry the HTTP status and the reason.
- Preview and Done: the current subtitle line is shown as words under the player; pressing one fixes how it is read. The voice can be redone in place (with the estimate shown); a finished video can also be copied with the new reading.
- Studio: the tool panel, modal windows, pop-up lists and the style and library pickers no longer show a scrollbar of their own; they still scroll by wheel, trackpad, touch and keyboard. The page scrollbar is unchanged.
- **New Studio interface.** The menu is now Studio, Projects, Characters, Library, Jobs and Settings. **Studio** (`/`) holds the five tools (video, photo, character, game asset, 3D model) beside one feed of jobs; a video is a row of stops (Script, Cast, Preview, Done) with *Details and log*; the **Library** lists every output and finished video; **Jobs** shows progress, errors and logs; a project is a grid with its defaults; **Settings** has Connections, Task models, MCP, Pricing, Costs, Rules, Lessons and Developer tools. Removed: the old dashboard, the **+ Create** pages and their forms, the separate videos list, the episode page with its tabs, the global running-jobs strip and the header update banner (a dot on Settings and the settings menu show a new version). Old addresses (`/create/…`, `/videos`, `/episodes/<id>`, `/gallery`, `/models`, `/pricing`, project tabs and others) redirect permanently. Entries below that name those screens describe the interface at the time.
- Studio: a project card counts characters rather than character pictures, a stopped row on the project page says why in one plain sentence, a long description on the character page starts collapsed, and a few accessibility gaps on the job and cost pages are closed.
- A video with a motion note now asks for approval before generating clips from a service that reports no price (only the trial clip asked before).
- MCP `work_create` also accepts `maxCostUsd` as the spending limit of photo and character works (it was silently dropped and the call then failed with "a spending limit is required").

- **Run `pnpm db:migrate` before using this version with `LEDGER=db`** (migration `0002_demonic_sheva_callister.sql` adds `cost_entries.price_known`); without it a paid call is made but its cost cannot be recorded, so the budget does not grow.
- Spending approval: a paid call now needs a spending limit or a one-time approval of the shown estimate (Studio and CLI; MCP keeps requiring a limit). A service that does not report a price is shown as "price not reported", never as $0. An OpenAI-compatible service marked "paid" without an image, speech or video price is kept but stays off until you enter the price or choose "Price not reported".

- Follow-ups from the PR 64 review: a realistic-look image retried with one reference after the fallback call no longer goes back to the pinned t2i provider; two requests for the same character that arrive together can no longer both start a job (a short per-character lock; Studio, MCP and the CLI `character` commands take a per-character run lock before the check and release it when the job ends), a realistic-look image whose draws are used up now says so and points to starting a new job instead of ending silently with the old error, the video form's draft also keeps the drawn-video switches (sound effects, reverse angles, set dressing, 3D), model choices, the chosen look/provider, custom style and picked characters, the summary step shows the budget you just typed, double clicks open one game-asset job, the Jobs tabs keep their last counts while a filter loads, deleting a job from a character page closes its log, a failed character drawing links to the character's page (or opens the drawn-look form filled with the failed attempt's fields), and the English "Pack onto one sheet (atlas)" step, the last user-facing old names in README/skills (code names in parentheses stay) and an unused string were fixed.
- One follow-up pass over the PR 58–63 reviews (all six PRs were merged first): the model picker's add row is last and refuses duplicates, a rejected character image no longer comes back from the cache, a draft look can be used in realistic video with a warning but photo and game assets need an approved one (game-asset form lists unapproved characters with the reason), a second character job for the same character is refused while one runs (also on retry), a character form with an image-only or text-only provider no longer fails with 400 (the other step falls back to automatic with a warning), the character page watches a running job after a reload, shows the real error, refreshes itself and drops the project/budget fields on the create form, saving a character always opens its page (with a notice if the example photo could not be added), the video form keeps what you typed after a rejected request, validates earlier steps on Enter and keeps a 30-minute draft with all its options (and a *Start over* button), double clicks no longer open two jobs in the photo, 3D, footage, YouTube and film forms, *Resume* in the photo form says it only updates the budget and offers *Start as a new job*, photo input errors are translated, an unreadable work lock counts as running only when a stage is open, remaining old names are replaced in READMEs and CLI help, deleting a video or job takes the run lock, deletes the state file last, only treats "episode not found" as already deleted and treats an unreadable episode lock by the 15-minute rule, a work that was deleted cannot be rewritten by a late run, the Jobs board keeps the panel on its first job, drops stale lists on a filter change, shows *Show more* below the list and a note at the limit, times out slow requests, a user-cancelled character drawing is not listed as an error, the scan cache is per language and times out, activity lines show plain agent names, a failed character drawing counts in the home page's error count, and its Jobs link opens the Characters page on the drawn look form.
- Photo, game asset, 3D model and footage Short forms show a plain-language step strip (e.g. "Describe the object → Rotate and inspect → Approve → GLB") and put the model choice after the fields, just before the button, like the new video form. Photo reference choices now show a thumbnail next to the name.
- New video form is a five-step wizard (Topic, Look, Characters, Voice and length, Summary) with Back/Next, a summary before the button and the model lists under "Model settings (advanced)". It opens on the fully animated (realistic) look, as before for the topic form. Characters have three plain paths: choose automatically (default), pick from my characters, or create a new one (the form text is kept and restored on return). A draft (unapproved) realistic look can now be used in a realistic video (needs at least a front view; the form warns that the character may vary); `err.card.notReady` now means "no realistic look images yet".
- Character page: the realistic look section now shows the live activity log of the running job (with an "Open log" link to the job page), and a character with no front view yet says "Not ready for animation" with what to do.
- Character page: the Characters page is the library only, with a **New character** button for the create form; saving a character opens its own page, which now has the **Realistic look** section with *Generate* and the optional *Approve* (a draft look can be used in realistic video with a warning, but photo and game-asset work need it approved; the generate and approve buttons were missing after the create form was moved); a gallery photo has *Make a character from this*, which adds it as the character's example photo. Skills updated.
- More review follow-ups: photo and 3D forms keep what you typed when the server rejects the request, locking the look without a style shows a translated message, remaining old names (style/pack, "Agents and models", identity card) are replaced in Studio, CLI help, MCP text and both READMEs, the job summary shows plain agent names, a failed character drawing is titled "Character drawing (drawn look)" in Jobs.
- Follow-ups from the PR 55/57 reviews: an unreadable work lock no longer makes finished, failed or draft jobs look "Running"/"Stopped" (only a job with an open stage counts as running; an unreadable video lock counts as not running, also on the job page and usage list), the Jobs-hub lock test now exercises the video branch and finished/failed jobs, `err.bank.noPack` says "ready-made style", and two skills use "realistic look".
- Provider cards now pick chat, image, video and speech models with one search-and-pick box (chosen models shown as chips, arrow keys and Enter work, a typed name that is not in the list can be added, and a name left unadded blocks Save with a warning instead of vanishing). The speech voice (`ttsVoice`) is now optional: when empty no `voice` is sent and the server picks the model's default, a provider defined in `YS_OPENAI_PROVIDERS` with speech enabled and no voice used to be skipped entirely (chat and images too) with a warning, and now loads, with a free one tried for narration before Gemini; a 400/422 with an empty voice keeps the real error and adds a hint to fill the voice field. Changing the voice no longer reuses cached audio made with the old one (`cacheSalt`; an empty voice and a missing voice are told apart, and the voice stage logs when a voice setting changed). Audio cached before this version is not reused, so voicing the same text again may be billed once.
- Delete failed, stopped and old jobs: on **Jobs** tick failed, stopped or draft jobs (or "select everything that can be deleted") and delete them in one request (`DELETE /api/jobs/hub`, up to 200, a result per job; the question names videos, whose files go too, and atlas files). Every job also has **Delete job** in its detail, in the project job list and on its page (`DELETE /api/projects/[id]/works/[workId]`). Running jobs are refused (409); a video job takes its episode with it; gallery and library outputs stay; an automatic project goes only when it is still automatic, empty and has no gallery output. The job lock is held while deleting and `state.json` goes last, so an interrupted delete can be retried. Skills updated.
- Follow-ups to the clearer names and menu: the prompt stage of a photo work now uses the model picked in the form; picking *Automatic* again clears a model choice (no empty model reaches the server) in the photo, 3D, video and character forms; the model picker names roles in plain words and shows how many choices were made in its closed title; the *Videos* menu entry is highlighted on video pages (not *Home*) and the drawer menu opens below 1280 px; the leftover old names (identity card, style pack, video drawing, line style) are replaced in messages, errors, the CLI help and skills; the menu and page name for models is the same ("Models and providers"); line shapes in the character bank use plain names.
- Jobs hub follow-ups: *Show more* past the first 200 jobs; a filter change cancels the old request and the panel follows the first job of the new list until you pick one; the scan in progress is shared and the 2 s cache starts when it ends; a failed character-bank drawing job shows up as an error (no log link when a job has none); an unreadable lock file no longer makes a job "Stalled" and one bad lock cannot take down the home page; an old failed episode summary without its error is rebuilt from the source; the English filter names match the status chips.
- Clearer names and menu for first-time users: the character's two looks are now "Realistic look" (was identity card) and "Drawn look" (was video drawing), the reference photos are "Example photos", "Style pack" is "Style", the line style is marked advanced; the main menu reads Home, Projects, Videos, Characters, Library, and Rules, Lessons and Developer tools sit under an "Advanced" group in Settings; model pickers are collapsed under "Model settings (advanced)" and show each agent by its plain task name.
- Jobs hub: a new **Jobs** page (`/jobs`, `GET /api/jobs/hub`) lists every job of every kind (and videos not yet in a project) with a plain-language status (running, waiting for you, stuck or failed, done), a filter, and for the selected job what it is doing, why it stopped and its latest events with links to the job and its full log. A header counter on every page shows how many jobs are running, waiting for you or stuck and opens the page. Browser-operator and troubleshooting skills updated. The hub filters by Draft too (not started, left half done, or its video was deleted), cuts the list to 200 only after filtering and says so, shows a video's failure reason from the episode, lists the character-bank drawing job, keeps the selected job's details when the filter changes, polls without overlapping requests and survives one unreadable lock file.
- Studio fixes from the interface review (22 Dec): a work whose process died (stage started, no running job, no live lock) shows "Stalled" at once instead of "Draft" for 15 minutes; "Open work" on a character job opens its log page, whose title is the character's name; a character page lists its own generation jobs (with status and a log link) apart from "Used in"; the photo form lists characters whose identity card is not approved as unavailable (with a link) instead of dropping them silently; a gallery photo sent to the footage form is added once; library cards show the identity-card front when there is no video drawing; the vector video hint no longer claims "cheapest" (the estimate decides); identity-card generation sends no more references than the first routed image model accepts.
- Identity-card characters in realistic videos (raster modes): pick ready cards in the new-episode form (or `--card`, MCP `cardCharacters`), per-shot card references within each image model's limit (`capabilities.i2iMaxRefs`, sheet fallback, 1024 px JPEG, no-watermark prompt), an `identity-checker` agent that scores frames and clips against the card (redraw up to twice, drifted clips fall back to the still), style lock from the card, a **Photoreal cinematic** style pack, an `identity` step in the video task flow, and reference plan plus identity scores in the shot panel.

- ACP agents no longer retry a call that can never succeed. Errors such as Codex's `model_not_found` ("not supported when using Codex with a ChatGPT account") are permanent and go straight to the fallback model; the transient check also no longer matches `5xx` inside longer numbers (a log timestamp made that error look temporary and cost two pointless retries). After "Refresh all models", saved agent or task-routing choices that are no longer in a CLI's list are removed and named in a warning.
- Codex model discovery now trusts the account's own list. The `codex-acp` bridge reports models the signed-in ChatGPT account cannot use (`gpt-6.1-terra` failed with `model_not_found`), so when Codex's `models_cache.json` has visible models they replace the bridge's list; without the cache the bridge's list is used as before. Models only in the cache stay marked unverified.
- Character bank and style-sample drawing now read the panel settings (task routing, saved agent models and OpenAI-compatible connections such as OmniRoute) like episodes do; before, `bank add` saw no connections, answered "connection not defined/enabled" and fell back to the Claude process (ECONNREFUSED). A model chosen for a single job now wins over the saved settings, and a blank `YS_MODEL_*` value counts as unset.
- Running jobs of every tool (video, photo, character, game asset, 3D, footage, YouTube, motion, bank) are listed in a strip under the header, survive a page refresh and can be cancelled (`GET /api/jobs`, `POST /api/jobs/cancel`). Cancelling now stops the whole process group (tsx, node and agent children), not only the first process. The character bank form shows the last step and a Cancel button.
- Agent pickers' "Auto (…)" label now shows the model that will really run: it follows the `YS_MODEL_CREATIVE/FAST/CHEAP` tier variables (it showed the built-in Claude default before), and a bare model name that only an OpenAI-compatible connection offers (e.g. `cx/gpt-…` set as a tier model) is sent to that connection instead of the Claude Code process, which failed with "Connection refused".
- Model lists of the CLI agents are no longer frozen in code. When Studio starts it fetches each CLI's current models once in the background (Claude Code through the Agent SDK's `supportedModels()`, Codex and Antigravity through their ACP sessions; no prompt is sent, no quota is spent) and keeps the result with its time (`settings/claude-models.json`, `refreshedAt` on each ACP agent). Settings → Agents shows each CLI's status and a **Refresh all models** button (`POST /api/settings/models/refresh`). If a CLI cannot list models (not installed, not signed in, timeout) its last known list is kept and the reason is shown; Claude falls back to the built-in list until the first successful fetch. Newer `claude-…` ids are accepted in model choices. Set `YS_MODEL_REFRESH=0` to skip the startup fetch. A choice whose model disappeared from the CLI is dropped on the next refresh.
- OpenAI-compatible connections can now list several image, video and speech models (the first is the default, the rest are `t2iMore`/`videoMore`/`ttsMore`), picked from the discovered list with the same grouped picker as chat models. Each becomes its own model in the catalog, so task routing and the tool forms can use different ones by cost; the connection's price applies to all of them. The task routing "details and terms" now open full width under the row.
- Moving OmniRoute to one connection now also moves its saved key (copied on the server, never sent to the browser), and once a connection covers the same address the old OmniRoute card is hidden. The chat models a server reports (often hundreds) are shown in a collapsible, searchable list grouped by prefix (`auto/`, `cc/`, `claude/`…), with group select/clear and the chosen models listed at the top.
- Settings → Models is now a three-step flow: **1. Providers** (one card per provider with status, type, test/discover and an edit area for addresses, keys and agents), **2. Model catalog** (one searchable table of every model from every provider, filterable by capability and provider, with server model discovery), **3. Task routing**. Task routing and the per-job pickers in the tool forms (video, photo, character, game asset…) now choose only from the catalog, grouped by provider name (`GET /api/settings/catalog`, `@ys/core/model-catalog`). The old connection cards live under "Add and edit providers".
- New **Task routing** tab in Settings → Models: every step of every tool is shown with a plain-language name and explanation (and a glossary for terms such as `t2i` or `i2i_multiref`), and you pick one main model plus up to two ordered fallbacks per task. Text/agent tasks fall back along that list when a call fails; media tasks (image, image-from-examples, speech, transcription, clip) use it as the provider order. Paid fallbacks are off by default and need a per-task switch. A model picked for a single agent still wins over its task; the old agent list moved to a "Connections and agent details" tab. Stored in `settings/routing.json`; `GET/PUT /api/settings/routing`.
- Every tool's creation form (video, photo, character, game asset, 3D model, footage, YouTube, motion film) now lists its steps with the model each one will use, where it comes from (this job, agent choice, task, default) and whether it is free, subscription or paid; steps done by local code say so.
- OpenAI-compatible connections can offer image-from-examples (`i2i`, `POST /v1/images/edits`), so OmniRoute no longer needs its own legacy settings. When a connection covers the same server, the legacy `OMNIROUTE_*` adapters are skipped instead of registering the same model twice, and the Configuration center offers a one-click move to a single connection.

- OpenAI-compatible providers (including OmniRoute) can now generate video (`POST /v1/videos/generations`, text-to-video and image-to-video, instant or polled jobs) next to images and speech; the OmniRoute template enables all of them.

## v0.7.8 (2026-11-29)

- In 3D scenes the moving camera no longer cuts a standing person at the ankles or shins when the flat frame showed their feet; when a push-in or crane would, the camera slides sideways or orbits instead.
- Speech and thought bubbles keep clear of the object a person holds up, a floating object and the shot's key object.

## v0.7.7 (2026-11-28)

- A person placed on a podium, stage, platform or pedestal now stands on it instead of sitting, so a winner on the victory podium no longer looks smaller than the crowd behind.
- Crowd members who would show only as a sliver at the edge of the frame are left out, instead of being cut by the frame edge.

## v0.7.6 (2026-11-28)

- Crowds and floating 3D illustrations in a 3D scene move with the room as the camera slides or pushes in, instead of staying put while the room moves.
- 3D scenes have depth of field like flat ones: in a close shot the room, the crowd and drawings away from the subject soften with their distance.

## v0.7.5 (2026-11-28)

- 3D scenes keep the episode's own art style: people and objects stand in the 3D room as their own drawings and the moving camera gives the depth, so toy-like 3D figures and plain one-colour chairs and desks no longer stand among engraved or flat drawings. People become 3D figures, and desks, chairs and laptops are built in 3D, only in a 3D-style pack (soft 3D, clay, vinyl toy, low-poly). A person typing at a drawn laptop keeps their hands on its keys.
- A finished vector episode can be switched to a 3D scene from its overview, next to the sound-effects switch. The script, voice and drawings stay; the timeline, render, Short and final review are redone, and the render waits until you have played the 3D version and approved it (episodes made from the CLI without `--manual` approve themselves as before). The thumbnail stays flat until the publishing package is made again.

## v0.7.4 (2026-11-28)

- The camera move in a 3D scene follows what the shot shows: it pushes in on the object a close-up is about, orbits slowly around a face or two people talking, slides alongside someone walking and rises over a place without people. In 3D episodes the director can also choose the move for each shot (orbit, push in, pull out, slide, rise, lower).

## v0.7.3 (2026-11-28)

- The room in a 3D scene continues beyond the edges of its drawing, in the drawing's own wall and floor colours, so the camera can orbit, slide and crane in wide shots too instead of only pushing in. Over the existing episodes every shot now moves, and all but 46 of 2452 get their chosen move at full size.

## v0.7.2 (2026-11-28)

- The camera in a 3D scene keeps moving in nearly every shot: when its chosen move would show the edge of the room's drawing (most wide shots), it slowly pushes in from the planned frame instead of standing still. Over the existing episodes the camera now stands still in 3 of 2452 shots instead of 739.

## v0.7.1 (2026-11-28)

- 3D scenes keep the magnifier inset: the circle stays in place and its pointer follows the object as the camera moves, so small narrated objects stay readable and the screen of a laptop someone is typing at shows in the inset.
- The frame check knows a 3D scene's look (3D figures beside flat drawn objects, the projected room, the moving camera, a laptop facing its typist) and no longer counts it as a defect; a drawn object that floats, cuts through a person or hides a face is still reported.
- A person sitting behind a low table no longer has their knees on it, and desks in 3D take the people sitting behind them into account.

## v0.7.0 (2026-11-28)

- 3D scenes (experimental): a vector episode can be drawn in 3D with three.js (the *3D scene* switch in the new-episode form, `--world` in the CLI). The plan, staging, gestures, lip sync, sound and review stay the same; people become 3D figures, desks and tables in use, chairs someone sits on, laptops and keyboards are built in 3D, the room's drawing is projected onto a floor and a back wall, and every other object stands in the scene as its own drawing.
- The camera moves in every shot of a 3D scene (a slow orbit around the subject, a push-in, a slide or a crane), only as far as faces stay in frame and the room's drawing still fills it. Name tags and speech bubbles follow the heads; floor shadows fall from the room's light side.
- A laptop someone types at faces them, so the hands rest on its keys. Robots, mascots and animals keep their drawings and still move, talk and gesture.
- Known limits: the magnifier inset and macro close-up are off in 3D, a laptop being typed at shows no screen content, people walk across the frame only, and the frame check has not been calibrated on 3D frames yet.

## v0.6.22 (2026-11-28)

- Typing hands show on the keys: a laptop or keyboard in front of the typist no longer hides their hands, which are now drawn over it (clipped at the desk top), and a laptop left beside the typist on the desk slides in front of them.
- A laptop the designer gave a surface height no longer counts as a desk, so the hands go to its keyboard instead of the middle of its screen.

## v0.6.21 (2026-11-28)

- Things put on a desk, table, counter or lectern stand on its top, and typing hands go there: many furniture drawings had their top height recorded from the wrong end, so a laptop, a map or a terminal stood in front of the drawers. The top is now measured from the drawing when the recorded height points into the body; chairs and sofas someone sits on keep their seat height.
- A floor-standing machine the plan put on a desk (a pedestal teletype, an analog computer) stands beside the desk on its own feet instead of towering on top of it and hiding the person at the desk.
- The designer and the physics agent are told that a surface height is measured from the bottom.

## v0.6.20 (2026-11-27)

- 3D illustrations no longer sit on faces, bodies or props, or get cut at the frame edge: a bad spot moves to the nearest clear one, also in the vertical Short. Their colour is darkened or lightened when it would vanish into the room behind them.
- Sparks, energy rings, speed lines and other screen effects start at the shot's subject and stop short of faces instead of bursting from the frame centre over people.
- A pointing person walks close enough for the arm to reach the target, close-ups included, and the fingertip stops at the target's edge, including a laptop on a desk below the shoulder; the hand no longer ends in mid-air short of what is named.
- The frame check no longer fails a shot because an on-screen title shortens the narration, or because a still frame cannot show a nod, a head shake or a walk.
- Studio → Developer tools (and `pnpm ys skills`) installs a chosen set of three.js skills and the three.js devtools MCP for coding sessions; it does not affect video production.

## v0.6.19 (2026-11-25)

- Motion-graphics films: a highlight box no longer runs into the line below it; with a tight two-line title the box could cover the tall letters of the next line and, on an accent background, blend with them.

## v0.6.18 (2026-11-24)

- Motion-graphics films: in vertical films a number stays on the same line as its magnitude ("1,2 milyon", "3 million") and, inside a highlight, as the word after it; a highlighted "1,2 milyon" could split over two lines into a lopsided box.

## v0.6.17 (2026-11-24)

- Motion-graphics films: a line chart's note now sits above the highlighted point; at the top of the chart it could cover the point.
- Figures written out in words in the brief ("one day", "iki yıl") count as given, so a card showing them no longer gets the "illustrative data" badge.
- A montage's last card stays on screen long enough to read; a one-card montage could be cut after a second.

## v0.6.16 (2026-11-24)

- Motion-graphics films: a highlighted word with a dotted or accented capital (İ, Ö, Ü, Ğ, Â) now sits fully inside its highlight box; the dot of "İ" could stick out of the top and blend into the background.

## v0.6.15 (2026-11-24)

- Motion-graphics films: a counter with a note now keeps the note in its own space below the number; in 16:9 the note could cover the digits.
- A diagram's connector labels keep clear of the boxes; between close boxes they could disappear behind them.
- When a film's revision fixes the frames but loses rhythm, the log now says so and names what got worse.

## v0.6.14 (2026-11-23)

- Motion-graphics films: a counter in a short scene now finishes counting and stays on its final value long enough to read; it could be cut mid-count and show the wrong number.
- A counter or a montage figure uses the accent colour only when it reads on that background; otherwise it takes the text colour.
- A highlight box in the middle of a line no longer runs into the word next to it.
- A diagram node's label keeps clear of the node's border and wraps onto two lines when it does not fit.

## v0.6.13 (2026-11-23)

- Motion-graphics films: the caption of a logo or particle scene without a title is now drawn at a readable size (it was about 30 px tall in vertical films and 23 px in landscape), and a caption such as "Name · tagline" breaks onto two lines at the dot.
- A caption under a title is at least 32 px.

## v0.6.12 (2026-11-23)

- Motion-graphics films: the highlight box now covers the right words when a capital "İ" (Turkish) comes before them in the line; it slipped one letter to the right.
- A card's figure stays on one line ("31-60 sn" was split in two), and card titles wrap at most once.
- A figure on a grid card uses the accent colour only when it reads on that card; otherwise it takes the card's text colour.
- A diagram node labelled "name · detail" shows the name over a smaller second line instead of leaving the dot at the end of a line.

## v0.6.11 (2026-11-23)

- Vertical motion-graphics films: a diagram whose nodes run step by step is drawn as one column, so its nodes and labels are about twice as large.
- A chart's callout over a short highlighted bar no longer runs into the tall bar beside it.
- Wrapped headlines (rise, slam and chapter lines) and chart and diagram titles no longer end on a single word.
- Charts and diagrams leave room for a title that wraps onto two lines.

## v0.6.10 (2026-11-23)

- Motion-graphics films: a montage now shows its title as a small label at the top while the cards cut underneath; before, the title was never drawn.
- A highlighted word in a word-by-word line no longer touches the word before it.
- Long grid and montage titles shrink to fit one line instead of running into the cards.
- The frame check knows that montage cards alternate the ground and ink colours.

## v0.6.9 (2026-11-23)

- Security: the Prisma config in the trigger.dev worker chain pinned `effect` 3.21.0, which has a ReDoS in `Schema.TemplateLiteral` (GHSA-7589-6fvf-x4pw); it now uses 3.22.4, the copy the same chain already had. Development tooling only; the trigger.dev CLI and the Prisma config load were checked.

## v0.6.8 (2026-11-23)

- Motion-graphics films get a frame check before the render: a film critic looks at every scene after its last element has settled and checks that the listed elements are there and that no text is cut, overlapping or unreadable. A scene passes at 8 out of 10, like the draft review. Without narration, scenes below the bar go back to the director once and the revision is kept only if it checks better; the render waits for your approval while a scene is below the bar.
- The frame check found and these fixes removed: a highlight cut off at the text edge in rising lines, descenders (y, g, Ç) hanging below a large highlight, and a diagonal arrow's label sitting on its line.
- Models page: the film critic can be set to its own model.

## v0.6.7 (2026-11-22)

- Motion-graphics films show a preview still for every scene in the Shots tab before the render, so the preview gate can be judged without rendering.
- Montage cards stay readable: a body that cannot be read while cards change on the beat is dropped, and long titles slow the montage down. A counter no longer repeats its unit ("50 ms ms").
- In vertical films a highlighted phrase keeps its full stop, and counters stay on one line.
- Tried on a real 9:16 film with Gemini 4 Neon through agy, including a remake with a producer note, through the preview gate to the render.

## v0.6.6 (2026-11-22)

- **Motion-graphics films:** a new episode kind with no people and no drawings. A director agent writes a rhythm sheet (hook, build, stop, peak, resolve) and scenes measured in beats: kinetic type (slams, mask rises, word by word, chapter counters, a highlight pill), data (bars from zero, a line drawn to its point, a counter), system diagrams (edges drawing on, packets on the beat), card grids and full-frame montages cut on the beat, particle fields and 3D objects with your logo. Code draws every frame; transitions (cut, flash, colour flip, flood, iris, whip, push-through), the camera, a synthesized score that follows the rhythm sheet and the sound effects all share the film's tempo.
- The plan is checked in code: a hook within 3 s, a burst of cuts near the middle, no more than two bars without something new, readable text. Scenes are lengthened until their text reads; other findings go back to the director once. Chart values, counters and card figures come only from your brief; any other number is shown with an "illustrative data" badge.
- Studio: **New episode → Motion-graphics film** (brief, length, 16:9 or 9:16, brand colours, logo and screenshots, optional narration). The Script tab shows the rhythm sheet and scenes, with **Remake with a note**.
- CLI: `pnpm ys episode new --film --topic "…" [--sec 30] [--vertical] [--color "#2563eb"] [--asset logo.png] [--narration]`. Without narration no paid API is used. Preview fixture: `pnpm motion:film`.
- Tried on a real brief with Gemini 4 Neon through agy: a 14-scene, 32-second film at 120 BPM with no check findings, rendered with its package and a vertical Short.
- Fixed: the Script tab of a footage Short showed the plain scene list instead of the edit (its data was not sent with the tab), and footage Shorts and YouTube analyses were labelled "Living stills + effects"; they are now named by kind.

After updating, rebuild and restart the Studio: `pnpm studio:build && pnpm studio:start`.

## v0.6.5 (2026-11-22)

- **ACP security:** `YS_ACP_COMMANDS` now lists full command lines, arguments included (semicolon separated, e.g. `claude-code-acp; gemini --experimental-acp`), and an agent runs only on an exact match. Allowing a bare command name let the Models page add any arguments, so an allowed launcher such as `npx` could run anything. If you set `YS_ACP_COMMANDS` for v0.6.4, write each entry with its arguments.
- An agent call stopped because the agent started using a tool is never retried, whatever the tool is called.

## v0.6.4 (2026-11-22)

- **ACP security:** the Models page can no longer store an arbitrary program to run. Only the ready-made Antigravity (`agy acp`) definition, or a command listed in `YS_ACP_COMMANDS` in the shell that starts the Studio and the CLI, is accepted; arguments that turn off an agent's permission prompts (`--dangerously-skip-permissions`, `--yolo`, `--auto-approve`…) are always refused. An agent that starts using a tool during a call is stopped, and the prompt marks video titles, transcripts and captions as untrusted data.
- A YouTube download that fails with HTTP 403 is retried once.
- CI: a platform-dependent branch in the ACP spawn kept branch coverage at 99.99% on Linux; it is now tested on every platform.

## v0.6.3 (2026-11-22)

- **Shorts from a YouTube video:** paste the address of a video you own or may use. It is downloaded once (yt-dlp, up to 1080p, kept in the library), its captions, chapters and replay graph are read, its scenes, frames and long silences measured, and an analyst goes through it a few minutes at a time with contact sheets and the transcript. You get a scene log, what a tighter edit would cut, and ranked Short candidates fitted to word boundaries. The candidates you pick become vertical footage Shorts with the original speech as captions and the hook on screen; an interrupted analysis resumes where it stopped.
- Studio: **New episode → From YouTube** (rights confirmation required); the episode's **Analysis** tab shows the report, links every time range to that moment on YouTube and makes Shorts from the ticked candidates, produced right away or opened for editing first.
- CLI: `pnpm ys episode new --youtube <address> [--count 6] [--min 20] [--max 60]`, then `pnpm ys episode run <id>` and `pnpm ys episode shorts <id> --candidates c1,c3 [--review] [--no-music]`. Needs yt-dlp (`winget install yt-dlp.yt-dlp`, or `YS_YTDLP`).
- **Agents through ACP:** any agent can run on an Agent Client Protocol agent instead of Claude. On the Models page, **Add Antigravity (agy)** or any ACP command, **Find models** reads its models without sending a prompt, and its models appear in every agent's list. Calls run in an empty temporary folder with tools refused, and the answer is checked against the agent's schema in code.
- Tried on a real 11.7-minute interview with Gemini 4 Neon through agy: four candidates in 3.5 minutes, one Short to the preview gate in 1.4 minutes.

After updating, rebuild and restart the Studio: `pnpm studio:build && pnpm studio:start`.

## v0.6.2 (2026-11-22)

- **Shorts from your own footage:** a new episode kind cuts a vertical 1080×1920 Short (15–180 s) from your own videos and images. An AI editor looks at sampled frames and the transcript, picks the best moments, frames each one for 9:16 (cropped around the subject or shown whole over a blurred copy), decides whether its own sound plays, and writes a voice-over and on-screen texts (a hook, labels, a call to action, plus any texts you give verbatim). Captions follow the narration and the kept speech; music and sound effects follow the beats; the cover is the Short's own frame with the hook.
- Studio: **New episode → Short from your footage** uploads the files as you pick them (up to 1 GB each, `YS_FOOTAGE_MAX_MB`). The Script tab shows the edit with a frame for every part; before approving you can reorder, add or remove beats, parts and texts and change each part's source, range, crop focus, framing and sound. After cutting, a cheap vision check fixes crops that cut the subject.
- CLI: `pnpm ys episode new --footage a.mp4 --footage b.jpg --sec 30 [--overlay "text"] [--no-narration] [--no-transcribe]`.
- Speech in your videos is transcribed with a local whisper.cpp when `YS_WHISPER` and `YS_WHISPER_MODEL` are set (free), otherwise with ElevenLabs Scribe (about $0.40 per hour of audio). Both are unverified until their first real call.
- Studio uploads larger than 10 MB are no longer cut short by Next.js.
- Add immutable benchmark review packets, label history and a frozen TR and EN benchmark supplement.

After updating, rebuild and restart the Studio: `pnpm studio:build && pnpm studio:start`.

## v0.6.1 (2026-11-17)

- Finalize 0.6.1 release notes
- Unify Studio review and prepare the 0.6.1 security baseline
- Improve Studio discovery and revision-aware reads
- Add a style-aware anatomy check to the frame checklist
- Override hono to 4.13.18 for five new advisories
- docs: streamline READMEs and organize production guides
- Override @hono/node-server to 2.1.6 for two moderate advisories

## v0.6.0 (2026-11-13)

- The draft review checks every frame against a checklist: for each of 13 checks (shows what is narrated, the frame has content, nobody cut off or floating, no backdrop box, texts clear of each other and of the subtitles, readable text, scale, clutter, repetition, the narrated action, anything else broken) the critic first writes what it saw in that frame, then gives a verdict. Answers without real evidence are rejected and the frame is asked again. The code scores the frame: 10, minus 3 per major and 1 per minor failure.
- A scene passes only when every frame was checked and scored 8 or more. Every scene below is re-planned, worst first, in up to three rounds; a re-plan that makes a scene worse is undone.
- **Behaviour change:** while a scene stays below 8, or its frames could not be reviewed, the render waits for your explicit approval, even in an episode approved automatically from the CLI. The Shots tab lists those scenes with their worst score and offers *Approve anyway*; each frame's details show the checklist with its evidence. `pnpm ys episode show <id>` prints them and `pnpm ys episode approve <id> preview` renders anyway. Episodes reviewed before this version never block.
- Measured on 30 stored frames: the old single-score critic averaged 5.4 and passed none at 8; the checklist averaged 8.2 and passed 21–22 of 30, with no invalid answers. Cost estimates now count the larger share of re-planned scenes.
- Reproducible CI, offline diagnostics (`pnpm ys doctor`) and a release helper that never resets the tree on failure.

After updating, rebuild and restart the Studio: `pnpm studio:build && pnpm studio:start`.

## v0.5.1 (2026-11-12)

- Play an episode in the Studio without rendering: once the timeline is ready, the Shots tab plays it in the browser with the render's own scene code, voice-over, music, effects, transitions and captions; any shot can be played from its first frame. Smooth playback needs the production build.
- The Studio listens on this machine only (`127.0.0.1`) and answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]`. To open it on a trusted network, list the address in `YS_STUDIO_HOSTS` and start Next.js with `-H 0.0.0.0` yourself (see the README).
- Malformed request bodies get a 400 instead of a server error, and an empty body no longer wipes the saved model choices.
- Errors show in the selected language in the English UI, and a missing episode or its video is a 404.
- A job that fails to start no longer crashes the Studio server.

After updating, rebuild and restart the Studio: `pnpm studio:build && pnpm studio:start`.

## v0.5.0 (2026-11-11)

- Add a searchable, filtered and paginated character gallery for new vector episodes, with persistent presenter/cast selections.
- Add reusable custom styles, reference measurements, original local style previews, bundled typography and archive-image provenance.
- Share structured shot intent across planning and playback, and freeze benchmark inputs and bounded comparison clips.
- Measure main/Short exports and isolated voices, with quality decisions tied to the exact reviewed export.
- Track narration-anchored claims and editor-provided sources, freeze export credits, and keep script rewriting explicit.
- Preview narration changes, restore saved revisions and manage shared pronunciation rules with episode overrides.
- Reject undo snapshots missing the original scene and expand regression coverage for media failures, stale requests and editorial workflows.

## v0.4.10 (2026-11-08)

- Confetti is thrown once and settles on the floor instead of raining through the whole shot
- Rain and snow no longer fall inside a room
- The magnifier inset keeps off the shot's other props

## v0.4.9 (2026-11-08)

- The magnifier's pointer stops at the edge of a screen instead of running across its text
- The director gives cork boards, notice boards, signs and posters their text, as it does screens
- The frame reviewer treats legs wholly below the frame edge as framing, not cut-off feet or shins

## v0.4.8 (2026-11-08)

- A pointing person walks up to what they point at, and a point at itself aims at the key prop
- A reader or presenter picks up a small prop from the desk instead of losing the gesture

## v0.4.7 (2026-11-08)

- A prop on a desk stays on it whole instead of hanging off the edge
- The frame reviewer does not ask for a name label in every shot: code tags each person where they first appear

## v0.4.6 (2026-11-07)

- The frame reviewer treats medium and close framing that leaves the legs out as film grammar, not a cut-off character
- Screen text shows on a drawing that is itself the panel, and the lint replans a shot whose screen text has no screen to go on

## v0.4.5 (2026-11-07)

- The frame reviewer treats the magnifier inset as intended, and lessons cannot forbid the code's camera devices
- A robot or mascot with legs that the casting marked as an object is cast as a person, so it can act and stays in frame

## v0.4.4 (2026-11-07)

- The final review sends the frames the critic left out once more instead of staying open
- A map fits a focus country's home land, not its overseas parts: the USA map is no longer world-scale
- The info card keeps off the key prop, held props and things on the wall
- No macro insert when someone is in the frame: the holder or the people around the prop stay sharp, the magnifier opens instead

## v0.4.3 (2026-11-07)

- Episode locks are taken by compare-and-swap; an incomplete review stays open, Studio reads lighter and renders use fewer tabs
- Shots can carry procedural Three.js illustrations and PixiJS/CSS effects; the director plans motion in most shots
- Props placed half off the stage are moved back in, with whatever stands on them
- The magnifier inset never opens on furniture, and its pointer keeps off faces and bodies

## v0.4.2 (2026-11-06)

- Three or more people in a row form an arc open to the camera
- Extras look like people: cast proportions, bending arms and fists, faces that shout or smile, varied poses
- A speech bubble's tail stops at the edge of the head, not on a narrow face's eye
- Eyes and mouth stay inside the face, pupils carry the look; nobody stands on a low table

## v0.4.1 (2026-11-06)

- Screen keys get a readable inset of the screen itself; key camera and callout work after fillWide
- The info card keeps off screen and board text; hollow props get a paper base in the macro
- Entrances last under a second; the review frame waits for late texts
- Re-planned scenes get a final check before render; the director sees the draft frames
- Weather seen from a room stays inside its windows
- A giant object is shown whole as if seen from afar, not as a strip of its base

## v0.4.0 (2026-11-05)

- Renders can use a chosen Chrome (YS_BROWSER_EXECUTABLE); a browser that hangs at start says so
- A startled person raises the guarding hand toward the person they look at
- A worried listener wrings their hands, an angry one crosses their arms, a sad one slumps
- Worried, sad and angry faces frown with a coded mouth; brows drawn in one path split
- A startled person recoils with a guarding hand, and reactions open the mouth
- Review frames are taken when a gesture is fully raised, not while it rises or falls
- A still prop is never left as a thin strip at the side of the frame
- Narrated reactions and emotions reach the pose and face; wall props stay in frame
- An unreviewable episode no longer passes as clean; roads run across the stage
- Set pieces never stand with an edge through or beside a head
- The magnifier inset stays put for the whole shot and keeps off people
- Studio jobs survive a Studio restart; a render stuck on a frame retries
- Rooms get period set dressing, watercolour figures a paper base, fog has depth
- People behind a counter rise into view and clear the sign's pole
- Macro inserts are bigger and stand on a strip of their surface
- Characters speak and think in code-drawn bubbles
- Screen text wraps and stays readable in the frame
- Hands turn at the wrist so the thumb stays on top of a sideways arm
- The nose moves with the eyes and the neck sits behind the collar
- The info card keeps clear of faces and name tags; macro blur is measured on screen
- Fast-moving objects get motion blur; callouts and focus wait for their object
- Scene transitions get motion blur while they move fast
- Light falls into each room from its window side
- The camera behaves like a lens: depth of field, breathing, glowing screens
- Episodes can be deleted from the Studio, unfinished or finished
- A close-up aimed at a tiny object becomes a macro insert
- Two people talking stand 1.1 m apart instead of 1.5 m
- Screens and boards show what each shot is about
- Ready-made SVGs without a viewBox are scaled to their box
- A close-up moving in on an object keeps the people the director framed
- Scenes change with a wipe, slide, iris or zoom, and build up piece by piece
- Hands stay in their own space, and the gate rejects broken arms and hands
- Standing people are not cut between ankle and mid-thigh, in close-ups too
- A person does the action the shot's description narrates
- Review frames are taken when the planned gestures are visible
- A real person is named where they first appear in the episode
- The camera moves in on the object a shot is about until it reads
- Frame review judges each episode in its own style; lessons never override a style's palette
- Wide shots move in closer: a tall machine beside the people may lose a little of its base
- Characters turn to the person they are with instead of staring at the camera
- Crowd sounds: extras applaud, cheer, murmur, chant and march in time with the picture
- Writing on a board: the writer stands at its edge and the pen writes inside it
- Extras: crowd scenes get anonymous people drawn by code behind the cast
- Desk work happens at a real desk: workers go behind it, hands reach its real height
- Reverse angle: a busy room gets its opposite side drawn once, consecutive shots cut between the two
- Render cache: only scenes that changed are rendered again, a crashed render resumes
- Close-ups magnify a subject the camera cannot make readable; props in the air get a readable size

## v0.3.2 (2026-11-04)

- Say acronyms that are words as words: COBOL is 'kobol'
- Read abbreviations out in full with the suffix rebuilt
- Read Turkish numbers by rule; write digits in the script
- Approve the preview before the render; no body slivers at the frame edge
- Re-create in bulk from the review's findings
- Historical maps from real borders; re-create scenes from a producer's note
- Quality bench: re-render a fixed shot set and score it with the scene critic

## v0.3.1 (2026-11-03)

- README: sponsor section (WrongStack)

## v0.3.0 (2026-11-03)

- Twelve more style packs: painting and material studies
- Real people get a likeness sheet measured from their photos
- Force minimatch 11 for the DoS fix; patch trigger.dev's removed makeRe import
- Brows carry the emotion: each drawing's brows split and tilt per expression
- No pose goes past human joint limits; 3D limbs turn toward the camera instead of squashing
- Typing hands rest on the keyboard instead of rubbing; writing no longer crosses the arms
- Foreign terms are read the way the narration language says them
- Animation lint: shots are checked before render, fixed in code or replanned; 24 more style packs
- Key props that fail the gate get an iconic retry, then their scenes are replanned

## v0.2.1 (2026-11-03)

- Pointing at something within reach stops at its edge
- Talking distance: standing people in a wide shot come within 1.5 m
- Thinking poses: chin on hand, head scratch or arms crossed, picked per shot
- Thinking pose: chin rests on the hand in front of the face
- Standing poses: weight on one leg, listener rest poses, give, nod and head shake

## v0.2.0 (2026-11-03)

- Word timings aligned to the pauses in the recorded voice
- Speech beats: head, brows and hands move with the stressed words
- Lip sync: talking mouths take the shape of each sound
- Arm IK and measured faces: the thinking hand reaches each drawing's own jaw
- Devices cast as people are drawn as props
- Render: retry with half the tabs when Chrome cannot take a screenshot
- Room shells: a calm stage band instead of a bare wall
- Auto callout also for tiny props resting on furniture
- Ready-made SVGs: skip text-only drawings and year-only title matches
- Walking-steps test samples every third frame
- Think gesture becomes the thinker pose
- Text animations play at a readable pace, then hold
- Surprise reads as a startle instead of joy
- Person close-ups framed from the waist up; shot sizes vary across cuts
- Render watchdog: cancel and retry a render that stops making progress
- Framing: never cut a standing person at the ankles, shins or knees
- Action gestures: typing, writing, reading, show, clap, hands on hips, arms crossed
- Readable scenes: magnified inset for small key props, cleaner text and people layout
- 3D figure previews in the concept step, character bank and style gallery
- 3D packs use 3D figures: figure-designer agent, walking turn, low-poly finish
- 3D figures: code-built three.js characters on the puppet rig; GPU render backend
- Four 3D-look style packs: soft 3D, claymation, vinyl toy, low-poly
- Style packs get a code-drawn texture over vector scenes
- Short render logs its progress
- Style gallery with sample drawings in the new-episode form
- Vertical Short from every horizontal episode
- CLAUDE.md in English
- Background music synthesized from scene moods, ducked under narration
- Publishing package: YouTube title, description with chapters, tags and thumbnail
- Thumbnail keeps the title's casing and avoids covering faces
- Episodes get a YouTube thumbnail rendered locally
- Studio toggle for sound effects
- Vertical videos keep captions and labels clear of the platform UI
- Fix director schema rejected by the API (Manim graph points)
- Desk scenes frame the person at the desk
- Frame-locked sound effects synthesized from the animations
- Videos open on a filled first frame instead of black
- Wide shots recentre content piled to one side
- Manim work folder is named by hash, not by shot id
- Formula and data graph boards rendered locally with Manim
- Key text can land with GSAP kinetic typography
- Objects can be sketched onto the screen stroke by stroke
- Planet-scale maps render as a three.js 3D globe
- Particle atmospheres render with PixiJS (WebGL)
- Close-ups of a held object keep the holder's face in frame
- Quality gate catches plans that change what an asset is
- Wrist joint for newly drawn characters
- Talking characters move their lips with the narration
- Characters move their whole upper body, not just their arms
- Empty wide shots move in to a medium shot
- Close-ups frame the object in a hand or on a desk
- Close-ups keep the narrated props in frame

## v0.1.2 (2026-11-01)

- Shot previews appear while props are still being drawn
- Voice-over no longer needs ffprobe on PATH
- Episode jobs survive the Studio going away
- Wide shots keep everyone in frame
- Hide name tags whose face is out of frame
- Close-ups zoom on the things on a table, not the table
- Hidden name tags no longer use up an on-screen text slot
- Side-by-side name tags stay above their own heads
- Name tags follow their person through camera moves and walks
- Director frames narrated small objects as close-ups
- Characters hold objects up at chest height instead of letting them hang at the hip
- Director stages each moment in its own place instead of reusing unrelated rooms
- Review frames match the video when subtitles are off

## v0.1.1 (2026-10-31)

- Rename the product to AI Video Factory and refresh the READMEs

## v0.1.0 (2026-10-31)

First public release.

### Pipeline
- Topic to finished video: style → story → script → approval → cast → concept → approval → voice → shots → keyframes → clips → timeline → render → review. Every stage is idempotent and resumes where it stopped; a per-episode run lock prevents two runs at once.
- Four motion modes: `vector` (Claude-drawn SVG on a puppet rig, animated in code), `still`, `mixed` and `animated`.
- Quality gate for every SVG: a drawing plan from reference images, a blind recognition test and a gate score. Rejected drawings are not redrawn automatically; a human decides in the Studio.
- Real subjects are drawn from Wikipedia and Wikimedia Commons references. When the planner says the references miss the subject, the search runs again with its suggested query. Maps and flags come from real data.
- 24 style packs, series, a character library and a character bank (on-screen presenters, cast picks and series mascots).
- Learning loop: frames are reviewed after each render and lessons are kept for later episodes.

### Vector animation
- Motion obeys physics: grounded things do not float, walk steps follow the distance travelled, held objects stay in the hand, characters are never held or seated on another character.
- Gestures with anticipation, overshoot and overlapping action; pointing aims at its target, eyes follow the listener, explaining uses one dominant hand, thinking uses the free hand when holding something.
- Optional side views for walking characters.
- A character appears at most once per shot.
- Close-ups reframe when the subject would stay tiny.
- On-screen text follows one layout: an info card at the top-left for place, date and event, name tags next to their person.

### Media and cost
- One gateway for all paid calls with a cost/quality router, content-hash cache, budget cap and fallback.
- Providers: fal (FLUX, Kontext, Seedream 4.5, Kling 3 / 2.6, MiniMax H3 Max Turbo, PixVerse V6, Vidu Q3 Turbo, Seedance 2), Gemini (Nano Banana, TTS, optional Omni Flash video), ElevenLabs (voice, SFX, music) and local ComfyUI.
- Shut-down Veo preview models are skipped instead of failing at render.
- Estimates before any money is spent; Claude agent costs are shown separately.

### Studio
- Bilingual (Turkish and English) web Studio with live pipeline status, activity log, quality-gate decisions, per-agent model choice and cost pages.
- New episode page with motion-mode cards that show each mode's estimated cost.
- Subtitles are always written as an `.srt`; burning them into the video is a per-episode switch.
- Update banner when a newer GitHub release exists.

### Engineering
- TypeScript monorepo, 100% test coverage enforced, CLI (`pnpm ys`) next to the Studio.
- MIT license.
