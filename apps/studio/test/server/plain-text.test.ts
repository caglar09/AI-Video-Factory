// Yeni arayüzün metin ve renk kuralları (docs/YENI_ARAYUZ_PLANI.md §8.1, §10): iki dilde aynı anahtarlar, iç adların ekrana çıkmaması,
// bileşenlerde sözlük dışı metin olmaması ve yazıların okunur karşıtlığı.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";
import { DICTIONARIES } from "../../src/lib/i18n.ts";

const SRC = join(import.meta.dirname, "../../src");
const DICT_DIR = join(SRC, "lib/i18n");
/** Gömülü metin aranan klasörler. Yeni ekran klasörünü yazan faz buraya ekler. */
const SCANNED = ["ui/kit", "app/studio", "app/characters", "app/library/[itemId]", "app/projects", "app/videos/[id]", "app/jobs", "app/settings", "app/settings/connections", "app/settings/mcp"];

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

export const forbiddenIn = (key: string, text: string): string | undefined => (FREE_KEY.test(key) || LABELS.has(text) ? undefined : FORBIDDEN_RE.exec(key === "style-about.animated-film-3d" ? text.replace("3D animated film", "3D film") : text)?.[1]);

const camel = (file: string) => file.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase());
const screens = await Promise.all(
  readdirSync(DICT_DIR).map(async (file) => {
    const name = file.replace(/\.ts$/, "");
    const module = (await import(/* @vite-ignore */ pathToFileURL(join(DICT_DIR, file)).href)) as Record<string, Record<string, string>>;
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

/** Ekranda ya da ekran okuyucuda metin olan öznitelik ve alan adları; kendi bileşenlerimizin metin alan özellikleri de sayılır. */
const TEXT_PROPS = new Set(["aria-label", "aria-description", "aria-valuetext", "aria-roledescription", "title", "placeholder", "alt", "label", "hint", "sub", "note", "text", "submitLabel", "impact", "sentence"]);
/** Sözlük anahtarı metin değildir: "common.stops.video". */
const DICT_KEY = /^[a-z][\w-]*(\.[\w-]+)+$/;

interface Node { type: string; [field: string]: unknown }
const isNode = (value: unknown): value is Node => typeof (value as Node | null)?.type === "string";
const nodesIn = (node: Node): Node[] => Object.values(node).flat().filter(isNode);

/** İfadenin ekrana verebileceği düz yazılar. Koşulun kendisi, karşılaştırmalar ve çağrılar (t("…")) metin değildir. */
function textsOf(node: Node): string[] {
  const at = (...fields: string[]) => fields.flatMap((field) => textsOf(node[field] as Node));
  switch (node.type) {
    case "Literal": return typeof node.value === "string" ? [node.value] : [];
    case "TemplateLiteral": return [(node.quasis as { value: { cooked: string } }[]).map((part) => part.value.cooked).join("…"), ...(node.expressions as Node[]).flatMap(textsOf)];
    case "ConditionalExpression": return at("consequent", "alternate");
    case "LogicalExpression": return node.operator === "&&" ? at("right") : at("left", "right");
    case "BinaryExpression": return node.operator === "+" ? at("left", "right") : [];
    case "ArrayExpression": return (node.elements as Node[]).filter(isNode).flatMap(textsOf);
    case "JSXExpressionContainer": case "ParenthesizedExpression": case "TSAsExpression": case "TSSatisfiesExpression": case "TSNonNullExpression": return at("expression");
    default: return [];
  }
}

/** Bileşende sözlükten gelmeyen metinler: etiketler arasındaki yazı, okunan öznitelikler, onlarla aynı adlı alan ve varsayılan değerler. */
function rawTexts(source: string): string[] {
  const found: string[] = [];
  const nameOf = (node: Node) => String(node.name ?? node.value);
  const visit = (node: Node) => {
    if (node.type === "JSXText") found.push(String(node.value).replace(/&#?\w+;/g, " "));
    if (node.type === "JSXElement" || node.type === "JSXFragment") found.push(...(node.children as Node[]).filter((child) => child.type === "JSXExpressionContainer").flatMap(textsOf));
    const [name, value] = node.type === "JSXAttribute" ? [node.name, node.value] : node.type === "Property" ? [node.key, node.value] : node.type === "AssignmentPattern" ? [node.left, node.right] : node.type === "VariableDeclarator" ? [node.id, node.init] : [];
    if (isNode(name) && isNode(value) && TEXT_PROPS.has(nameOf(name))) found.push(...textsOf(value));
    nodesIn(node).forEach(visit);
  };
  visit(parseAst(source, { lang: "tsx" }) as unknown as Node);
  return found.map((text) => text.trim()).filter((text) => /\p{L}/u.test(text) && !DICT_KEY.test(text));
}

describe("bileşenler", () => {
  it.each([
    ["<p className=\"a\">Merhaba dünya</p>", ["Merhaba dünya"]],
    ["<button onClick={() => x()} aria-label=\"Kapat\">{t(\"a\")}</button>", ["Kapat"]],
    ["<p>{busy ? \"Kaydediliyor\" : \"Kaydet\"}</p>", ["Kaydediliyor", "Kaydet"]],
    ["<p>{busy ? \"x\" : \"y\"}</p>", ["x", "y"]],
    ["<p>{\"Merhaba\"}</p>", ["Merhaba"]],
    ["<p>{open && \"Kaydedildi\"}{name ?? \"Adsız\"}</p>", ["Kaydedildi", "Adsız"]],
    ["<button aria-label={`Sil ${name}`} />", ["Sil …"]],
    ["<button aria-label={\"Kapat\"} title={on ? `Aç` : t(\"b\")} />", ["Kapat", "Aç"]],
    ["<p>Ses (isteğe bağlı)</p>", ["Ses (isteğe bağlı)"]],
    ["<p>{n} iş</p>", ["iş"]],
    ["<p>{n + \" iş bekliyor\"}</p>", ["iş bekliyor"]],
    ["<>Fragment <b>içi</b></>", ["Fragment", "içi"]],
    ["<ul>{list.map((x) => <li key={x}>Satır; a = b</li>)}</ul>", ["Satır; a = b"]],
    ["<Kutu action={{ label: \"Geri al\" }} hint=\"İpucu\" />", ["Geri al", "İpucu"]],
    ["({ label = \"Kaydet\" }) => <p>{label}</p>", ["Kaydet"]],
  ])("denetim düz yazıyı bulur: %s", (jsx, texts) => {
    expect(rawTexts(`const a = ${jsx};`)).toEqual(texts);
  });
  it.each([
    "<p className={on ? \"text-white\" : \"text-kit-soft\"} data-part=\"kart\" role=\"radio\">{t(\"common.save\")}</p>",
    "<p>{kind === \"video\" ? t(\"a\") : list[\"b\"]} · {n}/{total}&nbsp;{\" \"}</p>",
    "<p>{t(on ? \"common.cancel\" : \"common.save\", { name: \"x\" })}{/* Not: açıklama */}</p>",
    "<button aria-label={t(\"common.close\")} title={title} onClick={() => { if (a < b && c > d) go(\"Enter\"); }}>⋯</button>",
    "{ label: \"common.stops.video\", line: \"basis-6 max-w-14\" }",
    "<img alt=\"\" src={`/api/assets/${key}`} />",
    "(a as Map<string, number>).get(\"Merhaba\")",
  ])("denetim boşuna uyarmaz: %s", (code) => {
    expect(rawTexts(`const a = ${code};`)).toEqual([]);
  });
  it.each(SCANNED.flatMap((folder) => readdirSync(join(SRC, folder)).filter((file) => file.endsWith(".tsx")).map((file) => join(folder, file))))("%s: sözlük dışı metin yok", (file) => {
    expect(rawTexts(readFileSync(join(SRC, file), "utf8"))).toEqual([]);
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
