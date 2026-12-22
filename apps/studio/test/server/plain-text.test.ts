// Yeni arayüzün metin ve renk kuralları (docs/YENI_ARAYUZ_PLANI.md §8.1, §10): iki dilde aynı anahtarlar, iç adların ekrana çıkmaması,
// bileşenlerde sözlük dışı metin olmaması ve yazıların okunur karşıtlığı.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DICTIONARIES } from "../../src/lib/i18n.ts";

const SRC = join(import.meta.dirname, "../../src");
const DICT_DIR = join(SRC, "lib/i18n");
const KIT_DIR = join(SRC, "ui/kit");

/** Ekranda görünmeyecek iç adlar (§10.3). Sözcük başında aranır; ekli hâlleri de ("providers", "workflow'u") yakalanır. */
const FORBIDDEN = [
  "asset-guess", "asset-gate", "t2i", "i2i", "i2i_multiref", "i2v", "tts", "stt", "llm", "workflow", "keyframes", "timeline", "concept", "slot", "atlas",
  "manifest", "extrude", "provider", "stage", "gate", "tier", "preset", "vector", "mixed", "animated", "rubric", "lint", "fingerprint", "revision",
];
const FORBIDDEN_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${FORBIDDEN.join("|")})`, "iu");
/** "Animasyon" görünümünün resmî İngilizce adı (§10.2) listedeki bir sözcüktür; yalnız metnin tamamı buysa izinlidir. */
const LABELS = new Set(["Animated"]);
/** Uzman ipuçları ve teknik log iç adları yazabilir. */
const FREE_KEY = /^(advanced|log)\./;

export const forbiddenIn = (key: string, text: string): string | undefined => (FREE_KEY.test(key) || LABELS.has(text) ? undefined : FORBIDDEN_RE.exec(text)?.[1]);

const camel = (file: string) => file.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase());
const screens = await Promise.all(
  readdirSync(DICT_DIR).map(async (file) => {
    const name = file.replace(/\.ts$/, "");
    const module = (await import(`../../src/lib/i18n/${name}.ts`)) as Record<string, Record<string, string>>;
    return { name, tr: module[`${camel(name)}Tr`]!, en: module[`${camel(name)}En`]! };
  }),
);

describe("ekran sözlükleri", () => {
  it.each(screens)("$name: iki dilde aynı anahtarlar var, metinler dolu", ({ tr, en }) => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(tr).sort());
    expect([...Object.values(tr), ...Object.values(en)].filter((text) => !text.trim())).toEqual([]);
  });

  it.each(screens)("$name: değişkenler iki dilde aynı", ({ tr, en }) => {
    const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    expect(Object.keys(tr).filter((key) => names(tr[key]!).join() !== names(en[key]!).join())).toEqual([]);
  });

  it.each(screens)("$name: anahtarlar dosyanın adıyla başlar", ({ name, tr }) => {
    expect(Object.keys(tr).filter((key) => !key.replace(FREE_KEY, "").startsWith(`${name}.`))).toEqual([]);
  });

  it.each(screens)("$name: tek sözlüğe katılmış ve başka metin üstüne yazmamış", ({ tr, en }) => {
    for (const key of Object.keys(tr)) {
      expect(DICTIONARIES.tr[key as never], key).toBe(tr[key]);
      expect(DICTIONARIES.en[key as never], key).toBe(en[key]);
    }
  });

  it("aynı anahtar iki yerde tanımlı değil", () => {
    // Eski sözlükte aynı ad varsa birleştirmede biri sessizce kaybolur.
    const old = readFileSync(join(SRC, "lib/i18n.ts"), "utf8") + readFileSync(join(SRC, "lib/i18n-routing.ts"), "utf8");
    const keys = screens.flatMap(({ tr }) => Object.keys(tr));
    expect(keys.filter((key, i) => keys.indexOf(key) !== i)).toEqual([]);
    expect(keys.filter((key) => old.includes(`"${key}":`))).toEqual([]);
  });

  it.each(screens)("$name: iç adlar yok", ({ tr, en }) => {
    const found = [tr, en].flatMap((dict) => Object.entries(dict).flatMap(([key, text]) => (forbiddenIn(key, text) ? [`${key}: ${text}`] : [])));
    expect(found).toEqual([]);
  });
});

describe("yasak sözcük denetimi", () => {
  it("iç adları ekleriyle ve büyük harfle yakalar", () => {
    expect(forbiddenIn("jobs.x", "Pick a Provider")).toBe("Provider");
    expect(forbiddenIn("jobs.x", "two providers")).toBe("provider");
    expect(forbiddenIn("jobs.x", "Atlası indir")).toBe("Atlas");
    expect(forbiddenIn("jobs.x", "i2i_multiref açık")).toBe("i2i");
    expect(forbiddenIn("jobs.x", "Animated video")).toBe("Animated");
  });
  it("sözcük içini, izinli anahtarları ve görünüm adını geçirir", () => {
    expect(forbiddenIn("jobs.x", "Delegate, frontier, postage")).toBeUndefined();
    expect(forbiddenIn("advanced.jobs.x", "workflow")).toBeUndefined();
    expect(forbiddenIn("log.jobs.x", "tts")).toBeUndefined();
    expect(forbiddenIn("video.look.animation", "Animated")).toBeUndefined();
  });
});

/** JSX içinde etiketler arasında ya da okunan özniteliklerde düz yazı. Tek harf dışı her harf dizisi metin sayılır. */
function rawTexts(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const between = [...code.matchAll(/<\/?[A-Za-z][^<>]*(?:=>[^<>]*)*>([^<>{}]*\p{L}{2}[^<>{}]*)(?=<\/?[A-Za-z]|\{)/gu)].map((m) => m[1]!.trim());
  const attributes = [...code.matchAll(/\b(?:aria-label|title|placeholder|alt|label)="([^"]*\p{L}[^"]*)"/gu)].map((m) => m[1]!);
  return [...between.filter((text) => !/[;=()]/.test(text)), ...attributes];
}

describe("bileşenler", () => {
  it("denetim düz yazıyı bulur", () => {
    expect(rawTexts(`return <p className="a">Merhaba dünya</p>;`)).toEqual(["Merhaba dünya"]);
    expect(rawTexts(`<button onClick={() => x()} aria-label="Kapat">{t("a")}</button>`)).toEqual(["Kapat"]);
  });
  it.each(readdirSync(KIT_DIR).filter((file) => file.endsWith(".tsx")))("%s: sözlük dışı metin yok", (file) => {
    expect(rawTexts(readFileSync(join(KIT_DIR, file), "utf8"))).toEqual([]);
  });
});

describe("renkler", () => {
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  type Rgb = [number, number, number];
  const token = (name: string): { rgb: Rgb; alpha: number } => {
    const value = new RegExp(`--color-kit-${name}: ([^;]+);`).exec(css)![1]!;
    if (value.startsWith("#")) return { rgb: [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb, alpha: 1 };
    const [r, g, b, alpha] = value.match(/[\d.]+/g)!.map(Number);
    return { rgb: [r!, g!, b!], alpha: alpha! };
  };
  /** Zemin adı "badge-red/card" ise saydam rozet kartın üstüne boyanır. */
  const ground = (name: string): Rgb => {
    const [top, base] = name.split("/");
    const { rgb, alpha } = token(top!);
    if (!base) return rgb;
    const under = token(base).rgb;
    return rgb.map((v, i) => v * alpha + under[i]! * (1 - alpha)) as Rgb;
  };
  const luminance = (rgb: Rgb) => {
    const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const contrast = (text: string, back: string) => {
    const [a, b] = [luminance(token(text).rgb), luminance(ground(back))].sort((x, y) => y - x);
    return (a! + 0.05) / (b! + 0.05);
  };

  it("sönük metin kart üstünde yaklaşık 5,2:1", () => {
    expect(contrast("dim", "card")).toBeCloseTo(5.2, 0);
  });
  it.each([
    ...["text", "soft", "dim", "accent", "blue", "green", "red"].flatMap((text) => ["ground", "card", "field"].map((back) => [text, back])),
    ["on-accent", "accent"], ["ground", "accent"], ["ground", "green"], ["ground", "text"], ["log", "ground"], ["accent", "selected/field"],
    ["blue", "badge-blue/field"], ["accent", "badge-yellow/field"], ["red", "badge-red/field"],
  ])("%s yazı %s zeminde en az 4,5:1", (text, back) => {
    expect(contrast(text!, back!)).toBeGreaterThanOrEqual(4.5);
  });
  it("eski ekranların renkleri aynı kaldı", () => {
    for (const line of ["--color-ink: #0e0e10", "--color-panel: #17171a", "--color-panel-2: #1f1f23", "--color-line: #2c2c31", "--color-muted: #a1a1aa", "--color-accent: #f2b33d", "outline-offset: 3px"]) expect(css).toContain(`${line};`);
  });
});
