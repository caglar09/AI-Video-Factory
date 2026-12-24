import type { LineStyle, RIG } from "./vector.ts";

/**
 * Uzuv konturu (24 Ara): tasarımcıya "her şeklin konturu olsun" deniyordu, ama kol ve bacak üç ayrı grupta döner;
 * her parça kendi kapalı konturuyla çizilince dirsek ve dizde halka, omuzda topuz, bükülünce dikiş görünüyordu (Evliya
 * Çelebi: 9 çizimin hepsi uzuvdan 5/10). Tasarımcı uzuv parçalarını yalnız dolgu çizer; konturu kod, dolguların altına
 * serilen bir kopyayla verir: parçaların birleşimi tek bir siluet olur.
 * El de aynı silüete katılır (25 Ara): kendi 3 px'lik konturuyla bileğe yapıştırılmış gibi duruyor, bilekte dikiş
 * bırakıyordu.
 */

/** Alta serilen kopyanın çizgi kalınlığı: yarısı dolgunun altında kalır. `flat` stilde kontur yoktur. */
const WIDTH: Record<LineStyle, number> = { outline: 8, sketch: 6, ink: 7, flat: 0 };
const INK = "#1d1a24";
/** Bu kalınlıktan ince koyu çizgiler kıvrım ve ayrıntıdır; kalınları parçanın konturudur (artık koddan gelir). */
const CONTOUR_MIN = 3.5;
/** Omuzda kontur, eklemin bu kadar altına kadar gövdenin üstünde çizilmez (gövdenin üstünde topuz olmasın). */
const ARMPIT = 16;
/** Koltuk altı çizgisinin ucu bu eğimli kesikle sivrilerek biter (küt uç olmasın): eklemden iç yana / yukarı-aşağı. */
const TAPER = { across: 40, along: 40 };
/** Bundan saydam dolgu (gölge, parlama) kontur kopyasına girmez; suluboya gibi yarı saydam gövde girer. */
const FAINT = 0.4;

interface Node {
  name: string;
  attrs: string;
  children: Node[];
}

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "line"]);
const PAINT = /\s(?:id|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|stroke-opacity|stroke-dasharray|style)="[^"]*"/g;
const STROKE = /\sstroke(?:-width|-linecap|-linejoin|-opacity|-dasharray)?="[^"]*"/g;

/** Temizlenmiş SVG (sanitizeSvg): yalnız etiketler, çift tırnaklı öznitelikler. */
function parse(svg: string): Node {
  const root: Node = { name: "", attrs: "", children: [] };
  const stack = [root];
  for (const [, closing, name, attrs, selfClosing] of svg.matchAll(/<(\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s=>/]+="[^"]*")*)\s*(\/?)>/g)) {
    if (closing) {
      stack.pop();
      continue;
    }
    const node: Node = { name: name!, attrs: attrs!, children: [] };
    stack.at(-1)!.children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

const print = (n: Node): string =>
  n.children.length ? `<${n.name}${n.attrs}>${n.children.map(print).join("")}</${n.name}>` : `<${n.name}${n.attrs}/>`;

const attr = (attrs: string, name: string): string | undefined =>
  new RegExp(`(?:^|;|\\s)style="(?:[^"]*;)?${name}:([^;"]*)`).exec(attrs)?.[1]?.trim() ?? new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1];

const idOf = (n: Node): string | undefined => attr(n.attrs, "id");

interface Paint {
  fill: string;
  stroke: string;
  width: number;
  opacity: number;
}

const paintOf = (n: Node, from: Paint): Paint => ({
  fill: attr(n.attrs, "fill") ?? from.fill,
  stroke: attr(n.attrs, "stroke") ?? from.stroke,
  width: Number(attr(n.attrs, "stroke-width") ?? from.width),
  opacity: from.opacity * Number(attr(n.attrs, "opacity") ?? 1) * Number(attr(n.attrs, "fill-opacity") ?? 1),
});

const isDark = (value: string): boolean => {
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim())?.[1];
  if (!hex) return /^black$/i.test(value.trim());
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return 0.299 * r! + 0.587 * g! + 0.114 * b! < 90;
};

