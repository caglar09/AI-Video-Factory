import { DEFAULT_REAL_HEIGHT, VERTICAL_SAFE, keepShotLayers, namesMatch, type DialogueLayout, type Timeline, type VectorShot } from "@ys/core";

/**
 * Diyalog yerleşimlerinin tek geometri kaynağı: paneller, yüz/yazı/balon alanı, öğe alanı, altyazı bandı ve kişilerin
 * yeri. Güvenli alan yalnız yüzler, yazılar ve altyazı içindir; gövdeler ve oda karenin gerçek kenarına kadar sürer, bir
 * kişiyi yalnız kare kenarı (ya da önündeki masa) keser.
 */
export interface DialogueBox { x: number; y: number; w: number; h: number }

/** Bir kişinin yeri (çizimin ekran pikseli): yatay merkez, baş tepesi, kalça çizgisi ve baş genişliği üst sınırı. */
/** knee: alt kenar dize kadar inebilir (bölünmüş ekranın alt yarısı). */
export interface DialogueSlot { x: number; top: number; hip: number; maxHead: number; front?: boolean; knee?: boolean }

export interface DialogueFrame {
  layout: DialogueLayout;
  /** Yüzlerin, yazıların ve balonların kalacağı alan (platform arayüzü dışında). */
  safe: DialogueBox;
  /** Boyu yüzünden kısalan kişinin çenesinin inebileceği en alt çizgi: güvenli alanın altı ve iki satır altyazının üstü. */
  faceFloor: number;
  /** Ekran öğesine ayrılan boş alan (kart, şerit, liste). */
  free?: DialogueBox;
  /** Kameranın zemin çizgisine yaklaşması (oda büyür; kişiler yerlerine göre ayrıca yerleşir). */
  zoom: number;
  /** Oda bulanık ve koyu (arkada yalnız bağlam kalır). */
  soften: boolean;
  /** Panelde yazı ve balon boyu: tam karedekiyle aynı görünsün. */
  textScale: number;
  /** Panelin içinde çiziliyor (bölünmüş ekran). */
  panel: boolean;
  /** Panelde bir nesnenin bütün görünebildiği alan: altyazı bandı ve ayraç dışında kalan yarı. */
  seen?: DialogueBox;
  /** Kişi sayısına göre yerler, soldan sağa. */
  slots(count: number): DialogueSlot[];
}

const isVertical = (width: number, height: number) => height > width;

/** Platform arayüzünün dışında kalan alan (tam kare). */
function safeArea(width: number, height: number): DialogueBox {
  return isVertical(width, height)
    ? { x: 30, y: VERTICAL_SAFE.top, w: width - VERTICAL_SAFE.right - 30, h: height - VERTICAL_SAFE.top - VERTICAL_SAFE.bottom }
    : { x: Math.round(width * 0.05), y: Math.round(height * 0.06), w: Math.round(width * 0.9), h: Math.round(height * 0.76) };
}

/** Yüzün inebileceği en alt çizgi. Altyazı (Episode.tsx) alttan boşlukla durur ve iki satırda 135 px tutar. */
function faceFloor(width: number, height: number): number {
  const safe = safeArea(width, height);
  // 10 px: baş eğilip nefes aldıkça çene biraz iner.
  return Math.min(safe.y + safe.h, height - (isVertical(width, height) ? VERTICAL_SAFE.bottom + 20 : 90) - 145);
}

/** Bölünmüş ekranın iki paneli: karenin tamamını doldurur (dikeyde üst üste, yatayda yan yana). */
export function splitPanels(width: number, height: number): [DialogueBox, DialogueBox] {
  if (isVertical(width, height)) return [{ x: 0, y: 0, w: width, h: height / 2 }, { x: 0, y: height / 2, w: width, h: height / 2 }];
  return [{ x: 0, y: 0, w: width / 2, h: height }, { x: width / 2, y: 0, w: width / 2, h: height }];
}

