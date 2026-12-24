// Her hazır stilin resmi, iki dilde adı ve görünüş açıklaması olmalı; resimler küçük ve üstverisiz olmalı (depo herkese açık).
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { STYLE_PACKS } from "@ys/core/styles";
import { DICTIONARIES, LOCALES } from "../../src/lib/i18n.ts";
import { STYLE_PREVIEWS } from "../../src/lib/style-previews.ts";

const FOLDER = join(import.meta.dirname, "../../public/style-previews");
const ids = STYLE_PACKS.map((pack) => pack.id).sort();
const picture = (id: string) => readFileSync(join(FOLDER, `${id}.jpg`));

describe("stil resimleri ve açıklamaları", () => {
  it("her paketin resmi var, fazlası yok; sürüm dosyanın özetidir (pnpm styles:previews yazar)", () => {
    expect(Object.keys(STYLE_PREVIEWS).sort()).toEqual(ids);
    expect(readdirSync(FOLDER).filter((file) => file !== "README.md").sort()).toEqual(ids.map((id) => `${id}.jpg`));
    for (const id of ids) expect(STYLE_PREVIEWS[id], id).toBe(createHash("sha256").update(picture(id)).digest("hex").slice(0, 12));
  });

  it("resimler JPEG, tek tek 80 KB'ı ve toplam 5 MB'ı aşmaz, üstveri taşımaz", () => {
    let total = 0;
    for (const id of ids) {
      const bytes = picture(id);
      expect([...bytes.subarray(0, 3)], id).toEqual([0xff, 0xd8, 0xff]);
      expect(bytes.length, id).toBeLessThanOrEqual(80 * 1024);
      for (const mark of ["Exif", "http://ns.adobe.com", "c2pa", "Photoshop"]) expect(bytes.includes(mark), `${id}: ${mark}`).toBe(false);
      total += bytes.length;
    }
    expect(total).toBeLessThan(5 * 1024 * 1024);
  });

  it("her paketin iki dilde adı ve karta sığan bir açıklaması var; paketi olmayan açıklama yok", () => {
    for (const locale of LOCALES) {
      const dictionary = DICTIONARIES[locale] as Record<string, string>;
      for (const pack of STYLE_PACKS) {
        expect(pack.name[locale].trim(), `${pack.id} ${locale} ad`).not.toBe("");
        const about = dictionary[`style-about.${pack.id}`] ?? "";
        expect(about.trim(), `${pack.id} ${locale} açıklama`).not.toBe("");
        // 390 px'teki kartın resmine sığacak kadar kısa.
        expect(about.length, `${pack.id} ${locale}`).toBeLessThanOrEqual(75);
      }
      expect(Object.keys(dictionary).filter((key) => key.startsWith("style-about.")).map((key) => key.slice("style-about.".length)).sort()).toEqual(ids);
    }
  });
});