/** Parçanın kendi şekilleri (iç iskelet grupları hariç): alt kopyaya girecek ağaç döner, parçadaki konturlar temizlenir. */
function underCopy(part: Node, skip: Set<string>, inherited: Paint): Node[] {
  let main: string | undefined;
  const walk = (node: Node, from: Paint): Node[] => {
    const copies: Node[] = [];
    node.children = node.children.filter((child) => {
      const id = idOf(child);
      if (id && skip.has(id)) return true;
      const paint = paintOf(child, from);
      if (child.name === "g") {
        const inner = walk(child, paint);
        if (inner.length) copies.push({ name: "g", attrs: child.attrs.replace(PAINT, ""), children: inner });
        return true;
      }
      if (!SHAPES.has(child.name)) return true;
      if (paint.fill === "none" || child.name === "line" || child.name === "polyline") {
        // Elle çizilmiş parça konturu düşer (dikişi o yapar); ince kıvrım çizgisi ve açık renk süs kalır.
        return !(isDark(paint.stroke) && paint.width >= CONTOUR_MIN);
      }
      // Çok soluk şekil (gölge, parlama) siluete katılmaz.
      if (paint.opacity < FAINT) return true;
      main ??= paint.fill;
      // Ana dolguyla aynı renkteki şekil siluetin parçasıdır: kendi konturu eklemde halka olur. Manşet, çizme kalır.
      if (paint.fill === main && isDark(paint.stroke)) child.attrs = `${child.attrs.replace(STROKE, "")} stroke="none"`;
      copies.push({ name: child.name, attrs: child.attrs.replace(PAINT, ""), children: [] });
      return true;
    });
    return copies;
  };
  return walk(part, inherited);
}

/** Kodun eklediği kontur kopyalarını ve kırpma yollarını geri alır (yeniden çizime temiz çizim gider). */
export function unweldLimbs(svg: string): string {
  if (!svg.includes('id="weld-')) return svg;
  const root = parse(svg);
  const clean = (node: Node) => {
    node.children = node.children.filter((child) => !idOf(child)?.startsWith("weld-"));
    node.children.forEach(clean);
  };
  clean(root);
  return root.children.map(print).join("");
}

/** Gövdenin silüeti: body grubunda belge sırasındaki ilk dolu yol (dönüşümleriyle). Yoksa omuz düz kesilir. */
function torsoOf(body: Node, from: Paint, transform = ""): { d: string; transform: string } | undefined {
  const own = [transform, attr(body.attrs, "transform")].filter(Boolean).join(" ");
  for (const child of body.children) {
    const paint = paintOf(child, from);
    if (child.name === "g") {
      const found = torsoOf(child, paint, own);
      if (found) return found;
    } else if (child.name === "path" && paint.fill !== "none" && paint.opacity >= FAINT) {
      const d = attr(child.attrs, "d");
      if (d) return { d, transform: [own, attr(child.attrs, "transform")].filter(Boolean).join(" ") };
    }
  }
  return undefined;
}

const shape = (d: string, extra = ""): Node => ({ name: "path", attrs: `${extra} d="${d}"`, children: [] });

/**
 * Kolun kontur kopyasının omuzda görünen bölgesi. Gövdenin üstünde koltuk altından yukarıda çizgi yoktur: dış omuz
 * eğrisi gövdenin omuz çizgisine değdiği noktaya kadar sürer (eskiden eklemin x'inde dik kesiliyor, omuzda beyaz çentik
 * kalıyordu). İki ayrı kırpma döner, ikisinin kopyası üst üste serilir: kolla birlikte dönen "koltuk altının altı" ve
 * gövdede sabit kalan "gövdenin dışı" (`weld-clip-arm-*-torso`; render kolun dönüşünü ters uygular, yoksa kol kalkınca
 * göğüste sivri çentikler kalıyordu). Tek clipPath'te birleştirilmez: Chrome evenodd çocuğu olan birleşik kırpmayı
 * yanlış çiziyor. Gövde yolu bulunamazsa eski düz kesik kalır (dış yan ve koltuk altının altı).
 */