/**
 * Dikey bölünmüş (iki kişi) ve öğeli (tek konuşan) karede altyazının durduğu bant; ötekilerde altyazı her zamanki
 * yerindedir. Kişi sayısı yerleşimin gerçekten uygulandığını söyler: tutmayan çekim geniş gibi yerleşir.
 */
export function captionBand(spec: Pick<VectorShot, "dialogueLayout" | "layers"> | undefined, assets: Timeline["vectorAssets"], width: number, height: number): DialogueBox | undefined {
  if (!isVertical(width, height) || !spec) return undefined;
  const people = spec.layers.filter((layer) => assets[layer.asset]?.kind === "character").length;
  const k = height / 1920;
  if (spec.dialogueLayout === "split" && people === 2) return { x: 0, y: 875 * k, w: width, h: 170 * k };
  if (spec.dialogueLayout === "card_speaker" && people <= 1) return { x: 0, y: 780 * k, w: width, h: 165 * k };
  return undefined;
}

/** Tasarım ölçüleri 1080×1920 ve 1920×1080 içindir; başka boyda oranla büyür. */
function scaled(slot: DialogueSlot, sx: number, sy: number): DialogueSlot {
  return { ...slot, x: slot.x * sx, top: slot.top * sy, hip: slot.hip * sy, maxHead: slot.maxHead * sx };
}

type Slots = Record<"wide" | "close" | "card_speaker", (count: number) => DialogueSlot[]>;

const PORTRAIT: Slots = {
  close: () => [{ x: 480, top: 450, hip: 1950, maxHead: 760 }],
  card_speaker: () => [{ x: 480, top: 1040, hip: 1860, maxHead: 480 }],
  wide: (count) =>
    count <= 1
      ? [{ x: 480, top: 660, hip: 1600, maxHead: 560 }]
      : count === 2
        // Başlar arasında eğilme ve saç payı kalır (400 px başlar 436 px aralıkta birbirine biniyordu; 360 px başta saçlar değiyordu).
        ? [{ x: 240, top: 750, hip: 1615, maxHead: 344 }, { x: 720, top: 750, hip: 1615, maxHead: 344 }]
        // Üçlü üçgen dizilir: yandakiler arkada ve yukarıda, ortadaki önde; saçlar hafifçe biner, yüzler açık kalır.
        : [{ x: 215, top: 790, hip: 1460, maxHead: 290 }, { x: 485, top: 1000, hip: 1920, maxHead: 320, front: true }, { x: 750, top: 790, hip: 1460, maxHead: 290 }],
};

const LANDSCAPE: Slots = {
  close: () => [{ x: 960, top: 150, hip: 1208, maxHead: 560 }],
  card_speaker: () => [{ x: 1440, top: 170, hip: 1060, maxHead: 460 }],
  wide: (count) => (count <= 1 ? [960] : count === 2 ? [614, 1306] : [422, 960, 1498]).map((x) => ({ x, top: 200, hip: 1019, maxHead: 420 })),
};

/**
 * Ekran öğeli geniş çekim: öğenin boş alanı ve kişilerin yeri. Dikeyde öğe başların üstündedir (ad etiketine pay
 * kalır); yatayda iki kişi sağa çekilir, üç kişide öğe üstte şerit olur, tek kişide öğeli (card_speaker) yerleşim kullanılır.
 */
function wideRoom(vertical: boolean, count: number): { free: readonly [number, number, number, number]; slots: DialogueSlot[] } {
  if (vertical) return { free: [60, 260, 870, count <= 1 ? 300 : count === 2 ? 370 : 410], slots: PORTRAIT.wide(count) };
  if (count <= 1) return { free: [96, 65, 844, 815], slots: LANDSCAPE.card_speaker(1) };
  if (count === 2) return { free: [80, 70, 820, 800], slots: [1180, 1640].map((x) => ({ x, top: 240, hip: 1060, maxHead: 330 })) };
  return { free: [96, 50, 1728, 230], slots: [422, 960, 1498].map((x) => ({ x, top: 380, hip: 1170, maxHead: 340 })) };
}

