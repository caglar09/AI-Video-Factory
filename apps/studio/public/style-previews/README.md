# Style pictures

One picture per built-in style pack (`<pack-id>.jpg`, 640×360, metadata removed), shown by Studio's style window. The pictures were made by the repository owner with an image model; the originals are not committed.

Add or replace them from the repository root with the folder that holds the originals:

~~~sh
pnpm styles:previews <folder>
~~~

A file is named either `<pack-id>.<png|jpg|jpeg|webp>` or `<number>. …` (the numbers 1–65 are listed in `scripts/install-style-previews.ts`). The script crops to 16:9, keeps each file at or under 80 KB and rewrites the content hashes in `apps/studio/src/lib/style-previews.ts`, which bust the browser cache.

A new style pack needs a picture here and a `style-about.<id>` description (TR and EN) in `apps/studio/src/lib/i18n/style-about.ts`; `apps/studio/test/server/style-pictures.test.ts` fails without them.
