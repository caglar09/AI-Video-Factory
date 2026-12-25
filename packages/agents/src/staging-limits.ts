/**
 * "Motor neyi canlandırabilir" metni (25 Ara, Evliya bölümü: yazar diz çökme, uyuklama, yürürken yazma, ata binme,
 * yere serili halı istiyordu; motorda hiçbiri yok, yönetmen yaklaşık kuruyor, denetçi de ne bekleyeceğini bilmiyordu).
 * Senarist, senaryo doktoru, yönetmen ve kare denetçisi aynı metni okur. Eylem listesi animasyon türlerinin tamamını
 * kapsamak zorundadır (`Record<VectorAnimType, …>`): yeni bir tür eklenince burada karşılığı yazılmadan derlenmez.
 */
import { VectorExpression, type VectorAnimType } from "@ys/core";

/** Her animasyon türü kişi için ne demek; null: kişi eylemi değil (nesne ve yazı animasyonu). */
export const PERSON_ACTIONS: Record<VectorAnimType, string | null> = {
  fade_in: null,
  fade_out: null,
  slide_in: null,
  pop: null,
  float: null,
  sway: null,
  pulse: null,
  spin: null,
  shake: null,
  move: null,
  draw_on: null,
  walk: "walk sideways across a level floor",
  wave: "wave",
  nod: "nod",
  talk: "talk",
  point: "point at something",
  shrug: "shrug",
  explain: "explain with the hands",
  think: "think with a hand at the chin or head",
  cheer: "cheer with raised arms",
  surprised: "be startled",
  sit: "sit on a chair or bench",
  typing: "type on a keyboard at a desk",
  writing: "write at a desk or on a board, standing or seated",
  reading: "read a book or page held in the hands",
  show: "hold an object up for everyone to see",
  clap: "clap",
  hands_on_hips: "put the hands on the hips",
  arms_crossed: "cross the arms",
  give: "hand something to another person",
  shake_head: "shake the head",
  typewriter: null,
  count_up: null,
  kinetic: null,
};

/** Motorun canlandıramadığı an ve yerine geçen sahneleme; `uses` karşılığın dayandığı gerçek eylemler. */
export const STAND_INS: readonly { moment: string; instead: string; uses: readonly VectorAnimType[] }[] = [
  { moment: "sleeping, dozing, lying down or fainting", instead: "the person sits or stands quietly and the night or the dream shows in the light (a night mood, stars, a glow)", uses: ["sit"] },
  { moment: "kneeling, bowing, prostrating or crouching", instead: "the person stands or sits quietly and nods", uses: ["sit", "nod"] },
  { moment: "riding a horse, driving a vehicle or setting out on a journey", instead: "the person walks beside the horse or vehicle and both move the same way", uses: ["walk"] },
  { moment: "writing or reading while walking or travelling", instead: "walk first, then stand or sit and write at a desk or board, or read the pages held", uses: ["walk", "writing", "reading"] },
  { moment: "running, jumping, climbing, swimming, dancing, fighting or embracing", instead: "walk, cheer or be startled, and show the result", uses: ["walk", "cheer", "surprised"] },
  { moment: "turning their back or looking away from the viewer", instead: "keep them facing the viewer or the person beside them", uses: [] },
  { moment: "things lying flat on the floor or flying about (rugs, scattered pages)", instead: "put them on a table or in a hand; only symbols float", uses: [] },
];

export const STAGING_LIMITS = `What the picture can stage (people are drawn puppets seen from the front):
- A person can: ${Object.values(PERSON_ACTIONS).filter(Boolean).join("; ")}. A person can also hold an object, speak in a speech or thought bubble and look ${VectorExpression.options.join(", ")}.
- Nothing else moves them. For a moment the picture cannot show, use its stand-in:
${STAND_INS.map((s) => `- ${s.moment}: ${s.instead}`).join("\n")}`;
