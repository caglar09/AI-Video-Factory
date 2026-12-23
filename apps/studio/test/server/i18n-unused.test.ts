/**
 * Sözlükte kimsenin kullanmadığı anahtar kalmaz. Bir anahtar şu üç yoldan biriyle kullanılır:
 * kodda tam haliyle yazılır; `önek.${değer}.sonek` biçiminde kurulur (değerde nokta olmaz);
 * ya da `.one` / `.other` çiftidir ve kökü kullanılır (countKey, lib/text.ts).
 * "Kod": Studio kaynağı, i18n.ts'in sözlükten sonraki bölümü ve pipeline (iş etiketlerini o gönderir).
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DICTIONARIES } from "../../src/lib/i18n.ts";

const SRC = join(import.meta.dirname, "../../src");
const DICTIONARY_FILE = /^lib[/\\]i18n([/\\]|-routing\.ts$|\.ts$)/;

const read = (root: string) =>
  (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file) && !DICTIONARY_FILE.test(file))
    .map((file) => readFileSync(join(root, file), "utf8"));

const source = [
  ...read(SRC),
  ...read(join(SRC, "../../../packages/pipeline/src")),
  readFileSync(join(SRC, "lib/i18n.ts"), "utf8").split("export const DICTIONARIES")[1],
].join("\n");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Koddaki `önek.${…}sonek` parçaları; iç içe şablonlar da bulunsun diye bütün şablon değil baş kısmı aranır. */
const patterns = [...source.matchAll(/`((?:[\w-]+\.)+[\w-]*)\$\{(?:[^{}`]|\{[^{}]*\})*\}([\w.-]*)(`|\$\{)/g)].map(
  ([, head, tail, end]) => new RegExp(`^${escape(head!)}[^.]+${escape(tail!)}${end === "`" ? "$" : ""}`),
);
const literals = new Set([...source.matchAll(/["'`]([A-Za-z][\w-]*(?:\.[\w-]+)+)["'`]/g)].map((match) => match[1]!));

const used = (key: string) => literals.has(key) || patterns.some((pattern) => pattern.test(key));

describe("sözlük", () => {
  it("kullanılmayan anahtar taşımaz", () => {
    expect(Object.keys(DICTIONARIES.tr).filter((key) => !used(key) && !used(key.replace(/\.(one|other)$/, "")))).toEqual([]);
  });

  it("iki dilde aynı anahtarları taşır", () => {
    expect(Object.keys(DICTIONARIES.en).sort()).toEqual(Object.keys(DICTIONARIES.tr).sort());
  });
});