const ZOOM: Record<DialogueLayout, number> = { wide: 1, close: 1.25, split: 1.2, card_speaker: 1.15, full_element: 1 };

/**
 * Bir çizimin (tam kare ya da bölünmüş panel) yerleşim bilgisi. panel: bölünmüş ekranın kaçıncı yarısı; width/height o
 * yarının boyudur. room: karede ekran öğesi var ve bu kadar kişi ona yer bırakır.
 */
export function dialogueFrame(layout: DialogueLayout, width: number, height: number, panel?: 0 | 1, room?: number): DialogueFrame {
  const base = { layout, zoom: ZOOM[layout], soften: layout === "card_speaker" || layout === "full_element" };
  if (panel !== undefined) {
    // Panel boyundan tam kare: dikeyde paneller üst üste (panel yatık durur), yatayda yan yana.
    const stacked = width > height;
    const full = stacked ? { w: width, h: height * 2 } : { w: width * 2, h: height };
    const [sx, sy] = [full.w / (stacked ? 1080 : 1920), full.h / (stacked ? 1920 : 1080)];
    const area = safeArea(full.w, full.h);
    const box = splitPanels(full.w, full.h)[panel];
    // Dikeyde ortadaki altyazı bandı da yüz ve yazı alanının dışında.
    const band = stacked ? { top: 875 * sy, bottom: 1045 * sy } : undefined;
    const y0 = Math.max(area.y, panel === 1 && band ? band.bottom : box.y);
    const h = Math.min(area.y + area.h, panel === 0 && band ? band.top : box.y + box.h) - y0;
    // Yatayda iki panelde de dış pay kadar boşluk (ortadaki çizgiye de).
    const safe = stacked ? { x: area.x, y: y0 - box.y, w: area.w, h } : { x: area.x, y: y0, w: box.w - 2 * area.x, h };
    const slot: DialogueSlot = stacked
      // İki yarıdaki kişi aynı boydadır. Alttakinin çenesi platform arayüzünün üstünde kalsın diye baş yukarıdadır;
      // bu yüzden alt kenar dizden kesebilir (ayakları göstermek için küçültülürse üsttekinden belirgin küçük çıkar).
      ? panel === 0 ? { x: 480, top: 280, hip: 1068, maxHead: 440 } : { x: 480, top: 92, hip: 870, maxHead: 440, knee: true }
      : { x: 480, top: 180, hip: 1058, maxHead: 460 };
    const top = stacked && panel === 1 ? band!.bottom - box.y : 0;
    const seen = { x: 0, y: top, w: box.w, h: (stacked && panel === 0 ? band!.top : box.h) - top };
    // Yan yana panelde yüz sınırı tam karedekiyle aynıdır; üst üste panellerde boy farkı uygulanmaz.
    return { ...base, safe, seen, faceFloor: stacked ? safe.y + safe.h : faceFloor(full.w, full.h), textScale: stacked ? 2 : 1, panel: true, slots: () => [scaled(slot, sx, sy)] };
  }
  const vertical = isVertical(width, height);
  const [sx, sy] = [width / (vertical ? 1080 : 1920), height / (vertical ? 1920 : 1080)];
  const box = ([x, y, w, h]: readonly [number, number, number, number]): DialogueBox => ({ x: x * sx, y: y * sy, w: w * sx, h: h * sy });
  const wide = layout === "wide" && room !== undefined ? wideRoom(vertical, room) : undefined;
  const free = wide
    ? box(wide.free)
    : layout === "full_element"
      ? box(vertical ? [60, 260, 870, 1020] : [96, 80, 1728, 780])
      : layout === "card_speaker"
        ? box(vertical ? [60, 260, 870, 515] : [96, 65, 844, 815])
        : undefined;
  // Bölünmüş yerleşim iki kişi bulunamazsa, yakın ve öğeli yerleşim birden çok kişiyle geniş gibi yerleşir.
  const table = vertical ? PORTRAIT : LANDSCAPE;
  const people = (count: number) =>
    layout === "full_element" ? [] : wide && count === room ? wide.slots : table[layout === "split" || count > 1 ? "wide" : layout](count);
  return { ...base, safe: safeArea(width, height), faceFloor: faceFloor(width, height), ...(free ? { free } : {}), textScale: 1, panel: false, slots: (count) => people(count).map((slot) => scaled(slot, sx, sy)) };
}

