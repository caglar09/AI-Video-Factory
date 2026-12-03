# Game asset atlas implementation plan

## Intent

Implement Faz 2c on the existing game-asset work record: only user-approved, successful processed sprites enter a deterministic one-page atlas; persist the manifest and images, tag gallery records, and expose previews/downloads through Studio and the CLI.

## Constraints and decisions

- Preserve the existing `review` approval gate and make `atlas` its next gated stage.
- Use the installed `sharp` dependency; keep packing pure and deterministic with MaxRects BSSF, stable name ordering, no rotation, and explicit localized overflow errors.
- Keep source gallery items and failed/unapproved outputs intact; persist atlas artifacts under the work and add tagged gallery records.
- Use existing asset URL handling for Studio previews/downloads and write CLI exports to a local output directory.
- Keep TR/EN messages, Turkish code comments, fake-only tests, and update Faz 2 docs plus both READMEs.

## Tasks

1. Add atlas input/state types, pure MaxRects packing, image composition, and deterministic manifest/storage/gallery persistence. Test padding, extrusion, overlap/bounds, overflow and stable serialization.
2. Add the `atlas` and `export` work stages after the review approval gate. Test that an unapproved work waits and that only completed processed items are packed; include a 30-item fake flow and preservation of existing gallery entries.
3. Add Studio atlas preview and downloads; add CLI export/download output and localized labels/errors. Test client/API and CLI-facing behavior with fake storage/providers.
4. Update Faz 2 status, CLAUDE note, README and README-TR; run typecheck, full tests, and coverage; commit in small scoped commits and open a PR to main.

## Review focus

- Can any item that is failed, unknown, missing a processed PNG, or not behind `approved.review` enter the atlas?
- Are placement bounds and padding non-overlapping for equal-size and varied-size images, with no rotations?
- Does re-running produce byte-identical manifest and image content while retaining existing gallery records?
- Are localized errors and all new branches covered without live provider calls?
