# Quality evidence and fixed benchmarks

## Review an episode

On the video's **Done** stop, open *Details* in the final check; **Quality issues** is there. The panel loads evidence on demand and offers source, output and decision filters, with 50 results per page. Full video-audit findings are read from their report artifact; the twelve-item polling summary is not treated as a complete list.

**Inspect issue** opens the shot or scene the finding belongs to (see [Studio](STUDIO.md#preview));
voice and research links go to their script scene. Previous/Next unresolved controls cover the loaded
filtered page; use page controls for the rest. Opening a finding or preparing a correction remains read-only
with respect to generation. Code preview is a separate viewing source and never substitutes for
encoded-output evidence.

Sources remain distinct:

- Video measurements and reference-palette comparisons describe an actual export.
- Plan lint, draft critiques and final frame critiques describe authoring previews. They remain visible as preview evidence, without an export approval control. A still does not establish motion quality or certify the encoded MP4.
- [Structured narrative intent checks](SHOT_INTENT.md) describe subject/action and timing contradictions in the current plan. They never approve an encoded export or initiate regeneration.
- [Narration claim reviews](CLAIM_SOURCES.md) expose unresolved or stale source decisions in the working script. They are editorial metadata, not automatic factual verification or export approval.
- [Voice stem audits](VOICE_AUDIT.md) describe current working voice files independently of music. Only current findings enter the issue board; they have no export approval control and do not certify an encoded output's dialogue.
- Failed, skipped and absent measurements remain visible in the measurement disclosure. An empty findings list is not proof that every check ran.

For current measured exports, decisions are **Open**, **Reviewed**, **Accepted** and **Needs a fix**. A decision changes only metadata. It does not approve publishing, change production gates, regenerate media or invoke a model.

Decisions are bound to the export identity, report artifact and finding content. They are stored separately at `episodes/<id>/quality-decisions.json`, under the episode producer lock. New exports get a new identity. Legacy exports use path/time identity until rerendered. A decision request from a stale page is rejected. The measured file's size/time identity must still match; changed or missing files cannot retain an accepted measurement decision. These checks are provenance guards, not a cryptographic guarantee of byte identity.

The panel reports how many decisions belong to previous exports. They remain in history and do not apply to the current output. A new audit report resets decisions for that report's findings. The current storage bound is 5,000 decisions per episode; reaching it rejects new entries rather than deleting history.

## Main video and Short audits

Both new main renders and new Shorts automatically run technical video/audio measurements. Each keeps its own export identity, frozen shot ranges, status and report. Audit failure preserves a successfully rendered video.

```powershell
pnpm.cmd ys episode audit EPISODE_ID
pnpm.cmd ys episode audit EPISODE_ID --short
```

The Short card seeks the Short player, uses Short-relative times and downloads the Short report. A legacy Short without frozen ranges uses file-derived windows; it never borrows times from the main authoring timeline. No new media or paid calls are involved in an audit rerun.

## Freeze a benchmark

The existing benchmark now requires a frozen fixture before new runs:

```powershell
pnpm.cmd bench pick 30
pnpm.cmd bench freeze
pnpm.cmd bench run baseline --free --clips=6
pnpm.cmd bench run candidate --free --clips=6
```

`pick` preserves an existing set. `freeze` copies the selected episodes' planning inputs and referenced local media into `.data/bench/fixture-v1`, hashes their bytes and atomically publishes a manifest. It refuses to replace a published fixture. Missing media and remote URLs fail freezing; stage remote media locally first. Later edits to the original episodes do not change the fixture. Failed freezes can leave an unpublished `.pending-*` directory for diagnosis; it is never used as a valid corpus.

Runs verify the manifest and media hashes before and after execution. Source fingerprints cover dirty source content, prompts and pinned dependency files; each run also records runtime/render settings and reviewer configuration identity. A code change during execution invalidates the run. Package script entry points now participate in the root TypeScript check.

Stills use the production review-moment selector at half the composition's native resolution: 960×540 for a 1920×1080 composition, 540×960 for 1080×1920. Up to six clips are selected by default, deterministically taking category representatives first. Each clip covers at most six seconds, including context around the selected shot's ending cut where available. Clips render a frame range of the original composition, preserving its absolute clock rather than shortening its animation recipe. Their source frames and technical audits are saved beside the run. No clips are produced with `--clips=0`; at most 30 can be requested.

`--free` renders and measures without a critic/model call. It saves a result with `reviewStatus: skipped`; it does not produce an editorial score or measure reviewer noise. To score the same corpus explicitly:

```powershell
pnpm.cmd bench run scored-baseline --clips=6
pnpm.cmd bench run scored-repeat --clips=6
pnpm.cmd bench diff scored-baseline scored-repeat
```

Scored runs invoke the configured scene critic and incur agent usage. The reviewer receives each frozen episode's style and caption context; batches remain contiguous and separate different styles/caption settings. Only complete reviews with the same fixture and reviewer configuration can produce a score comparison. Older runs without provenance, incomplete reviews and free runs are not comparable as quality gains. Compare repeats with identical source fingerprints to estimate reviewer variability before evaluating a candidate. Clip audits remain technical/advisory; no automated semantic clip critic has been added.

Missing stills, failed/incomplete clip audits or incomplete scored reviews produce a nonzero exit with the partial result retained. Individual clip errors are recorded rather than counted as successful samples. Historical benchmark files are preserved.

## Separate synthetic text and portrait supplement

The default corpus remains `fixture-v1`. A separate, deterministic native Remotion
fixture adds four TR/EN × landscape/portrait cells, two shots per cell:

```powershell
pnpm.cmd bench supplement
pnpm.cmd bench run text-portrait --free --clips=4 --fixture=fixture-e-text-v2
pnpm.cmd bench review export RUN_DIRECTORY --fixture=fixture-e-text-v2
```

`supplement` freezes the project-owned recipe into
`.data/bench/fixture-e-text-v2/`; it refuses to replace an existing fixture.
The initial `fixture-e-text-v1` prototype failed to render because its timeline
used an image visual kind for an inline vector scene. Any retained prototype
run is failed evidence, not added coverage; v2 uses the renderer's supported
`motion_graphic` timeline kind. Existing default inputs and review packets are
not rewritten.

This is a **silent synthetic on-screen-text and framing fixture**. It has original
inline SVG assets, native frame-time movement, a two-second landing hold, localized
titles and the existing `paper-poster` style. It does not synthesize speech or test
pronunciation, caption/speech alignment, cultural adaptation, RTL/CJK shaping,
authentic archive inserts, crowd staging or editorial accuracy. JSON/SVG inputs
remain editable in repository source; frozen fixtures stay immutable. No external
rendering-engine conversion is involved.

The first four selected clips cover the four language/aspect cells. Supplied
sample provenance records the synthetic kind, purpose, designed coverage targets
and language scope. These fields participate in the frozen input identity and
are carried into the review packet/gallery. Designed targets are not reviewed
coverage, human labels or acceptance decisions. Silent audio checks may be skipped
and held frames may produce advisory findings; inspect each report's disclosures.

`--fixture=fixture-<name>` selects an existing corpus for `run`, `diff`, and
`review export`; the option is rejected on commands where it would be ignored.
Each operation still verifies the selected input identity. `review import/report`
use the packet ID and need no fixture flag. A run from another corpus cannot be
exported as evidence for the default corpus or compared as a quality gain.

The installed HyperFrames scene/motion guidance was consulted for the test's
subject, action, payoff and readable hold. A local registry search was attempted,
but the optional HyperFrames CLI was unavailable. No registry component was
installed, no external schema was used as a Remotion effect kind, and no
HyperFrames check/render or runtime-agent registry search is claimed.

## Export and label a benchmark review packet

The developer CLI can package an existing complete frozen-input run without
rendering or calling a critic:

```powershell
pnpm.cmd bench review export 20261111114126411-quality-baseline-20261111
pnpm.cmd bench review report PACKET_ID
pnpm.cmd bench review import PACKET_ID .\labels.json
```

Use the run's directory name, not its display label. Export writes a new
`.data/bench/reviews/<packet-id>/` directory containing a responsive, read-only
`index.html` gallery, copied stills/clips, `packet.json`, an empty
`worksheet.json` and an append-only `annotations/` directory. Open `index.html`
locally; it has no scripts, remote resources, label-saving service or production
actions. Copy the entire packet directory, retaining its hash name, to move it.
No Studio restart is needed for this CLI/gallery workflow.

The gallery does not automatically collect labels. Copy `worksheet.json` to a
working file and fill the reviewer name, self-declared `human` or `assistant`
role, ISO review date and reviewed items. The empty initial worksheet cannot be
imported. Omitted items remain unreviewed. A submission example follows; its
judgment is illustrative, not a label supplied for the retained corpus:

```json
{
  "version": 1,
  "packetId": "REPLACE_WITH_THE_64_CHARACTER_PACKET_ID",
  "parent": null,
  "reviewer": { "name": "Your name", "role": "human" },
  "reviewedAt": "2026-11-17T12:00:00Z",
  "labels": [{
    "key": "EPISODE_ID/SHOT_ID",
    "verdict": "unresolved",
    "tags": ["narrated-action"],
    "note": "A still alone does not establish whether this action completes.",
    "media": "still"
  }]
}
```

Verdicts are `accepted`, `defect` or `unresolved`; a nonblank evidence/rationale
note is required. Tags are `narrated-action`, `readable-text`, `transition`,
`crowded`, `close-framing`, `archive-insert`, `portrait`, `intentional-hold` and
`style-choice`. Tags are supplied observations, not inferred coverage. A clip
label needs `"media": "clip"` and `"frames": [start, end]` within the displayed
absolute source-frame range. Still labels do not take frame intervals.

Import validates the packet identity, copied media hashes, sample keys, tags and
frame ranges. It writes a content-addressed revision with exclusive creation;
reimporting an identical submission fails with `EEXIST` and preserves the first
record. A corrupt/missing parent or changed media is an error, not an empty or
successful review. Failed exports retain an unpublished `.pending-*` directory
for diagnosis; they are not valid review packets and are never selected by the
report command.

To revise labels, copy the previous revision's `data` into a new working JSON
file, set `parent` to that revision's `id`, retain the same reviewer name/role,
and submit the **full current label set**. Omission retracts a prior label;
an empty set is allowed only as a child revision. Existing files are never
overwritten. Concurrent different submissions can create visible branches.
Reports show every current leaf, ambiguous same-reviewer branches and conflicting
human verdicts; they do not silently choose the newest file. Branch merging and
human adjudication remain a later slice.

Human and assistant counts are separate, and unresolved judgments remain visible.
The reviewer role is self-declared metadata, not authenticated identity. A label
does not approve an episode/export, invoke generation, produce an editorial
score, or establish a reviewer false-positive rate or quality gain. The packet
retains the original run's source/reviewer/input identities, so exporting an old
run does not make it a current-renderer baseline.

## Isolated workflow verification

```powershell
pnpm.cmd run quality:preview
```

This writes synthetic main/portrait MP4s and isolated episode state under `out/quality-workflow`. It runs real audits, persists an accepted finding, verifies that it does not apply to another export identity, and asserts zero generation/model ledger entries. The JSON evidence is `out/quality-workflow/verification.json`. It is a development fixture, not an authored episode delivery.

Related contracts: [rendered-video audit](RENDER_AUDIT.md), [reference comparison](REFERENCE_STYLE.md), [episode locking](LOCKING.md), [scene motion](SCENE_MOTION.md).

The default test suite uses four concurrent workers so real media fixture setup does not compete with an unbounded number of test processes. Assertions, coverage thresholds and media-tool timeouts remain unchanged.

## Verification on 11 November 2026

- Normal `pnpm.cmd test`: 169 files passed, one integration file skipped; 1,873 tests passed and two PostgreSQL/RustFS tests skipped.
- Root/Studio typecheck and optimized Studio production build passed.
- The isolated real-media fixture completed both main and Short audits, persisted a decision and verified isolation from a newer export. A running production server also served the paginated issues and Short download and persisted/filtered a Short decision through HTTP.
- `pnpm.cmd bench run quality-baseline-20261111 --free --clips=6` rendered all 30 selected stills and six actual MP4 clips. All six technical audits completed without failed checks, with five advisory findings in total. The run recorded zero critic cost and explicitly skipped editorial scoring.
- Benchmark artifacts: `.data/bench/runs/20261111114126411-quality-baseline-20261111/result.json`; fixture identity `7bba36dc2cbd663468526477d8b0b02a289023ae422a6f6cb7c2376cf9c49af3`.
- Browser interaction/visual inspection was unavailable because the browser access host could not be reached. Component tests cover filtering, seeking, decisions, pagination and errors; these do not establish a visual layout review. Live cloud integrations and paid critic comparisons were not run.