/** Kişinin gerçek boyu (m); yazılmamışsa yetişkin boyu. */
export const realHeightOf = (asset: Timeline["vectorAssets"][string]): number => asset.meta?.realHeight ?? DEFAULT_REAL_HEIGHT.character;

/** Verilenlerin en uzunu (eşitlikte ilki). */
export const tallestOf = (people: Timeline["vectorAssets"][string][]) => people.reduce((a, b) => (realHeightOf(b) > realHeightOf(a) ? b : a));

/** Kişinin çiziminden gereken ölçüler (kutunun yüksekliğine oranla). */
export interface PersonShape {
  /** Baş tepesinin kutunun üstünden uzaklığı. */
  top: number;
  /** Kalça çizgisinin kutunun üstünden uzaklığı. */
  hip: number;
  /** Baş genişliği. */
  head: number;
}

/**
 * Kişinin ekrandaki kutusu: baş tepesi ve kalça yuvadaki yerlerine gelir (baş çok genişse küçülür). Karenin alt kenarı
 * diz ile ayak arasına düşecekse kişi küçülür ve ayakları görünür: kare bacağı bileğin yakınından kesmez.
 */
export function placeInSlot(slot: DialogueSlot, shape: PersonShape, bottom: number): { x: number; y: number; height: number } {
  let height = Math.min((slot.hip - slot.top) / (shape.hip - shape.top), slot.maxHead / shape.head);
  const shown = (bottom - slot.top) / height + shape.top;
  if (shown > shape.hip + (slot.knee ? 0.14 : 0.07) && shown < 0.945) height = (bottom - slot.top) / (0.96 - shape.top);
  return { x: slot.x, y: slot.top - shape.top * height + height, height };
}

/**
 * Bölünmüş ekrandaki iki bağımsız sahne; kalan katmanların başvuruları yeniden eşlenir. tallest: çekimin en uzun kişisi;
 * her panel tek kişiyle çizildiği için öteki yarının boyu başka yoldan bilinemez.
 */
export function splitPanelSpecs(spec: VectorShot, assets: Timeline["vectorAssets"]): { spec: VectorShot; indices: number[]; person: string; tallest: Timeline["vectorAssets"][string] }[] {
  const people = spec.layers.flatMap((layer, i) => assets[layer.asset]?.kind === "character" ? [i] : []);
  if (people.length !== 2) return [];
  const tallest = tallestOf(people.map((i) => assets[spec.layers[i]!.asset]!));
  return people.map((person) => {
    const keep = spec.layers.map((layer, i) => {
      if (assets[layer.asset]?.kind === "character") return i === person;
      return layer.heldBy === undefined || assets[spec.layers[layer.heldBy]?.asset ?? ""]?.kind !== "character" || layer.heldBy === person;
    });
    const indices = keep.flatMap((yes, i) => yes ? [i] : []);
    const texts = spec.texts.filter((text) => {
      if (text.style !== "label") return person === people[0];
      const named = people.find((i) => namesMatch(assets[spec.layers[i]!.asset]?.meta?.check?.name ?? "", text.text));
      const nearest = [...people].sort((a, b) => Math.abs(spec.layers[a]!.x - text.x) - Math.abs(spec.layers[b]!.x - text.x))[0];
      return (named ?? nearest) === person;
    });
    return { spec: { ...keepShotLayers(spec, keep), texts }, indices, person: spec.layers[person]!.asset, tallest };
  });
}
