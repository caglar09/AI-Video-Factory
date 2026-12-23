import type { Stop } from "../ui/kit/stop-rail";
import type { CharacterBuild, LookGroup } from "./character-build-types";
import type { MessageKey, Translate } from "./i18n";
import { withReturn, type ReturnRequest } from "./return-to";
import { characterBuildHref, characterHref } from "./routes";

/** Karakter kurmanın adımları (plan §4.6): hangi iş durumunda hangi sayfa ve adım açılır (F15). */

export type BuildStep = "describe" | "main" | "views";
export const parseBuildStep = (value: string | undefined): BuildStep | undefined => (value === "describe" || value === "main" || value === "views" ? value : undefined);

/** On iki sabit kutu, ekrandaki sırayla. */
export const FIXED_GROUPS: readonly { group: Exclude<LookGroup, "custom">; slots: readonly string[] }[] = [
  { group: "direction", slots: ["front", "right", "left", "back"] },
  { group: "expression", slots: ["expression-1", "expression-2", "expression-3", "expression-4"] },
  { group: "pose", slots: ["pose-1", "pose-2", "pose-3", "pose-4"] },
];
const NAMES: Record<string, string> = {
  "expression-1": "happy", "expression-2": "sad", "expression-3": "angry", "expression-4": "surprised",
  "pose-1": "standing", "pose-2": "walking", "pose-3": "sitting", "pose-4": "gesturing",
};

/** Sabit kutunun sözlük anahtarı: yön, ifade ya da poz. */
export const slotName = (slot: string): MessageKey => `panels.character.slot.${NAMES[slot] ?? slot}` as MessageKey;

/** Kutunun ekrandaki adı; özel görünümde kullanıcının yazdığı ad. */
export const boxName = (box: { slotId: string; label?: string }, t: Translate): string => box.label ?? t(slotName(box.slotId));

const hasViews = (build: Pick<CharacterBuild, "boxes">) => build.boxes.some((box) => box.slotId !== "front" && box.itemId);

/**
 * `/characters/<id>/build` hangi adımı açar; "review" görünüm onayıdır (karakter sayfası). Sayfa yenilense de aynı iş
 * durumundan aynı adım çıkar.
 */
export function buildStep(build: CharacterBuild, asked?: BuildStep): BuildStep | "review" {
  const { work, usable } = build;
  if (asked === "describe") return "describe";
  if (asked === "main" || !usable || work?.drawingMain || work?.gate === "main") return "main";
  if (asked === "views") return "views";
  if (work && work.state !== "done") {
    if (work.gate === "views") return "views";
    if (work.state === "running" || work.gate === "review" || work.gate === "cost") return "review";
    // Yarım kalan ya da hata veren iş: istenmiş ya da çizilmiş görünüm varsa onay sayfası "Devam et" gösterir.
    return hasViews(build) || build.boxes.some((box) => box.requested) ? "review" : "views";
  }
  return hasViews(build) || build.approved ? "review" : "views";
}

/** Dönüş isteği taşıyan iç adres. */
export const keepReturn = (href: string, ret?: ReturnRequest): string => (ret ? withReturn(href, ret) : href);

/** Adım çizgisi: biten adım tıklanır, sırası gelmemiş olan tıklanmaz. */
export function buildStops(build: Pick<CharacterBuild, "id" | "boxes" | "usable" | "approved">, t: Translate, ret?: ReturnRequest): Stop[] {
  const { id, usable, approved } = build;
  const views = hasViews(build);
  const step = (name: BuildStep) => keepReturn(characterBuildHref(id, name), ret);
  return [
    { id: "describe", label: t("character-build.step.describe"), done: true, href: step("describe") },
    { id: "main", label: t("character-build.step.main"), done: usable, href: step("main") },
    { id: "views", label: t("character-build.step.views"), done: views, ...(usable ? { href: step("views") } : {}) },
    { id: "approve", label: t("character-build.step.approve"), done: approved, ...(usable ? { href: keepReturn(characterHref(id), ret) } : {}) },
  ];
}

/** Dönüş bağlantısının ve onay düğmesinin adı. */
export const returnKind = (ret: ReturnRequest): "video" | "photo" | "character" | "game-asset" | "model3d" | "project" =>
  ret.target.kind === "tool" ? ret.target.tool : ret.target.kind === "cast" ? "video" : "project";