const shoulderClips = (x: number, y: number, torso: ReturnType<typeof torsoOf>): Node[][] => {
  const dir = x < 200 ? 1 : -1;
  const [far, out] = dir > 0 ? [800, -400] : [-400, 800];
  const armpit = y + ARMPIT;
  const slant = `${x} ${armpit + TAPER.along}L${x + dir * TAPER.across} ${armpit - TAPER.along}H${far}V1200`;
  if (!torso) return [[shape(`M${out}-400H${x}V1200H${out}Z`), shape(`M${slant}H${x}Z`)]];
  const outside = shape(`${torso.d}M-400-400H800V1200H-400Z`, ` clip-rule="evenodd"${torso.transform ? ` transform="${torso.transform}"` : ""}`);
  return [[shape(`M${out} ${armpit + TAPER.along}H${x}L${x + dir * TAPER.across} ${armpit - TAPER.along}H${far}V1200H${out}Z`)], [outside]];
};

/**
 * İskeletli karakterin kol (el dahil) ve bacaklarına tek siluet konturu verir. `side`: yan görünüşte kollar gövdenin önündedir,
 * omuz kırpılmaz. Zincirinde alt parçası olmayan uzuv olduğu gibi kalır.
 */
export function weldLimbs(svg: string, style: LineStyle, pivots: (typeof RIG)["pivots"] | Record<string, readonly [number, number]>, side = false): string {
  const width = WIDTH[style];
  if (!width) return svg;
  const root = parse(unweldLimbs(svg));
  const top = root.children.find((c) => c.name === "svg");
  if (!top) return svg;
  const find = (node: Node, id: string, from: Paint): { node: Node; paint: Paint } | undefined => {
    for (const child of node.children) {
      const paint = paintOf(child, from);
      if (idOf(child) === id) return { node: child, paint };
      const found = find(child, id, paint);
      if (found) return found;
    }
    return undefined;
  };
  const clips: Node[] = [];
  const clip = (id: string, children: Node[]): string => {
    clips.push({ name: "clipPath", attrs: ` id="weld-clip-${id}"`, children });
    return ` clip-path="url(#weld-clip-${id})"`;
  };
  const under = (id: string, copies: Node[], clipped: string): Node => ({
    name: "g",
    attrs: ` id="weld-${id}" fill="none" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"${clipped}`,
    children: copies,
  });
  const base: Paint = paintOf(top, { fill: "#000", stroke: "none", width: 1, opacity: 1 });
  const body = side ? undefined : find(top, "body", base);
  const torso = body && torsoOf(body.node, body.paint);
  /** Alt parça yalnız kendi ekleminin altından konturlanır. */
  const below = (id: string, y: number) => clip(id, [shape(`M-400 ${y}H800V1200H-400Z`)]);

  for (const [upper, lower, hand] of [["arm-l", "forearm-l", "hand-l"], ["arm-r", "forearm-r", "hand-r"], ["leg-l", "shin-l"], ["leg-r", "shin-r"]] as const) {
    const parent = find(top, upper, base);
    const child = parent?.node.children.find((c) => idOf(c) === lower);
    if (!parent || !child) continue;
    const upperCopies = underCopy(parent.node, new Set([lower]), parent.paint);
    const lowerCopies = underCopy(child, new Set(hand ? [hand] : []), paintOf(child, parent.paint));
    const [x, y] = pivots[upper]!;
    const shoulder =
      !side && upper.startsWith("arm")
        ? shoulderClips(x, y, torso).map((shapes, i) => {
            const id = i ? `${upper}-torso` : upper;
            return under(id, upperCopies, clip(id, shapes));
          })
        : [under(upper, upperCopies, "")];
    // Alt parça üstte durur (dirsek büküldüğünde ön kol kameraya yakındır); konturu yalnız eklemin altından başlar.
    const joint = below(lower, pivots[lower]![1]);
    const palm = hand ? child.children.find((c) => idOf(c) === hand) : undefined;
    if (hand && palm) {
      const palmPaint = paintOf(palm, paintOf(child, parent.paint));
      // Elin kontur kopyası ön kolun dolgusunun altında kalır: bilekte çizgi olmaz, el ile kol tek siluettir.
      // Önce kopya çıkarılır: underCopy elin çocuk dizisini yeniler.
      const palmCopies = underCopy(palm, new Set(), palmPaint);
      palm.children.unshift(under(hand, palmCopies, below(hand, pivots[hand]![1])));
    }
    child.children.unshift(under(lower, lowerCopies, joint));
    parent.node.children = [...shoulder, ...parent.node.children.filter((c) => c !== child), child];
  }
  if (clips.length) top.children.unshift({ name: "defs", attrs: ` id="weld-defs"`, children: clips });
  return root.children.map(print).join("");
}
