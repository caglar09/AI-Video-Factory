import {
  fontFamily,
  typographyPair,
  type Typography,
  applyLineStyle,
  styleCraftOf,
  type StyleCraft,
  ARM_GESTURES,
  CONVERSE,
  floorYOf,
  FURNITURE,
  isWritable,
  KEYBOARD_NAME,
  namesMatch,
  prefixSvgIds,
  resolveLayout,
  RIG,
  RIG_SIDE,
  rigFor,
  rigArm,
  type Rig,
  sideAssetId,
  sanitizeSvg,
  uniqueCharacters,
  WORK,
  workBoard,
  workSurface,
  workTopOf,
  type FigureSpec,
  type LineStyle,
  type PlacedLayer,
  PARTICLE_EFFECTS,
  type RigPart,
  type SceneThree,
  type Timeline,
  type VectorAnim,
  type VectorAnimType,
  type VectorExpression,
  type VectorAsset,
  type VectorLayer,
  type VectorScreen,
  type VectorMood,
  type VectorShot,
  type VectorText,
  type Texture,
  type WordTiming,
  STAGE,
  TEXT_RULES,
  textureLayer,
  VERTICAL_SAFE,
} from "@ys/core";
import { useCallback, useMemo, useState, type CSSProperties, type ReactElement } from "react";
import { AbsoluteFill, Easing, Img, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";
import { inkPlates, plateOpacity, printProgress } from "./style-material.ts";
import { drawCss, drawPlan, type DrawPlan } from "./drawOn.ts";
import { PAPER, paperOf, translucentShare, withPaper } from "./paperBase.ts";
import { coverIn, drawnBottom, gridFor, hollowBacked, luminance as lightness, screenBox, screenFor, screenSvg, tableTopOf, type ScreenPerson, type ScreenRect } from "./screen.ts";
import { cameraDrift, depthOfField, lensScale, motionBlur, screenGlow } from "./lens.ts";
import { keyLight, lightOf } from "./light.ts";
import { isMaterialEntrance, visualVector } from "./entrance.ts";
import { Ambience, weatherIn } from "./Ambience.tsx";
import { Crowd, crowdFigures, crowdZ, figureAt, type CrowdAt, type CrowdFigure } from "./crowd.tsx";
import { CROWD } from "./crowd-timing.ts";
import { armBeats, BEAT, pulseAt, speechBeats, strokeAt } from "./beats.ts";
import { speakShare, speakersOf, turnAt, turnShare, turnsOf, withTalk, type TurnNow } from "./dialogue.ts";
import { captionBand, dialogueFrame, placeInSlot, realHeightOf, splitPanels, splitPanelSpecs, tallestOf, type DialogueFrame, type DialogueSlot } from "./dialogue-regions.ts";
import { CALLOUT, CALLOUT_SPOTS, calloutBlocked, calloutCost, calloutScale, calloutTarget, isFurniture, leaderTip, overlap, type Box } from "./callout.ts";
import { Figure3D } from "./Figure3D.tsx";
import { WorldRoom, WorldStage, type FigureState } from "./World3D.tsx";
import { faceKeep, legKeep, moveFor, shiftOf, shotMove, stageCam, toScreen, unproject, viewAt as worldView, WORLD, worldItems, worldLayers, type Crop, type Raster, type StageCam, type WorldBox, type WorldItem, type WorldLayer, type WorldMove } from "./world.ts";
import { mainColour } from "./world3d.ts";
import { clapClosed, GESTURE_RHYTHM, penDown, typingTaps } from "./gesture-timing.ts";
import { Globe3D } from "./Globe3D.tsx";
import { SceneEffects, SceneIllustrations } from "./SceneEffects.tsx";
import { effectAt } from "./effects.ts";
import type { EffectLayout } from "./particles.ts";
import { contrastThree } from "./threeContrast.ts";
import { contentBox, placeThree } from "./threeSpot.ts";
import { anatomical, flexion, STRETCH, type Strain } from "./anatomy.ts";
import { splitBrows, type BrowPart, type SplitBrows } from "./browShape.ts";
import { bend, reach, type Reach } from "./ik.ts";
import { revealWindow } from "./kinetic-timing.ts";
import { lipLine, mouthIds, withMouths, type SpeakingMouth } from "./mouthShape.ts";
import { faceOf, insideOf, neckOf, noseOf, noseShift, pupilsOf, withNose, withPupils, wristsOf, type Bounds, type Face, type Nose, type Side } from "./rigGeometry.ts";
import { visemeAt, visemeCues, type Viseme } from "./visemes.ts";
import { splitWords, useKinetic, wordCount } from "./kinetic.tsx";
import { GLOBE_SETTLE, overlayProgress } from "./globe.ts";
import { FOREARM_LAG, gaitOf, gestureWeight, hop, paceWalks, physicalAnims, type Gait } from "./motion.ts";
import { dropEmptyBubbles, stageAfter, stageBefore, type StagingProblem } from "./staging.ts";
import { bubbleAt, bubbleSide, bubbleSize, bubbleSvg, bubbleTail, bubbleTiming, sayWindow, type BubbleSide, type BubbleView, type Bounds as BubbleBounds } from "./bubble.ts";

/**
 * Vektör sahne: Claude'un JSON tarifini deterministik olarak çizer. Bütün hareket burada hesaplanır;
 * karakter iskeleti, yazı efektleri ve kamera için model çağrısı yapılmaz.
 */

type Visual = Timeline["visuals"][number];
type Assets = Timeline["vectorAssets"];

const W = 1920;
const H = 1080;
const ease = Easing.inOut(Easing.cubic);

/** Animasyonun kendi penceresindeki ilerleme (0–1); pencere dışında sınırda kalır. */
function local(p: number, a: VectorAnim): number {
  const span = Math.max(0.0001, a.end - a.start);
  return Math.min(1, Math.max(0, (p - a.start) / span));
}

const active = (p: number, a: VectorAnim) => p >= a.start && p <= a.end;

/** Pencerenin başında ve sonunda yumuşak giriş/çıkış ağırlığı (0–1): jestler aniden başlayıp bitmesin. */
function envelope(p: number, a: VectorAnim, fade = 0.15): number {
  if (!active(p, a)) return 0;
  const q = local(p, a);
  const span = Math.max(0.0001, a.end - a.start);
  const f = Math.min(0.5, fade / span);
  return ease(Math.min(1, q / f, (1 - q) / f));
}

/** Kök <svg>'yi kutuyu dolduracak şekilde ayarlar. */
function fitSvg(svg: string, mode: "meet" | "slice"): string {
  return svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const clean = attrs.replace(/\s(width|height|preserveAspectRatio)="[^"]*"/g, "");
    return `<svg${clean} width="100%" height="100%" preserveAspectRatio="xMidYMid ${mode}" style="overflow:visible">`;
  });
}

interface Transform {
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
}

/**
 * Sevinç (cheer): yumruklar baş hizasında ritimle inip kalkar, gövde aynı saatle seker. Eskiden kollar ±150°'de neredeyse
 * düz (ön kol 15°) iki çubuk gibi "Y" çiziyordu, bilek dışa kırılıyordu ve aynı çekimde sevinen herkes aynı sin(t·6) ile
 * eş zamanlı sallanıyordu (3 Kas, PHP s4-sh6: "bu kolları neden böyle"). Eller hedefe IK ile uzanır (dirsek dışta
 * bükülü); sol el hedefleri (iskelet tuvali; sağ el aynası): pump (yumruk kulak hizasında, dirsek omuz hizasında) ile
 * high (ön kol dik, yumruk başın üstünde) arası pompa. Uzun sevinç sahnelemede kısalır (staging.ts BURST).
 * tempo: rad/sn aralığı (kişiye özgü, tohumdan); lag: sağ elin sol eli geriden izlemesi (rad).
 */
export const CHEER = { high: [70, 114], pump: [100, 178], tempo: [5.2, 6.6], lag: 0.2 } as const;

/** Kişinin sevinç saati (rad): tempo ve evre tohumdan, gövde sekmesi ile yumruk pompası aynısını kullanır. */
export function cheerPhase(seed: string, t: number): number {
  const [lo, hi] = CHEER.tempo;
  return t * (lo + (hi - lo) * random(`${seed}-cheer-tempo`)) + 2 * Math.PI * random(`${seed}-cheer-phase`);
}

/**
 * Alkış: avuçlar göğsün ortasında buluşur (meet: sol avucun değdiği yer; eller birbirini geçmez), açılınca her el open px
 * dışa ve lift px yukarı yay çizer. Ön kollar kameraya uzanır, önden fore kesri boyunda görünür: dirsekler gövdenin
 * yanında kalır, alkışta yalnız ~30 px oynar. Eskiden ön kol açısı sabit, ön kol tam boydu: "kapalı"da eller 18 px
 * birbirini geçip göğüste çapraz duruyordu, "açık"ta aralarında 28 px kalıyordu (3 Kas, PHP s4-sh6).
 */
export const CLAP = { meet: [192, 368], open: 36, lift: 23, fore: 0.6 } as const;

/**
 * Masa başı işler (3 Kas, kullanıcı: "klavye başında ellerini ovuşturuyor gibi"): eski sabit açılarla iki bilek de
 * göğsün önünde aynı noktaya (200, 431) düşüyor, eller üst üste binip her tuşta ters yöne dönüyordu; yazıda kalemli el
 * öbür yana geçip kolları çaprazlıyordu. Bilekler hedefe IK ile, ön kollar kameraya uzanıp kısalmış (fore) gider.
 * Klavye: sol bilek key (sağ ayna, aradaki ~22 cm), tuşta dip px iner, drift px tuşlar arasında kayar; parmaklar aşağı,
 * içe tilt derece (mutlak açı), bilek yana dönmez. Yazı: kalemli el (sağ) pen'den başlayıp satır boyunca line px
 * ilerler, duraklamada satır başına döner; öbür el hold'da kâğıdı tutar. Bu yükseklikler top'taki standart masa üstüne
 * (1,7 m kişi, 0,75 m masa) göre: kişinin elleri gerçek bir masadaysa (workSurface) eller o masanın üstüne kayar, en
 * çok shift px (4 Kas: oturan kişinin elleri masanın arkasında kalıyordu, alçak tezgâhta havada duruyordu). Yüksek
 * masada dirsek de kalkar, üst kol kameraya uzanıp kısalır (deskArm).
 */
export const DESK_WORK = {
  top: 447,
  shift: 80,
  key: [167, 428],
  dip: 3,
  drift: 4,
  tilt: 10,
  fore: 0.5,
  pen: [206, 438],
  line: 16,
  hold: [168, 444],
  /** Panoya yazarken kalemin satır boyunca gittiği yol (iskelet px; hep soldan sağa). */
  boardLine: 36,
} as const;

/** Katman/yazı düzeyindeki animasyonlar: hepsi zaman ve tohumdan türetilir. dur: çekim süresi (sn), height: katman boyu (px). */
function layerTransform(
  anims: VectorAnim[],
  p: number,
  t: number,
  seed: string,
  base: { x: number; y: number },
  size: { dur: number; height: number } = { dur: 0, height: 0 },
): Transform {
  const tr: Transform = { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 };
  for (const a of anims) {
    const q = local(p, a);
    switch (a.type) {
      case "fade_in":
        tr.opacity *= p < a.start ? 0 : ease(q);
        break;
      case "fade_out":
        tr.opacity *= p > a.end ? 0 : 1 - ease(q);
        break;
      case "slide_in": {
        const k = 1 - Easing.out(Easing.cubic)(q);
        const d = a.from ?? "left";
        if (d === "left") tr.x -= k * (base.x + 400);
        if (d === "right") tr.x += k * (W - base.x + 400);
        if (d === "top") tr.y -= k * (base.y + 400);
        if (d === "bottom") tr.y += k * (H - base.y + 600);
        break;
      }
      case "pop":
        tr.scale *= p < a.start ? 0 : Easing.out(Easing.back(1.8))(q);
        break;
      case "float":
        if (active(p, a)) tr.y += Math.sin(t * 1.6 + random(seed) * 6) * 12;
        break;
      case "sway":
        if (active(p, a)) tr.rotate += Math.sin(t * 1.3 + random(seed) * 6) * 3;
        break;
      case "pulse":
        if (active(p, a)) tr.scale *= 1 + Math.sin(t * 4) * 0.04;
        break;
      case "spin":
        tr.rotate += 360 * q;
        break;
      case "shake":
        if (active(p, a)) {
          tr.x += Math.sin(t * 47) * 8;
          tr.rotate += Math.sin(t * 31) * 1.5;
        }
        break;
      case "cheer":
        // Yumruk pompasıyla aynı saatte seker.
        tr.y -= Math.abs(Math.sin(cheerPhase(seed, t))) * 18 * envelope(p, a);
        break;
      case "surprised":
        // İrkilme: pencere başında bir kez boyunun ~%3,5'i kadar sıçrar ve yerçekimiyle iner (havada asılı kalmaz).
        tr.y -= hop(((p - a.start) * size.dur) / 0.45) * 0.035 * size.height;
        break;
      case "move":
      case "walk": {
        const k = ease(q);
        if (a.toX !== undefined) tr.x += (a.toX - base.x) * k;
        if (a.toY !== undefined) tr.y += (a.toY - base.y) * k;
        break;
      }
      default:
        break;
    }
  }
  return tr;
}

/** İskelet parçası, üst gövde (gövde + kollar + baş; kalçadan, `wrapTorso`) ya da burun (`noseFor`; gözlerle kayar). */
type PosePart = RigPart | "torso" | BrowPart | "nose" | "pupils";

interface PartPose {
  rotate: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
}


const STILL: Gait = { steps: 0, amount: 0, dir: 0 };

/** Karakterin dikkati: işaret edeceği nokta ve gözlerinin yönü (iskelet koordinatı; aynalama hesaba katılmış). */
interface Attention {
  /** point hedefi (iskelet tuvali, 400×800). */
  aim?: readonly [number, number];
  /** Hedef bir katmansa onun bu kişiye bakan dikey kenarı (iskelet x): parmak ucu bunun önünde durur. */
  edge?: number;
  /** Hedef katmanın üst ve alt kenarı (iskelet y): kol hedefe üstten ya da alttan giriyorsa parmak ucu o kenarın önünde durur. */
  span?: readonly [number, number];
  /** Sahnedeki en yakın diğer karakterin yönü: −1 sol, 1 sağ. */
  lookDir?: number;
  /** give alıcısının göğsü (iskelet tuvali); yoksa undefined. */
  receiver?: readonly [number, number];
  /** Sağ elinde nesne var: yüze giden jest sol elle yapılır. */
  holding?: boolean;
  /** Anlatımın bu anı (ağız şekli ve vurgular); kelime zamanı yoksa undefined. */
  voice?: Voice;
  /** Çizimin ölçülmüş yüzü (rigGeometry, fitFace): el çeneye, ağız şekli ağzın yerine. */
  face?: FaceFit;
  /** Masa başı işte ellerin değdiği masanın üst yüzeyi (iskelet y); masa yoksa undefined. */
  workY?: number;
  /** Panoya yazarken kalemin panodaki yeri (iskelet tuvali). */
  board?: readonly [number, number];
  /** Konuşulana dönüş (facingOf; −1…1, iskelet yönü): önden çizimde yüz parçaları o yana kayar. 3D figürde yok (gerçekten döner). */
  facing?: number;
  /** Diyalogda dinleme payı (Focus.listen). */
  listen?: number;
  /** Yanındaki kişiyle arasındaki orta çizgi (iskelet x): işaret eden ve anlatan el onu geçmez (SPACE); uzatmada yok. */
  space?: number;
  rig?: Rig;
}

/**
 * Konuşulana dönme (4 Kas; inceleme: "birbirine değil izleyiciye bakıyorlar", 2014 çekimin 76'sında): sahnede başka biri
 * varsa kişi ona döner. Önden çizimde yüz parçaları başın içinde o yana kayar (eyes, brows, mouth px; üç çeyrek baş),
 * baş head px kayıp tilt derece o yana eğilir; 3D figür gerçekten döner (yaw, 90°'nin kesri). Dinleyen tam döner,
 * konuşan talker kadar (anlatıcı izleyiciye de konuşur). Kendi bakışı olan jestler (işaret, uzatma, klavye, yazı, okuma,
 * düşünme, gösterme) ve yürüyüş dönüşü yumuşakça söndürür: açık/kapalı geçiş karede sıçrama yapardı.
 */
export const FACING = { eyes: 6, brows: 5, mouth: 5, head: 3, tilt: 2, yaw: 0.28, talker: 0.4 } as const;
const LOOKS_ELSEWHERE = new Set<VectorAnim["type"]>(["point", "give", "typing", "writing", "reading", "think", "show"]);

/** Konuşulana dönüş (−1…1; işareti konuşulanın iskelet yönü, lookDir); kimse yoksa 0. gait: adım genliği (0–1). */
export function facingOf(anims: VectorAnim[], p: number, dur: number, lookDir: number | undefined, gait: number, share?: number): number {
  if (!lookDir) return 0;
  const weight = (types: (a: VectorAnim) => boolean) => Math.max(0, ...anims.filter(types).map((a) => clamp01(gestureWeight(p, a, dur))));
  const busy = weight((a) => LOOKS_ELSEWHERE.has(a.type));
  // Diyalogda kimin konuştuğunu ses söyler (share); tek anlatıcıda yönetmenin "talk" penceresi.
  const talking = share ?? weight((a) => a.type === "talk");
  return lookDir * (1 - (1 - FACING.talker) * talking) * (1 - busy) * (1 - gait);
}

/** Masa başı işte ellerin kayması (iskelet px): gerçek masa üstüyle standart masa üstü arası, ±DESK_WORK.shift. */
const deskShift = (a: Attention) => (a.workY === undefined ? 0 : Math.max(-DESK_WORK.shift, Math.min(DESK_WORK.shift, a.workY - DESK_WORK.top)));

/**
 * Masa başı işte kolun masaya uzanması. target: standart masadaki el (DESK_WORK), lift: deskShift, fore: ön kolun
 * standart masadaki görünen boyu. Masa yüksekse (lift < 0) ön kol standart masadaki duruşunu koruyup bütünüyle kalkar;
 * dirsek de kalkar, üst kol oraya kameraya uzanarak kısalır (bend; en kısa anatomi sınırı STRETCH.min, oraya
 * varamayan dirsekten ön kol biraz uzayıp hedefe yetişir). Yalnız el hedefi kalkınca dirsek aşağıda kalıyor, ön kol
 * yukarı dikiliyor, parmakları aşağı bakan el bilekte ~150° katlanıyordu (anatomi sınırı 80°). Masa alçaksa ön kol
 * daha az öne uzanır (görünen boyu 1'e doğru): el masaya yetişir.
 */
function deskArm(side: "l" | "r", target: readonly [number, number], lift: number, fore: number, rig: Rig = RIG): { arm: number; forearm: number; scale: number; fore: number } {
  const ARM = rigArm(rig);
  const shoulder = rig.pivots[`arm-${side}`];
  const at: [number, number] = [target[0], target[1] + lift];
  if (lift >= 0) {
    const f = fore + ((1 - fore) * lift) / DESK_WORK.shift;
    return { ...reach(shoulder, at, ARM.upper, ARM.reach * f), scale: 1, fore: f };
  }
  const rest = reach(shoulder, target, ARM.upper, ARM.reach * fore);
  const b = bend(shoulder, [rest.elbow[0], rest.elbow[1] + lift], at, ARM.upper, ARM.reach * fore, STRETCH.min);
  return { ...b, fore: Math.hypot(at[0] - b.elbow[0], at[1] - b.elbow[1]) / ARM.reach };
}

/**
 * Anlatımın bu karesi: ağız şekli (vizem) ve konuşma vurguları (beats.ts). Yalnız konuşan karakter kullanır: baş
 * vurguda iner kalkar, öbek başında kaşlar kalkar, el vurgusu vurgulu kelimeye denk gelir.
 */
export interface Voice {
  viseme: Viseme;
  /** Baş vurgusu (0–1). */
  nod: number;
  /** Öbek başında kaş kalkışı (0–1). */
  brow: number;
  /** El vurgusunun genliği (0–1) ve kaçıncı vurgu olduğu (hangi el). */
  stroke: number;
  strokeIndex: number;
}

/** Kol boyları (iskelet): omuzdan dirseğe; dirsekten elin tuttuğu/değdiği noktaya (bilek + elin ortası). */
export const ARM = { upper: RIG.pivots["forearm-r"][1] - RIG.pivots["arm-r"][1], reach: 112 } as const;
/** Yüzü ölçülemeyen çizimde (ve 3D figürde) çene. */
const CHIN: [number, number] = [200, 242];

/** Ölçülen çenenin makul bölgesi (iskelet tuvali): dışındaysa çizim kurala uymuyor, varsayılan çene kullanılır. */
const CHIN_ZONE = { x: [140, 260], y: [180, 330] } as const;

/** Jestlerin kullandığı yüz: çene (doğrulanmış), çene hattının yana uzaklığı (yüz genişliğinden), konuşan ağız. */
export interface FaceFit {
  chin: [number, number];
  jaw: number;
  mouth?: SpeakingMouth;
  /** Ağzın alt kenarı (ölçülen ağız makul çenenin üstündeyse): yüze giden el bunun altında kalır. */
  lips?: number;
  /** Parmak uçlarının elin değme noktasının (ARM.reach) ötesine uzanması, kol başına (çizimden; sınırlı). */
  fingers: { l: number; r: number };
  /** Başın kutusu (saç dahil): ölçülen makulse o, değilse varsayılan (başı kaşıyan el bunun yanına gider). */
  head: Bounds;
}

/** Yüzü ölçülemeyen çizimde (ve 3D figürde) baş kutusu: figürün kafası x 124–276, y 96–256. */
const HEAD_BOX: Bounds = { x: 122, y: 96, w: 156, h: 160 };

/** Ölçülen başın makul boyu (iskelet px): dışındaysa (başa gövde ya da sahne konmuş) varsayılan kutu. */
const HEAD_FIT = { min: 60, maxW: 280, maxH: 300 } as const;

/** Parmakların değme noktasının ötesine uzanması (iskelet px): ölçülemezse rest, ölçüleni [min, max] içinde. */
const FINGERS = { rest: 22, min: 8, max: 60 } as const;

/**
 * Ölçülen ağız makul mü: başın içinde ve ondan çok küçük (başsız çizimde mutlak sınır). Ağız grubuna bıyık, sakal ya da
 * yüzün yarısı konmuşsa konuşurken gizlemek onları da silerdi; o çizimde ağız eski yöntemle ölçeklenir.
 */
const MOUTH_FIT = { width: 0.6, height: 0.4, maxW: 110, maxH: 70 } as const;

/** Ölçülen yüzden jest yüzü: çene makul bölgede değilse ya da yoksa varsayılan; çene hattı yüz genişliğinin ~%28'i. */
export function fitFace(face: Face, rig: Rig = RIG): FaceFit {
  const big = rig !== RIG;
  const fallback: [number, number] = big ? [200, 320] : CHIN;
  const [x, y] = face.chin ?? fallback;
  const inside = big ? x >= 80 && x <= 320 && y >= 230 && y <= 370 : x >= CHIN_ZONE.x[0] && x <= CHIN_ZONE.x[1] && y >= CHIN_ZONE.y[0] && y <= CHIN_ZONE.y[1];
  const jaw = Math.min(big ? 75 : 42, Math.max(26, (face.head?.w ?? 120) * 0.28));
  const chin: [number, number] = inside ? [x, y] : fallback;
  const m = face.mouth;
  const head = face.head;
  const cx = m && m.x + m.w / 2;
  const cy = m && m.y + m.h / 2;
  const fits =
    m &&
    face.mouthFrame &&
    (head
      ? cx! >= head.x && cx! <= head.x + head.w && cy! >= head.y && cy! <= head.y + head.h && m.w <= head.w * MOUTH_FIT.width && m.h <= head.h * MOUTH_FIT.height
      : m.w <= MOUTH_FIT.maxW && m.h <= MOUTH_FIT.maxH);
  const mouth = fits ? { box: m, frame: face.mouthFrame!, ink: face.mouthInk ?? "#2b1d1d", drop: Math.max(6, chin[1] - lipLine(m!) - 3) } : undefined;
  const lips = inside && m && m.y + m.h < y ? m.y + m.h : undefined;
  const elbowY = rig.pivots["forearm-r"][1];
  const ARM = rigArm(rig);
  const finger = (low: number | undefined) => (low === undefined ? FINGERS.rest : Math.min(FINGERS.max, Math.max(FINGERS.min, low - elbowY - ARM.reach)));
  // Baş makul çeneyi yatayda kapsamalı ve onun üstünde başlamalı.
  const box =
    inside && head && head.w >= HEAD_FIT.min && head.h >= HEAD_FIT.min && head.w <= (big ? 380 : HEAD_FIT.maxW) && head.h <= (big ? 380 : HEAD_FIT.maxH) && head.x < x && head.x + head.w > x && head.y < y ? head : big ? { x: 50, y: 20, w: 300, h: 315 } : HEAD_BOX;
  return { chin, jaw, ...(mouth ? { mouth } : {}), ...(lips !== undefined ? { lips } : {}), fingers: { l: finger(face.hands?.l), r: finger(face.hands?.r) }, head: box };
}

/** Yüzü ölçülemeyen kukla (yan görünüş, test). */
const NO_FACE: FaceFit = fitFace({});

/** Çizimin yüz ölçüsü bir kez alınır (aynı varlık her karede aynı nesne); 3D figürün yüzü sabit. */
const faces = new WeakMap<VectorAsset, FaceFit>();
export function faceFor(asset: VectorAsset): FaceFit {
  let f = faces.get(asset);
  if (!f) faces.set(asset, (f = asset.meta.figure ? NO_FACE : fitFace(faceOf(asset.svg, rigFor(asset)), rigFor(asset))));
  return f;
}

const persons = new WeakMap<VectorAsset, ScreenPerson>();

/** Ekranda yüzü gösterilecek kadro karakteri (çizimi ve baş kutusu; varlık başına bir kez); karakter değilse undefined. */
export function screenPersonOf(assets: Assets, id: string | undefined): ScreenPerson | undefined {
  const a = id === undefined ? undefined : assets[id];
  if (a?.kind !== "character") return undefined;
  let p = persons.get(a);
  if (!p) persons.set(a, (p = { svg: a.svg, head: faceFor(a).head }));
  return p;
}

const brows = new WeakMap<VectorAsset, SplitBrows | null>();

/** Çizimin sol ve sağa ayrılmış kaşları (browShape; varlık başına bir kez); ayrılamıyorsa undefined. */
export function browsFor(asset: VectorAsset): SplitBrows | undefined {
  let b = brows.get(asset);
  if (b === undefined) brows.set(asset, (b = splitBrows(asset.svg) ?? null));
  return b ?? undefined;
}

/**
 * Elin bilek dönüşü (5 Kas, kullanıcı: "baş parmaklar, dirsek yönleri incelemek lazım"): tasarımcı eli avucu uyluğa,
 * başparmağı önde çiziyor (önden başparmak içte; 26 çizimin hepsinde). El kolla birlikte döndüğü için yana uzanan kolda
 * (işaret, omuz silkme, uzatma, anlatma, şaşkınlıkta alçak el) başparmak aşağı bakıyordu: avucu arkaya dönük, zorlama
 * bir duruş. Dinlenmede içte duran başparmağın aşağı bakma payı (u: toplam dönüşle, 1 dümdüz aşağı) from'dan to'ya
 * çıkarken el bilek ekseninde aynalanır (önden bilek dönüşü gibi daralıp öbür yana açılır), başparmak yukarı gelir.
 * Jestlerin zirvesi u ≥ 0,55 ya da ≤ 0,1; el sallamada salınan el −0,2…−0,4 arasında: dönüş yalnız kol kalkarken olur.
 */
export const HAND_ROLL = { from: 0.3, to: 0.5 } as const;

/** Elin aynalanma ölçeği (1 çizildiği gibi, −1 aynalı): kolun toplam dönüşünden (derece; omuz + dirsek + bilek + gövde). */
export function handRoll(side: "l" | "r", turn: number): number {
  const u = (side === "l" ? 1 : -1) * Math.sin((turn * Math.PI) / 180);
  const q = Math.min(1, Math.max(0, (u - HAND_ROLL.from) / (HAND_ROLL.to - HAND_ROLL.from)));
  return Math.cos(Math.PI * q * q * (3 - 2 * q));
}

const wrists = new WeakMap<VectorAsset, { l?: number; r?: number }>();

/** Çizimin bilek eksenleri (rigGeometry wristsOf; varlık başına bir kez). */
export function wristsFor(asset: VectorAsset): { l?: number; r?: number } {
  let w = wrists.get(asset);
  if (!w) wrists.set(asset, (w = wristsOf(asset.svg)));
  return w;
}

interface FaceSvg {
  svg: string;
  room?: Nose["room"];
  inside: { eyes?: Side; mouth?: Side };
  pupils?: Side;
}
const drawn = new WeakMap<VectorAsset, FaceSvg>();

/**
 * Render'ın çizimi (varlık başına bir kez): kaşlar sol ve sağa ayrılmış (browsFor), burun ayrı grupta (rigGeometry
 * noseOf; gözlerle kayar), boyun gövdenin arkasında (neckOf, neckBehind). room: gözlerin burna değmeden kayabileceği
 * boşluk; burnu bulunamayan çizimde yok (burun kaymaz). inside: gözlerin ve ağzın yüzden taşmadan kayabileceği pay
 * (insideOf); pupils: göz bebeklerinin beyazın içinde kayma payı (pupilsOf; `<g id="pupils">`), bulunamayan çizimde yok.
 */
export function faceSvgFor(asset: VectorAsset): FaceSvg {
  let f = drawn.get(asset);
  if (!f) {
    const base = browsFor(asset)?.svg ?? asset.svg;
    const nose = noseOf(base);
    const nosed = nose ? withNose(base, nose) : base;
    const pupils = pupilsOf(nosed);
    const eyed = pupils ? withPupils(nosed, pupils) : nosed;
    const neck = neckOf(eyed);
    drawn.set(
      asset,
      (f = { svg: neck ? neckBehind(eyed, neck) : eyed, ...(nose ? { room: nose.room } : {}), inside: insideOf(base), ...(pupils ? { pupils: pupils.room } : {}) }),
    );
  }
  return f;
}

/** Kâğıt zemininde silüeti kendi grubunda dönen parçalar: iskelet, ayrılmış kaşlar, burun ve boyun. */
const PAPER_PARTS = [...Object.keys(RIG.pivots), "brow-l", "brow-r", "nose", "pupils", "neck"];

const papered = new WeakMap<VectorAsset, Map<string, string>>();

/**
 * Render'ın çizimi kâğıt zeminiyle (paperBase; suluboya paketleri): boyası yarı saydam kişi ve nesnenin altına kâğıt
 * renginde opak silüet, kişide her parçanın kendi grubunda. Zemin almayan pakette ve opak çizimde faceSvgFor'un çizimi.
 */
export function paperedFor(asset: VectorAsset, paper: string | undefined): string {
  const svg = faceSvgFor(asset).svg;
  if (!paper) return svg;
  let byPaper = papered.get(asset);
  if (!byPaper) papered.set(asset, (byPaper = new Map()));
  let out = byPaper.get(paper);
  if (out === undefined) {
    out = translucentShare(asset.svg) >= PAPER.share ? withPaper(svg, paper, asset.kind === "character" ? PAPER_PARTS : undefined) : svg;
    byPaper.set(paper, out);
  }
  return out;
}

/** İskelet parçalarının bu karedeki pozu: sürekli canlılık + Claude'un istediği jestler. */
/**
 * Yüz ifadeleri: kaş yüksekliği, göz açıklığı ve ağız eğrisi. Ağız gülümseme olarak çizilir; dikey ölçeği eksi olunca
 * ters döner ve somurtmaya dönüşür. head: başın öne düşmesi (px), droop: omuzların düşmesi (derece).
 */
/**
 * Şaşkınlıkta ağız küçük, dar bir "o" olur (mouthW: yatay ölçek). Eskiden gülümseme eğrisi 1,6 kat büyüyordu; kalkan
 * ellerle birlikte izleyici bunu sevinç diye okuyordu (3 Kas, C# incelemesi: "endişeli değil, kollarını kaldırmış neşeli";
 * 21 bölümün 9'unda benzer not).
 */
/** mood: koddan çizilen konuşan ağzın köşeleri (−1 somurtkan … 1 gülen; mouthShape). */
/**
 * Kaş eğimi (browShape; 3 Kas, kare denetçisi: "yüz endişeli görünmüyor" 40 çekimde, "kızgın değil, sakin", "nötr,
 * hafif gülümsüyor"): inner, iç uçların kalkışı (derece; artı endişe ve üzüntünün eğik kaşı, eksi öfkenin indiği ve
 * çatıldığı kaş), knit kaşların birbirine yaklaşması (px). quizzical: düşünürken tek kaş kalkar, öbürü hafif iner (hangisi
 * tohumdan). Kaşlar eskiden yalnız bütün olarak aşağı yukarı kayıyordu; duygu kaşın eğiminden okunur.
 */
const EXPRESSIONS: Record<
  VectorExpression,
  { brows: number; inner: number; knit: number; quizzical?: boolean; eyes: number; mouth: number; mouthW?: number; mood: number; head: number; droop: number; lookX?: number }
> = {
  neutral: { brows: 0, inner: 0, knit: 0, eyes: 1, mouth: 1, mood: 0.3, head: 0, droop: 0 },
  happy: { brows: -4, inner: 3, knit: 0, eyes: 0.9, mouth: 1.35, mood: 0.8, head: -1, droop: 0 },
  sad: { brows: 3, inner: 15, knit: 1, eyes: 0.75, mouth: -0.8, mood: -0.7, head: 6, droop: 6 },
  angry: { brows: 5, inner: -18, knit: 2.5, eyes: 0.8, mouth: -0.45, mood: -0.5, head: 2, droop: -3 },
  worried: { brows: -3, inner: 20, knit: 1.5, eyes: 1.1, mouth: -0.5, mood: -0.4, head: 3, droop: 3 },
  surprised: { brows: -10, inner: 4, knit: 0, eyes: 1.25, mouth: 0.3, mouthW: 0.6, mood: 0, head: -2, droop: 0 },
  thinking: { brows: -2, inner: 0, knit: 0, quizzical: true, eyes: 0.9, mouth: 0.45, mood: 0.15, head: 0, droop: 0, lookX: 6 },
};

/**
 * Düşünürken kalkan tek kaş (iskelet px, derece): kalkan kaş lift px yukarı, dış ucu arch derece daha yukarı (sorgulayan
 * kemer); öbür kaş drop px aşağı, iç ucu frown derece aşağı (yoğunlaşma).
 */
export const QUIZZICAL = { lift: 5, arch: 7, drop: 1, frown: 4 } as const;

/** Kaşın iç ucunu deg derece kaldırır (eksi: indirir). brow-l ekranın solunda: iç ucu sağ ucu, saat yönünün tersiyle kalkar. */
function innerUp(pose: (k: PosePart) => PartPose, side: "l" | "r", deg: number): void {
  pose(`brow-${side}`).rotate += side === "l" ? -deg : deg;
}

/** Düşünen yüzün tek kaşı (k: ağırlık); hangi kaşın kalktığı karakterin tohumundan. */
function quizzical(pose: (k: PosePart) => PartPose, seed: string, k: number): void {
  const up = random(`${seed}-brow`) < 0.5 ? "l" : "r";
  const down = up === "l" ? "r" : "l";
  pose(`brow-${up}`).ty -= QUIZZICAL.lift * k;
  innerUp(pose, up, -QUIZZICAL.arch * k);
  pose(`brow-${down}`).ty += QUIZZICAL.drop * k;
  innerUp(pose, down, -QUIZZICAL.frown * k);
}

/**
 * Ağzı açan tepkiler: konuşmuyorken jest yarıdan fazla girmişse çizimin ağzı gizlenir, yerine konuşan ağzın koddan
 * çizilen şekli görünür (ifadenin köşeleriyle): irkilmede yuvarlak açık "o" (E), sevinçte geniş açık ağız (D). Şaşkın
 * ifadede jest yokken küçük yuvarlak ağız (F). 5 Kas: tepki notlarının kareleri tek tek açıldı ("irkilmiyor", "şaşkın
 * görünmüyor"); çizimin ağzı bir gülümseme eğrisi, ölçeklenince "o" olmuyor, düz bir çizgiye iniyordu: yüz sakin okunuyordu.
 */
export const EXCLAIM: Partial<Record<VectorAnimType, Viseme>> = { surprised: "E", cheer: "D" };
const SURPRISED_MOUTH: Viseme = "F";

/**
 * Somurtan yüzün ağzı (endişe, üzüntü, öfke): çizimin ağzı yerine koddan çizilen kapalı ağız (X), köşeleri ifadenin
 * mood'uyla aşağı. Çizimlerin ağzı hafif bir gülümseme; ters çevrilip basılınca silik bir çizgiye ya da hiçliğe iniyordu
 * (5 Kas, yakın çekim yüz sayfası; "endişeli görünmüyor" notları baş 200 px'ken bile, endişede %27, üzüntüde %35).
 */
const FROWN_MOUTH: Viseme = "X";
const frowns = (expression: VectorExpression | undefined) => EXPRESSIONS[expression ?? "neutral"].mood < 0;

/** Katman ağız şekli isteyebilir mi: konuşuyor, ağzı açan bir jesti, şaşkın ya da somurtan ifadesi var (şekiller bir kez konur). */
export const opensMouth = (layer: Pick<VectorLayer, "anims" | "expression">) =>
  layer.expression === "surprised" || frowns(layer.expression) || layer.anims.some((a) => a.type === "talk" || EXCLAIM[a.type] !== undefined);

/**
 * Konuşmayan kişinin ifadeden gelen ağzı (yoksa undefined): yarıdan fazla girmiş ilk ağız açan jest, yoksa şaşkın
 * ifadenin küçük "o"su, yoksa somurtan ifadenin kapalı ağzı.
 */
export function exclaimOf(anims: VectorAnim[], p: number, dur: number, expression: VectorExpression | undefined): Viseme | undefined {
  const open = anims.find((a) => EXCLAIM[a.type] !== undefined && gestureWeight(p, a, dur) >= 0.5);
  return open ? EXCLAIM[open.type] : expression === "surprised" ? SURPRISED_MOUTH : frowns(expression) ? FROWN_MOUTH : undefined;
}

/**
 * Ağzı koddan çizilemeyen yüzde (3D figür, ağzı ölçülemeyen çizim) vizemin ağız ölçeği: [genişlik, açıklık]. Sessizlik
 * (X) kapalı ağızdır; D en açık, F en dar.
 */
const VISEME_SCALE: Record<Viseme, [number, number]> = {
  X: [1, 0.35],
  A: [0.95, 0.15],
  B: [0.95, 0.45],
  C: [1, 0.85],
  D: [1.05, 1.25],
  E: [0.72, 1.05],
  F: [0.55, 0.75],
  G: [0.92, 0.35],
  H: [0.95, 0.8],
};

function rigPose(
  anims: VectorAnim[],
  p: number,
  t: number,
  seed: string,
  sitting = false,
  expression: VectorExpression = "neutral",
  gait: Gait = STILL,
  flip = false,
  attention: Attention = {},
  dur = 1,
  /** Yan görünüş çizimi yürüyor (RIG_SIDE). */
  side = false,
): Partial<Record<PosePart, PartPose>> {
  const RIG = attention.rig ?? rigFor({});
  const ARM = rigArm(RIG);
  const targetY = (y: number) => attention.rig ? RIG.pivots["arm-r"][1] + (y - 300) * ARM.upper / 100 : y;
  const pose: Partial<Record<PosePart, PartPose>> = {};
  const part = (k: PosePart) => (pose[k] ??= { rotate: 0, sx: 1, sy: 1, tx: 0, ty: 0 });
  const r = (k: string) => random(`${seed}-${k}`);
  const face = EXPRESSIONS[expression];

  // --- her zaman: nefes, baş salınımı, kolların doğal duruşu, göz kırpma ve göz gezdirme
  part("body").sy = 1 + Math.sin(t * 2.2 + r("br") * 6) * 0.01;
  part("head").rotate = Math.sin(t * 0.9 + r("h") * 6) * 2;
  part("head").ty = Math.sin(t * 2.2 + r("br") * 6) * 1.5;
  part("arm-l").rotate = 4 + Math.sin(t * 1.1 + r("al") * 6) * 2;
  part("arm-r").rotate = -4 - Math.sin(t * 1.0 + r("ar") * 6) * 2;
  part("forearm-l").rotate = -10 - Math.sin(t * 1.3 + r("fl") * 6) * 3;
  part("forearm-r").rotate = 10 + Math.sin(t * 1.2 + r("fr") * 6) * 3;
  // Bilek ön kolu geriden izler (gevşek el): ön kolun salınımıyla aynı ritim, biraz gecikmeli.
  part("hand-l").rotate = 6 + Math.sin(t * 1.3 + r("fl") * 6 - 0.8) * 4;
  part("hand-r").rotate = -6 - Math.sin(t * 1.2 + r("fr") * 6 - 0.8) * 4;
  // Üst gövde kalçadan yavaşça bir yandan öbürüne ağırlık aktarır: kollar ve baş gövdeyle birlikte gider. Eskiden
  // gövde hiç oynamıyor, yalnız kollar dönüyordu; karakter kâğıt kukla gibi duruyordu (1 Kas).
  part("torso").rotate = Math.sin(t * 0.55 + r("sw") * 6) * 1.6;
  if (attention.holding && !side) {
    // Elde nesne: ön kol kalkar, nesne göğüs hizasında yana doğru gösterilir (sarkan elde kalça hizasında küçük kalıyor,
    // izleyici fark etmiyordu; Apple bölümü incelemesi, 1 Kas). Jestler bu duruşun üstüne karışır.
    part("arm-r").rotate = -HOLD_POSE.arm - Math.sin(t * 1.0 + r("ar") * 6) * 1.5;
    part("forearm-r").rotate = -HOLD_POSE.forearm - Math.sin(t * 1.2 + r("fr") * 6) * 3;
    part("hand-r").rotate = 0;
  }
  // İfade taban pozdur; jestler bunun üstüne karışır.
  part("brows").ty = face.brows;
  innerUp(part, "l", face.inner);
  innerUp(part, "r", face.inner);
  part("brow-l").tx = face.knit;
  part("brow-r").tx = -face.knit;
  if (face.quizzical) quizzical(part, seed, 1);
  part("eyes").sy = face.eyes;
  part("mouth").sy = face.mouth;
  part("mouth").sx = face.mouthW ?? 1;
  part("head").ty += face.head;
  part("arm-l").rotate -= face.droop;
  part("arm-r").rotate += face.droop;
  const blinkEvery = 3 + r("b") * 2.5;
  if ((t + r("bp") * blinkEvery) % blinkEvery < 0.12) part("eyes").sy = 0.1;
  // Bakış her ~2,5 sn'de bir yön değiştirir; düşünürken bir yana sabitlenir. Sahnede başka biri varsa çoğunlukla ona
  // bakar (ara ara kameraya döner): rastgele gezinen gözler karakterleri birbirinden kopuk gösteriyordu.
  const look = Math.floor(t / 2.5 + r("lk") * 3);
  const glance = random(`${seed}-look-${look}`);
  const wander = attention.lookDir && glance < 0.75 ? attention.lookDir * 5 + (glance - 0.375) * 3 : (glance - 0.5) * 8;
  // Diyalogda dinleyen gözünü konuşandan ayırmaz.
  const { listen } = attention;
  part("eyes").tx = face.lookX ?? (listen && attention.lookDir ? wander + (attention.lookDir * 5 - wander) * listen : wander);
  // Konuşulana dönük baş (FACING): yüz parçaları başın içinde o yana kayar, baş hafifçe o yana eğilir.
  const facing = attention.facing ?? 0;
  part("head").tx += FACING.head * facing;
  part("head").rotate += FACING.tilt * facing;
  part("eyes").tx += FACING.eyes * facing;
  part("brows").tx += FACING.brows * facing;
  part("mouth").tx += FACING.mouth * facing;

  // --- kendiliğinden jest: kolu meşgul eden bir animasyon yoksa ara ara anlatır gibi el hareketi
  // Dinleyenin dinlenme pozu (çekim boyunca): serbest, bir eli belde ya da elleri önde kavuşmuş. Bir sıra insanın hepsi
  // kollar yanda aynı pozda duruyordu (inceleme: "stiff lineup"). Jest yapan, konuşan, bir şey tutan, oturan, yürüyen
  // ya da yandan görünen için yok; pozdaki kişi kendiliğinden el hareketi yapmaz.
  // Diyalogda konuşanların "talk"ı çekim boyu sürer: kimin dinlediğini ses söyler (listen), poz o payla girer. Dinleyene
  // yazılmış "explain" konuşma jesti olduğundan susarken söner.
  const busyArm = (a: VectorAnim) => ARM_GESTURES.includes(a.type) && !(a.type === "explain" && listen !== undefined);
  const spoken = (a: VectorAnim) => (a.type === "explain" && listen !== undefined ? 1 - listen : 1);
  const rest: RestPose =
    sitting || side || attention.holding || anims.some((a) => busyArm(a) || a.type === "walk" || (a.type === "talk" && listen === undefined)) ? "relaxed" : restPoseOf(seed, expression);
  const restW = rest === "relaxed" ? 0 : (listen ?? 1);
  // Kolların serbestliği (0–1): yürüyüş ve kol jesti girdikçe azalır, bitince yavaşça geri gelir. Eskiden açık/kapalı bir
  // koşuldu: yürüyüş durunca ya da jestin penceresi kapanınca yarıdaki kendiliğinden el hareketi tek karede tam güçle
  // beliriyordu (3 Kas denetimi: çekimlerin %30'unda ön kol bir karede 25–70° sıçrıyordu).
  const armWeight = Math.max(0, ...anims.filter((a) => ARM_GESTURES.includes(a.type)).map((a) => Math.min(1, Math.max(0, gestureWeight(p, a, dur))) * spoken(a)));
  // Yürüyüş de: başlamadan 1 sn önce susar, bitince 0,6 sn'de geri gelir (adım genliği hızdan gelir; yürüyüş yavaş
  // başladığı için ilk karelerde sıfırdı, kalkık el 3 karede iniyordu).
  const walking = Math.max(0, ...anims.filter((a) => a.type === "walk").map((a) => nearness(p, a, dur, 1, 0.6)));
  const free = Math.max(0, 1 - Math.max(gait.amount, walking)) * (1 - armWeight) * (1 - restW);
  // Konuşuyor (talk penceresinde) ve kelime zamanı var: jestler sesin vurgularına bağlanır.
  const talking = Math.max(0, ...anims.filter((a) => a.type === "talk").map((a) => Math.min(1, gestureWeight(p, a, dur))));
  const voice = talking > 0 ? attention.voice : undefined;
  if (free > 0) {
    // Konuşurken el, öbek başındaki vurgulu kelimede en uçta olacak şekilde kalkar; yoksa ara ara (rastgele zamanlı).
    const every = 4 + r("g") * 2.5;
    const phase = (t + r("gp") * every) % every;
    const k = (voice ? voice.stroke * talking : phase < 1.4 ? Math.sin((phase / 1.4) * Math.PI) : 0) * free;
    const which = voice ? voice.strokeIndex : Math.floor((t + r("gp") * every) / every);
    if (k > 0) {
      // Sağ el nesne tutuyorsa kendiliğinden jest sol elle yapılır.
      const right = !attention.holding && random(`${seed}-gs-${which}`) < 0.6;
      // El dışa, avuç yukarı açılır. (Eski işaretler ters: el karna gidiyordu.) Dönüş ekranda saat yönü artıdır; sarkan
      // kol artıda ekranın soluna döner, yani sağdaki kol (arm-r) eksiyle, soldaki artıyla dışa açılır.
      if (right) {
        part("arm-r").rotate -= 14 * k;
        part("forearm-r").rotate -= 62 * k + Math.sin(t * 5) * 6 * k;
        part("hand-r").rotate -= 22 * k;
      } else {
        part("arm-l").rotate += 14 * k;
        part("forearm-l").rotate += 62 * k + Math.sin(t * 5) * 6 * k;
        part("hand-l").rotate += 22 * k;
      }
      part("brows").ty = face.brows - 3 * k;
    }
  }

  if (sitting) {
    // Ön görünüşte oturuş: uyluk kısalır, baldır dik kalır (iç içe grup; ebeveynin ölçeği geri alınır).
    for (const leg of ["l", "r"] as const) {
      part(`leg-${leg}`).sy = SIT_THIGH;
      part(`shin-${leg}`).sy = 1 / SIT_THIGH;
    }
  }

  if (side) {
    // Yan görünüşte yürüyüş (sağa bakan çizim; öne = eksi dönüş): bacaklar kalçadan öne-arkaya salınır, arkada kalan
    // bacağın dizi bükülür, kollar karşı bacakla salınır. Profilde göz kaymaz.
    const s = Math.sin(Math.PI * gait.steps);
    const k = gait.amount;
    part("leg-r").rotate = -24 * s * k;
    part("leg-l").rotate = 24 * s * k;
    part("shin-r").rotate = 30 * Math.max(0, -s) * k;
    part("shin-l").rotate = 30 * Math.max(0, s) * k;
    part("arm-r").rotate = 20 * s * k;
    part("arm-l").rotate = -20 * s * k;
    part("forearm-r").rotate = -14 * k;
    part("forearm-l").rotate = -14 * k;
    if (attention.holding) {
      // Elde nesne: yakın kol öne bükülü kalır, nesne göğüs önünde taşınır (öne = eksi; ön görünüşteki tutuşla aynı
      // açılar, 3D figür dönerken kol sıçramaz). Eskiden yan pozda tutuş yoktu: profile geçen karede ön kol 60° düşüyor,
      // nesne elle birlikte aşağı iniyordu (3 Kas denetimi).
      part("arm-r").rotate = -HOLD_POSE.arm + 2 * s * k;
      part("forearm-r").rotate = -HOLD_POSE.forearm;
      part("hand-r").rotate = 0;
    }
    part("eyes").tx = 0;
    // Yürürken gövde öne (sağa bakan çizimde saat yönü) eğilir.
    part("torso").rotate += 4 * k;
  } else if (gait.amount > 0) {
    // Ön görünüşte adım: diz öne gelir, uyluk kısalır ve ayak yerden kalkar (baldır boyunu korur); bacak gidiş yönüne
    // hafifçe açılır. Eski makas salınımı (±22°) bacakları çaprazlıyor ve hızdan bağımsız olduğu için ayak kayıyordu.
    const s = Math.sin(Math.PI * gait.steps);
    const toward = gait.dir * (flip ? -1 : 1);
    for (const [leg, lift] of [
      ["l", Math.max(0, s)],
      ["r", Math.max(0, -s)],
    ] as const) {
      const k = lift * gait.amount;
      part(`leg-${leg}`).sy = 1 - 0.3 * k;
      part(`shin-${leg}`).sy = 1 / (1 - 0.3 * k);
      part(`leg-${leg}`).rotate = toward * 7 * k;
    }
    // Kollar karşı bacakla birlikte salınır; gövde gidiş yönüne eğilir ve adımla yana yaslanır.
    part("arm-l").rotate -= 6 * s * gait.amount;
    part("arm-r").rotate -= 6 * s * gait.amount;
    part("torso").rotate += (toward * 2.5 + s * 1.5) * gait.amount;
  }

  // --- duruş (kontrapost): ağırlık bir bacakta, öbür diz gevşek; üst gövde ağırlığın üstüne gelir, baş dengeler, gevşek
  // taraftaki dirsek biraz daha bükülür. Ağırlık arada öbür bacağa geçer. Simetrik dimdik duruş durağan karede kaskatı
  // okunuyordu (kare denetçisi, 3 Kas: incelenen sekiz bölümün hepsinde "stands stiffly").
  if (!sitting && !side) {
    const k = stanceAt(t, seed) * (1 - gait.amount);
    const onL = Math.max(0, k);
    const onR = Math.max(0, -k);
    // Dönüş saat yönü artı: soldaki bacak artıyla dışa, sağdaki eksiyle dışa açılır. Gevşek bacakta diz dışa, ayak içe.
    part("leg-l").rotate += -STANCE.inward * onL + STANCE.out * onR;
    part("leg-r").rotate += STANCE.inward * onR - STANCE.out * onL;
    part("shin-l").rotate -= STANCE.knee * onR;
    part("shin-r").rotate += STANCE.knee * onL;
    part("torso").rotate -= STANCE.torso * k;
    part("head").rotate += STANCE.head * k;
    if (!attention.holding) part("forearm-r").rotate += STANCE.elbow * onL;
    part("forearm-l").rotate -= STANCE.elbow * onR;
  }
  // Dinlenme pozu restW payıyla girer (diyalog dışında 1: olduğu gibi).
  const settle = (k: PosePart, field: keyof PartPose, target: number) => {
    part(k)[field] += (target - part(k)[field]) * restW;
  };
  if (restW > 0 && rest === "hip") {
    // Bir el belde (hands_on_hips'in tek kolu); öbür kol serbest.
    const hand = random(`${seed}-rh`) < 0.5 ? "l" : "r";
    const out = hand === "r" ? -1 : 1;
    settle(`arm-${hand}`, "rotate", out * 30);
    settle(`forearm-${hand}`, "rotate", -out * 65);
    settle(`hand-${hand}`, "rotate", 0);
  } else if (restW > 0 && rest === "clasped") {
    // Eller karnın önünde kavuşur (IK: iki el de göbeğin önüne, birbirine değecek kadar yakın).
    // Endişe: eller birbirini ovuşturur (bilekler ters yönde), omuzlar kalkık.
    const worried = expression === "worried";
    const wring = worried ? Math.sin(t * MOOD_POSE.wringHz * 2 * Math.PI) * MOOD_POSE.wring : 0;
    for (const hand of ["l", "r"] as const) {
      const ik = reach(RIG.pivots[`arm-${hand}`], [RIG.width / 2 + (hand === "r" ? 6 : -6), targetY(REST.clasp)], ARM.upper, ARM.reach);
      settle(`arm-${hand}`, "rotate", ik.arm);
      settle(`forearm-${hand}`, "rotate", ik.forearm);
      settle(`hand-${hand}`, "rotate", hand === "l" ? wring : -wring);
      if (worried) part(`arm-${hand}`).ty -= MOOD_POSE.shoulders * restW;
    }
  } else if (restW > 0 && rest === "crossed") {
    // Öfke: kollar göğsün altında kavuşmuş (arms_crossed'in pozu).
    for (const [k, field, v] of CROSSED) settle(k, field, v);
  } else if (restW > 0) {
    // Üzüntü: üst gövde çöker (kalçadan kısalır), baş düşer, kollar sarkık kalır; kendiliğinden el hareketi yok.
    part("torso").sy *= 1 - (1 - MOOD_POSE.slump) * restW;
    part("head").ty += MOOD_POSE.head * restW;
  }

  // --- Claude'un istediği jestler: hazırlık + taşmayla girer (gestureWeight), ön kol üst kolu geriden izler.
  for (const a of anims) {
    const arm = gestureWeight(p, a, dur) * spoken(a);
    const fore = gestureWeight(p, a, dur, FOREARM_LAG) * spoken(a);
    if (arm === 0 && fore === 0) continue;
    // Baş sallama ve konuşma genliği taşmaz.
    const w = Math.min(1, Math.max(0, arm));
    const mix = (k: PosePart, field: keyof PartPose, target: number) => {
      // Yan görünüşte kollar yürür; ön görünüş için tasarlanmış kol jestleri uygulanmaz (yüz ve baş jestleri sürer).
      if (side && /arm-/.test(k)) return;
      const pp = part(k);
      const wk = k.startsWith("forearm-") ? fore : arm;
      pp[field] = pp[field] * (1 - wk) + target * wk;
    };
    switch (a.type) {
      case "wave":
        mix("arm-r", "rotate", -150);
        mix("forearm-r", "rotate", Math.sin(t * 9) * 28);
        // Bilek sallamayı geriden izler (kamçı gibi).
        mix("hand-r", "rotate", Math.sin(t * 9 - 0.9) * 30);
        mix("brows", "ty", -4);
        // El sallarken gövde öbür yana yaslanır, sallamayla hafifçe sallanır.
        mix("torso", "rotate", -4 + Math.sin(t * 9) * 1);
        break;
      case "point": {
        // Hedefe doğru: hedef hangi yandaysa o yandaki kol, omuzdan hedefe uzanır; baş ve gözler de hedefe döner.
        // Hedefsiz işaret buraya gelmez (sahneleme anlatmaya çevirir); savunma olarak öne-yana yatay.
        /* v8 ignore next -- hedefsiz point stageAfter (staging.ts) ile explain olur */
        const [ax, ay] = attention.aim ?? [RIG.width * 3, RIG.pivots["arm-r"][1]];
        const behind = Math.abs(ax - RIG.width / 2) < POINT.behind;
        const hand = behind || ax >= RIG.width / 2 ? "r" : "l";
        const [sx, sy] = RIG.pivots[`arm-${hand}`];
        const toward = hand === "r" ? 1 : -1;
        // Hedef kol boyundan yakınsa dirsek bükülür, parmak ucu nesnenin yakın kenarının önünde durur: düz kol eli
        // nesnenin üstüne bindiriyordu (konuşma mesafesiyle kişiler eşyaya yaklaşınca ekranı elle kapatıyordu, 3 Kas).
        // Kenar omzun gerisindeyse (kişi nesnenin önünde) düz kol nesnenin üstünden gösterir.
        // Arkadaki hedefe kol gövdeyi çaprazlamadan, yukarı ve biraz dışa uzanır.
        const dy = ay - sy;
        const dx = behind ? toward * Math.max((ax - sx) * toward, POINT.outward * Math.abs(dy)) : ax - sx;
        const len = Math.hypot(dx, dy);
        // Yanındaki kişiyle orta çizgi o yandaysa parmak ucu onu da geçmez (SPACE): kişiyi işaret eden el onun gövdesine
        // uzanıyor, karşıdakinin anlatan eliyle havada buluşuyordu.
        const stops = [attention.edge, attention.space].filter((x): x is number => x !== undefined && (x - sx) * toward > 0);
        const edge = stops.length ? (toward > 0 ? Math.min(...stops) : Math.max(...stops)) : attention.edge;
        const fingers = (attention.face ?? NO_FACE).fingers[hand];
        // Kol hedefin kutusuna yan kenardan değil üstünden (ya da altından) giriyorsa parmak ucu o kenarın önünde durur
        // (ışın–kutu kesişimi: iki girişin geç olanı). Yalnız yan kenara bakılınca alçaktaki hedefte (masadaki dizüstü)
        // parmak, ışının kenar hizasını kestiği yerde, hedefin üstünde havada kalıyordu (27 Kas; incelemede "the arm ends in
        // mid-air short of the laptop"). Yan kenar omzun gerisindeyse (kişi nesnenin önünde) düz kol kalır.
        const span = edge === attention.edge ? attention.span : undefined;
        const lid = span && (dy > 0 ? sy < span[0] && span[0] - fingers - POINT.gap : dy < 0 && sy > span[1] && span[1] + fingers + POINT.gap);
        const side = edge !== undefined && dx * toward > 0 ? ((edge - toward * (fingers + POINT.gap) - sx) / dx) * len : Infinity;
        const along = side > 0 && lid ? Math.max(side, ((lid - sy) / dy) * len) : side;
        const full = ARM.upper + ARM.reach;
        // Yanındaki kişi durma sınırıysa kol biraz daha bükülebilir (en kısa erişim SPACE.min): yakındaki kişiyi gösteren el
        // POINT.min yüzünden yine onun alanına giriyordu.
        const shortest = full * (edge !== undefined && edge === attention.space ? SPACE.min : POINT.min);
        const near = along > 0 && along < full ? reach([sx, sy], [sx + (dx / len) * Math.max(along, shortest), sy + (dy / len) * Math.max(along, shortest)], ARM.upper, ARM.reach) : undefined;
        mix(`arm-${hand}`, "rotate", near ? near.arm : (Math.atan2(-dx, dy) * 180) / Math.PI);
        mix(`forearm-${hand}`, "rotate", near ? near.forearm : -6 * toward);
        mix(`hand-${hand}`, "rotate", 0);
        mix("head", "rotate", -4 * toward);
        mix("eyes", "tx", 5 * toward);
        // Gövde hedefe doğru uzanır.
        mix("torso", "rotate", 6 * toward);
        break;
      }
      case "explain": {
        // Anlatırken baskın el konuşulan kişiye (yoksa sağa) avuç yukarı açılır ve konuşma ritmiyle iner kalkar; öbür el
        // kalça hizasında küçük bir eşlik yapar. İki kolun birden omuz hizasında açılması "ta-da" gibi duruyordu.
        const dom = (attention.lookDir ?? 1) >= 0 ? "r" : "l";
        const other = dom === "r" ? "l" : "r";
        // Sağdaki kol (r) eksiyle, soldaki artıyla dışa açılır.
        const out = dom === "r" ? -1 : 1;
        // Konuşurken el vurgulu kelimede aşağı vurur (jest vurgusu), arada kalkık durur; yoksa sabit ritim.
        const beat = voice ? 0.5 - 1.5 * voice.nod : Math.sin(t * 3.4);
        const open = keepInSpace(dom, out * (20 + (voice ? beat * 3 : Math.sin(t * 3) * 5)), out * (60 + beat * 12), attention);
        mix(`arm-${dom}`, "rotate", open.arm);
        mix(`forearm-${dom}`, "rotate", open.forearm);
        // Avuç yukarı-dışa döner, vurguyla bilek kıvrılır (bilek ön kolu geriden izler).
        mix(`hand-${dom}`, "rotate", out * (26 + (voice ? beat : Math.sin(t * 3.4 - 0.7)) * 12));
        mix(`arm-${other}`, "rotate", -out * (8 + Math.sin(t * 2.6 + 1) * 3));
        mix(`forearm-${other}`, "rotate", -out * (28 + Math.sin(t * 3 + 1) * 8));
        mix("brows", "ty", -3 + Math.sin(t * 3) * 2);
        // Dinleyene eğilir, vurgularla öne gelir; baş anlatırken yana eğilir.
        mix("torso", "rotate", -out * (5 + Math.sin(t * 3) * 1.5));
        mix("head", "rotate", -out * (3 + Math.sin(t * 2.2) * 2));
        break;
      }
      case "think": {
        // Sağ el nesne tutuyorsa sol el yüze/başa gider; yoksa tutulan defter yüzü kapatıyordu.
        const hand = attention.holding ? -1 : 1;
        const side = hand > 0 ? "r" : "l";
        // Çekim başına üç duruştan biri (thinkPoseOf): yönetmen bölüm başına 6–13 çekimde düşündürüyor, hep aynı duruş
        // tekrar ediyordu (3 Kas).
        const how = thinkPoseOf(seed, attention.holding);
        // Düşünen yüz: tek kaş kalkar (ifade zaten düşünceliyse ikinci kez değil).
        if (!face.quizzical) quizzical(part, seed, w);
        if (how === "scratch") {
          // Başını kaşır: el başın yanına, üst üçte birine gider (saçın içine), dirsek dışa ve yukarı açılır (IK, dış
          // çözüm; aşağıdaki çözüm ön kolu yüzün önünden geçirirdi). Kol başın arkasında kalır: el başın kenarından görünür.
          // Kaşıma aralıklıdır: kısa sürelerle bilek ve ön kol hızlıca gidip gelir. Bakış yukarı, öbür yana; kaşlar kalkık.
          const { head } = attention.face ?? NO_FACE;
          const at: [number, number] = [head.x + head.w * (0.5 + (SCRATCH.x / 2) * hand), head.y + head.h * SCRATCH.y];
          const ik = reach(RIG.pivots[`arm-${side}`], at, ARM.upper, ARM.reach, hand);
          const rub = Math.sin(t * SCRATCH.rate) * Math.max(0, Math.sin(t * SCRATCH.burst));
          mix(`arm-${side}`, "rotate", ik.arm);
          mix(`forearm-${side}`, "rotate", ik.forearm + rub * SCRATCH.fore * hand);
          mix(`hand-${side}`, "rotate", (rub * SCRATCH.rub - SCRATCH.curl) * hand);
          mix("head", "rotate", -3 * hand);
          mix("eyes", "tx", -4 * hand);
          mix("eyes", "ty", -3);
          mix("brows", "ty", -6);
          mix("mouth", "sx", 0.8);
          mix("torso", "rotate", -1.5 * hand);
          break;
        }
        if (how === "ponder") {
          // Kollar kavuşuk, baş hafif kalkık ve bir yana yatık, gözler yukarıda bir noktada; baş yavaşça salınır.
          const look = random(`${seed}-think-look`) < 0.5 ? -1 : 1;
          for (const [k, field, v] of CROSSED) mix(k, field, v);
          mix("head", "rotate", 7 * look + Math.sin(t * 0.9) * 1.5);
          mix("head", "ty", -2);
          mix("eyes", "tx", 5 * look);
          mix("eyes", "ty", -4);
          mix("brows", "ty", -5);
          mix("mouth", "sx", 0.85);
          mix("torso", "rotate", -look);
          break;
        }
        // "Düşünen adam" (ölçülen yüz): el çizimin kendi çenesinin altına gelir, ön kol göğsün önünde hafif yatık dikilir,
        // dirsek göğsün altında; üst kol oraya kameraya uzanarak kısalır (bend). Öbür el bu dirseği alttan tutar. Eskiden el
        // çenenin yanındaydı ve üst kol tam boydu: dirsek omuz hizasında göğsün karşı yanına gidiyor, iki kol göğsü yatay
        // çizgilerle kesiyordu (3 Kas, React incelemesi: her sahnede kötü). Kol bu çekimde başın önüne alınır (armInFront):
        // çizimde baş kollardan sonra geldiği için el çenenin arkasında kalıyordu.
        // Parmak uçları ağzın altında kalır: uzun elli çizimde el ağzı kapatıyor, şaşkınlık ("eliyle ağzını kapattı")
        // gibi okunuyordu.
        const { chin, jaw, lips, fingers } = attention.face ?? NO_FACE;
        const below = lips === undefined ? -Infinity : lips + THINK.gap + fingers[side];
        const at: [number, number] = [chin[0] + jaw * THINK.x * hand, Math.max(chin[1] + THINK.y, below)];
        const lean = (THINK.lean * Math.PI) / 180;
        // Dirsek 3B'de en çok THINK.flex bükülür (anatomy.ts): çenesi omza yakın çizimde tam boy ön kol dikilince üst kol
        // da tam boy kalıyor, dirsek 158° katlanıyordu (3 Kas ölçümü, 5 bölüm). Gerçekte dirsek öne, kameraya gelir: ön kol
        // da kameraya uzanıp kısalır, bükülme sınırın altına inene dek.
        const arm = (fore: number) => {
          const elbow: [number, number] = [at[0] + Math.sin(lean) * ARM.reach * fore * hand, at[1] + Math.cos(lean) * ARM.reach * fore];
          return bend(RIG.pivots[`arm-${side}`], elbow, at, ARM.upper, ARM.reach * fore, THINK.min);
        };
        let fore = 1;
        let main = arm(fore);
        while (fore > THINK.fore + 1e-9 && flexion(main.scale, fore, main.forearm) > THINK.flex) main = arm((fore -= 0.02));
        mix(`arm-${side}`, "rotate", main.arm);
        mix(`arm-${side}`, "sy", main.scale);
        mix(`forearm-${side}`, "rotate", main.forearm);
        mix(`forearm-${side}`, "sy", fore);
        // Parmaklar çeneye doğru.
        mix(`hand-${side}`, "rotate", -5 * hand);
        if (hand > 0) {
          const support = reach(RIG.pivots["arm-l"], [main.elbow[0], main.elbow[1] + THINK.support], ARM.upper, ARM.reach);
          mix("arm-l", "rotate", support.arm);
          mix("forearm-l", "rotate", support.forearm);
          // Avuç yukarı, dirseği taşır.
          mix("hand-l", "rotate", -25);
        }
        // Baş çeneyi tutan ele yaslanır.
        mix("head", "rotate", 7 * hand);
        mix("brows", "ty", -5);
        mix("eyes", "tx", 5);
        // Düşünürken çeneyi tutan elin tarafına yaslanır.
        mix("torso", "rotate", -2 * hand);
        break;
      }
      case "cheer": {
        const phase = cheerPhase(seed, t);
        (["l", "r"] as const).forEach((s, i) => {
          // Yumruk sekmenin tepesinde en yukarıda; sağ el biraz geriden.
          const u = Math.abs(Math.sin(phase - i * CHEER.lag));
          const x = CHEER.pump[0] + (CHEER.high[0] - CHEER.pump[0]) * u;
          const y = targetY(CHEER.pump[1] + (CHEER.high[1] - CHEER.pump[1]) * u);
          const k = reach(RIG.pivots[`arm-${s}`], [s === "l" ? x : RIG.width - x, y], ARM.upper, ARM.reach, s === "l" ? -1 : 1);
          mix(`arm-${s}`, "rotate", k.arm);
          mix(`forearm-${s}`, "rotate", k.forearm);
          // Bilek düz (yumruk ön kolun ucunda); eskiden dışa kırılıyordu.
          mix(`hand-${s}`, "rotate", 0);
        });
        mix("brows", "ty", -8);
        mix("mouth", "sy", 1.5);
        // Sevinçte gövde gerilir, pompayla hafifçe yana sallanır.
        mix("torso", "sy", 1.03);
        mix("torso", "rotate", Math.sin(phase) * 2.5);
        break;
      }
      case "surprised": {
        // İrkilme: bir el göğse gider (ön kol kameraya uzanır, kısalır), öbürü avucu dışa omuz hizasında kalkar. Eskiden
        // iki el omuz hizasında açılıyordu; izleyici bunu sevinç/zafer diye okuyordu (3 Kas, C# incelemesi: "endişeli değil,
        // kollarını kaldırmış neşeli"). Kalkan el kaynağın (baktığı kişinin) tarafında; kaynak sağdaysa poz aynalanır (5 Kas:
        // hep soldaki el kalkıyordu, sağdaki kişiye irkilen arkasını kolluyor gibiydi). Sağ el bir şey tutuyorsa aynalanmaz:
        // tutan el göğse gider. Kaynak yoksa soldadır.
        const guardSide = attention.lookDir === 1 && !attention.holding ? "r" : "l";
        const chestSide = guardSide === "l" ? "r" : "l";
        const out = guardSide === "l" ? 1 : -1;
        mix(`arm-${chestSide}`, "rotate", out * 10);
        mix(`forearm-${chestSide}`, "rotate", out * 134);
        mix(`forearm-${chestSide}`, "sy", FORESHORTEN);
        mix(`hand-${chestSide}`, "rotate", out * 10);
        const guard = keepInSpace(guardSide, out * STARTLE.arm, out * STARTLE.forearm, attention);
        mix(`arm-${guardSide}`, "rotate", guard.arm);
        mix(`forearm-${guardSide}`, "rotate", guard.forearm);
        // Avuç dışa, kaynağa doğru.
        mix(`hand-${guardSide}`, "rotate", out * STARTLE.hand);
        // Omuzlar kalkar, baş omuzların arasında geri çekilir.
        mix("arm-l", "ty", -STARTLE.shoulders);
        mix("arm-r", "ty", -STARTLE.shoulders);
        mix("head", "ty", STARTLE.head);
        mix("brows", "ty", -10);
        mix("eyes", "sy", 1.25);
        mix("mouth", "sy", 0.3);
        mix("mouth", "sx", 0.6);
        // Şaşkınlıkta kaynaktan (kalkan elin yanından) geri çekilir ve dikleşir.
        mix("torso", "rotate", out * STARTLE.lean);
        mix("torso", "sy", 1.02);
        break;
      }
      case "shrug":
        // Omuzlar kalkar, ön kollar dışa yatay açılır (avuç yukarı), baş yana eğilir. Yanındakinin tarafındaki el onun
        // alanına girmez (keepInSpace).
        for (const [side, out] of [["l", 1], ["r", -1]] as const) {
          const open = keepInSpace(side, out * 16, out * 62, attention);
          mix(`arm-${side}`, "rotate", open.arm);
          mix(`forearm-${side}`, "rotate", open.forearm);
          mix(`arm-${side}`, "ty", -7);
        }
        mix("hand-l", "rotate", 18);
        mix("hand-r", "rotate", -18);
        mix("head", "rotate", -6);
        mix("brows", "ty", -6);
        // Omuzlar kalkınca baş omuzların arasına iner.
        mix("head", "ty", 6);
        break;
      // --- iş jestleri. Kol açıları ekranda saat yönü artı: sağ kol (r) artıda içe, sol kol (l) artıda dışa döner. Açılar
      // iskeletten hesaplı (omuz x 140/260, dirsek +100, bilek +90 px): eller gövdenin önünde buluşur, çaprazlanmaz (ilk
      // denemede ön kollar X çiziyordu). Masada ön kol kameraya doğru uzanır: önden bakışta kısalır (sy).
      case "typing": {
        // Bilekler dirsek hizasının biraz altında klavyenin iki yarısında (masanın üstünde görünür); tuşa basan el biraz
        // iner, eller tuşlar arasında kayar; parmaklar klavyeye iner, bilek yana dönmez. Baş ve gözler klavyeye eğik.
        const taps = typingTaps(t);
        const lift = deskShift(attention);
        (["l", "r"] as const).forEach((s, i) => {
          const out = s === "l" ? -1 : 1;
          const x = DESK_WORK.key[0] + Math.sin(t * (1.3 + 0.4 * i) + i * 2) * DESK_WORK.drift;
          const k = deskArm(s, [s === "l" ? x : RIG.width - x, DESK_WORK.key[1] + DESK_WORK.dip * taps[i]!], lift, DESK_WORK.fore, RIG);
          mix(`arm-${s}`, "rotate", k.arm);
          mix(`arm-${s}`, "sy", k.scale);
          mix(`forearm-${s}`, "rotate", k.forearm);
          mix(`forearm-${s}`, "sy", k.fore);
          // Mutlak açı: parmaklar aşağı, biraz içe (sol el sağa, sağ el sola).
          mix(`hand-${s}`, "rotate", out * DESK_WORK.tilt - k.arm - k.forearm);
        });
        mix("head", "ty", 4);
        mix("brows", "ty", 2);
        mix("torso", "rotate", Math.sin(t * 1.7) * 0.8);
        break;
      }
      case "writing": {
        // Kalemli el gövdenin önünde masada, satır boyunca küçük hızlı kıvrımlar; öbür el kâğıdı tutar; baş eğik.
        const pen = penDown(t);
        const lift = deskShift(attention);
        // Satırda ilerleme: yazarken soldan sağa, duraklamada (satır başı) geri.
        const { strokeSec, pauseSec } = GESTURE_RHYTHM;
        const u = (t % (strokeSec + pauseSec)) / strokeSec;
        const along = u <= 1 ? u : 1 - (u - 1) * (strokeSec / pauseSec);
        if (attention.board) {
          // Panoya yazma (layout BOARD): panonun yanındaki kol omuzdan kalemin yerine uzanır (IK, tam boy), satır boyunca
          // soldan sağa ilerler (soldaki panoda kalemin yerine doğru, sağdakinde ondan içeri: kalem panodan taşmaz),
          // duraklamada başa döner; harf kıvrımları bilekte. Baş ve gözler panoya döner, gövde ona uzanır.
          const [bx, by] = attention.board;
          const hand = bx >= RIG.width / 2 ? "r" : "l";
          const toward = hand === "r" ? 1 : -1;
          const k = reach(RIG.pivots[`arm-${hand}`], [bx + DESK_WORK.boardLine * (along - (toward < 0 ? 1 : 0)), by + Math.sin(t * 17) * 2 * pen], ARM.upper, ARM.reach);
          mix(`arm-${hand}`, "rotate", k.arm);
          mix(`forearm-${hand}`, "rotate", k.forearm);
          mix(`hand-${hand}`, "rotate", Math.sin(t * 23) * 6 * pen);
          mix("head", "rotate", -4 * toward);
          mix("eyes", "tx", 5 * toward);
          mix("torso", "rotate", 3 * toward);
          break;
        }
        const pr = deskArm("r", [DESK_WORK.pen[0] + DESK_WORK.line * along, DESK_WORK.pen[1] + Math.sin(t * 17) * 1.5 * pen], lift, FORESHORTEN, RIG);
        mix("arm-r", "rotate", pr.arm);
        mix("arm-r", "sy", pr.scale);
        mix("forearm-r", "rotate", pr.forearm);
        mix("forearm-r", "sy", pr.fore);
        // Kalem ucu kâğıda: parmaklar aşağı-içe; harf kıvrımları bilekte.
        mix("hand-r", "rotate", 15 + Math.sin(t * 23) * 6 * pen - pr.arm - pr.forearm);
        const hl = deskArm("l", DESK_WORK.hold, lift, FORESHORTEN, RIG);
        mix("arm-l", "rotate", hl.arm);
        mix("arm-l", "sy", hl.scale);
        mix("forearm-l", "rotate", hl.forearm);
        mix("forearm-l", "sy", hl.fore);
        mix("hand-l", "rotate", -20 - hl.arm - hl.forearm);
        mix("head", "ty", 5);
        mix("head", "rotate", 4);
        mix("eyes", "tx", -3);
        break;
      }
      case "reading": {
        // Kitap/sayfa iki elle göğüs önünde (dirsekler hafif açık, ön kollar öne uzanır); baş eğik, gözler satırları izler.
        mix("arm-l", "rotate", 10);
        mix("arm-r", "rotate", -10);
        mix("forearm-l", "rotate", -104);
        mix("forearm-r", "rotate", 104);
        mix("forearm-l", "sy", FORESHORTEN);
        mix("forearm-r", "sy", FORESHORTEN);
        mix("hand-l", "rotate", -10);
        mix("hand-r", "rotate", 10);
        mix("head", "ty", 4);
        mix("eyes", "tx", Math.sin(t * 2.4) * 4);
        mix("eyes", "sy", 0.85);
        break;
      }
      case "show":
        // Elindeki nesneyi herkes görsün diye sağ elle yukarı kaldırır; gövde öbür yana yaslanır, yüz açılır.
        mix("arm-r", "rotate", -132 + Math.sin(t * 2) * 3);
        mix("forearm-r", "rotate", -12);
        mix("hand-r", "rotate", 0);
        mix("arm-l", "rotate", 6);
        mix("brows", "ty", -6);
        mix("mouth", "sy", 1.3);
        mix("torso", "rotate", -4);
        break;
      case "clap": {
        // Dirsekler dışa, eller göğüs önünde ritimle birleşir (efekt sesiyle aynı saat); açılırken eller yukarı yay çizer.
        const open = 1 - clapClosed(t);
        (["l", "r"] as const).forEach((s) => {
          const x = CLAP.meet[0] - CLAP.open * open;
          const k = reach(RIG.pivots[`arm-${s}`], [s === "l" ? x : RIG.width - x, targetY(CLAP.meet[1] - CLAP.lift * open)], ARM.upper, ARM.reach * CLAP.fore);
          mix(`arm-${s}`, "rotate", k.arm);
          mix(`forearm-${s}`, "rotate", k.forearm);
          mix(`forearm-${s}`, "sy", CLAP.fore);
          // Parmaklar yukarı, avuçlar karşı karşıya.
          mix(`hand-${s}`, "rotate", s === "l" ? -12 : 12);
        });
        mix("brows", "ty", -5);
        mix("mouth", "sy", 1.35);
        mix("torso", "sy", 1.01 - 0.01 * open);
        break;
      }
      case "hands_on_hips":
        // Dirsekler dışa, eller kalçada: kendinden emin, kafa tutan duruş.
        mix("arm-l", "rotate", 30);
        mix("arm-r", "rotate", -30);
        mix("forearm-l", "rotate", -65);
        mix("forearm-r", "rotate", 65);
        mix("hand-l", "rotate", -12);
        mix("hand-r", "rotate", 12);
        mix("torso", "sy", 1.02);
        mix("head", "rotate", Math.sin(t * 0.8) * 2);
        break;
      case "arms_crossed":
        // Ön kollar göğsün altında yatay, üst üste; eller karşı kolun altına kıvrılır. Şüpheci, bekleyen; kaş çatık.
        for (const [k, field, v] of CROSSED) mix(k, field, v);
        mix("brows", "ty", 3);
        mix("head", "rotate", -5);
        break;
      case "nod": {
        // Evet: baş öne iner kalkar; gözler ve kaşlar başın içinde biraz daha iner (öne eğilme). Eskiden baş yana
        // sallanıyordu (yan eğilme), onay gibi okunmuyordu.
        const down = Math.max(0, Math.sin(t * 7)) * w;
        part("head").ty += 4 * down;
        part("eyes").ty += 2 * down;
        part("brows").ty += 2 * down;
        break;
      }
      case "shake_head": {
        // Hayır: baş iki yana döner (yüz özellikleri başın içinde yana kayar), gözler aynı yöne.
        const turn = Math.sin(t * 13) * w;
        part("head").tx += 3 * turn;
        part("head").rotate += 1.5 * turn;
        part("eyes").tx += 4 * turn;
        part("brows").tx += 3 * turn;
        part("mouth").tx += 3 * turn;
        mix("brows", "ty", face.brows + 2);
        // Kaşlar çatılır: iç uçlar iner.
        innerUp(part, "l", -8 * w);
        innerUp(part, "r", -8 * w);
        break;
      }
      case "give": {
        // Nesneyi karşıdakine uzatır: tutan el (sağ; boşsa alıcı tarafındaki el) bel-göğüs hizasında alıcıya doğru uzanır,
        // dirsek hafif bükük (IK), avuç yukarı; baş, gözler ve gövde alıcıya döner. Elde tutulan nesne eli izler.
        const [rx] = attention.receiver ?? [RIG.width * 2, 0];
        const toward = rx >= RIG.width / 2 ? 1 : -1;
        const hand = attention.holding || toward > 0 ? "r" : "l";
        const shoulder = RIG.pivots[`arm-${hand}`];
        const span = (ARM.upper + ARM.reach) * GIVE.reach;
        const len = Math.hypot(1, GIVE.drop);
        const ik = reach(shoulder, [shoulder[0] + (toward * span) / len, shoulder[1] + (GIVE.drop * span) / len], ARM.upper, ARM.reach);
        mix(`arm-${hand}`, "rotate", ik.arm);
        mix(`forearm-${hand}`, "rotate", ik.forearm);
        mix(`hand-${hand}`, "rotate", -toward * 15);
        mix("eyes", "tx", 5 * toward);
        mix("torso", "rotate", 4 * toward);
        mix("head", "rotate", -2 * toward);
        break;
      }
      case "talk":
        // Konuşurken ağız anlatımın seslerine göre şekil alır (vizem). Ölçülen ağızda şekil koddan çizilir (Layer), çizimin
        // ağzına dokunulmaz; 3D figürde ve ölçülemeyen ağızda ağız şekle göre ölçeklenir (somurtan yüzde eğri ters
        // kalır). Kelime zamanı yoksa sabit ritimle açılıp kapanır.
        if (attention.voice) {
          if (!attention.face?.mouth) {
            const [sx, sy] = VISEME_SCALE[attention.voice.viseme];
            part("mouth").sx = (face.mouthW ?? 1) * (1 - w) + sx * w;
            part("mouth").sy = Math.sign(face.mouth) * (Math.abs(face.mouth) * (1 - w) + sy * w);
          }
        } else part("mouth").sy = Math.sign(face.mouth) * (0.35 + Math.abs(Math.sin(t * 13)) * 0.9 * w + (1 - w) * 0.65);
        if (voice) {
          // Vurguda baş iner kalkar, öbek başında kaşlar kalkar; baş ve gövde arada yalnız hafifçe salınır. Diyalogda
          // dinlerken susar.
          const say = w * (1 - (listen ?? 0));
          part("head").ty += voice.nod * 3.5 * say;
          part("brows").ty -= voice.brow * 3.5 * say;
          part("head").rotate += Math.sin(t * 1.7) * 1.2 * say;
          part("torso").rotate += (Math.sin(t * 1.3) * 0.8 + voice.nod * 0.8) * say;
        } else {
          // Kelime zamanı yok: baş, kaş ve gövde sabit ritimle oynar.
          part("brows").ty += Math.sin(t * 4) * 2 * w;
          part("head").rotate += Math.sin(t * 3.1) * 2.5 * w;
          part("torso").rotate += Math.sin(t * 2.3) * 1.5 * w;
        }
        break;
      default:
        break;
    }
  }
  return pose;
}

/**
 * Kişisel alan: yanındakine uzanan elin parmak uçları iki kişinin orta çizgisine en çok gap (iskelet px) yaklaşır; onu
 * işaret eden el omuzdan en az min × kol boyu uzakta (dirsek ~127°, insan sınırı 150°).
 */
export const SPACE = { gap: 12, min: 0.45 } as const;

/**
 * Anlatan kol yanındakinin alanına girmez (4 Kas, Uçak s8-sh6: Wilbur Charlie'yi işaret ederken Charlie de anlatırken
 * elini ona açıyordu; iki el aralarında havada buluştu, iki kişilik 328 çekimin 22'sinde). El orta çizgiyi (SPACE) geçecekse
 * kolun ve ön kolun dışa açısı birlikte, parmak uçları sınırda kalacak kadar küçülür (sürekli bir ölçek, poz sıçramaz;
 * karede kırpan IK, dirsek düzken eklemi bir karede onlarca derece döndürüyordu).
 */
export function keepInSpace(side: "l" | "r", arm: number, forearm: number, attention: Attention): { arm: number; forearm: number } {
  const bound = attention.space;
  if (bound === undefined) return { arm, forearm };
  const rig = attention.rig ?? RIG;
  const ARM = rigArm(rig);
  const [sx] = rig.pivots[`arm-${side}`];
  const dir = bound >= sx ? 1 : -1;
  const limit = bound - dir * SPACE.gap;
  const tip = (k: number) => sx + rot([0, ARM.upper], arm * k)[0] + rot([0, ARM.reach + (attention.face ?? NO_FACE).fingers[side]], (arm + forearm) * k)[0];
  // İç içe duranlarda (omuz sınırın ötesinde) jest söndürülmez: sorun yerleşimde.
  if ((tip(1) - limit) * dir <= 0 || (sx - limit) * dir >= 0) return { arm, forearm };
  let lo = 0;
  let hi = 1;
  for (let n = 0; n < 16; n++) {
    const mid = (lo + hi) / 2;
    if ((tip(mid) - limit) * dir <= 0) lo = mid;
    else hi = mid;
  }
  return { arm: arm * lo, forearm: forearm * lo };
}

/**
 * Animasyon penceresine yakınlık (0–1): pencerenin içinde 1; öncesinde lead sn, sonrasında tail sn boyunca yumuşakça
 * 0'a iner. Çekim başında başlayan ve sonuna kadar süren pencere kesmeyle sürüyordur: o yanda rampa yok.
 */
export function nearness(p: number, a: VectorAnim, dur: number, lead: number, tail: number): number {
  const fade = (x: number) => (x >= 1 ? 0 : 1 - x * x * (3 - 2 * x));
  const before = (a.start - p) * dur;
  const after = (p - a.end) * dur;
  if (before > 0) return fade(before / lead);
  if (after > 0) return fade(after / tail);
  return 1;
}

/** Kameraya doğru uzanan ön kolun önden görünen boyu (klavye, yazı, okuma). */
const FORESHORTEN = 0.55;
export const STARTLE = { arm: 24, forearm: 118, hand: 45, shoulders: 5, head: 2, lean: 10 };

/** Nesne tutan sağ kolun duruşu (derece, dışa): üst kol hafif açık, ön kol yataya yakın. */
export const HOLD_POSE = { arm: 12, forearm: 72 };

/** Oturan karakter: uyluk kameraya doğru kısalır (ön görünüş), baldır dik kalır. */
const SIT_THIGH = 0.35;

/**
 * Ayakta duruş (kontrapost): taşıyan bacak içe (°), gevşek bacak dışa, gevşek dizin bükülmesi, üst gövdenin taşıyan
 * bacağa eğilmesi, başın dengelemesi, gevşek taraftaki dirseğin fazladan bükülmesi; ağırlık every + 0…spread sn'de bir,
 * shift sn'de öbür bacağa geçer.
 */
export const STANCE = { inward: 1.5, out: 4, knee: 8, torso: 2.2, head: 3, elbow: 15, every: 9, spread: 5, shift: 0.9 } as const;

/** Dinleyenin çekim boyunca dinlenme pozu. */
export type RestPose = "relaxed" | "hip" | "clasped" | "crossed" | "slumped";

/**
 * İfadenin bedeni (5 Kas: endişeli, üzgün, kızgın kişi kolunda jest yokken tohumdan rastgele bir dinleme pozunda, çoğu kez
 * kollar serbest ve ara ara anlatır gibi el hareketiyle duruyordu; geniş çekimde yüz küçükken duygu hiç okunmuyordu):
 * jest, konuşma, yürüyüş, oturma ya da elde nesne yoksa endişeli eller önde kenetli ve ovuşturarak, omuzlar kalkık; kızgın
 * kollar kavuşmuş; üzgün çökük (kendiliğinden el hareketi yapmaz).
 */
export const MOOD_REST: Partial<Record<VectorExpression, RestPose>> = { worried: "clasped", angry: "crossed", sad: "slumped" };
/** wring: ovuşturan bileklerin genliği (°) ve sıklığı (Hz); shoulders: endişede omuz kalkışı (px); slump: üzüntüde gövdenin kısalması, head: başın inişi (px). */
export const MOOD_POSE = { wring: 9, wringHz: 1.1, shoulders: 4, slump: 0.965, head: 5 } as const;

/** Dinlenme pozu oranları (serbest, bel, kavuşmuş) ve kavuşan ellerin yüksekliği (iskelet y: göbek). */
const REST = { hip: 0.25, clasped: 0.3, clasp: 470 } as const;

/** Karakterin (çekim + katman tohumu) dinlenme pozu; ifadenin bedeni varsa o (MOOD_REST). */
export function restPoseOf(seed: string, expression?: VectorExpression): RestPose {
  const mood = expression && MOOD_REST[expression];
  if (mood) return mood;
  const x = random(`${seed}-rest`);
  return x < REST.hip ? "hip" : x < REST.hip + REST.clasped ? "clasped" : "relaxed";
}

/** Ağırlığın hangi bacakta olduğu: 1 soldaki (leg-l), −1 sağdaki; geçişte arası (yumuşak). Karakter başına tohumlu. */
export function stanceAt(t: number, seed: string): number {
  const period = STANCE.every + random(`${seed}-st`) * STANCE.spread;
  const x = t / period + random(`${seed}-sp`);
  const n = Math.floor(x);
  const first = random(`${seed}-sb`) < 0.5 ? 0 : 1;
  const side = (i: number) => ((i + first) % 2 ? 1 : -1);
  const q = Math.min(1, ((x - n) * period) / STANCE.shift);
  const e = q * q * (3 - 2 * q);
  return side(n - 1) * (1 - e) + side(n) * e;
}

/**
 * İşaret: parmak ucu hedefin kenarından gap px önde durur; el omuzdan en az min × kol boyu uzakta (çok yakındaki nesneye
 * kol katlanmaz). Hedefin kenarı çizim kutusunun yarı genişliğinin edge'i kadar ortadan (kutunun kenarında boşluk olur).
 * Hedef kişinin tam arkasındaysa (ortası gövdenin ortasından behind px içinde) sağ el gösterir ve kol gövdeyi çaprazlamaz:
 * yukarı, en az outward × dikey yol kadar dışa (6 Kas: hisarın önündeki II. Mehmed'de hedef her karede gövdenin bir yanından
 * öbürüne geçiyor, el değişip kol bir karede 115° dönüyordu; dev nesne kareye sığınca ortaya çıktı).
 */
export const POINT = { gap: 6, min: 0.6, edge: 0.4, behind: 50, outward: 0.35 } as const;

/** Uzatma: elin omuzdan uzaklığı (kol boyunun kesri) ve öne uzanırken aşağı eğimi (yatay 1'e karşı). */
const GIVE = { reach: 0.85, drop: 0.5 } as const;

/**
 * Düşünme pozu (iskelet px): el çenenin altına gelir (x: çene hattının kesri kadar el tarafına, y: çeneden aşağı; parmak
 * uçları çeneye değer), ön kol dikeyden lean derece dışa yatık durur, dirsek onun ucunda; üst kol dirseğe kameraya
 * uzanarak (en az min boyla) ulaşır. Öbür elin avucu dirseğin support px altını tutar. Parmak uçları ağzın alt
 * kenarının en az gap px altında kalır. Dirsek 3B'de en çok flex derece bükülür: gerekirse ön kol da kameraya uzanıp
 * en az fore boyuna kısalır.
 */
export const THINK = { x: 0.4, y: 14, lean: 8, min: 0.62, support: 16, gap: 6, flex: 140, fore: 0.6 } as const;

/** Düşünme duruşları: çene elde ("düşünen adam"), başını kaşıma, kollar kavuşuk yukarı bakma. */
export type ThinkPose = "chin" | "scratch" | "ponder";

/** Duruş oranları (çene, kaşıma; kalanı kavuşuk kollar). Elde nesne varken kollar kavuşmaz: çene ya da kaşıma. */
const THINK_MIX = { chin: 0.4, scratch: 0.3, heldChin: 0.55 } as const;

/** Karakterin (çekim + katman tohumu) bu çekimdeki düşünme duruşu. */
export function thinkPoseOf(seed: string, holding = false): ThinkPose {
  const x = random(`${seed}-think`);
  if (holding) return x < THINK_MIX.heldChin ? "chin" : "scratch";
  return x < THINK_MIX.chin ? "chin" : x < THINK_MIX.chin + THINK_MIX.scratch ? "scratch" : "ponder";
}

/**
 * Başını kaşıma (iskelet px, derece): el başın kutusunda yatay olarak kenara x kadar (yarı genişliğin kesri), dikeyde
 * y kadar (boyun kesri) gider; parmaklar başa doğru curl derece kıvrılır. Kaşıma burst rad/sn'lik dalganın artı yarısında
 * sürer; bilek rub, ön kol fore derece, rate rad/sn hızla (~5 Hz: 30 kare/sn'de kırpışmadan) gider gelir.
 */
export const SCRATCH = { x: 0.92, y: 0.32, curl: 10, rub: 9, fore: 2.5, rate: 30, burst: 2.1 } as const;

/** Kavuşuk kollar (arms_crossed ve düşünürken): ön kollar göğsün altında yatay, eller karşı kolun altında. */
const CROSSED: [PosePart, keyof PartPose, number][] = [
  ["arm-l", "rotate", -6],
  ["arm-r", "rotate", 6],
  ["forearm-l", "rotate", -90],
  ["forearm-r", "rotate", 84],
  ["forearm-l", "sy", 0.9],
  ["forearm-r", "sy", 0.9],
  ["hand-l", "rotate", -50],
  ["hand-r", "rotate", 50],
];
/** Kısalan uyluk kadar karakter aşağı iner ki ayaklar yerde kalsın (iskelet pikseli). */
const SIT_DROP = (RIG.pivots["shin-l"][1] - RIG.pivots["leg-l"][1]) * (1 - SIT_THIGH);
/** Oturan kişi render'da bu kadar aşağı iner (tuval pikseli). */
const sitDrop = (pl: PlacedLayer) => {
  const rig = rigFor({ meta: { proportion: pl.proportion } });
  const drop = pl.proportion ? (rig.pivots["shin-l"][1] - rig.pivots["leg-l"][1]) * (1 - SIT_THIGH) : SIT_DROP;
  return pl.sitting ? drop * (pl.height / rig.height) : 0;
};

const rot = ([x, y]: readonly [number, number], deg: number): [number, number] => {
  const r = (deg * Math.PI) / 180;
  return [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
};

/** Karakterin sahnedeki ilgi noktaları (tuval koordinatı): işaret hedefi ve bakacağı diğer karakterin x'i. */
export interface Focus {
  aim?: readonly [number, number];
  /** Hedef katmanın kişiye bakan dikey kenarı (tuval x); hedef yazıysa yok. */
  aimEdge?: number;
  /** Hedef katmanın üst ve alt kenarı (tuval y); hedef yazıysa yok. */
  aimSpan?: readonly [number, number];
  lookX?: number;
  /** Diyalogda bakış yönü (−1…1, tuval yönü): konuşana döner; verilirse lookX'in yönünün yerine geçer. */
  gaze?: number;
  /** Diyalogda sözün bu kişideki payı (0 dinliyor, 1 konuşuyor): dinleyen tam, konuşan kısmen döner. */
  turn?: number;
  /** Diyalogda dinleme payı (0 konuşuyor, 1 dinliyor): dinlenme pozu bu payla girer; diyalog değilse yok. */
  listen?: number;
  /** Elinde bir şey tutuyor (nesne sağ eli izler). */
  holding?: boolean;
  /** give alıcısının göğsü (tuval). */
  receiver?: readonly [number, number];
  /** Masa başı işte ellerin değdiği masanın üst yüzeyi (tuval y). */
  work?: number;
  /** Panoya yazarken kalemin panodaki yeri (tuval; workBoard). */
  board?: readonly [number, number];
  /** Aynı derinlikte en yakın kişiyle arasındaki orta çizgi (tuval x): eller onu geçmez (SPACE). */
  space?: number;
  rig?: Rig;
}

/**
 * point hedefi: animasyonda "target" verilmişse o katman; yoksa yanında (gövdesinin dışında) duran en yakın nesne ya da
 * karakter; o da yoksa ekrandaki yazı. Kendi tuttuğu nesne ve arka plan hedef olmaz.
 */
export function focusOf(
  spec: VectorShot,
  placed: PlacedLayer[],
  index: number,
  kinds: (i: number) => string | undefined,
  /** Katmanın iş yüzeyi (masa üstünün y'si; workTopOf): masa başı işte eller ona gider. */
  tops: (pl: PlacedLayer) => number | undefined,
  /** Katman üstüne yazılan bir pano mu (isWritable): masası olmayan yazı jesti ona yapılır. */
  writable: (pl: PlacedLayer) => boolean,
): Focus {
  const self = placed.find((pl) => pl.index === index)!;
  const working = spec.layers[index]!.anims.some((a) => (WORK.gestures as readonly string[]).includes(a.type));
  const work = working
    ? workSurface(
        self,
        placed.flatMap((pl) => {
          const top = tops(pl);
          return top === undefined ? [] : [{ pl, top }];
        }),
      )?.top
    : undefined;
  const writes = spec.layers[index]!.anims.some((a) => a.type === "writing");
  const board = writes && work === undefined ? workBoard(self, placed.filter(writable))?.at : undefined;
  const center = (pl: PlacedLayer): [number, number] => [pl.x, pl.y - pl.height / 2];
  const others = placed.filter((pl) => pl.index !== index && pl.heldBy !== index);
  const near = (list: PlacedLayer[]) =>
    list.sort((a, b) => Math.abs(a.x - self.x) - Math.abs(b.x - self.x))[0];
  const people = others.filter((pl) => kinds(pl.index) === "character");
  const target = spec.layers[index]!.anims.find((a) => a.type === "point" && a.target !== undefined)?.target;
  // give alıcısı: verilmişse o katman, yoksa en yakın kişi; göğüs hizası.
  const giveTo = spec.layers[index]!.anims.find((a) => a.type === "give" && a.target !== undefined)?.target;
  const receiver = others.find((pl) => pl.index === giveTo) ?? near(people);
  const explicit = others.find((pl) => pl.index === target);
  const beside = near(others.filter((pl) => Math.abs(pl.x - self.x) > self.width * 0.4));
  // Bilgi kartının yeri sabit (sol üst); işaret yalnız yerinde duran kişi etiketine gider.
  const text = spec.texts.find((tx) => tx.style === "label");
  const aim = explicit ? center(explicit) : beside ? center(beside) : text ? ([text.x, text.y] as const) : undefined;
  const at = explicit ?? beside;
  // Yanında aynı derinlikte duran kişi (arkadaki ya da öndeki değil): ikisinin elleri aradaki orta çizgide buluşmasın.
  const mate = near(people.filter((pl) => Math.abs(pl.z - self.z) <= CONVERSE.depth));
  return {
    ...(mate ? { space: (self.x + mate.x) / 2 } : {}),
    aim,
    // Çizim kutusunun kenarında genelde boşluk var: yarı genişliğin POINT.edge'i.
    ...(at ? { aimEdge: at.x - Math.sign(at.x - self.x || 1) * at.width * POINT.edge, aimSpan: [at.y - at.height, at.y] as const } : {}),
    lookX: near(people)?.x,
    holding: placed.some((pl) => pl.heldBy === index),
    ...(receiver ? { receiver: [receiver.x, receiver.y - receiver.height * 0.6] as const } : {}),
    ...(work === undefined ? {} : { work }),
    ...(board ? { board } : {}),
  };
}

/** Yakın çekim çerçevesi: bu zoom'dan itibaren yakın çekim sayılır; özne kare yüksekliğinin en az min'i kadar görünmeli. */
const CLOSE_UP = { zoom: 1.5, min: 0.2, target: 0.4, maxZoom: 3.2, groupWidth: 0.8 };

/**
 * Yakın çekimde odağa en yakın şey kadrajda çok küçük kalıyorsa (31 Eki: 12 cm'lik reçine kabı yerde, 1,9 zoom'da
 * 57 px'ti; yakın çekimlerin ~%10'u) zoom büyütülür ve odak öznenin merkezine taşınır. Kamera odak noktasını sabit
 * tutarak yaklaşır, boş bir noktaya odaklanmak özneyi kenara itiyordu. Harita/bayrak (gerçek veri) çekimlerine dokunulmaz.
 */
export function closeUpCamera(
  cam: VectorShot["camera"],
  placed: PlacedLayer[],
  exactBackground: boolean,
  whole: (pl: PlacedLayer) => boolean = () => false,
  /** Yerinde duran kişi: yakın çekimin öznesiyse belden yukarı kadrajlanır (portrait). */
  person: (pl: PlacedLayer) => boolean = () => false,
  /** Anlatılan nesnenin katmanı (VectorShot.key): yönetmenin kadrajında görünüyorsa özne odur. */
  key?: number,
): { cam: VectorShot["camera"]; centre: boolean; subject?: number } {
  const z = Math.max(cam.zoomFrom, cam.zoomTo);
  const keep = { cam, centre: false };
  if (z < CLOSE_UP.zoom || exactBackground || !placed.length) return keep;
  const fx = cam.focusX ?? W / 2;
  const fy = cam.focusY ?? H / 2;
  const centre = (pl: PlacedLayer) => [pl.x, pl.y - pl.height / 2] as const;
  const dist = (pl: PlacedLayer) => Math.hypot(centre(pl)[0] - fx, centre(pl)[1] - fy);
  // Yönetmenin kadrajında (çekim sonu) görünenler.
  const at = cameraAt(cam, 1, false);
  const x0 = -at.tx / at.scale - (at.panX / 100) * W;
  const y0 = -at.ty / at.scale;
  const seen = (pl: PlacedLayer) => {
    const [cx, cy] = centre(pl);
    return cx >= x0 && cx <= x0 + W / at.scale && cy >= y0 && cy <= y0 + H / at.scale;
  };
  // Duvardaki/havadaki öğe (ışın, ok, poster) yalnız başka aday yoksa özne olur. Üstünde bir şey duran yüzey (masa)
  // özne olmaz, üstündeki olur: odak masadaki iPod'dayken büyük masa seçiliyor, yakınlaşma hiç olmuyordu (Apple
  // incelemesi, 1 Kas: "iPod ve iPhone masada minik noktalar").
  const surfaces = new Set(placed.map((pl) => pl.on));
  const standing = placed.filter((pl) => (pl.grounded || pl.heldBy !== undefined) && !surfaces.has(pl.index));
  // Elde tutulan ya da masaya konan nesne (anlatılan şey) kişiden önce özne olur: kamera kişiyi seçince kâğıt bant,
  // iPad, disket gerçek boyunda göğüs hizasında küçük kalıyordu (Microsoft incelemesi, 1 Kas: "paper tape tiny in the
  // hand, not a close-up"; 25 ölçek notunun en büyük grubu).
  // Anlatılan nesne (yerde, duvarda da olabilir) odağa en yakın nesneden önce gelir: odak kişinin yüzündeyken masadaki
  // kâğıt yerine yakındaki fincan seçilebiliyordu.
  const keyed = placed.find((pl) => pl.index === key && whole(pl) && !surfaces.has(pl.index) && seen(pl));
  const props = keyed ? [keyed] : standing.filter((pl) => whole(pl) && (pl.heldBy !== undefined || pl.on !== undefined) && seen(pl));
  const subject = (props.length ? props : standing.length ? standing : placed).reduce((a, b) => (dist(b) < dist(a) ? b : a));
  // Nesne öznesinde ölçü alanın karekökü (ince uzun bant en uzun kenarıyla "büyük" sayılıyordu) ve hedef okunur boy.
  const side = props.length ? Math.sqrt(subject.width * subject.height) : Math.max(subject.width, subject.height);
  // Özne nesneyse bildirilir: yakınlaşma onu okunur boya getiremezse büyütme balonu açılır (calloutTarget).
  const tag = props.length ? { subject: subject.index } : {};
  const small = props.length ? CLOSE_UP.target : CLOSE_UP.min;
  // Aynı yüzeydeki nesneler birlikte kadrajlanır (masada iPod ve iPhone: yalnız birine yaklaşınca öteki kenarda kesiliyordu).
  const group = subject.on === undefined ? [subject] : standing.filter((pl) => pl.on === subject.on);
  // Yönetmenin kadrajında görünen öteki nesneler de kadrajda kalır: küçük tokmağa yaklaşınca yanında beliren, anlatılan
  // logo kadraj dışında kalıyordu; duvardaki büyük dergi kapağı ise yakın çekimde dört yandan taşıyordu (Microsoft
  // incelemesi, 1 Kas: "Microsoft logosunun ikiye bölünmesi yok", "dergi kapağı görünmüyor").
  const extra = placed.filter((pl) => !group.includes(pl) && !surfaces.has(pl.index) && whole(pl) && seen(pl));
  // Nesneyi tutan kişinin başı da kadraja girer: kamera yalnız elindeki iPad'e ortalayınca yüz göz hizasından
  // kesiliyordu (Microsoft s9-sh3, 2 Kas). Nesnenin yanında (masasında) duran kişi de: masadaki makaleye ve havadaki
  // düşünce balonuna yaklaşan kamera düşünen kişiyi kenarda yarım bırakıyordu (Bilgisayarlar s4-sh5, 2 Kas). Baş, boyun
  // üst beşte biri.
  const gl = Math.min(...group.map((g) => g.x - g.width / 2));
  const gr = Math.max(...group.map((g) => g.x + g.width / 2));
  const beside = (h: PlacedLayer) => !whole(h) && !surfaces.has(h.index) && !group.includes(h) && h.x + h.width >= gl && h.x - h.width <= gr;
  // Yönetmenin kadrajında yüzü görünen kişi de kadrajda kalır (4 Kas: masadaki dizüstüne yaklaşan kamera "Valim dizüstünün
  // başında" çekiminde Valim'i, masanın bir adım yanında durduğu için kadrajdan atıyordu; 263 yakın çekimin 36'sında
  // yönetmenin gösterdiği kişi kayboluyordu, 28'inde açıklama o kişiyi anlatıyordu; incelemede bunların 23'ü "hikâye dışı",
  // 21'i "boş kare"). Yüz, kutunun üst onda biri. Yürüyen kişi hariç (person): durduğu yer çekim boyunca değişir.
  const faceSeen = (h: PlacedLayer) => {
    const y = h.y - h.height * 0.9;
    return h.x >= x0 && h.x <= x0 + W / at.scale && y >= y0 && y <= y0 + H / at.scale;
  };
  const watched = (h: PlacedLayer) => person(h) && !group.includes(h) && faceSeen(h);
  const heads = placed
    .filter((h) => ((group.some((g) => g.heldBy === h.index) || beside(h)) && seen(h)) || watched(h))
    .map((h) => ({ ...h, width: h.width * 0.5, height: h.height * 0.2, y: h.y - h.height * 0.8 }));
  const framed = [...group, ...extra, ...heads];
  // Yönetmenin kadrajında görünmeyen kişiye (bilerek köşeye odaklanan kamera) portre yapılmaz.
  if (!props.length && person(subject) && seen(subject)) {
    const shot = portrait(cam, z, placed.filter((pl) => person(pl) && seen(pl)), extra);
    if (shot) return shot;
  }
  if (side * z >= small * H) {
    const fit = [...(whole(subject) ? group : []), ...extra];
    return { ...(fit.length ? fitWhole(cam, z, fit) : keep), ...tag };
  }
  const l = Math.min(...framed.map((pl) => pl.x - pl.width / 2));
  const r = Math.max(...framed.map((pl) => pl.x + pl.width / 2));
  const top = Math.min(...framed.map((pl) => pl.y - pl.height));
  const bottom = Math.max(...framed.map((pl) => pl.y));
  const k = Math.min(CLOSE_UP.maxZoom, (CLOSE_UP.target * H) / side, (CLOSE_UP.groupWidth * W) / (r - l), (CLOSE_UP.groupWidth * H) / (bottom - top)) / z;
  const x = (l + r) / 2;
  const y = extra.length || heads.length ? (top + bottom) / 2 : centre(subject)[1];
  // Zoom zaten tavandaysa yalnız odak düzelir.
  return { cam: { ...cam, zoomFrom: cam.zoomFrom * Math.max(1, k), zoomTo: cam.zoomTo * Math.max(1, k), focusX: x, focusY: y }, centre: true, ...tag };
}

/**
 * Kişi yakın çekimi: kafanın üstünde kare boyunun %7'si pay, kesim belde (boyunun alttan %44'ü: dirsekle bilek arası,
 * eklem değil); omuz genişliği kutunun ortadaki %70'i.
 */
const PORTRAIT = { headroom: 0.07, waist: 0.44, shoulders: 0.35, width: 0.8, gain: 1.1 } as const;

/**
 * Kişi yakın çekimi (3 Kas, C# taslağı: "geniş boş duvar, altta küçük tek karakter", "yüzün yakın çekimi değil"; boş ve
 * küçük ölçek notları 31 karenin 30'unda). Yönetmenin 1,5–2 zoom'u yerinde duran kişiyi hâlâ tam boy gösteriyor, odak
 * kafanın üstündeki duvarda kalınca kişi kadrajın dibine iniyordu. Özne kişiyse (elde ya da masada anlatılan nesne yoksa)
 * kamera kadrajdaki kişileri belden yukarı çerçeveler: kafa üstte küçük payla, kesim belde; yanlarındaki bütün görünen
 * öğeler de kadrajda kalır. Yaklaşma kazancı küçükse (iki kişi uzak, büyük pano) yönetmenin kadrajı kalır.
 */
function portrait(cam: VectorShot["camera"], z: number, people: PlacedLayer[], extra: PlacedLayer[]): { cam: VectorShot["camera"]; centre: boolean } | undefined {
  const top = Math.min(...people.map((pl) => pl.y + sitDrop(pl) - pl.height * (1 - (pl.proportion ? 0.025 : HEAD_TOP))), ...extra.map((pl) => pl.y - pl.height));
  const bottom = Math.max(...people.map((pl) => pl.y + sitDrop(pl) - pl.height * (pl.proportion ? 0.31 : PORTRAIT.waist)), ...extra.map((pl) => pl.y));
  const left = Math.min(...people.map((pl) => pl.x - pl.width * PORTRAIT.shoulders), ...extra.map((pl) => pl.x - pl.width / 2));
  const right = Math.max(...people.map((pl) => pl.x + pl.width * PORTRAIT.shoulders), ...extra.map((pl) => pl.x + pl.width / 2));
  const zoom = Math.min(CLOSE_UP.maxZoom, (H * (1 - PORTRAIT.headroom)) / (bottom - top), (PORTRAIT.width * W) / (right - left));
  if (zoom < z * PORTRAIT.gain) return undefined;
  const k = zoom / z;
  const view = H / zoom;
  return {
    cam: { ...cam, panX: 0, zoomFrom: cam.zoomFrom * k, zoomTo: cam.zoomTo * k, focusX: (left + right) / 2, focusY: top - PORTRAIT.headroom * view + view / 2 },
    centre: true,
  };
}

/**
 * Yakın çekimin öznesi olan nesne (ve yönetmenin kadrajındaki öteki nesneler) yeterince büyük ama kadraja sığmıyorsa (Microsoft incelemesi, 1 Kas: yerdeki DOS
 * ekranı alt kenarda kesik, dergi kapağı dört yandan taşıyor; denetçi "anlatılan şey görünmüyor" diyordu) odak nesneye
 * taşınır, sığmıyorsa zoom sığacak kadar azalır. Karakterde yakın çekim bilerek keser (yüz), bu yalnız nesneler için.
 */
function fitWhole(cam: VectorShot["camera"], z: number, group: PlacedLayer[]): { cam: VectorShot["camera"]; centre: boolean } {
  const left = Math.max(0, Math.min(...group.map((pl) => pl.x - pl.width / 2)));
  const right = Math.min(W, Math.max(...group.map((pl) => pl.x + pl.width / 2)));
  const top = Math.max(0, Math.min(...group.map((pl) => pl.y - pl.height)));
  const bottom = Math.min(H, Math.max(...group.map((pl) => pl.y)));
  const shows = (k: number) => {
    const at = cameraAt(cam, k, false);
    const x0 = -at.tx / at.scale - (at.panX / 100) * W;
    const y0 = -at.ty / at.scale;
    return x0 <= left + 1 && x0 + W / at.scale >= right - 1 && y0 <= top + 1 && y0 + H / at.scale >= bottom - 1;
  };
  if (shows(0) && shows(1)) return { cam, centre: false };
  const f = Math.min(1, (0.9 * W) / ((right - left) * z), (0.9 * H) / ((bottom - top) * z));
  const zoom = (v: number) => Math.max(1, v * f);
  return { cam: { ...cam, panX: 0, zoomFrom: zoom(cam.zoomFrom), zoomTo: zoom(cam.zoomTo), focusX: (left + right) / 2, focusY: (top + bottom) / 2 }, centre: true };
}

/**
 * Geniş çekimde (zoom 1 ile yakın çekim arası) yönetmenin hafif yaklaşması kenardaki kişiyi/nesneyi kesiyordu
 * (incelemeler, 1 Kas: "en sağdaki asker kadrajın kenarında kesik", "atların başı görünmüyor"; 98 not). Kadraj
 * çekimin başında ve sonunda bunların hepsini (ve kafalarını) göstermiyorsa: kaydırma bırakılır, odak hepsini içine
 * alacak kadar kaydırılır; yine sığmıyorsa zoom sığacak kadar azalır. Yakın çekim bilerek keser, ona dokunulmaz.
 */
export function frameWide(cam: VectorShot["camera"], keep: PlacedLayer[]): VectorShot["camera"] {
  const z = Math.max(cam.zoomFrom, cam.zoomTo);
  if (z <= 1 || z >= CLOSE_UP.zoom || !keep.length) return cam;
  const left = Math.max(0, Math.min(...keep.map((pl) => pl.x - pl.width / 2)));
  const right = Math.min(W, Math.max(...keep.map((pl) => pl.x + pl.width / 2)));
  const top = Math.max(0, Math.min(...keep.map((pl) => pl.y - pl.height)));
  const shows = (k: number) => {
    const at = cameraAt(cam, k, false);
    const pan = (at.panX / 100) * W;
    return -at.tx / at.scale - pan <= left + 1 && (W - at.tx) / at.scale - pan >= right - 1 && -at.ty / at.scale <= top + 1;
  };
  if (shows(0) && shows(1)) return cam;
  // Kaydırmasız, odağı sabit kamerada kadraj zoom küçüldükçe genişler: en büyük zoom'da sığan her karede sığar.
  const zoom = Math.min(z, W / (right - left));
  const shrink = 1 - 1 / zoom;
  const out = { ...cam, panX: 0, zoomFrom: Math.min(cam.zoomFrom, zoom), zoomTo: Math.min(cam.zoomTo, zoom) };
  // Grup tuvalin iki kenarına değiyorsa zoom 1'e iner; odak önemsizleşir.
  if (shrink <= 0) return out;
  const x0 = Math.min(Math.max((cam.focusX ?? W / 2) * shrink, right - W / zoom), left);
  const y0 = Math.min((cam.focusY ?? H / 2) * shrink, top);
  return { ...out, focusX: Math.round(x0 / shrink), focusY: Math.round(y0 / shrink) };
}

/**
 * Geniş çekimi doldurma: en çok zoom (yakın çekimin altında), yan pay, en az kazanç; ekranda kafaların üst sınırı,
 * nesnelerin alt sınırı (altyazı bandının üstü) ve kişinin kesilebileceği yer (diz, boyunun alttan %30'u); en uzun
 * kişinin en az tall'u boyundaki yer eşyası tabanından base kadar kesilebilir.
 */
const FILL = { most: 1.8, margin: 1.2, gain: 1.1, top: 0.08, props: 0.8, knee: 0.3, offCentre: 0.15, tall: 0.5, base: 0.25 } as const;

/**
 * Geniş çekimde içerik kadrajın küçük bir bölümündeyse kamera ona yaklaşır (yakın çekim sınırının altında): boş
 * duvar kareye hâkim oluyordu (incelemeler, 1 Kas: 123 "empty" notu; "geniş boş oda, köşede küçük iki figür, büyük
 * boş duvar"). Ayakta duran kişi tam boy kadrajda zaten yüksekliğin yarısını kapladığından orta plana geçilir: kişi
 * dizden kesilebilir, nesne bütün kalır ve altyazı bandına inmez, kafalar üst kenara yapışmaz. Sahneye yürüyen/kayan
 * biri varsa uygulanmaz (yolu kadrajın dışına düşerdi): çağıran onları ayıklar.
 */
export function fillWide(
  cam: VectorShot["camera"],
  content: PlacedLayer[],
  person: (pl: PlacedLayer) => boolean,
): { cam: VectorShot["camera"]; centre: boolean } | undefined {
  const z = Math.max(cam.zoomFrom, cam.zoomTo);
  if (z >= CLOSE_UP.zoom || !content.length) return undefined;
  const left = Math.max(0, Math.min(...content.map((pl) => pl.x - pl.width / 2)));
  const right = Math.min(W, Math.max(...content.map((pl) => pl.x + pl.width / 2)));
  const top = Math.max(0, Math.min(...content.map((pl) => pl.y - pl.height)));
  // Ekranda y = H/2 + (nokta - odak) × zoom. Her alt çizgi (nesnenin tabanı ya da kişinin dizi) kendi sınırının üstünde.
  // Üstünde bir şey duran ya da birinin oturduğu mobilya kişi gibi alttan kesilebilir (üst yarısı kalır): masa başındaki
  // kişinin orta planı böyledir; masanın ayağını altyazı bandının üstünde tutmak yaklaşmayı engelliyordu (Bilgisayarlar s4-sh4).
  const surfaces = new Set(content.map((pl) => pl.on));
  // Kişinin yanında yerde duran uzun eşya (en uzun kişinin en az tall'u: makine, dolap, at) da kişi gibi tabanından en çok
  // base kadar kesilebilir (4 Kas: bütün kalması gereken yer eşyası 968 geniş çekimin 273'ünde yaklaşmayı kesiyordu;
  // geniş boş duvar ve zemin incelemenin en sık "empty" notuydu). Küçük eşya ve kişisiz sahnedeki eşya bütün kalır.
  const tallest = Math.max(0, ...content.filter(person).map((pl) => pl.height));
  const lines = content.map((pl) =>
    person(pl)
      ? { y: pl.y - pl.height * FILL.knee, max: 1 }
      : surfaces.has(pl.index)
        ? { y: pl.y - pl.height * 0.5, max: 1 }
        : // Uzaktaymış gibi sığdırılan dev nesne (roket, gemi, hisar) bütün kalır: tabanı kesilirse tepesi yine taşıyordu
          // (6 Kas, Elon Musk s1-sh3: yaklaşan kamera Falcon 1'in burnunu kesiyordu).
          pl.distant
          ? { y: pl.y, max: 1 }
          : tallest && pl.grounded && pl.height >= tallest * FILL.tall
          ? { y: pl.y - pl.height * FILL.base, max: 1 }
          : { y: Math.min(H, pl.y), max: FILL.props },
  );
  const most = Math.min(FILL.most, W / FILL.margin / (right - left), ...lines.map((l) => ((l.max - FILL.top) * H) / (l.y - top)));
  // Yaklaşmaya değmiyorsa yönetmenin zoom'u kalır; ama içerik kadrajın bir yanına yığılıp öbür yarısı boşsa (Microsoft
  // s8-sh5, 2 Kas: kişi solda, sağ yarı boş duvar) o zoom'la ortalanır. Kayan kamera bilerek kaydırır, ona dokunulmaz.
  let zoom = most;
  if (most < z * FILL.gain) {
    const s = Math.max(1, z);
    const view = ((cam.focusX ?? W / 2) * (s - 1)) / s + W / (2 * s);
    if (most < z || cam.panX !== 0 || Math.abs((left + right) / 2 - view) < (W / s) * FILL.offCentre) return undefined;
    zoom = z;
  }
  const low = Math.max(...lines.map((l) => l.y - ((l.max - 0.5) * H) / zoom));
  const high = top + ((0.5 - FILL.top) * H) / zoom;
  const y = Math.min(Math.max((top + Math.max(...lines.map((l) => l.y))) / 2, low), high);
  const f = zoom / z;
  return { cam: { ...cam, panX: 0, zoomFrom: cam.zoomFrom * f, zoomTo: cam.zoomTo * f, focusX: (left + right) / 2, focusY: y }, centre: true };
}

/**
 * Anlatılan nesneye yaklaşma: ekrandaki boyu (alanın karekökü, kare yüksekliğinin kesri) readable'dan azsa hedef
 * target; en çok most zoom; nesne ve başlar kadrajın width × height'ına sığar; kazanç gain'den azsa kamera kalır.
 * head: başın kişi boyundaki payı (tepeden), closeUpCamera ile aynı. Eklem kesimini önlemek için zoom step adımlarla
 * en çok tighten katına kadar artar; çekim içindeki yaklaşma/uzaklaşma en çok drift oranında.
 */
export const KEY = { readable: 0.3, target: 0.4, most: 2.4, width: 0.9, height: 0.85, gain: 1.1, head: 0.2, tighten: 1.3, step: 1.04, drift: 1.08 } as const;

/**
 * Geniş/orta planda anlatılan nesne (VectorShot.key) okunmayacak kadar küçükse kamera ona yaklaşır (4 Kas, inceleme:
 * 380 karenin 164'ünde "wrong_scale"; adı açıklamada geçen en küçük nesne ekranda kare yüksekliğinin %25'inden azken
 * çekimlerin %60'ı "minik telefon/kâğıt/ekran" notu alıyordu, %40'tan büyükken %25'i). Nesne gerçek boyunda kalır (çizim
 * gerçekliği); yönetmenin ona "en az karenin üçte biri" dersi 22 kez verilmişti ama yerdeki/masadaki nesnenin boyunu
 * yönetmen seçemiyor. Kadrajda (çekimin sonunda) başı görünen her kişinin başı kadrajda kalır: kimse kadrajdan atılmaz,
 * yalnız gövdeler kesilebilir (eklem kuralı ve yarım yüz sonra jointSafe/faceSafe'te). Odak nesneyle başların ortası.
 */
export function keyCamera(cam: VectorShot["camera"], centre: boolean, key: PlacedLayer, people: PlacedLayer[]): { cam: VectorShot["camera"]; centre: boolean } | undefined {
  const side = Math.sqrt(key.width * key.height);
  if (side * Math.min(cam.zoomFrom, cam.zoomTo) >= KEY.readable * H) return undefined;
  const at = cameraAt(cam, 1, centre);
  const x0 = -at.tx / at.scale - (at.panX / 100) * W;
  const y0 = -at.ty / at.scale;
  const heads = people
    .map((h) => {
      // Çizilen başın tepesi kutunun tepesinin HEAD_TOP altında (portrait ile aynı).
      const t = h.y + sitDrop(h) - h.height * (1 - (h.proportion ? 0.025 : HEAD_TOP));
      return { l: h.x - h.width * (h.proportion ? 0.45 : 0.25), r: h.x + h.width * (h.proportion ? 0.45 : 0.25), t, b: t + h.height * (h.proportion ? 0.42 : KEY.head) };
    })
    .filter((b) => {
      const [cx, cy] = [(b.l + b.r) / 2, (b.t + b.b) / 2];
      return cx >= x0 && cx <= x0 + W / at.scale && cy >= y0 && cy <= y0 + H / at.scale;
    });
  const boxes = [{ l: key.x - key.width / 2, r: key.x + key.width / 2, t: key.y - key.height, b: key.y }, ...heads];
  const l = Math.min(...boxes.map((b) => b.l));
  const r = Math.max(...boxes.map((b) => b.r));
  const t = Math.min(...boxes.map((b) => b.t));
  const b = Math.max(...boxes.map((b) => b.b));
  const z = Math.max(cam.zoomFrom, cam.zoomTo);
  const zoom = Math.min(KEY.most, (KEY.target * H) / side, (KEY.width * W) / (r - l), (KEY.height * H) / (b - t));
  if (zoom < z * KEY.gain) return undefined;
  // Kişi varsa başlar üstte PORTRAIT.headroom payıyla durur (ortalanınca kafaların üstünde karenin üçte biri boş duvar
  // kalıyordu). Kişisiz: bölge ortalanır.
  // Yönetmenin yavaş yaklaşması en çok drift oranında kalır: yakın kadrajda %14'lük itme hem hızlı görünür hem başlangıç
  // karesini o kadar genişletir ki kişi dizinden kesiliyordu.
  const low = Math.max(Math.min(cam.zoomFrom, cam.zoomTo) / z, 1 / KEY.drift);
  const frame = (zoom: number): VectorShot["camera"] => {
    const view = H / zoom;
    const focusY = heads.length ? t - PORTRAIT.headroom * view + view / 2 : (t + b) / 2;
    const at = (v: number) => (v === z ? zoom : zoom * low);
    return { ...cam, panX: 0, zoomFrom: at(cam.zoomFrom), zoomTo: at(cam.zoomTo), focusX: (l + r) / 2, focusY };
  };
  const shows = (c: VectorShot["camera"]) =>
    [0, 1].every((k) => {
      const at = cameraAt(c, k, true);
      const [x0, y0] = [-at.tx / at.scale, -at.ty / at.scale];
      return boxes.every((q) => q.l >= x0 - 1 && q.r <= x0 + W / at.scale + 1 && q.t >= y0 - 1 && q.b <= y0 + H / at.scale + 1);
    });
  // Ayakta duran biri diz ile uyluk ortası arasından kesiliyorsa (jointSafe kuralı) biraz daha yaklaşılır: yoksa jointSafe
  // kadrajı yukarı kaydırıp boş duvarı geri getiriyordu (uzaktaki kısa kişi dizinden kesilirken). Nesne ve başlar iki
  // uçta da kadrajda kalmalı; olmuyorsa ilk kadraj kalır, jointSafe düzeltir.
  const standing = people.filter((pl) => !pl.sitting);
  for (let k = zoom; k <= Math.min(CLOSE_UP.maxZoom, zoom * KEY.tighten); k *= KEY.step) {
    const c = frame(k);
    if (shows(c) && jointSafe(c, true, standing, [], (pl) => pl.proportion ? 0.025 : HEAD_TOP) === c) return { cam: c, centre: true };
  }
  return { cam: frame(zoom), centre: true };
}

/**
 * Ayakta duranın alttan kesileceği yer: ya ayakları kadrajda (alt kenara kare boyunun %1'i pay) ya da kesim en az uyluk
 * ortasında (boyunun alttan %27'si); arası (bilek, baldır, diz) kesilmez. Odak bu adımla taranır (tuval pikseli). Odak
 * yetmezse zoom en çok zoom kat azalır ya da artar, zoomStep adımla (önce en küçük değişiklik).
 */
const CROP = { feet: 0.01, thigh: 0.27, step: 4, zoom: 1.25, zoomStep: 1.02 } as const;

/** Kameranın k anında gösterdiği tuval bölgesi. */
export function viewAt(cam: VectorShot["camera"], k: number, centre: boolean): { x0: number; y0: number; w: number; h: number } {
  const at = cameraAt(cam, k, centre);
  return { x0: -at.tx / at.scale - (at.panX / 100) * W, y0: -at.ty / at.scale, w: W / at.scale, h: H / at.scale };
}
type View = ReturnType<typeof viewAt>;
const inX = (f: View, pl: PlacedLayer) => pl.x + pl.width / 2 > f.x0 && pl.x - pl.width / 2 < f.x0 + f.w;

/**
 * Yakın çekimde de eklem kuralı (4 Kas, inceleme: "character_cut_off" notlarının 82'sinin 20'sinde bugünkü kod da ayakta
 * duranı bilekle uyluk ortası arasından kesiyordu; elindeki ya da masasındaki nesneye yaklaşan, nesneyi sığdıran kamera
 * yalnız yüz güvenliğinden geçiyordu). Yalnız çizilen başı kadrajda olan kişiler sayılır: başı bilerek dışarıda kalan
 * yakın çekim (klavyedeki eller) olduğu gibi kalır.
 */
export function closeJointSafe(cam: VectorShot["camera"], people: PlacedLayer[], whole: PlacedLayer[], headTop: (pl: PlacedLayer) => number): VectorShot["camera"] {
  const views = [0, 1].map((k) => viewAt(cam, k, true));
  const shown = people.filter((pl) => views.every((f) => !inX(f, pl) || pl.y - pl.height * (1 - headTop(pl)) >= f.y0 - 1));
  return jointSafe(cam, true, shown, whole, headTop);
}

/**
 * Geniş/orta planda kişiyi eklem yerinden kesmeme (3 Kas, C# bölümü taslağı: 31 karenin 15'inde "ayakkabılar alt
 * kenarda kesik", "bacaklar baldırdan kesik"). Hafif yaklaşan kamera ayakları birkaç piksel kesiyordu; fillWide de
 * dizin üstü bir çizgiyi kadrajda tutup kesimi bilek-baldır arasına bırakıyordu. Çekimin başında ve sonunda her
 * ayaktaki kişi için kural sağlanmıyorsa kamera dikeyde en az kaydırmayla buna uyan odağa geçer; kafalar ve önceden
 * bütün görünen nesneler kadrajda kalır. Uyan odak yoksa zoom en az değişiklikle (CROP.zoom kata kadar; 4 Kas: kalan
 * eklem kesimlerinin 23'ünde, başı ya da bütün kalacak nesneyi kadrajda tutan odak kesimi dizin altında bırakıyordu)
 * uyan odağı arar; o da yoksa kamera olduğu gibi kalır.
 */
export function jointSafe(
  cam: VectorShot["camera"],
  centre: boolean,
  people: PlacedLayer[],
  whole: PlacedLayer[],
  /**
   * Kadrajda kalması gereken baş tepesi kutunun tepesinden bu kesir aşağıda (keyCamera: çizilen baş, HEAD_TOP; shotModel:
   * kişinin ölçülen başı).
   */
  headTop: number | ((pl: PlacedLayer) => number) = 0,
): VectorShot["camera"] {
  const z = Math.max(cam.zoomFrom, cam.zoomTo);
  if (z <= 1 || !people.length) return cam;
  const topOf = typeof headTop === "number" ? () => headTop : headTop;
  const frames = (c: VectorShot["camera"]) => [0, 1].map((k) => viewAt(c, k, centre));
  const fits = (f: View, pl: PlacedLayer) => pl.y - pl.height >= f.y0 - 1 && pl.y <= f.y0 + f.h + 1;
  const before = frames(cam);
  const kept = whole.filter((pl) => before.every((f) => !inX(f, pl) || fits(f, pl)));
  const safe = (c: VectorShot["camera"]) =>
    frames(c).every(
      (f) =>
        people.every((pl) => {
          if (!inX(f, pl)) return true;
          const bottom = f.y0 + f.h;
          // Kafa kadrajda; ayaklar içeride ya da kesim uyluk ortasının üstünde.
          return pl.y - pl.height * (1 - topOf(pl)) >= f.y0 - 1 && (pl.y + CROP.feet * f.h <= bottom || pl.y - bottom >= CROP.thigh * pl.height);
        }) && kept.every((pl) => !inX(f, pl) || fits(f, pl)),
    );
  if (safe(cam)) return cam;
  const from = cam.focusY ?? H / 2;
  const focus = (c: VectorShot["camera"]) => {
    let best: number | undefined;
    for (let y = 0; y <= H; y += CROP.step) if (safe({ ...c, focusY: y }) && (best === undefined || Math.abs(y - from) < Math.abs(best - from))) best = y;
    return best === undefined ? undefined : { ...c, focusY: best };
  };
  // Zoom kat sayıları, değişikliğin büyüklüğüne göre: 1, 1/1.02, 1.02, 1/1.0404… (geri çekilme önce: daha çok gösterir).
  const factors = [1];
  for (let f = CROP.zoomStep; f <= CROP.zoom + 1e-9; f *= CROP.zoomStep) factors.push(1 / f, f);
  for (const f of factors) {
    if (Math.min(cam.zoomFrom, cam.zoomTo) * f < 1) continue;
    const c = focus({ ...cam, zoomFrom: cam.zoomFrom * f, zoomTo: cam.zoomTo * f });
    if (c) return c;
  }
  return cam;
}

/**
 * Yüzün iskelet tuvalindeki bölgesi (köşeler): ölçülen başın ortadaki %70'i, gözlerin üstünden (baş kutusunun üst %30'u
 * saç, şapka) çeneye kadar. Kamera (faceSafe) ve denetim (lint.ts) aynı bölgeye bakar. wide: başın bütün genişliği
 * (konuşma balonu ve kuyruğu; 6 Kas, Antik Mısır s5-sh3: dar yüzde göz ortadaki %70'in dışına taşıyordu, kuyruğun ucu
 * gözün üstüne iniyordu, "balon yüzü örtüyor"). whole: başın tepesinden (sarık, şapka; balon onu da örtmez).
 */
export function faceCorners(asset: VectorAsset, wide = false, whole = false): [number, number][] {
  const { head, chin } = faceFor(asset);
  const x0 = head.x + head.w * (wide ? 0 : 0.15);
  const x1 = head.x + head.w * (wide ? 1 : 0.85);
  const y0 = head.y + (whole ? 0 : head.h * 0.3);
  const y1 = Math.max(chin[1], y0 + 1);
  return [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ];
}

/** Noktaları çevreleyen kutu. */
export function boxOf(points: readonly (readonly [number, number])[]): Box {
  const xs = points.map((c) => c[0]);
  const ys = points.map((c) => c[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/**
 * Durağan kadrajda yarım yüz olmaz: çekimin başında ve sonunda her yüz (tuval kutusu) ya en az in kesriyle kadrajda ya en
 * çok out kesriyle; ara görünüm (kenarda yarım yüz) kusurdur. step: odak aramasının adımı (tuval px). pad: yüz kutusu her
 * yandan genişliğinin/yüksekliğinin bu kesri kadar büyütülür (jestte gövde eğilir, baş dinlenme pozundan kayar).
 */
export const FACE_SAFE = { in: 0.98, out: 0.02, step: 8, pad: [0.2, 0.1], arm: 0.2, sliver: 0.3 } as const;

/**
 * Yarım yüzü kadrajın kenarından kurtarma (3 Kas denetimi: yakın çekim nesneye yaklaşırken kenardaki kişinin yüzü
 * çekimin başında %50–70 kadrajda kalıyordu, sonra kayıp çıkıyordu; 923 çekimin 13'ü). Kuralı sağlamayan kadrajda odak
 * en az kaydırmayla uyan yere geçer: yatayda, vertical ise dikeyde de (geniş planda dikey kayma eklem kesimini bozar).
 * Odak ekranın dörtte birinden fazla kaymaz (özne kadrajda kalır); uyan yer yoksa kamera aynı kalır. Kamera yaklaşırken
 * yüzün kenardan geçip çıkması olağandır: yalnız başı ve sonu.
 *
 * bodies (yüzlerle aynı sırada, kişinin kutusu): yüzü yandan kadraj dışında kalan kişinin gövdesi de kenardan sızmaz
 * (4 Kas ölçüm tezgâhı: yakın çekimlerin %13'ünde kenarda kişinin yalnız bir şeridi ya da kolu; denetçi "kopuk kol",
 * "yalnız bir şerit görünüyor" diyordu). Kutu yanlardan FACE_SAFE.arm kadar genişler (uzanan işaret kolu). Yüzü yukarıdan
 * dışarıda kalan kişiye dokunulmaz: masadaki eller gibi bilinçli ara çekim.
 *
 * props (yerinde duran küçük nesneler, ShotModel.keep'ten): yan kenarı kesen nesne ya en az FACE_SAFE.sliver'ı kadar
 * görünür ya hiç (5 Kas: mevcut çekimlerde inceleme karesinde 85 nesnenin %30'undan azı kenarda bir şerit olarak
 * görünüyordu, yarısının çekiminde inceleme "kesik" diyordu). Önce yüzler: nesneyle birlikte uyan bir yer yoksa yalnız
 * yüzlere uyan en yakın yer.
 */
export function faceSafe(cam: VectorShot["camera"], centre: boolean, faces: Box[], vertical: boolean, bodies: Box[] = [], props: Box[] = []): VectorShot["camera"] {
  const frameAt = (c: VectorShot["camera"], k: number) => {
    const at = cameraAt(c, k, centre);
    return { x: -at.tx / at.scale - (at.panX / 100) * W, y: -at.ty / at.scale, w: W / at.scale, h: H / at.scale };
  };
  const whole = (c: VectorShot["camera"]) =>
    [0, 1].every((k) => {
      const f = frameAt(c, k);
      return props.every((p) => {
        const v = overlap(p, f) / (p.w * p.h);
        return (p.x >= f.x && p.x + p.w <= f.x + f.w) || v <= FACE_SAFE.out || v >= FACE_SAFE.sliver;
      });
    });
  const ok = (c: VectorShot["camera"]) =>
    [0, 1].every((k) => {
      const f = frameAt(c, k);
      return faces.every((face, i) => {
        const [px, py] = FACE_SAFE.pad;
        const b = { x: face.x - face.w * px, y: face.y - face.h * py, w: face.w * (1 + 2 * px), h: face.h * (1 + 2 * py) };
        const v = overlap(b, f) / (b.w * b.h);
        if (v >= FACE_SAFE.in) return true;
        if (v > FACE_SAFE.out) return false;
        const body = bodies[i];
        const sideways = b.x + b.w <= f.x || b.x >= f.x + f.w;
        if (!body || !sideways) return true;
        const arm = body.w * FACE_SAFE.arm;
        const wide = { x: body.x - arm, y: body.y, w: body.w + 2 * arm, h: body.h };
        return overlap(wide, f) / (wide.w * wide.h) <= FACE_SAFE.out;
      });
    });
  if (ok(cam) && whole(cam)) return cam;
  const fx = cam.focusX ?? W / 2;
  const fy = cam.focusY ?? H / 2;
  const z = Math.min(cam.zoomFrom, cam.zoomTo);
  const rx = Math.floor(W / 4 / z / FACE_SAFE.step) * FACE_SAFE.step;
  const ry = vertical ? Math.floor(H / 4 / z / FACE_SAFE.step) * FACE_SAFE.step : 0;
  const nearest = (fits: (c: VectorShot["camera"]) => boolean) => {
    let best: VectorShot["camera"] | undefined;
    let cost = Infinity;
    for (let dx = -rx; dx <= rx; dx += FACE_SAFE.step)
      for (let dy = -ry; dy <= ry; dy += FACE_SAFE.step) {
        const d = Math.hypot(dx, dy);
        if (d >= cost) continue;
        const c = d ? { ...cam, focusX: fx + dx, focusY: fy + dy } : cam;
        if (!fits(c)) continue;
        best = c;
        cost = d;
      }
    return best;
  };
  return nearest((c) => ok(c) && whole(c)) ?? nearest(ok) ?? cam;
}

/**
 * Kameranın bu karedeki dönüşümü (sol üst köşe kökenli). Odak noktası ekranda yerinde kalarak yaklaşılır (yönetmenin
 * kadrajı); centre ile (kod özneyi yeniden çerçevelediyse) odak kadrajın ortasına gelir, tuvalin dışı görünmez. Sabit
 * odak alttaki küçük nesneyi kadrajın dibinde bırakıyordu; her çekimi ortalamak ise iyi kadrajları bozuyordu.
 */
export function cameraTransform(cam: VectorShot["camera"], k: number, centre = false): string {
  const { tx, ty, scale, panX } = cameraAt(cam, k, centre);
  return `translate(${tx}px, ${ty}px) scale(${scale}) translateX(${panX}%)`;
}

function cameraAt(cam: VectorShot["camera"], k: number, centre: boolean) {
  const scale = cam.zoomFrom + (cam.zoomTo - cam.zoomFrom) * k;
  const panX = (cam.panX * (k - 0.5) * (scale - 1) * 100) / scale;
  const shift = (size: number, focus: number) => {
    const edge = size - size * scale;
    const px = centre ? Math.min(Math.max(size / 2 - focus * scale, Math.min(edge, 0)), Math.max(edge, 0)) : focus * (1 - scale);
    return Math.round(px * 100) / 100;
  };
  return { tx: shift(W, cam.focusX ?? W / 2), ty: shift(H, cam.focusY ?? H / 2), scale, panX };
}

/** Tuval noktasının bu karede ekrandaki yeri (cameraTransform ile aynı dönüşüm: önce kaydırma, sonra ölçek, sonra öteleme). */
export function cameraPoint(cam: VectorShot["camera"], k: number, centre: boolean, [x, y]: readonly [number, number]): [number, number] {
  const { tx, ty, scale, panX } = cameraAt(cam, k, centre);
  return [tx + scale * (x + (panX / 100) * W), ty + scale * y];
}

/** Katmanın bu karedeki hareketi: katman dönüşümü ve (karakterse) iskelet pozu. */
export interface Motion {
  tr: Transform;
  pose?: Partial<Record<PosePart, PartPose>>;
  /** Yürürken çizilen yan görünüş (varsa). */
  side?: VectorAsset;
  /** Yandan yürüyor: iskelet RIG_SIDE'a göre pozlanır (SVG yan çizimi ya da yana dönmüş 3D figür). */
  profile?: boolean;
  rig?: Rig;
  /** 3D figürün yana dönüşü (−1…1, 90°'nin kesri; artı: katmanın kendi sağına). */
  turn?: number;
  /** Çizim aynalı mı: yan görünüşte gidiş yönünden gelir (çizim sağa bakar). */
  flip: boolean;
  /** Önden yana dönüşte yatay daralma (1 = yok): karakter dönüyormuş gibi görünür. */
  squash: number;
  /** Konuşuyor: çizimin ağzı gizlenir, yerine bu vizemin koddan çizilmiş şekli görünür (ifadenin köşeleriyle). */
  speak?: Viseme;
  /** Bu çekimde yüze giden kol (düşünme): çizimde başın önüne alınır (armInFront). */
  front?: "arm-l" | "arm-r";
  /** Anatomi sınırına kırpılan eklemler (anatomy.ts): olmamalı, denetim (lint) bildirir. */
  strains?: Strain[];
  /** Katmanın bir önceki kareden bu yana yer değiştirmesi (sahne px) ve ölçek değişimi: hareket bulanıklığı (lens.ts). */
  shift?: { x: number; y: number; scale: number };
}

/** Katmanın fiziğe uydurulmuş animasyonları (motion.ts): motionOf ve kare başına yer değiştirme aynı listeden hesaplar. */
function animsOf(layer: VectorLayer, asset: VectorAsset, placed: PlacedLayer, dur: number): VectorAnim[] {
  return paceWalks(
    physicalAnims(layer.anims, { kind: asset.kind, grounded: placed.grounded, held: placed.heldBy !== undefined, sitting: placed.sitting }),
    placed.x,
    STAGE.pxPerMeter * placed.scale,
    dur,
    asset.kind === "character",
  );
}

/** Katmanın bir önceki kareden (dt sn önce) bu yana yer değiştirmesi: yalnız katman dönüşümü (kayarak giriş, büyüme, titreme, yürüme). */
export function layerShift(layer: VectorLayer, asset: VectorAsset, placed: PlacedLayer, p: number, t: number, prefix: string, dur: number, dt: number): { x: number; y: number; scale: number } {
  const anims = animsOf(layer, asset, placed, dur);
  const base = { x: placed.x, y: placed.y };
  const size = { dur, height: placed.height };
  const now = layerTransform(anims, p, t, prefix, base, size);
  const before = layerTransform(anims, p - dt / Math.max(dur, dt), t - dt, prefix, base, size);
  return { x: now.x - before.x, y: now.y - before.y, scale: now.scale - before.scale };
}

/**
 * Katmanın hareketi fiziğe uydurulmuş animasyonlardan hesaplanır (motion.ts): yerdeki şey havalanmaz, elde tutulan
 * süzülmez. Yürüyen karakterin adımları alınan yoldan gelir; gövde adımla hafifçe yükselir ve gidiş yönüne eğilir.
 */
function motionOf(
  layer: VectorLayer,
  asset: VectorAsset,
  placed: PlacedLayer,
  p: number,
  t: number,
  prefix: string,
  dur: number,
  focus: Focus = {},
  sideAsset?: VectorAsset,
  voice?: Voice,
): Motion {
  const pxPerMeter = STAGE.pxPerMeter * placed.scale;
  const anims = animsOf(layer, asset, placed, dur);
  const tr = layerTransform(anims, p, t, prefix, { x: placed.x, y: placed.y }, { dur, height: placed.height });
  const walks = (asset.kind === "character" && !placed.sitting) || anims.some((a) => a.type === "walk");
  const gait = walks ? gaitOf(anims, p, t, placed.x, pxPerMeter, dur) : STILL;
  // Gövde, salınan bacak altından geçerken en yüksekte (adım başına bir kez).
  tr.y -= Math.abs(Math.sin(Math.PI * gait.steps)) * 0.012 * placed.height * gait.amount;
  if (asset.kind !== "character") return { tr, flip: layer.flip, squash: 1 };
  tr.rotate += gait.dir * 2.5 * gait.amount;
  // Yan görünüş: adım genliği yarıyı geçince yan çizime geçilir; geçişin çevresinde çizim yatayda daralıp açılır (dönüş).
  // 3D figür yan çizim istemez: gidiş yönüne gerçekten döner (yarıda tam profil), daralma yok.
  let squash = 1;
  let turn: number | undefined;
  const mirror = layer.flip ? -1 : 1;
  const figure = asset.meta.figure;
  const rig = rigFor(asset);
  const alternate = rig !== RIG;
  if ((sideAsset || figure) && !placed.sitting && gait.amount > 0.2) {
    if (gait.amount >= 0.5) {
      const flip = gait.dir ? gait.dir < 0 : layer.flip;
      const { pose, strains } = anatomical(rigPose(anims, p, t, prefix, false, layer.expression, gait, flip, { ...(focus.holding ? { holding: true } : {}), ...(alternate ? { rig: rigFor(asset, true) } : {}) }, dur, true), true);
      return {
        tr,
        flip,
        squash: figure ? 1 : 0.6 + 0.4 * Math.min(1, (gait.amount - 0.5) / 0.3),
        side: sideAsset,
        profile: true,
        ...(alternate ? { rig: rigFor(asset, true) } : {}),
        turn: figure && 1,
        pose,
        ...(strains.length ? { strains } : {}),
      };
    }
    // Kısmi genlik yalnız hedefe yürürken olur (yerinde yürüyüş hemen tam genlikte): yön hep vardır.
    if (figure) turn = ((gait.amount - 0.2) / 0.3) * gait.dir * mirror;
    else squash = 0.6 + 0.4 * Math.min(1, (0.5 - gait.amount) / 0.3);
  }
  // Ayakta dururken ağırlık aktarma: tüm gövde ayak hizasından hafifçe salınır (yürürken adım bunun yerini alır).
  // Aynalanan karakterde salınım da aynalanır (iskelet pozu gibi).
  if (!placed.sitting) tr.rotate += Math.sin(t * 0.7 + random(prefix) * 6) * 0.9 * (1 - gait.amount) * mirror;
  else tr.y += sitDrop(placed);
  // Tuval noktası → iskelet tuvali (katmanın o anki kayması dahil, aynalama geri alınır).
  const k = placed.height / RIG.height;
  const toRigX = (x: number) => {
    const rx = (x - tr.x - (placed.x - placed.width / 2)) / k;
    return layer.flip ? RIG.width - rx : rx;
  };
  const face = faceFor(asset);
  const attention: Attention = {
    ...(alternate ? { rig } : {}),
    aim: focus.aim ? [toRigX(focus.aim[0]), (focus.aim[1] - tr.y - (placed.y - placed.height)) / k] : undefined,
    ...(focus.aimEdge === undefined ? {} : { edge: toRigX(focus.aimEdge) }),
    ...(focus.aimSpan ? { span: focus.aimSpan.map((y) => (y - tr.y - (placed.y - placed.height)) / k) as [number, number] } : {}),
    lookDir: focus.gaze !== undefined ? (layer.flip ? -focus.gaze : focus.gaze) : focus.lookX === undefined ? undefined : Math.sign(toRigX(focus.lookX) - RIG.width / 2),
    holding: focus.holding,
    ...(focus.listen === undefined ? {} : { listen: focus.listen }),
    receiver: focus.receiver ? [toRigX(focus.receiver[0]), (focus.receiver[1] - tr.y - (placed.y - placed.height)) / k] : undefined,
    ...(focus.work === undefined ? {} : { workY: (focus.work - tr.y - (placed.y - placed.height)) / k }),
    ...(focus.board ? { board: [toRigX(focus.board[0]), (focus.board[1] - tr.y - (placed.y - placed.height)) / k] as const } : {}),
    // Uzatma bilerek karşıdakine uzanır: orta çizgi sınırı yok.
    ...(focus.space === undefined || anims.some((a) => a.type === "give") ? {} : { space: toRigX(focus.space) }),
    voice,
    face,
  };
  // Konuşulana dönüş: önden çizimde yüz parçaları kayar, 3D figür gerçekten döner (yürürkenki dönüşün üstüne).
  const facing = facingOf(anims, p, dur, attention.lookDir, gait.amount, focus.turn);
  if (figure && facing) turn = (turn ?? 0) + FACING.yaw * facing;
  else attention.facing = facing;
  // Son poz anatomiye kırpılır (anatomy.ts): jestler ve karışımları sınırı aşmamalı; aşan denetimde görünür.
  const { pose, strains } = anatomical(rigPose(anims, p, t, prefix, placed.sitting, layer.expression, gait, layer.flip, attention, dur), false);
  // Gözler, kaşlar ve ağız yüzün çizgisinden taşmaz (insideOf): kaşlar gözlerin payıyla sınırlanır.
  const { room, inside, pupils }: Partial<FaceSvg> = figure ? {} : faceSvgFor(asset);
  // Göz, kaş ve ağız pozda her karede kurulur (rigPose: bakış, konuşulana dönüş).
  const keep = (part: PartPose, side: Side | undefined) => {
    if (side) part.tx = Math.min(side.r, Math.max(-side.l, part.tx));
  };
  const look = pose.eyes!.tx;
  keep(pose.eyes!, inside?.eyes);
  // Gözün kayamadığı kadarını bebekler beyazın içinde kayar (bakış gözü yüzden taşırmadan sürer).
  const rest = look - pose.eyes!.tx;
  if (pupils && rest) pose.pupils = { rotate: 0, sx: 1, sy: 1, tx: Math.min(pupils.r, Math.max(-pupils.l, rest)), ty: 0 };
  keep(pose.brows!, inside?.eyes);
  keep(pose.mouth!, inside?.mouth);
  // Burun gözlerle kayar: gözler burnun yanındaki boşluğu aşınca (bakış, konuşulana dönüş, baş sallama) aşan kadar.
  // Gözlerin pozu her karede kurulur (göz kırpma, bakış).
  const eyes = pose.eyes!.tx;
  if (room && noseShift(eyes, room)) pose.nose = { rotate: 0, sx: 1, sy: 1, tx: noseShift(eyes, room), ty: 0 };
  // Yana uzanan kolda el bilekte döner, başparmak aşağı bakmaz (HAND_ROLL; eli ayrı çizilmiş önden çizimde).
  const axes = figure ? {} : wristsFor(asset);
  for (const side of ["l", "r"] as const) {
    const hand = pose[`hand-${side}`];
    if (axes[side] === undefined || !hand) continue;
    hand.sx *= handRoll(side, pose[`arm-${side}`]!.rotate + pose[`forearm-${side}`]!.rotate + hand.rotate + pose.torso!.rotate);
  }
  // Konuşma yarıdan fazla girmişken ses varsa şekil koddan çizilir; sessizlikte (X) çizimin kendi ağzı görünür.
  const viseme = voice?.viseme;
  const talking = face.mouth && viseme && viseme !== "X" && anims.some((a) => a.type === "talk" && gestureWeight(p, a, dur) >= 0.5);
  // Konuşmuyorken tepkiden açılan ağız (EXCLAIM); konuşmanın sessizliğinde de (çizimin gülümsemesi yerine "o").
  const speak = talking ? viseme : face.mouth ? exclaimOf(anims, p, dur, layer.expression) : undefined;
  // Çeneyi tutan kol (sağ; sağ el nesne tutuyorsa sol) çekim boyunca başın önünde çizilir: kol yandayken başla
  // örtüşmez. Başını kaşıyan el başın arkasında kalır (saçın içinde), kavuşuk kollar başa değmez.
  const front = anims.some((a) => a.type === "think") && thinkPoseOf(prefix, focus.holding) === "chin" ? (focus.holding ? "arm-l" : "arm-r") : undefined;
  return { tr, flip: layer.flip, squash, turn, pose, ...(alternate ? { rig } : {}), ...(speak ? { speak } : {}), ...(front ? { front } : {}), ...(strains.length ? { strains } : {}) };
}

/**
 * İskelet pozundan sağ elin tuval üzerindeki yeri: elde tutulan nesne her karede bunu izler. Katmanın bütün dönüşümü
 * (yürüme, eğilme, ölçek, aynalama) uygulanır; yoksa nesne yürürken elden ayrılıyordu.
 */
/**
 * Kadraj hesabı için elde tutulan nesnenin yeri: yerleşim onu tutanın ortasına koyar, render ise tutuş duruşundaki
 * (HOLD_POSE) elin altına. Yakın çekimde bu fark nesneyi kadraj dışına itebiliyordu.
 */
export function heldFraming(placed: PlacedLayer[], layers: VectorLayer[]): PlacedLayer[] {
  return placed.map((pl) => {
    const holder = placed.find((h) => h.index === pl.heldBy);
    if (!holder) return pl;
    const layer = layers[holder.index]!;
    const arm = (rotate: number): PartPose => ({ rotate, sx: 1, sy: 1, tx: 0, ty: 0 });
    const m: Motion = { ...(holder.proportion ? { rig: rigFor({ meta: { proportion: holder.proportion } }) } : {}), tr: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, pose: { "arm-r": arm(-HOLD_POSE.arm), "forearm-r": arm(-HOLD_POSE.forearm) }, flip: layer.flip, squash: 1 };
    const [hx, hy] = handPoint(holder, layer, m);
    return { ...pl, x: hx, y: hy + pl.height * 0.45 };
  });
}

/** Kalçadan birlikte eğilen parçalar (çizimde kardeş gruplar). */
const TORSO_PARTS = ["body", "arm-l", "arm-r", "head"] as const;

/** Kimlikli `<g>` gruplarının metindeki aralığı, derinliği ve ebeveyninin başlangıcı (kökte −1). */
function groupSpans(svg: string): Map<string, { start: number; end: number; depth: number; parent: number }> {
  const spans = new Map<string, { start: number; end: number; depth: number; parent: number }>();
  const open: { start: number; id?: string }[] = [];
  for (const m of svg.matchAll(/<(\/?)g\b[^>]*?(\/?)>/g)) {
    if (m[1]) {
      const g = open.pop();
      if (g?.id) spans.set(g.id, { start: g.start, end: m.index + m[0].length, depth: open.length, parent: open.at(-1)?.start ?? -1 });
    } else if (!m[2]) open.push({ start: m.index, id: /\sid="([^"]+)"/.exec(m[0])?.[1] });
  }
  return spans;
}

/**
 * Kolu (üst kol, ön kol, el) başın önüne alır: çizimde baş kollardan sonra gelir, düşünürken çeneye giden el başın
 * arkasında kalıyordu (3 Kas). Kol ve baş aynı ebeveynde kardeş değilse ya da kol zaten sonraysa çizime dokunulmaz.
 */
export function armInFront(svg: string, prefix: string, arm: "arm-l" | "arm-r"): string {
  const spans = groupSpans(svg);
  const a = spans.get(prefix + arm);
  const h = spans.get(prefix + "head");
  if (!a || !h || a.parent !== h.parent || a.start > h.start) return svg;
  return svg.slice(0, a.start) + svg.slice(a.end, h.end) + svg.slice(a.start, a.end) + svg.slice(h.end);
}

/**
 * Gövde, kollar ve başı tek grupta toplar ki kalçadan birlikte eğilsinler: çizimde bunlar kardeş gruplardır, gövdeyi
 * döndürmek kolları ve başı yerinde bırakırdı. Parçalardan biri yoksa, aynı düzeyde değillerse ya da aralarında
 * bacak varsa (bacak gövdeyle eğilmemeli) çizime dokunulmaz.
 */
export function wrapTorso(svg: string, prefix: string): string {
  const spans = groupSpans(svg);
  const parts = TORSO_PARTS.map((p) => spans.get(prefix + p));
  if (parts.some((p) => !p || p.depth !== parts[0]!.depth)) return svg;
  // Gövdenin önüne alınan boyun (neckBehind) da üst gövdeyle eğilir.
  const neck = spans.get(prefix + "neck");
  const start = Math.min(...parts.map((p) => p!.start), ...(neck?.depth === parts[0]!.depth ? [neck.start] : []));
  const end = Math.max(...parts.map((p) => p!.end));
  for (const leg of ["leg-l", "leg-r"]) {
    const l = spans.get(prefix + leg);
    if (l && l.start >= start && l.end <= end) return svg;
  }
  return `${svg.slice(0, start)}<g id="${prefix}torso">${svg.slice(start, end)}</g>${svg.slice(end)}`;
}

/**
 * Boyun giysinin arkasında: başın içindeki boyun şekilleri (rigGeometry neckOf) gövde grubunun hemen önüne, kendi
 * grubuna taşınır; başla aynı CSS dönüşümünü alır (kardeş, aynı dönme noktası), baş eğilip sallanınca birlikte döner.
 * Yaka ve gömlek boynun altını örter; gövdede boşluk olan yerde (V yaka) boyun görünmeye devam eder. Baş ve gövde aynı
 * ebeveynde değilse, gövde baştan sonra çiziliyorsa ya da boyun başın içinde değilse çizime dokunulmaz.
 */
export function neckBehind(svg: string, neck: { from: number; to: number }): string {
  const spans = groupSpans(svg);
  const head = spans.get("head");
  const body = spans.get("body");
  if (!head || !body || body.parent !== head.parent || body.start > head.start || neck.from < head.start || neck.to > head.end) return svg;
  const rest = svg.slice(0, neck.from) + svg.slice(neck.to);
  return `${rest.slice(0, body.start)}<g id="neck">${svg.slice(neck.from, neck.to)}</g>${rest.slice(body.start)}`;
}

/** Elin (avucun ortasının) tuvaldeki yeri: sağ el (elde tutulan nesne onu izler) ya da sol el (denetim). */
export function handPoint(placed: PlacedLayer, layer: VectorLayer, m: Motion, side: "l" | "r" = "r"): [number, number] {
  // Karakter hareketinde poz her zaman vardır; "?? 0" yalnız tip için (Partial).
  /* v8 ignore next */
  const a = m.pose?.[`arm-${side}`]?.rotate ?? 0;
  /* v8 ignore next */
  const f = m.pose?.[`forearm-${side}`]?.rotate ?? 0;
  // Kameraya uzanan (kısalan) ön kolda el de dirseğe yakın.
  /* v8 ignore next */
  const fs = m.pose?.[`forearm-${side}`]?.sy ?? 1;
  // Kısalan üst kolda dirsek omza yakın (ön kol kendi boyunda kalır).
  /* v8 ignore next */
  const us = m.pose?.[`arm-${side}`]?.sy ?? 1;
  const rig = m.rig ?? (m.profile ? RIG_SIDE : RIG);
  const [sx, sy] = rig.pivots[`arm-${side}`];
  const [ex, ey] = rig.pivots[`forearm-${side}`];
  const elbow = rot([ex - sx, (ey - sy) * us], a);
  const hand = rot([0, rigArm(rig).reach * fs], a + f);
  return rigToCanvas(placed, layer, m, [sx + elbow[0] + hand[0], sy + elbow[1] + hand[1]]);
}

/**
 * Üst gövdedeki bir iskelet noktasının (iskelet tuvali) sahne tuvalindeki yeri: gövde eğilmesi, aynalama ve katmanın
 * bütün dönüşümü (yürüme, ölçek, dönüş) uygulanır.
 */
export function rigToCanvas(placed: PlacedLayer, layer: VectorLayer, m: Motion, [x, y]: readonly [number, number]): [number, number] {
  let rx = x;
  let ry = y;
  // Üst gövde eğildiyse nokta da onunla gider (CSS: kalçadan çevir, ölçekle, kaydır).
  const tp = m.pose?.torso;
  if (tp) {
    const [hx, hy] = (m.rig ?? (m.profile ? RIG_SIDE : RIG)).pivots.body;
    const [qx, qy] = rot([(rx - hx) * tp.sx, (ry - hy) * tp.sy], tp.rotate);
    rx = hx + tp.tx + qx;
    ry = hy + tp.ty + qy;
  }
  if (m.flip) rx = RIG.width - rx;
  // Katman dönüşümünün merkezi alt-orta noktadır (transformOrigin 50% 100%).
  const k = (placed.height / RIG.height) * m.tr.scale;
  const kx = k * m.squash;
  const [dx, dy] = rot([(rx - RIG.width / 2) * kx, (ry - RIG.height) * k], layer.rotate + m.tr.rotate);
  return [placed.x + m.tr.x + dx, placed.y + m.tr.y + dy];
}

/** draw_on penceresindeki ilerleme (kalem sabit hızda, yumuşatma yok); animasyon yoksa undefined. */
function drawOf(anims: VectorAnim[], p: number): number | undefined {
  const a = anims.find((x) => x.type === "draw_on");
  return a && local(p, a);
}

/** 3D figürün ayak altındaki yumuşak gölgesi (SVG karakterlerde gölge çizimin içinde). */
const CONTACT_SHADOW: CSSProperties = {
  position: "absolute",
  left: "12%",
  width: "76%",
  bottom: "-2.5%",
  height: "5%",
  borderRadius: "50%",
  background: "radial-gradient(closest-side, rgba(20,14,10,0.42), rgba(20,14,10,0))",
};

/** Katmanın çizimi ve o anki kuralları (layerMarkup): 2D katman ve 3D sahnenin levhası aynı çizimi kullanır. */
export interface LayerMarkup {
  /** Kutuya oturtulmuş, kimlikleri önekli çizim (kaş, ağız şekilleri, elle çizim işaretleri dahil). */
  svg: string;
  /** O anın kuralları: iskelet pozu, konuşan ağız, klavyedeki eller (elle çizimin CSS'i plan ile ayrıca). */
  css: { rig: string; speak: string; hands: string };
  /** Ekran içeriği (kutu içi konum ve SVG). */
  face?: { box: Bounds & { k: number }; svg: string };
  rect?: ScreenRect;
  figure?: FigureSpec;
  plan?: DrawPlan;
  pose?: Motion["pose"];
}

/** Ağır adımların önbelleği (paper.js ölçümleri, ekran yazısı): aynı girdide aynı sonuç; sınırlı boyda. */
const markupCache = new Map<string, unknown>();
function cached<T>(key: string, make: () => T): T {
  if (markupCache.has(key)) return markupCache.get(key) as T;
  const value = make();
  if (markupCache.size > 256) markupCache.delete(markupCache.keys().next().value!);
  markupCache.set(key, value);
  return value;
}

/**
 * Katmanın o anki çizimi: Layer'ın SVG'si ve kuralları (3D sahnede kukla ve elle çizilen nesne her karede bundan
 * rasterlanır). Ekran içeriği, elle çizim planı ve konuşan ağız şekilleri girdileriyle önbelleklenir.
 */
export function layerMarkup({
  layer,
  asset,
  motion,
  prefix,
  paper,
  draw,
  zoom = 1,
  person,
  w,
  h,
  hands,
}: {
  layer: VectorLayer;
  asset: VectorAsset;
  motion: Motion;
  prefix: string;
  paper?: string | undefined;
  draw?: number | undefined;
  zoom?: number;
  person?: ScreenPerson | undefined;
  w: number;
  h: number;
  hands?: "behind" | { top: number } | undefined;
}): LayerMarkup {
  // Ekranın bu çekimdeki içeriği çizimin kendi ekranının üstüne (screen.ts); ekranı bulunamayan nesnede çizilmez.
  const rect = layer.screen && asset.kind === "prop" ? screenFor(asset) : undefined;
  const face =
    rect && layer.screen
      ? cached(`face|${asset.id}|${asset.svg.length}|${JSON.stringify(layer.screen)}|${w}|${h}|${person?.svg.length ?? 0}|${prefix}|${zoom}`, () => {
          const box = screenBox(asset.svg, rect, w, h);
          // Yazı karede okunur boyda kalsın: ekran kameranın en büyük yaklaşmasıyla görünür (zoom).
          return { box, svg: screenSvg(layer.screen!, box.w, box.h, { fill: rect.fill, rx: rect.rx * box.k, person, prefix: `${prefix}s-`, scale: zoom }) };
        })
      : undefined;
  const { pose } = motion;
  // 3D figür: SVG yerine three.js kuklası (yürürken kendisi yana döner). WebGL açılamazsa SVG pozuyla birlikte yedek
  // olarak gösterilir.
  const figure = asset.meta.figure;
  // Kaşlar sol ve sağa ayrılır: ifadenin eğimi her kaşı kendi ortasında döndürür (3D figürün kaşları kendisinde).
  const look = motion.side ?? asset;
  const split = figure ? undefined : browsFor(look);
  // Kaşları ayrılmış, burnu gruplanmış, boynu gövdenin arkasına alınmış çizim (3D figürün yedeği çizimin kendisi).
  // Suluboyada boyanın altında kâğıt: arkadaki oda kişinin ve nesnenin içinden görünmez.
  const prefixed = prefixSvgIds(fitSvg(figure ? look.svg : paperedFor(look, paper), "meet"), prefix);
  // Düşünen el yüzün önünde (yandan yürürken front yok: yan çizimde kol jesti uygulanmaz).
  const raw = motion.front ? armInFront(prefixed, prefix, motion.front) : prefixed;
  const shaped = pose?.torso ? wrapTorso(raw, prefix) : raw;
  // Elle çizim: öğeler bir kez işaretlenir (paper.js uzunlukları), her karede yalnız CSS değişir.
  const drawing = draw !== undefined && !figure;
  const plan = drawing ? cached(`plan|${prefix}|${shaped}`, () => drawPlan(shaped, `${prefix}d`)) : undefined;
  const drawnSvg = plan?.svg ?? shaped;
  // Konuşan ağız: şekiller bir kez ağzın yanına gizli konur; konuşurken çizimin ağzı gizlenir, o anın şekli görünür.
  // Yan çizimin ve 3D figürün ağzı ölçülmez.
  const mouth = !figure && !motion.side && opensMouth(layer) ? faceFor(asset).mouth : undefined;
  const mood = EXPRESSIONS[layer.expression ?? "neutral"].mood;
  const mouths = mouth ? cached(`mouth|${prefix}|${mood}|${drawnSvg}`, () => withMouths(drawnSvg, prefix, mouth, mood)) : undefined;
  const svg = mouths ?? drawnSvg;
  const ids = mouthIds(prefix);
  // Konuşan ağız şekli çizimin ağzıyla birlikte yana kayar (konuşulana dönük baş, başını sallama).
  const mouthTx = motion.pose?.mouth?.tx ?? 0;
  const shift = mouthTx ? `;transform:translateX(${mouthTx.toFixed(2)}px)` : "";
  const speakCss = mouths && motion.speak ? `#${ids.mouth}{visibility:hidden}#${ids.shape(motion.speak)}{display:inline${shift}}` : "";
  // Eller çoğu çizimde ön kolun içinde; içinde olmayanlar da (76 çizimin 3'ü) seçilir.
  const handsCss = hands ? `${["forearm-l", "forearm-r", "hand-l", "hand-r"].map((part) => `#${prefix}${part}`).join(",")}{visibility:${hands === "behind" ? "hidden" : "visible"}}` : "";

  // İskeletli karakterde parça dönüşleri kimlik seçicisiyle uygulanır (dönme noktaları RIG'de sabit).
  const rigCss = pose
    ? Object.entries(pose)
        .map(([k, v]) => {
          const pivots = (motion.rig ?? (motion.side ? RIG_SIDE : RIG)).pivots;
          // Kaş kendi ortasında döner; ayrılamayan çizimde kaşın tek parçası yok (kural yazılmaz).
          const brow = k.startsWith("brow-") ? split?.centres[k as BrowPart] : undefined;
          if (k.startsWith("brow-") && !brow) return "";
          const [pivotX, py] = brow ?? (k === "torso" ? pivots.body : k === "nose" || k === "pupils" ? pivots.eyes : pivots[k as RigPart]);
          // Bilekte dönen el (handRoll) ön kolun ekseninde aynalanır: dönme noktası eksene alınır, kayma telafi edilir.
          const axis = k.startsWith("hand-") && v.sx !== 1 ? wristsFor(look)[k.slice(-1) as "l" | "r"] : undefined;
          const px = axis ?? pivotX;
          const d = px - pivotX;
          const a = (v.rotate * Math.PI) / 180;
          const tx = v.tx + d * (Math.cos(a) - 1);
          const ty = v.ty + d * Math.sin(a);
          // Kısalan üst kol (kameraya uzanan) ön kolu bozmaz: ön kol üst kolun ölçeğini dirsekte geri alır, yalnız
          // dirsek omza yaklaşır (ön kol üst kola göre döndüğü için kendi ölçeğiyle geri almak onu eğerdi).
          const up = k.startsWith("forearm-") ? pose[`arm-${k.slice(-1)}` as RigPart] : undefined;
          const undo = up && (up.sx !== 1 || up.sy !== 1) ? `scale(${(1 / up.sx).toFixed(4)}, ${(1 / up.sy).toFixed(4)}) ` : "";
          const transform = `${undo}translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) rotate(${v.rotate.toFixed(2)}deg) scale(${v.sx.toFixed(3)}, ${v.sy.toFixed(3)})`;
          const rule = `{transform:${transform};transform-origin:${px}px ${py}px;transform-box:view-box}`;
          // Omuzda "gövdenin dışı" kırpması gövdede kalır: kolun dönüşü ters sırayla geri alınır (weldLimbs).
          const still = k.startsWith("arm-")
            ? `#${prefix}weld-clip-${k}-torso{transform:scale(${(1 / v.sx).toFixed(4)}, ${(1 / v.sy).toFixed(4)}) rotate(${(-v.rotate).toFixed(2)}deg) translate(${(-tx).toFixed(2)}px, ${(-ty).toFixed(2)}px);transform-origin:${px}px ${py}px;transform-box:view-box}`
            : "";
          // Gövdenin arkasına alınan boyun başla aynı dönüşümü alır (neckBehind: başın kardeşi).
          return `#${prefix}${k}${rule}${still}${k === "head" ? `#${prefix}neck${rule}` : ""}`;
        })
        .join("")
    : "";
  return { svg, css: { rig: rigCss, speak: speakCss, hands: handsCss }, ...(face ? { face } : {}), ...(rect ? { rect } : {}), ...(figure ? { figure } : {}), ...(plan ? { plan } : {}), ...(pose ? { pose } : {}) };
}

function Layer({
  layer,
  asset,
  placed,
  motion,
  prefix,
  sketch,
  draw,
  zoom = 1,
  person,
  blur = 0,
  streak,
  paper,
  craft,
  progress = 1,
  hands,
}: {
  craft?: StyleCraft;
  progress?: number;
  /**
   * Klavyedeki eller (keysOver): "behind" asıl çizimin ön kollarını gizler; { top } yalnız ön kolları ve elleri çizer,
   * tuvalde top'un (masanın üstü) aşağısı kırpılır.
   */
  hands?: "behind" | { top: number };
  layer: VectorLayer;
  asset: VectorAsset;
  placed: PlacedLayer;
  motion: Motion;
  prefix: string;
  sketch: boolean;
  /** draw_on ilerlemesi (0–1); yoksa katman olduğu gibi çizilir. */
  draw?: number;
  /** Kameranın en büyük zoom'u: 3D figür tuvali yakın çekimde buna göre keskin çizilir. */
  zoom?: number;
  /** Ekranda yüzü görünen kadro karakteri (layer.screen.person). */
  person?: ScreenPerson;
  /** Alan derinliği (lens.ts): katmanın bulanıklığı, kameranın içindeki px. */
  blur?: number;
  /** Hareket bulanıklığı (lens.ts motionBlur): yatay/dikey iz ve büyüme bulanıklığı, kameranın içindeki px. */
  streak?: { x: number; y: number; r: number };
  /** Paketin kâğıt rengi (paperBase paperOf): yarı saydam boyanın altına opak zemin. */
  paper?: string | undefined;
}) {
  const { width: w, height: h } = placed;
  const { tr } = motion;
  const { svg, css, face, rect, figure, plan, pose } = layerMarkup({ layer, asset, motion, prefix, paper, draw, zoom, person, w, h, hands });
  const rigCss = css.rig;
  const speakCss = css.speak;
  const handsCss = css.hands;

  // Alan derinliği ile büyüme bulanıklığı tek Gauss'ta birleşir; yönlü iz katmanın kendi SVG filtresinde.
  const soft = Math.hypot(blur, streak?.r ?? 0);
  const trail = streak && (streak.x || streak.y) ? streak : undefined;
  const style: CSSProperties = {
    position: "absolute",
    left: placed.x - w / 2,
    top: placed.y - h,
    width: w,
    height: h,
    opacity: layer.opacity * tr.opacity,
    transform: `translate(${tr.x}px, ${tr.y}px) rotate(${layer.rotate + tr.rotate}deg) scale(${tr.scale * motion.squash * (motion.flip ? -1 : 1)}, ${tr.scale})`,
    transformOrigin: "50% 100%",
    filter: [sketch ? "url(#ys-sketch)" : "", trail ? `url(#${prefix}mb)` : "", soft ? `blur(${soft.toFixed(2)}px)` : ""].filter(Boolean).join(" ") || undefined,
  };
  // Yalnız ön kollar (klavyedeki eller): katmanın geri kalanı gizli, masanın üstünden aşağısı kırpılır.
  if (hands && hands !== "behind") Object.assign(style, { visibility: "hidden", clipPath: `inset(0 0 ${Math.max(0, (placed.y + tr.y - hands.top) / tr.scale).toFixed(2)}px 0)` });
  const glow = face && screenGlow(asset, layer.screen?.kind, face.box.w, face.box.h);
  const plates = useMemo(() => craft?.material === "ink" && asset.kind === "prop" && !asset.meta.exact && !layer.screen && !plan ? inkPlates(svg, prefix + "ink-") : undefined, [craft, asset.kind, asset.meta.exact, layer.screen, plan, svg, prefix]);
  const drawn = plates ? <div data-material="ink" style={{ width: "100%", height: "100%", isolation: "isolate" }}>
    {plates.map((plate, i) => <div key={i} data-ink-plate={i} style={{ position: "absolute", inset: 0, transform: `translate(${plate.x}px, ${plate.y}px)`, opacity: plateOpacity(progress, i, plates.length), mixBlendMode: "multiply" }} dangerouslySetInnerHTML={{ __html: plate.svg }} />)}
  </div> : <div style={{ width: "100%", height: "100%" }} dangerouslySetInnerHTML={{ __html: svg }} />;
  return (
    <div data-material={craft?.material === "paper" ? "paper" : undefined} style={craft?.material === "paper" && !asset.meta.exact ? { ...style, filter: [style.filter, "drop-shadow(2px 4px 2px rgba(0,0,0,0.18))"].filter(Boolean).join(" ") } : style}>
      {trail && (
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <filter id={`${prefix}mb`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation={`${trail.x.toFixed(2)} ${trail.y.toFixed(2)}`} />
          </filter>
        </svg>
      )}
      {rigCss && <style>{rigCss + speakCss + handsCss}</style>}
      {plan && <style>{drawCss(plan, draw!)}</style>}
      {figure ? (
        <>
          {/* Temas gölgesi: 3D figür zemine bassın (oturan karakterde yok). */}
          {!placed.sitting && <div data-contact style={CONTACT_SHADOW} />}
          <Figure3D spec={figure} pose={pose} view={{ turn: motion.turn, profile: motion.profile }} fallback={drawn} scale={(h * zoom) / RIG.height} />
        </>
      ) : (
        drawn
      )}
      {face && (
        <div
          data-screen
          // Aynalanan nesnede ekranın yeri aynalanır, yazısı düz okunur. Elle çizilirken ekran çizim bitince açılır.
          // Işık saçan ekran (monitör, televizyon, telefon) içeriğiyle çevresine hafifçe parlar.
          style={{ position: "absolute", left: face.box.x, top: face.box.y, width: face.box.w, height: face.box.h, transform: motion.flip ? "scaleX(-1)" : undefined, opacity: draw === undefined || draw >= 1 ? 1 : 0, boxShadow: glow, borderRadius: glow ? rect!.rx * face.box.k : undefined }}
          dangerouslySetInnerHTML={{ __html: face.svg }}
        />
      )}
    </div>
  );
}
/**
 * Ekran yazısı düzeni (31 Eki: yazılar her çekimde başka boyda, başka yerde ve eğik/kalın karışık duruyordu).
 * - Bilgi kartı: mekân, tarih, olay, sayı, alıntı (label dışındaki her stil) her çekimde aynı yerde, sol üstte alt alta;
 *   yönetmenin x/y'si yok sayılır. Birincil satır (başlık, sayı) büyük, ikincil satır (alt başlık, alıntı) küçük.
 * - Kişi etiketi (label): yönetmenin noktasına en yakın kişinin kafasının üstünde (yakında kişi yoksa o noktada), kamerayla
 *   birlikte taşınır; tek boyda.
 * Hepsi aynı yazı tipi, aynı plaka; kartın solunda paletin vurgu rengiyle çizgi.
 */
const TEXT_SIZE: Record<VectorText["style"], number> = { title: 64, number: 72, subtitle: 44, quote: 44, label: 40 };
const FONT = "Inter, 'Noto Sans', 'Segoe UI', sans-serif";
export const CARD = {
  x: 72,
  verticalX: 300,
  top: 64,
  width: 960,
  gap: 12,
  /** Kartın yeri bu anlarda (çekimin kesri) görünen yüzlere ve etiketlere bakılarak bir kez seçilir (cardAvoid). */
  samples: [0, 0.25, 0.5, 0.75, 1],
  /** Bir yüzün (ya da etiket yerinin) bundan fazlasını örten kart yer değiştirir. */
  face: 0.1,
};

/** Kukla tuvalinde kafanın tepesi kutunun üstünden bu oranda aşağıda (RIG: kaşlar 140, gözler 170 → tepe ~80/800). */
const HEAD_TOP = 0.1;

/** Ekranda aynı anda en fazla bu kadar yazı; üst ve alt sınır (alttaki ~%25 altyazının). Stüdyo kurallarından. */
const { maxTexts: MAX_TEXTS, top: TEXT_TOP, bottom: TEXT_BOTTOM } = TEXT_RULES;
const TAG_WIDTH = 900;
const TEXT_GAP = 24;

/** Etiketin ekrandaki dayanak noktası; head: y bir kafanın tepesidir. */
interface TagAnchor {
  x: number;
  y: number;
  head?: boolean;
  /** Büyük başta çenenin ekrandaki yeri: kafanın üstünde yer kalmazsa etiket buraya, çenenin altına iner. */
  under?: number;
}
/** Etiket ile kafa arası (px). */
const TAG_LIFT = 14;
/** Yönetmenin etiket noktası bir kafaya bundan yakınsa etiket o kişiye bağlanır (tuval px). */
const TAG_SNAP = 360;

/** Ekrandaki baş tepesi ve ayak noktasından: yüz kadrajda mı (baş boyun ~1/7'si; tamamı kenarın dışındaysa görünmüyor). */
export function faceOnScreen([x, top]: readonly [number, number], [, foot]: readonly [number, number]): boolean {
  const face = top + (foot - top) / 7;
  return x >= 0 && x <= W && face >= 0 && top <= H;
}

interface PlacedText {
  text: VectorText;
  /** Kartta satırın sol kenarı (sağdaki kartta sağ kenarı), etikette merkez x. */
  x: number;
  /** Kartta satırın üst kenarı, etikette merkez y. */
  y: number;
  size: number;
  card: boolean;
  /** Bilgi kartı sağ üstte (sol üst bir karakterle doluydu). */
  right?: boolean;
}

/**
 * Sahnenin (1920×1080 tuval) videoya ölçeği: aynı oranda 1; yerel dikey bölümde (vertical) tam yüksekliği doldurur;
 * 16:9 → Short kesiminde tam sığdırma sahneyi çok küçültür, 1,3 kat yakın çekim (kenarlardan ~%12 kırpılır);
 * yatay/kareye yakın oranlarda büyütme yok.
 */
export function stageFit(width: number, height: number, vertical = false): number {
  if (vertical && width < height) return height / H;
  return Math.min(height / H, (width / W) * (width < height ? 1.3 : 1));
}

/** Dikeyde içeriğin görünen bandın kenarına bırakılan pay (tuval px). */
const CONTENT_MARGIN = 30;

/**
 * Dikey kadrajda sahnenin ölçeği: içerik (ekrandaki yatay uçları, tuval px) görünen banda sığmıyorsa sahne küçülür,
 * en çok tuvalin tamamı görünene kadar. Yatay bölümden türetilen Short'ta yanlara yerleşmiş kişi kesiliyordu; içerik
 * zaten ortadaysa ölçek değişmez.
 */
export function contentFit(width: number, base: number, xs: number[]): number {
  if (!xs.length) return base;
  const half = Math.max(...xs.map((x) => Math.abs(Math.min(W, Math.max(0, x)) - W / 2))) + CONTENT_MARGIN;
  return Math.max(width / W, Math.min(base, width / (2 * half)));
}

/**
 * Kişi etiketlerinin tuvaldeki yatay aralığı: dikey videoda tuvalin ekranda görünen kısmı, sağda platformun düğmelerinin
 * altında kalan şerit hariç (VERTICAL_SAFE); öteki oranlarda bütün tuval.
 */
export function tagBounds(width: number, height: number, fit = stageFit(width, height)): { left: number; right: number } {
  if (height <= width) return { left: 0, right: W };
  const offset = (width - W * fit) / 2;
  return { left: Math.max(0, -offset / fit), right: Math.min(W, (width - VERTICAL_SAFE.right - offset) / fit) };
}

/** Satır sayısının kaba tahmini (ortalama harf genişliği ~0,55 em); en fazla iki satıra sığana dek küçülür. */
function fit(text: string, size: number, width: number): { size: number; lines: number } {
  const lines = (s: number) => Math.max(1, Math.ceil((text.length * s * 0.55) / width));
  while (lines(size) > 2 && size > 30) size -= 4;
  return { size, lines: lines(size) };
}

/** Yazıların durabileceği alan (tuval px); top/bottom/scale yalnız diyalog yerleşiminde verilir. */
export interface TextBounds {
  left: number;
  right: number;
  top?: number;
  bottom?: number;
  scale?: number;
}

/**
 * Yazıları yerleştirir: bilgi kartı satırları sol üstte alt alta, kişi etiketleri kendi yerinde (altyazı bölgesinin
 * üstüne sıkıştırılır; yatayda örtüştüğü kartın ya da etiketin altına iner, birbirine binmez). En fazla iki yazı. vertical: 9:16'da kart kırpılan
 * kenardan içeri alınır.
 */
export function layoutTexts(
  texts: VectorText[],
  vertical = false,
  anchor: (text: VectorText) => TagAnchor | undefined = (text) => ({ x: text.x, y: text.y }),
  bounds: TextBounds = { left: 0, right: W },
  /** Ekranda karakterlerin kafa ve üst gövdesi: bilgi kartı onları örtecekse karşı üst köşeye geçer. */
  occupied: Box[] = [],
  /** Kartın örtmemesi gereken yerler: yüzler ve etiketlerin kafa üstündeki yeri (cardAvoid). */
  faces: Box[] = [],
  /** occupied birkaç anın kutularıysa bir anın ağırlığı (cardAvoid: 1 / örnek sayısı). */
  weight = 1,
): PlacedText[] {
  // Dayanağı olmayan etiket (adı geçen kişi bu çekimde yok) gösterilmez ve sınırdan yer kapmaz: ayıklama sınırdan önce.
  const anchors = new Map(texts.filter((text) => text.style === "label").map((text) => [text, anchor(text)]));
  const shown = texts.filter((text) => text.style !== "label" || anchors.get(text)).slice(0, MAX_TEXTS);
  const { top: first = TEXT_TOP, bottom: last = TEXT_BOTTOM, scale = 1 } = bounds;
  const cardTop = Math.max(CARD.top, first);
  // Sınır verilmişse (diyalog) kart da ona sığar: yatay bölünmüş panelde sol kenar tuvalin ortasındadır.
  const cardWidth = bounds.top === undefined ? CARD.width : Math.min(CARD.width, bounds.right - bounds.left - 48);
  let cardBottom = cardTop;
  const margin = Math.max(vertical ? CARD.verticalX : CARD.x, Math.ceil(bounds.left + 24));
  const rightEdge = Math.min(vertical ? W - CARD.verticalX : W - CARD.x, Math.floor(bounds.right));
  const card = shown
    .filter((text) => text.style !== "label")
    .map((text) => {
      const { size, lines } = fit(text.text, TEXT_SIZE[text.style] * scale, cardWidth);
      const y = cardBottom;
      const height = lines * size * 1.15 + size * 0.3;
      cardBottom += height + CARD.gap;
      return { text, x: margin, y, size, height, card: true };
    });
  // Kart sol üstte bir karakterin başını ya da kaldırdığı kolunu örtüyorsa (3 Kas, Pascal: "1970" kartı sevinen kişinin
  // elinin üstündeydi) ve sağ üst belirgin biçimde boşsa kart sağa, sağa yaslı geçer.
  const blockWidth = Math.max(0, ...card.map((c) => plateWidth(c.text.text, c.size, cardWidth)));
  const block = (x: number): Box => ({ x, y: cardTop, w: blockWidth, h: cardBottom - cardTop });
  const covered = (b: Box) => occupied.reduce((n, o) => n + overlap(b, o), 0) * weight;
  // Solda kayda değer bir örtüşme varsa (kartın %15'i; kenara değen kol sayılmaz) ve sağ belirgin biçimde boşsa
  // (örtülen alan yarıdan az) geçer; eşitlikte yerinde kalır.
  const lo = margin;
  const hi = Math.max(lo, rightEdge - blockWidth);
  const leftCovered = covered(block(lo));
  let right = card.length > 0 && leftCovered > blockWidth * (cardBottom - cardTop) * 0.15 && covered(block(hi)) < leftCovered / 2;
  // Köşedeki kart bir yüzü (ya da bir etiketin kafa üstündeki yerini) örtüyorsa yüzlerin arasındaki boşluğa kayar (5 Kas:
  // iki kişilik yakın çekimde yüzler iki üst köşedeydi, kart hangi köşeye geçse birini örtüyordu; 8 text_on_face'in 7'si).
  // Adaylar iki köşe ve her yüzün iki yanı; en az yüz örten, eşitlikte en az gövde örten, sonra köşe, sonra en yakını.
  const onFaces = (x: number) =>
    Math.round(
      faces.reduce((n, f) => {
        const share = overlap(block(x), f) / Math.max(1, f.w * f.h);
        return share > CARD.face ? n + share : n;
      }, 0) * 1000,
    ) / 1000;
  let cardX = right ? hi : lo;
  if (card.length > 0 && onFaces(cardX) > 0) {
    const best = [lo, hi, ...faces.flatMap((f) => [f.x + f.w + TEXT_GAP, f.x - TEXT_GAP - blockWidth])]
      .filter((x) => x >= lo && x <= hi)
      .map((x) => ({ x, face: onFaces(x), body: Math.round(covered(block(x))), side: x === lo || x === hi ? 0 : 1, move: Math.abs(x - cardX) }))
      .sort((a, b) => a.face - b.face || a.body - b.body || a.side - b.side || a.move - b.move)[0]!;
    if (best.face < onFaces(cardX)) {
      cardX = best.x;
      right = cardX === hi && hi > lo;
    }
  }
  // Sağdaki kartta x satırın sağ kenarıdır; aradaki kart sola yaslı.
  for (const c of card) c.x = right ? rightEdge : cardX;
  const tags = shown
    .filter((text) => text.style === "label")
    .map((text) => ({ text, ...tagSpot(text, anchors.get(text)!, bounds), card: false }))
    .sort((a, b) => a.y - b.y);
  // Etiket yalnız yatayda örtüştüğü karta ya da etikete binmesin diye onun altına iner: yan yana iki kişinin etiketi
  // kendi kafalarının üstünde kalır (eskiden ikincisi her durumda alta itilip yüzün üstüne düşüyordu; inceleme
  // "text_overlap", 1 Kas). Alt sınırı aşarsa etiketler birlikte yukarı kayar.
  const boxes = card.map((c) => {
    const w = plateWidth(c.text.text, c.size, cardWidth);
    const left = right ? c.x - w : c.x;
    return { left, right: left + w, bottom: c.y + c.height };
  });
  let lowest = first;
  for (const t of tags) {
    const left = t.x - t.half;
    const right = t.x + t.half;
    for (const b of boxes) if (left < b.right + TEXT_GAP && right > b.left - TEXT_GAP) t.y = Math.max(t.y, b.bottom + TEXT_GAP + t.height / 2);
    t.y = Math.max(t.y, first + t.height / 2);
    boxes.push({ left, right, bottom: t.y + t.height / 2 });
    lowest = Math.max(lowest, t.y + t.height / 2);
  }
  const overflow = lowest - last;
  if (overflow > 0) for (const t of tags) t.y -= overflow;
  return [
    ...card.map(({ text, x, y, size }) => ({ text, x, y, size, card: true, ...(right ? { right } : {}) })),
    ...tags.map(({ text, x, y, size }) => ({ text, x, y, size, card: false })),
  ];
}

/** Etiketin yeri (kart ve öteki etiketler itmeden önce): kafaya bağlıysa kafanın hemen üstünde, sınırların içinde. */
function tagSpot(text: VectorText, at: TagAnchor, bounds: TextBounds) {
  const { top = TEXT_TOP, bottom = TEXT_BOTTOM, scale = 1 } = bounds;
  const { size, lines } = fit(text.text, TEXT_SIZE.label * scale, TAG_WIDTH);
  const height = lines * size * 1.15;
  // Kafaya bağlı etiket kafanın hemen üstünde durur (y kafanın tepesi); değilse y etiketin ortasıdır.
  const above = at.y - height / 2 - TAG_LIFT;
  // Büyük baş kadrajın üstüne dayanınca üst sınıra itilen etiket saçın üstüne biniyordu: o durumda çenenin altında durur.
  const y = !at.head ? at.y : at.under !== undefined && above < top ? at.under + height / 2 + TAG_LIFT : above;
  // Kenar sınırı yazının kendi genişliğiyle: kenardaki kişinin etiketi ondan uzağa itilmesin.
  const half = plateWidth(text.text, size, TAG_WIDTH) / 2;
  // Yazı plakası tümüyle sınırın içinde (diyalog): merkez üstten ve alttan yarım plaka içeri.
  const inset = bounds.top === undefined ? 0 : Math.max(height, size * 1.4) / 2;
  return { x: Math.min(bounds.right - half - 24, Math.max(bounds.left + half + 24, at.x)), y: Math.min(bottom - inset, Math.max(top + inset, y)), size, height, half };
}

/** Yazının ekrandaki kaba kutusu (büyütme balonu ve animasyon denetimi): sağdaki kartta x satırın sağ kenarıdır. */
export function textBoxOf(tx: PlacedText): Box {
  const w = Math.min(CARD.width, tx.text.text.length * tx.size * 0.56) + 40;
  if (!tx.card) return { x: tx.x - w / 2, y: tx.y - tx.size * 0.7, w, h: tx.size * 1.4 };
  return { x: tx.right ? tx.x - w : tx.x, y: tx.y, w, h: tx.size * 1.4 };
}

/** Yazı plakasının kaba genişliği: harf başına ~0,55 em (en çok kutu genişliği) + iki yanda 0,5 em dolgu. */
function plateWidth(text: string, size: number, width: number): number {
  return Math.min(width, text.length * size * 0.55) + size;
}

/** #rgb/#rrggbb rengin bağıl parlaklığı (0–1); çözülemezse undefined. */
function luminance(color: string): number | undefined {
  const m = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim());
  if (!m) return undefined;
  const hex = m[1]!.length === 3 ? [...m[1]!].map((ch) => ch + ch).join("") : m[1]!;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/**
 * Yazı rengi yalnız açık renkse kullanılır; koyu konturlu yazı her zeminde açık renkle okunur
 * (30 Eki incelemesi: lacivert pencere üstünde teal rakamlar okunmuyordu).
 */
export function readable(color: string | undefined): string | undefined {
  if (!color) return undefined;
  const l = luminance(color);
  return l !== undefined && l >= 0.35 ? color : undefined;
}

/** "1971" ya da "60.000 $" gibi metindeki ilk sayıyı sıfırdan sayarak gösterir. */
function countUp(text: string, k: number): string {
  const m = /\d[\d.,]*/.exec(text);
  if (!m) return text;
  const raw = m[0].replace(/[.,]+$/, "");
  // Son ayraçtan sonra tam 3 hane yoksa ondalıktır ("3.14", "1,5", "%2,5"); 3 hane binliktir ("60.000").
  const last = Math.max(raw.lastIndexOf("."), raw.lastIndexOf(","));
  const decimal = last >= 0 && raw.length - last - 1 !== 3 ? raw[last]! : "";
  const decimals = decimal ? raw.length - last - 1 : 0;
  const intPart = decimal ? raw.slice(0, last) : raw;
  const group = /[.,]/.exec(intPart)?.[0] ?? "";
  const value = Number(intPart.replace(/[.,]/g, "") + (decimal ? `.${raw.slice(last + 1)}` : ""));
  const now = (value * k).toFixed(decimals);
  const [whole, frac] = now.split(".");
  // Yıl gibi ayraçsız sayılar ayraçsız kalır.
  const grouped = group ? whole!.replace(/\B(?=(\d{3})+(?!\d))/g, group) : whole!;
  return text.replace(raw, frac ? `${grouped}${decimal}${frac}` : grouped);
}

function Text({ placed, p, t, seed, accent, dur, craft, paperColor, inkColor, typography }: { typography?: Typography; paperColor: string; inkColor: string; craft?: StyleCraft; placed: PlacedText; p: number; t: number; seed: string; accent: string; /** Çekim süresi (sn). */ dur: number }) {
  const { text, y, size, card, right } = placed;
  // Sağdaki kart: x kutunun sağ kenarı, yazı sağa yaslı.
  const x = right ? placed.x - CARD.width : placed.x;
  const tr = layerTransform(text.anims, p, t, seed, { x, y });
  let shown = text.text;
  // Yazı animasyonları doğal hızında oynar, sonra yazı durur (revealWindow).
  const reveal = (a: VectorAnim) => local(p, revealWindow(a, text.text, dur));
  for (const a of text.anims) {
    if (a.type === "typewriter") shown = shown.slice(0, Math.round(shown.length * reveal(a)));
    if (a.type === "count_up") shown = countUp(shown, Easing.out(Easing.cubic)(reveal(a)));
  }
  const kinetic = text.anims.find((a) => a.type === "kinetic");
  const q = kinetic && reveal(kinetic);
  const plate = useKinetic(q, wordCount(shown));
  const flat = craft?.material === "poster";
  const bar = flat ? paperColor : (readable(accent) ?? "#ffd84d");
  const primary = text.style === "title" || text.style === "number";
  const face = typography ? typographyPair(typography)[primary ? "heading" : "body"] : undefined;
  return (
    <div
      data-text={card ? "card" : "tag"}
      style={{
        position: "absolute",
        left: card ? x : x - TAG_WIDTH / 2,
        top: y,
        width: card ? CARD.width : TAG_WIDTH,
        textAlign: right ? "right" : card ? "left" : "center",
        transform: `translate(${tr.x}px, ${card ? "" : "calc(-50% + "}${tr.y}px${card ? "" : ")"}) rotate(${tr.rotate}deg) scale(${tr.scale})`,
        transformOrigin: card ? "0 0" : "50% 50%",
        opacity: tr.opacity,
        color: readable(text.color) ?? (flat ? paperColor : (text.style === "number" ? bar : "white")),
        fontFamily: face ? fontFamily(face) : (craft?.typography.family ?? FONT),
        fontSize: size,
        fontWeight: face?.weight ?? (primary ? (craft?.typography.weight ?? 800) : 600),
        fontVariantNumeric: "tabular-nums",
        lineHeight: 1.15,
        letterSpacing: primary ? (craft?.typography.tracking ?? -0.5) : 0,
        textShadow: flat ? "none" : "0 2px 10px rgba(0,0,0,0.45)",
      }}
    >
      {shown && (
        // Yarı saydam plaka: yazı dolu bir duvarın üstüne düşse de okunur. Kartta solda vurgu çizgisi.
        <span
          ref={plate}
          style={{
            display: "inline-block",
            padding: "0.14em 0.5em 0.16em",
            borderRadius: flat ? 0 : 10,
            background: flat ? inkColor : "rgba(14,16,22,0.66)",
            boxShadow: flat ? "none" : "0 6px 24px rgba(0,0,0,0.22)",
            ...(card && right ? { borderRight: `6px solid ${bar}`, borderTopRightRadius: 2, borderBottomRightRadius: 2 } : {}),
            ...(card && !right ? { borderLeft: `6px solid ${bar}`, borderTopLeftRadius: 2, borderBottomLeftRadius: 2 } : {}),
          }}
        >
          {q === undefined ? shown : splitWords(shown)}
        </span>
      )}
    </div>
  );
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Rota i'nin çizilme aralığı (çekim oranı): rotalar sırayla, her biri çekimin ~%45'inde çizilir. */
const routeWindow = (i: number) => [0.1 + i * 0.15, 0.55 + i * 0.15] as const;

/**
 * Koddan üretilen haritanın canlı katmanı: rotalar çizilerek ilerler, ülke adları önce, şehir ve rota etiketleri
 * sırayla belirir. Etiketler React metni olarak çizilir (SVG'ye metin gömülmez; temizleyici metni siler).
 */
function MapOverlay({ meta, p, prefix }: { meta: VectorAsset["meta"]; p: number; prefix: string }) {
  const routes = meta.routes ?? 0;
  const css = Array.from({ length: routes }, (_, i) => {
    const [a, b] = routeWindow(i);
    const k = Easing.inOut(Easing.cubic)(clamp01((p - a) / (b - a)));
    return `#${prefix}route-${i}{stroke-dashoffset:${(1 - k).toFixed(4)}}`;
  }).join("");
  return (
    <>
      {css && <style>{css}</style>}
      {(meta.labels ?? []).map((l, i) => {
        const appear = l.kind === "country" ? 0.03 : l.kind === "route" ? routeWindow(l.order - 1)[1] : 0.12 + (l.order - routes - 1) * 0.07;
        const k = clamp01((p - appear) / 0.06);
        if (k <= 0) return null;
        const style: CSSProperties =
          l.kind === "country"
            ? { fontSize: 30, fontWeight: 800, letterSpacing: 2, textTransform: "uppercase", color: "#3a3f48", textShadow: "0 0 6px #fff, 0 0 12px #fff" }
            : l.kind === "city"
              ? { fontSize: 26, fontWeight: 700, color: "#1f2430", background: "rgba(255,255,255,0.88)", padding: "2px 12px", borderRadius: 10 }
              : { fontSize: 26, fontWeight: 700, color: "#fff", background: "rgba(31,36,48,0.86)", padding: "3px 14px", borderRadius: 10 };
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: l.x,
              top: l.y,
              transform: `translate(-50%, calc(-50% + ${(1 - k) * 12}px))`,
              opacity: k,
              whiteSpace: "nowrap",
              fontFamily: "Inter, 'Noto Sans', 'Segoe UI', sans-serif",
              ...style,
            }}
          >
            {l.text}
          </div>
        );
      })}
    </>
  );
}

/** Karakterlerin arkasında kalan atmosfer: konfeti, kıvılcım ve toz yüzleri örtmesin (inceleme: "konfeti yüzü kapatıyor"). */
const BEHIND = new Set<Visual["ambience"]>(["confetti", "embers", "dust"]);

/** Derinliği olan atmosfer: uzak kısmı odayla kişiler arasında, yakın kısmı önde (Ambience FOG). */
const DEPTH = new Set<Visual["ambience"]>(["fog"]);

/** Nesnenin çizimi w × h kutuda (oran korunur); ekranı varsa çekimin ekran içeriği üstünde (balon ve makro). */
function PropView({
  asset,
  w,
  h,
  prefix,
  screen,
  person,
  paper,
}: {
  asset: VectorAsset;
  w: number;
  h: number;
  prefix: string;
  screen?: VectorScreen | undefined;
  person?: ScreenPerson | undefined;
  paper?: string | undefined;
}) {
  const svg = prefixSvgIds(fitSvg(paperedFor(asset, paper), "meet"), prefix);
  const rect = screen && asset.kind === "prop" ? screenFor(asset) : undefined;
  const box = rect && screenBox(asset.svg, rect, w, h);
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: w, height: h }}>
      <div style={{ width: "100%", height: "100%" }} dangerouslySetInnerHTML={{ __html: svg }} />
      {box && (
        <div
          data-screen
          style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h }}
          dangerouslySetInnerHTML={{ __html: screenSvg(screen!, box.w, box.h, { fill: rect.fill, rx: rect.rx * box.k, person, prefix: `${prefix}s-` }) }}
        />
      )}
    </div>
  );
}

/** Makro ek çekimin nesnesi: o anki kutusunda, altında ilerledikçe koyulaşan yumuşak gölge. */
function Macro({ asset, box, q, screen, person, surface, prefix, paper, light }: NonNullable<ShotFrame["macroView"]> & { prefix: string; paper: string | undefined; light: string }) {
  // İçi boş çizim (dolgusuz çerçeveli çek) büyütülünce arkası görünmesin: çerçevesinin içi kâğıt (hollowBacked).
  const solid = hollowBacked(asset, paper ?? light);
  // Yüzey şeridi: kenarları ve altı bulanık sahneye yumuşakça karışır.
  const fade = "linear-gradient(to right, transparent, #000 22%, #000 78%, transparent), linear-gradient(to bottom, #000 45%, transparent)";
  return (
    <>
      {surface && (
        <div
          data-macro-surface={surface.asset.id}
          style={{ position: "absolute", left: surface.clip.x, top: surface.clip.y, width: surface.clip.w, height: surface.clip.h, overflow: "hidden", opacity: q, maskImage: fade, maskComposite: "intersect", WebkitMaskImage: fade, WebkitMaskComposite: "source-in" }}
        >
          <div style={{ position: "absolute", left: surface.box.x - surface.clip.x, top: surface.box.y - surface.clip.y }}>
            <PropView asset={surface.asset} w={surface.box.w} h={surface.box.h} prefix={`${prefix}sf-`} paper={paper} />
          </div>
        </div>
      )}
      <div
        data-macro={asset.id}
        style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, filter: `drop-shadow(0 ${(24 * q).toFixed(1)}px ${(30 * q).toFixed(1)}px rgba(0,0,0,${(0.45 * q).toFixed(2)}))` }}
      >
        <PropView asset={solid} w={box.w} h={box.h} prefix={prefix} screen={screen} person={person} paper={paper} />
      </div>
    </>
  );
}

/**
 * Büyütme balonu: nesnenin çizimi yuvarlak, kenarlı bir pencerede büyük; pencereden nesneye ince bir çizgi ve nesnenin
 * üstünde küçük bir nokta. Yaylanarak açılır, çekim sonuna kadar kalır.
 */
function Callout({
  asset,
  target,
  at,
  p,
  prefix,
  accent,
  screen,
  person,
  from,
  paper,
}: {
  asset: VectorAsset;
  target: readonly [number, number];
  at: readonly [number, number];
  p: number;
  prefix: string;
  accent: string;
  screen?: VectorScreen;
  person?: ScreenPerson;
  /** Nesnenin girişinin bittiği an (çekim kesri): balon ondan önce açılmaz. */
  from?: number;
  paper?: string | undefined;
}) {
  const s = calloutScale(p, from);
  if (s === 0) return null;
  const { r } = CALLOUT;
  // Çizim balonun içindeki kare kutuda (kenarlardan %13 içeride); içerikli ekranda kutuya ekranın kendisi oturur, kasası
  // balonun kenarında kesilir (ekranın yazısı nesnenin bütününden ~2 kat büyük görünür).
  const side = 2 * r * (1 - 2 * 0.13);
  const view = screenView(asset, screen ? side : undefined, side);
  return (
    <div data-callout={asset.id} style={{ position: "absolute", left: 0, top: 0, width: W, height: H, opacity: Math.min(1, s) }}>
      <svg width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }}>
        <line x1={at[0]} y1={at[1]} x2={target[0]} y2={target[1]} stroke={accent} strokeWidth={4} strokeDasharray="10 8" strokeLinecap="round" />
        <circle cx={target[0]} cy={target[1]} r={9} fill={accent} stroke="white" strokeWidth={3} />
      </svg>
      <div
        style={{
          position: "absolute",
          left: at[0] - r,
          top: at[1] - r,
          width: 2 * r,
          height: 2 * r,
          borderRadius: "50%",
          overflow: "hidden",
          background: "radial-gradient(circle at 35% 30%, #ffffff, #f1ece2 70%, #e3dccd)",
          border: `6px solid ${accent}`,
          boxShadow: "0 18px 40px rgba(0,0,0,0.35)",
          transform: `scale(${s})`,
        }}
      >
        <div style={{ position: "absolute", left: 2 * r * 0.13 + view.x, top: 2 * r * 0.13 + view.y }}>
          <PropView asset={asset} w={view.w} h={view.h} prefix={prefix} screen={screen} person={person} paper={paper} />
        </div>
      </div>
    </div>
  );
}

/** İçerikli ekranın çizimin boyundaki payı (balon kararı); ekranı bulunamayan nesnede undefined. */
function screenShareOf(asset: VectorAsset): number | undefined {
  const rect = screenFor(asset);
  if (!rect) return undefined;
  const vh = Number(/viewBox="([^"]*)"/.exec(asset.svg)![1]!.split(/[\s,]+/)[3]);
  return rect.h / vh;
}

/**
 * Balondaki çizimin kutusu (side × side alanına göre, px): fit verilirse çizimin ekranı o kenara sığacak kadar büyür ve
 * ortalanır; verilmezse ya da ekran bulunamazsa çizim kutunun kendisidir.
 */
export function screenView(asset: VectorAsset, fit: number | undefined, side: number): { x: number; y: number; w: number; h: number } {
  const rect = fit === undefined ? undefined : screenFor(asset);
  if (!rect) return { x: 0, y: 0, w: side, h: side };
  const [vx, vy, vw, vh] = /viewBox="([^"]*)"/.exec(asset.svg)![1]!.split(/[\s,]+/).map(Number) as [number, number, number, number];
  // Çizim kutuya "meet" ile oturur: kare kutuda ölçek kenarın en büyüğüne göre.
  const k = fit! / Math.max(rect.w, rect.h);
  const w = Math.max(vw, vh) * k;
  const [cx, cy] = [(w - vw * k) / 2 + (rect.x - vx + rect.w / 2) * k, (w - vh * k) / 2 + (rect.y - vy + rect.h / 2) * k];
  return { x: side / 2 - cx, y: side / 2 - cy, w, h: w };
}

/** Çekimin ışık havası: aynı palet bütün videoda göz yormasın (30 Eki geri bildirimi). */
const MOOD_GRADE: Record<VectorMood, CSSProperties> = {
  neutral: {},
  day: { background: "rgba(255,246,225,0.12)", mixBlendMode: "soft-light" },
  warm: { background: "linear-gradient(180deg, rgba(255,160,70,0.34), rgba(255,95,45,0.22))", mixBlendMode: "soft-light" },
  cool: { background: "linear-gradient(180deg, rgba(70,150,255,0.30), rgba(40,90,200,0.22))", mixBlendMode: "soft-light" },
  night: { background: "linear-gradient(180deg, rgba(8,20,60,0.55), rgba(15,25,55,0.40))", mixBlendMode: "multiply" },
  dramatic: { background: "radial-gradient(ellipse at center, rgba(140,30,50,0.10) 30%, rgba(30,0,10,0.55) 100%)", mixBlendMode: "multiply" },
};

export function VectorScene({
  visual,
  assets,
  palette,
  lineStyle = "outline",
  texture = "none",
  speech = [],
  ambience = "none",
  insets = true,
  typography,
  world = false,
  vertical = false,
}: {
  typography?: Typography;
  /** 3D sahne (world modu): oda, figürler ve eşya three.js ile, kamera hareket eder (world.ts). */
  world?: boolean;
  /** Yerel dikey (9:16) bölüm: sahne dikey yüksekliği doldurur. */
  vertical?: boolean;
  visual: Visual;
  assets: Assets;
  palette: string[];
  lineStyle?: LineStyle;
  /** Stil paketinin dokusu: sahnenin üstüne, yazıların altına. */
  texture?: Texture;
  /** Anlatımın kelime zamanları (bölüm başından, ms): konuşan karakterin ağzı bunlarla oynar. */
  speech?: WordTiming[];
  /** Atmosfer: konfeti, kıvılcım ve toz karakterlerin arkasında; yağmur, kar, sis ve ışık önde; hepsi yazıların altında. */
  ambience?: Visual["ambience"];
  /** Büyütme balonu (küçük resimde kapalı: başlıkla yarışmasın). */
  insets?: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  // Dudak senkronu: anlatımın kelime zamanlarından ağız şekilleri (bölüm başından ms); her kare o anın şekli.
  // Konuşma vurguları: baş, kaş ve el bunlara denk gelir (beats.ts).
  // Diyalogda her konuşanın kendi akışı var (yalnız kendi sözünde ağzı ve vurgusu oynar); tek anlatıcıda tek akış.
  const speakers = useMemo(() => speakersOf(speech), [speech]);
  const turns = useMemo(() => turnsOf(speech), [speech]);
  const tracks = useMemo(() => {
    const track = (words: WordTiming[]) => {
      const beats = speechBeats(words);
      return { cues: visemeCues(words), beats, strokes: armBeats(beats), phrases: beats.filter((b) => b.phrase) };
    };
    const own = (id: string) => track(speech.filter((w) => w.speaker === id));
    return new Map(speakers.length ? speakers.map((id) => [id, own(id)] as const) : [["", track(speech)] as const]);
  }, [speech, speakers]);
  const ms = ((visual.fromFrame + frame) / fps) * 1000;
  const voiceOf = (asset: string): Voice | undefined => {
    const track = speech.length ? tracks.get(speakers.length ? asset : "") : undefined;
    if (!track) return undefined;
    const stroke = strokeAt(track.strokes, ms);
    return { viseme: visemeAt(track.cues, ms), nod: pulseAt(track.beats, ms, BEAT.nod), brow: pulseAt(track.phrases, ms, BEAT.brow), stroke: stroke.k, strokeIndex: stroke.index };
  };
  const overlay = Boolean(visual.overlay);
  const dur = visual.durationInFrames / fps;
  // Sahnenin ilk çekiminde katmanlar sırayla belirir (entrance.ts).
  const vector = useMemo(() => withTalk(visualVector(visual, assets, fps)!, assets, speakers), [visual, assets, fps, speakers]);
  const dressing = visual.dressing;
  const model = useMemo(() => shotModel(vector, assets, lineStyle, width, height, overlay, dur, dressing, vertical), [vector, assets, lineStyle, width, height, overlay, dur, dressing, vertical]);
  // Bölünmüş ekranın iki yarısı ayrı çizilir; her biri kendi kadrajıyla kareyi kenara kadar doldurur.
  const panels = useMemo(() => {
    if (vector.dialogueLayout !== "split") return [];
    const boxes = splitPanels(width, height);
    return splitPanelSpecs(vector, assets).map((panel, i) => {
      const box = boxes[i]!;
      return { ...panel, box, model: shotModel(panel.spec, assets, lineStyle, box.w, box.h, false, dur, dressing, false, i as 0 | 1, panel.tallest) };
    });
  }, [vector, assets, lineStyle, width, height, dur, dressing]);
  const listening = (asset: string) => 1 - speakShare(turns, ms, asset);
  const shot = shotFrame(model, { shotId: visual.shotId, frame, fps, durationInFrames: visual.durationInFrames, speech: { voiceOf, turn: turnAt(turns, ms), listening, lone: speakers.length === 1 }, width, height, insets, overlay });
  const [c0 = "#1d2433", c1 = "#3a4a66", accent = "#ffd84d"] = palette;
  const grain = useMemo(() => textureLayer(texture, `${visual.shotId}-tex`), [texture, visual.shotId]);
  const paper = paperOf(texture, palette);
  // Paletin en açık rengi: içi boş makro nesnenin zemini (kâğıt rengi yoksa).
  const light = [...palette].sort((a, b) => lightness(b) - lightness(a))[0] ?? "#ffffff";
  // Yağmur ve kar odanın içine yağmaz (Ambience weatherIn).
  const weather = weatherIn(ambience, model.bg);
  if (panels.length === 2) {
    const turn = turnAt(turns, ms);
    const tall = height > width;
    // Ortadaki ayraç: koyu şerit, iki yanında ince açık çizgi.
    const line = "3px solid rgba(255,255,255,0.85)";
    const seam: CSSProperties = tall
      ? { left: 0, width, top: height / 2 - 7, height: 8, borderTop: line, borderBottom: line }
      : { top: 0, height, left: width / 2 - 7, width: 8, borderLeft: line, borderRight: line };
    return (
      <AbsoluteFill style={{ overflow: "hidden", background: c0 }}>
        {panels.map((panel, i) => {
          const { box, model: local } = panel;
          const name = `${visual.shotId}-panel-${i}`;
          // Her yarıdaki kişi ötekine bakar: dikeyde aşağı ya da yukarı, yatayda yana.
          const gaze = tall ? { panelGaze: 0, panelGazeY: i === 0 ? 1 : -1 } : { panelGaze: i === 0 ? 1 : -1 };
          const p = shotFrame(local, { shotId: name, frame, fps, durationInFrames: visual.durationInFrames,
            speech: { voiceOf, turn, listening, lone: false, ...gaze }, width: box.w, height: box.h, insets, overlay: false });
          return (
            <div key={panel.person} data-panel={i} style={{ position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h, overflow: "hidden" }}>
              <ShotStage {...local} {...p} world={world} typography={typography} craft={styleCraftOf(visual.stylePack)} visual={{ ...visual, shotId: name }} {...{ lineStyle, grain, texture, paper, light, c0, c1, accent }} width={box.w} height={box.h} ambience={weather} />
            </div>
          );
        })}
        <div data-seam style={{ position: "absolute", background: "#12141c", boxSizing: "content-box", ...seam }} />
      </AbsoluteFill>
    );
  }
  return <ShotStage {...model} {...shot} world={world} typography={typography} craft={styleCraftOf(visual.stylePack)} {...{ visual, lineStyle, grain, texture, paper, light, c0, c1, accent, width, height }} ambience={weather} />;
}

/** Çekimin kareden bağımsız kurgusu: temizlenmiş varlıklar, yerleşim ve son kamera (render ve denetim aynı sonucu görür). */
export interface ShotModel {
  spec: VectorShot;
  /** Diyalog yerleşimi: ekran pikselinde güvenli alan, öğe alanı ve kişi yerleri. */
  dialogue?: DialogueFrame;
  safe: Assets;
  placed: PlacedLayer[];
  bg?: VectorAsset;
  /** Geniş çekimde kadrajda kalması gerekenler (kişiler ve küçük nesneler; sahneye giren hariç). */
  keep: PlacedLayer[];
  cam: VectorShot["camera"];
  centre: boolean;
  /** Yakın çekimin öznesi olan nesnenin katmanı (closeUpCamera); okunur boya gelemediyse balon ona açılır. */
  subject?: number;
  /** Dikey kadrajda sahnenin ölçeği. */
  fit: number;
  /** Yönetmen planında kodun düzelttiği ya da düşürdüğü jestler (staging.ts); denetim bunları bildirir. */
  problems: StagingProblem[];
  /** Figüranlar (crowd.tsx): z'si bundan küçük katmanlar onların arkasında çizilir. */
  crowd?: { figures: CrowdFigure[]; z: number; floorY: number };
  /** Makro ek çekimin nesnesi (katman indeksi): yakın çekimde okunur boya gelemeyen anlatılan nesne (macroOf). */
  macro?: number;
  /** Set eşyası olmayan katmanlar (shotModel dressing): jestler hedefini, yüzeyini ve panosunu bunlardan seçer. */
  framing: PlacedLayer[];
  /** Klavye başında yazan kişi → önündeki klavyeli cihaz ve masanın üstü (keysOver): eller cihazın önünde çizilir. */
  keys?: Map<number, { device: number; top: number }>;
}

/**
 * Klavyedeki eller (28 Kas; inceleme: "both hands are hidden behind the laptop", "no hands on the keys"; inceleme
 * karesinde yazan 71 kişinin 33'ünün elleri önlerindeki bir şeyin ardındaydı, 12'sinde dizüstünün: kişi masanın ardında,
 * dizüstü masanın üstünde ondan önde çizilir, eller klavye bandında ama cihazın arkasında; şimdi 21). Yazan kişinin (iskeletli SVG; 3D figür değil) önünde çizilen,
 * bir yüzeyde duran klavyeli cihaz (KEYBOARD_NAME) ellerinin önündeyse (cihazın yarı genişliği
 * artı kişinin genişliğinin hands'i kadar yanda): yazarken ön kolları ve elleri cihazdan hemen sonra yeniden çizilir,
 * masanın üstünden aşağısı kırpılır (kollar masanın önüne taşmaz); asıl çizimdeki ön kollar o sırada gizlenir (iki kez
 * çizilmez, girişte saydamlık katlanmaz).
 */
export const KEYS_OVER = { hands: 0.15 } as const;
export function keysOver(spec: VectorShot, placed: PlacedLayer[], safe: Assets): Map<number, { device: number; top: number }> {
  const out = new Map<number, { device: number; top: number }>();
  const asset = (i: number) => safe[spec.layers[i]!.asset]!;
  for (const p of placed) {
    const a = asset(p.index);
    if (a.kind !== "character" || a.meta.figure || !spec.layers[p.index]!.anims.some((x) => x.type === "typing")) continue;
    const device = placed
      .filter((o) => o.z > p.z && o.on !== undefined && KEYBOARD_NAME.test(spec.layers[o.index]!.asset) && Math.abs(o.x - p.x) <= o.width / 2 + p.width * KEYS_OVER.hands)
      .sort((x, y) => Math.abs(x.x - p.x) - Math.abs(y.x - p.x))[0];
    if (!device) continue;
    const base = placed.find((o) => o.index === device.on)!;
    out.set(p.index, { device: device.index, top: workTopOf(base, asset(base.index)) ?? device.y });
  }
  return out;
}

/**
 * Makro ek çekim (5 Kas; kullanıcı kararı: nesneler sahnede gerçek boyunda kalır, ama yakın çekimde okunmuyorsa kamera
 * "dibine girer"). Nvidia incelemesi: 76 çekimin 46'sında "anlatılan nesne minik" (3 cm'lik çip, 9,5 cm'lik zarf, 18 cm'lik
 * DGX-1; kişinin başı kadrajda kalınca kamera onları büyütemiyor), büyütme balonu "nesneyi yalnız balon gösteriyor",
 * "aynı nesneyi tekrar ediyor" diye yetersiz bulunuyordu. Yönetmen yakın çekim istemiş (zoom ≥ CLOSE_UP.zoom) ve
 * odağını nesneye koymuşsa (odak nesneye her yüzden en az focus kat daha yakın; kişinin tepkisini anlatan çekimde odak
 * yüzdedir: "kahve başında sohbet eden üç kurucu"da fincan öne çıkıp kişiler bulanıklaşıyordu) ve yakın çekimin öznesi
 * olan nesne çekim sonunda √alanıyla kare yüksekliğinin below'undan küçükse: nesnenin girişi bittikten (en erken start sn)
 * sonra sec sn içinde arka plan blur px bulanıklaşır ve dim kadar kararır (netlik nesneye çekilir), nesne sahnedeki
 * yerinden büyüyerek karenin ortasına (y) gelir, √alanı target olur (en çok maxW × maxH). Balon açılmaz. Nesnenin girişi
 * çekimin late kesrinden sonra bitiyorsa makro yok (açılacak zaman kalmaz; inceleme karesi de ondan önce alınır). Nesne
 * bir yüzeyde duruyorsa yüzeyin aynı büyütmedeki çizimi altında görünür: nesnenin iki yanında genişliğinin spread katı,
 * altında boyunun under katı, kenarları sahneye karışarak (5 Kas inceleme: makro çekimlerde "dizüstü küçük, ortada
 * havada süzülüyor"; target 0,45'ten büyüdü).
 */
export const MACRO = { below: 0.25, target: 0.6, focus: 0.8, torso: 0.3, late: 0.6, start: 0.3, sec: 0.7, blur: 10, dim: 0.25, y: 0.52, maxW: 0.72, maxH: 0.66, spread: 0.95, under: 0.4 } as const;

const bottoms = new WeakMap<VectorAsset, ReturnType<typeof drawnBottom> | null>();

/** Çizimin w × h kutuda ("meet") görünen tabanının kutu yüksekliğine oranı (drawnBottom; ölçülemezse 1). */
export function baseShare(asset: VectorAsset, w: number, h: number): number {
  let b = bottoms.get(asset);
  if (b === undefined) bottoms.set(asset, (b = drawnBottom(asset.svg) ?? null));
  if (!b) return 1;
  const [, vy, vw, vh] = b.vb;
  const k = Math.min(w / vw, h / vh);
  return Math.min(1, ((h - vh * k) / 2 + (b.bottom - vy) * k) / h);
}

/** Katmanın giriş animasyonları: makro nesne girişini bitirmeden açılmaz. */
const ENTRANCE_ANIMS = new Set<VectorAnimType>(["fade_in", "pop", "slide_in", "draw_on"]);

/** Makro ek çekimin nesnesi: yakın çekimin okunur boya gelemeyen öznesi (ya da anlatılan nesnesi); yoksa undefined. */
export function macroOf(
  spec: VectorShot,
  placed: PlacedLayer[],
  cam: VectorShot["camera"],
  centre: boolean,
  subject: number | undefined,
  isProp: (i: number) => boolean,
  isPerson: (i: number) => boolean,
): number | undefined {
  const asked = spec.camera;
  if (Math.max(asked.zoomFrom, asked.zoomTo) < CLOSE_UP.zoom || spec.math || spec.crowd) return undefined;
  const index = subject ?? spec.key;
  const pl = placed.find((p) => p.index === index);
  if (!pl || !isProp(pl.index) || spec.layers.some((l) => l.on === pl.index)) return undefined;
  if (spec.layers[pl.index]!.anims.some((a) => ENTRANCE_ANIMS.has(a.type) && a.end > MACRO.late)) return undefined;
  // Yönetmenin odağı nesnede mi (yüzün ortası kutunun tepesinden boyun ~%12'si aşağıda).
  const [fx, fy] = [asked.focusX ?? W / 2, asked.focusY ?? H / 2];
  const toObject = Math.hypot(pl.x - fx, pl.y - pl.height / 2 - fy);
  const people = placed.filter((p) => isPerson(p.index));
  const toFaces = people.map((p) => Math.hypot(p.x - fx, p.y - p.height * 0.88 - fy));
  if (toFaces.some((d) => toObject >= d * MACRO.focus)) return undefined;
  // Kadrajda üst gövdesi (yüzünden beline) görünen biri varsa makro yok: arka plan bulanıklaşıp nesne ortaya büyüyünce o
  // kişi (tutan, gösteren, reddeden) silik bir gölgeye döner ya da nesnenin arkasında kalır (7 Kas: makrolu 16 incelenmiş
  // çekimin 16'sında "kişi bulanık, görünmüyor, nesne havada" notu, ortalama 4.19 / makrosuzlar 4.85; birinde yüzler
  // kadraj dışındaydı, eller masada). Nesne yakın çekimde okunmuyorsa büyütme balonu açılır; o yüzleri örtmeyen yeri seçer.
  const seen = (p: PlacedLayer) => [0, 1].some((k) => {
    const v = viewAt(cam, k, centre);
    const [x0, x1, y0, y1] = [p.x - p.width * MACRO.torso, p.x + p.width * MACRO.torso, p.y - p.height * 0.95, p.y - p.height * 0.5];
    return x1 > v.x0 && x0 < v.x0 + v.w && y1 > v.y0 && y0 < v.y0 + v.h;
  });
  if (people.some(seen)) return undefined;
  const side = Math.sqrt(pl.width * pl.height) * cameraAt(cam, 1, centre).scale;
  return side < MACRO.below * H ? pl.index : undefined;
}

/** Katman sahneye giriyor ya da yer değiştiriyor (yürüme, kayma, taşınma). */
const movingLayer = (spec: VectorShot, i: number) => spec.layers[i]!.anims.some((a) => a.type === "walk" || (a.type === "slide_in" && !isMaterialEntrance(a)) || a.type === "move");

/**
 * Çekimin kurgusu (kareden bağımsız): temizlenmiş varlıklar, sahnelenmiş plan, yerleşim ve kamera. Render (VectorScene)
 * ve denetim (lint.ts) aynısını kullanır. dur: çekim süresi (sn).
 */
/** Tezgâhın ardında yükselen kişinin yüzünü tezgâhın çizimi bundan fazla örtüyorsa step px adımlarla (en çok steps) kayar. */
export const COUNTER = { clear: 0.15, step: 15, steps: 30, note: "tezgâhın bir parçası yüzünü örtüyordu, yana kaydı" } as const;

/**
 * Tezgâhın ardında yükselen kişi (resolveLayout, FURNITURE.lifted) yüzü tezgâhın çiziminin bir parçasının ardında
 * kalıyorsa (5 Kas, Yapay zekâ s2-sh5: danışma masasının tabelasını taşıyan orta direk robotun yüzünü ikiye bölüyordu;
 * yerleşim yalnız eşyanın kutusunu bilir) tezgâh boyunca yüzü açan en yakın yere kayar; ayakları yine tezgâhın ardında
 * kalır. Çizimin dolu yerleri gridFor'dan.
 */
function clearOfCounters(placed: PlacedLayer[], spec: VectorShot, assets: Assets): PlacedLayer[] {
  for (const q of placed) {
    if (!q.fixes.includes(FURNITURE.lifted)) continue;
    const layer = spec.layers[q.index]!;
    const still: Motion = { tr: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, flip: layer.flip, squash: 1 };
    const face = (x: number) => boxOf(faceCorners(assets[layer.asset]!).map((c) => rigToCanvas({ ...q, x }, layer, still, c)));
    const front = placed.flatMap((o) => {
      const g = o.z > q.z && o.grounded ? gridFor(assets[spec.layers[o.index]!.asset]!) : undefined;
      return g ? [{ o, g }] : [];
    });
    const covered = (x: number) => Math.max(0, ...front.map(({ o, g }) => coverIn(g, { x: o.x - o.width / 2, y: o.y - o.height, w: o.width, h: o.height }, spec.layers[o.index]!.flip, face(x))));
    if (covered(q.x) <= COUNTER.clear) continue;
    const behind = (x: number) => front.some(({ o }) => Math.abs(o.x - x) + q.width * 0.3 <= o.width / 2);
    const x = Array.from({ length: COUNTER.steps * 2 }, (_, n) => q.x + (n % 2 ? 1 : -1) * COUNTER.step * Math.ceil((n + 1) / 2)).find(
      (x) => x - q.width / 2 >= 0 && x + q.width / 2 <= W && behind(x) && covered(x) <= COUNTER.clear,
    );
    if (x === undefined) continue;
    q.x = x;
    q.fixes.push(COUNTER.note);
  }
  return placed;
}

/**
 * Diyalog çekiminin sahnesi: tam öğe karesinde yalnız oda kalır; öteki yerleşimlerde kişiler yürümez ve bir şeyin
 * üstünde oturmaz (yerlerini yerleşim verir).
 */
function dialogueStage(spec: VectorShot, isPerson: (asset: string) => boolean): VectorShot {
  if (spec.dialogueLayout === "full_element")
    return { ...spec, layers: [], texts: [], effects: undefined, three: undefined, math: undefined, crowd: undefined, key: undefined, callout: undefined, camera: { zoomFrom: 1, zoomTo: 1, panX: 0 } };
  // Eşya iskeletin sağ elinde durur (aynalanmamış kişide ekranın sağı): soldaki kişi tuttuğunu yanındakinin yüzüne
  // uzatıyordu (26 Ara, "Boş Demlik": demlik June'un yüzünde). Uçtaki kişi eşyayı dışta tutacak yöne döner.
  const people = spec.layers.flatMap((layer, i) => (isPerson(layer.asset) ? [i] : [])).sort((a, b) => spec.layers[a]!.x - spec.layers[b]!.x || a - b);
  const facing = (i: number, flip: boolean) => {
    if (people.length < 2 || !spec.layers.some((layer) => layer.heldBy === i)) return flip;
    if (i === people[0]) return true;
    return i === people.at(-1) ? false : flip;
  };
  return {
    ...spec,
    layers: spec.layers.map((layer, i) =>
      isPerson(layer.asset) ? { ...layer, flip: facing(i, layer.flip), on: undefined, anims: layer.anims.filter((a) => a.type !== "walk" && a.type !== "move") } : layer),
  };
}

/** Yerleşimin kamerası: sabit, zemin çizgisi yerinde kalacak biçimde yaklaşır. */
function dialogueCamera(frame: DialogueFrame, floorY: number): VectorShot["camera"] {
  return { zoomFrom: frame.zoom, zoomTo: frame.zoom, panX: 0, focusX: W / 2, focusY: floorY };
}

/** Diyalogda nesnenin kare kenarından boşluğu (görünen genişliğin payı), kişinin örttüğü orta payı ve yüz kutusunun dışındaki saç. */
const DIALOGUE_PROPS = { margin: 0.02, body: 0.6, hair: 0.18 } as const;

/**
 * Kişiler yerleşimin yuvalarına gider, nesneler ise yönetmenin 16:9 koordinatında kalır: dikey karede anlatılan eşya
 * kadrajın dışında ya da bir gövdenin arkasında kalıyordu (26 Ara, "Boş Demlik": demlik karenin tamamen dışında, leke ve
 * kupa konuşanın arkasında; yeniden planlar da düzeltemiyordu). Böyle bir eşya, üstünde durduğu mobilya ve yanındakilerle
 * birlikte görünen en yakın boşluğa yatay kayar. Büyük başlı çizimde baş gövde payından geniştir: baş hizasındaki
 * eşya için dolu alan ölçülen baş kutusudur (26 Ara, "Kaktüs": anlatılan kaktüs saçın arkasında kaldı). Hepsi birlikte
 * sığmıyorsa anlatılan eşyaya (key) yer açılır, ötekiler onunla kayar; o da yoksa yalnız karenin içine alınır. Kareden
 * geniş bir tezgâhta yerleşimi üstündekiler belirler. Elde tutulanlar kişiyle gider, set eşyası odanın parçasıdır.
 */
function keepPropsInView(placed: readonly PlacedLayer[], people: readonly PlacedLayer[], heads: readonly Box[], view: readonly [number, number], key: number | undefined, fixed: (pl: PlacedLayer) => boolean): void {
  const byIndex = new Map(placed.map((pl) => [pl.index, pl]));
  const rootOf = (pl: PlacedLayer): PlacedLayer => {
    const base = pl.on === undefined ? undefined : byIndex.get(pl.on);
    return base ? rootOf(base) : pl;
  };
  const groups = new Map<PlacedLayer, PlacedLayer[]>();
  for (const pl of placed) {
    const root = rootOf(pl);
    if (pl.heldBy !== undefined || fixed(pl) || people.includes(root)) continue;
    groups.set(root, [...(groups.get(root) ?? []), pl]);
  }
  const margin = (view[1] - view[0]) * DIALOGUE_PROPS.margin;
  const [lo, hi] = [view[0] + margin, view[1] - margin];
  const taken: [number, number][] = [];
  /** top–bottom yüksekliğinde kişilerin kapattığı yatay aralıklar (gövde; baş hizasında başın tamamı). */
  const blocked = (top: number, bottom: number) => people.flatMap((pl, i): [number, number][] => {
    if (bottom <= pl.y - pl.height || top >= pl.y) return [];
    const half = (pl.width * DIALOGUE_PROPS.body) / 2;
    const head = heads[i]!;
    const level = bottom > head.y && top < head.y + head.h;
    return [[Math.min(pl.x - half, level ? head.x : pl.x), Math.max(pl.x + half, level ? head.x + head.w : pl.x)]];
  });
  const span = (pl: PlacedLayer, move = 0): [number, number] => [pl.x + move - pl.width / 2, pl.x + move + pl.width / 2];
  /** move kadar kayınca eşya bütün olarak karede ve merkezi kimsenin arkasında değil. */
  const seen = (pl: PlacedLayer, move: number): boolean => {
    const [a, b] = span(pl, move);
    return a >= view[0] && b <= view[1] && !blocked(pl.y - pl.height, pl.y).some(([p, q]) => pl.x + move > p && pl.x + move < q);
  };
  for (const [root, members] of groups) {
    // Anlatılan eşya üstte duranlardır; tek başına duranda kendisi.
    const items = members.length > 1 ? members.filter((pl) => pl !== root) : members;
    /** Verilen eşyalar için merkez, yeni yeri ve bir boşluğa sığıp sığmadığı; kareden geniş olan yerinde kalır. */
    const room = (some: readonly PlacedLayer[], also: readonly (readonly [number, number])[] = []) => {
      const left = Math.min(...some.map((pl) => pl.x - pl.width / 2));
      const right = Math.max(...some.map((pl) => pl.x + pl.width / 2));
      const top = Math.min(...some.map((pl) => pl.y - pl.height));
      const bottom = Math.max(...some.map((pl) => pl.y));
      const wide = right - left;
      if (wide > hi - lo) return undefined;
      const centre = (left + right) / 2;
      const bodies = blocked(top, bottom);
      let target = centre;
      let fits = true;
      if (left < lo || right > hi || bodies.some(([a, b]) => centre > a && centre < b) || also.some(([a, b]) => left < b && right > a)) {
        const gaps: [number, number][] = [];
        let from = lo;
        for (const [a, b] of [...bodies, ...taken, ...also].sort((p, q) => p[0] - q[0])) {
          gaps.push([from, Math.min(a, hi)]);
          from = Math.max(from, b);
        }
        gaps.push([from, hi]);
        const spots = gaps.filter(([a, b]) => b - a >= wide).map(([a, b]) => clampTo(centre, a + wide / 2, b - wide / 2));
        spots.sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre));
        fits = spots.length > 0;
        target = spots[0] ?? clampTo(centre, lo + wide / 2, hi - wide / 2);
      }
      return { left, right, centre, target, fits };
    };
    const spot = room(items);
    // Kareden geniş tek nesne (tezgâh, duvar boyu dolap) olduğu gibi kalır.
    const move = spot ? spot.target - spot.centre : 0;
    const next = new Map(members.map((pl) => [pl, pl.x + move]));
    // Birlikte sığmıyorlarsa yalnız anlatılan eşya, ötekilerin yanında tabanın üstünde bir boşluğa gider.
    const lead = items.find((pl) => pl.index === key);
    if (spot?.fits !== true && lead && items.length > 1 && !items.some((pl) => pl.on === lead.index)) {
      const [from, to] = span(root, move);
      const others = items.filter((pl) => pl !== lead).map((pl) => span(pl, move));
      const own = room([lead], [...others, [lo, from], [to, hi]]);
      if (own?.fits) next.set(lead, own.target);
    }
    // Görünen bir eşyayı kare dışına ya da birinin arkasına itecek kaydırma yapılmaz.
    if (!items.some((pl) => seen(pl, 0) && !seen(pl, next.get(pl)! - pl.x))) for (const pl of members) pl.x = next.get(pl)!;
    if (spot) taken.push(...items.map((pl) => span(pl)));
  }
}

/**
 * Bölünmüş panelde tutulan eşya ya bütün görünür ya hiç: ayraca ya da kenara taşan eşya çıkarılır (26 Ara, "Boş
 * Demlik": demliğin yalnız kapağı görünüyordu), eli de boş sayılır. Kaldırarak gösterilen (show) eşya kalır.
 */
function wholeHeld(placed: PlacedLayer[], spec: VectorShot, seen: Box, cam: VectorShot["camera"], width: number, height: number): PlacedLayer[] {
  const scale = Math.max(width / W, height / H);
  const { tx, ty, scale: zoom } = cameraAt(cam, 0, false);
  const x = (v: number) => (v * zoom + tx) * scale + (width - W * scale) / 2;
  const y = (v: number) => (v * zoom + ty) * scale + (height - H * scale) / 2;
  // Çizilen yer yerleşim koordinatı değil, tutanın elidir.
  const drawn = heldFraming(placed, spec.layers);
  return placed.filter((pl, i) => {
    if (pl.heldBy === undefined || spec.layers[pl.heldBy]!.anims.some((a) => a.type === "show")) return true;
    const o = drawn[i]!;
    return x(o.x - o.width / 2) >= seen.x && x(o.x + o.width / 2) <= seen.x + seen.w && y(o.y - o.height) >= seen.y && y(o.y) <= seen.y + seen.h;
  });
}

/** Ayak tabanının çizim kutusunun altından payı ve karenin ayakları gösterdiği en az görünen pay (placeInSlot). */
const FEET = { sole: 0.04, cut: 0.015 } as const;

/**
 * Kişileri yerleşimin yuvalarına koyar (soldan sağa yönetmenin sırasıyla): baş tepesi ve kalça ekrandaki yerlerine gelir,
 * tuttukları nesne onlarla büyür. Yüzü örtecek nesne kişilerin arkasına geçer; yakın ve öğeli yerleşimde bütün nesneler.
 *
 * Boyları (meta.realHeight) farklıysa her yuvada önce en uzun kişinin yeri hesaplanır: öbürü onun boyuna oranla kısalır ve
 * aynı zemine basar (üçlü üçgende her yuva kendi derinliğini korur). Yüz kuralı orandan önce gelir: baş yuvanın baş
 * sınırını aşmaz, çene faceFloor'un altına inmez. tallest: panelde öteki yarıdaki kişiyle karşılaştırmak için. Üst üste
 * panellerde boy farkı uygulanmaz: paneller ayrı kadrajdır ve ortak zemin çizgisi yoktur, iki yarıdaki kişi aynı boydadır.
 */
function arrangeDialogue(placed: PlacedLayer[], spec: VectorShot, safe: Assets, frame: DialogueFrame, cam: VectorShot["camera"], width: number, height: number, dressing: readonly string[], tallest?: VectorAsset): void {
  const people = placed
    .filter((pl) => safe[spec.layers[pl.index]!.asset]?.kind === "character")
    .sort((a, b) => spec.layers[a.index]!.x - spec.layers[b.index]!.x || a.index - b.index);
  if (!people.length) return;
  const slots = frame.slots(people.length);
  const scale = Math.max(width / W, height / H);
  const { tx, ty, scale: zoom } = cameraAt(cam, 0, false);
  const base = Math.max(...people.map((pl) => pl.z));
  const heads: Box[] = [];
  const stacked = frame.panel && width > height;
  const assetOf = (pl: PlacedLayer) => safe[spec.layers[pl.index]!.asset]!;
  const longest = tallestOf([...people.map(assetOf), ...(tallest ? [tallest] : [])]);
  const uneven = !stacked && [...people.map(assetOf), longest].some((a) => realHeightOf(a) !== realHeightOf(longest));
  /** Çizimin yuvadaki yeri (baş tepesi ve kalça). */
  const fit = (asset: VectorAsset, slot: DialogueSlot) => {
    const rig = rigFor(asset);
    const { head } = faceFor(asset);
    return placeInSlot(slot, { top: head.y / rig.height, hip: rig.pivots.body[1] / rig.height, head: (head.w / rig.width) * (asset.width / asset.height) }, height);
  };
  people.forEach((pl, i) => {
    const asset = safe[spec.layers[pl.index]!.asset]!;
    const rig = rigFor(asset);
    const { head } = faceFor(asset);
    const slot = slots[Math.min(i, slots.length - 1)]!;
    let at = fit(asset, slot);
    if (uneven) {
      const ref = fit(longest, slot);
      const scaled = Math.min(ref.height * (realHeightOf(asset) / realHeightOf(longest)), slot.maxHead / ((head.w / rig.width) * (asset.width / asset.height)));
      // Çene zeminden (1 - çene payı) × boy kadar yukarıdadır: sınırın altına inecekse boy orana rağmen büyür.
      const chin = faceFor(asset).chin[1] / rig.height;
      const tall = Math.max(scaled, Math.min(ref.height, (ref.y - frame.faceFloor) / (1 - chin)));
      // Kare en uzunun ayaklarını gösteriyorsa (kutusunun altı az taşar) kısanın tabanı da aynı çizgiye gelir: kutu altları
      // eşit kalsa kısanın ayağı karenin birkaç piksel altında, bileğinden kesilirdi.
      const feet = ref.y > height && ref.y - height < (1 - FEET.sole - FEET.cut) * ref.height;
      at = { ...ref, y: feet ? ref.y - FEET.sole * (ref.height - tall) : ref.y, height: tall };
    }
    const x = ((at.x - (width - W * scale) / 2) / scale - tx) / zoom;
    const y = ((at.y - (height - H * scale) / 2) / scale - ty) / zoom;
    const grow = at.height / (scale * zoom) / pl.height;
    const from = { x: pl.x, y: pl.y };
    const z = base + (slot.front ? 0.001 : 0);
    Object.assign(pl, { x, y, width: pl.width * grow, height: pl.height * grow, scale: pl.scale * grow, z, sitting: false, fixes: [] });
    for (const held of placed.filter((o) => o.heldBy === pl.index))
      Object.assign(held, { x: x + (held.x - from.x) * grow, y: y + (held.y - from.y) * grow, width: held.width * grow, height: held.height * grow, z: z + 0.0005 });
    const w = (head.w / rig.width) * pl.width;
    heads.push({ x: x - w / 2, y: y - pl.height + (head.y / rig.height) * pl.height, w, h: (head.h / rig.height) * pl.height });
  });
  const view = [0, width].map((screen) => ((screen - (width - W * scale) / 2) / scale - tx) / zoom) as [number, number];
  // Dışa tutulan eşya kare kenarında kesiliyorsa kişi onunla içeri kayar; başı komşusununkine binmeyecek, komşu yoksa
  // saçıyla karenin içinde kalacak kadar (26 Ara, "Kaktüs": tek konuşan demlik sığsın diye kenara kayıp kesiliyordu).
  const drawn = heldFraming(placed, spec.layers);
  people.forEach((pl, i) => {
    const held = drawn.filter((o) => o.heldBy === pl.index);
    if (!held.length) return;
    const left = view[0] - Math.min(...held.map((o) => o.x - o.width / 2));
    const right = Math.max(...held.map((o) => o.x + o.width / 2)) - view[1];
    const head = heads[i]!;
    const gap = (a?: Box, b?: Box) => (a && b ? Math.max(0, b.x - a.x - a.w * (1 + DIALOGUE_PROPS.hair)) : Infinity);
    const edge = (space: number) => Math.max(0, space - (head.w * DIALOGUE_PROPS.hair) / 2);
    const dx = left > 0 ? Math.min(left, gap(head, heads[i + 1]), edge(view[1] - head.x - head.w)) : right > 0 ? -Math.min(right, gap(heads[i - 1], head), edge(head.x - view[0])) : 0;
    for (const o of placed.filter((o) => o === pl || o.heldBy === pl.index)) o.x += dx;
    head.x += dx;
  });
  keepPropsInView(placed, people, heads, view, spec.key, (pl) => dressing.includes(spec.layers[pl.index]!.asset));
  const wide = frame.layout === "wide" || frame.layout === "split";
  for (const pl of placed) {
    if (pl.heldBy !== undefined || people.includes(pl) || pl.z < base) continue;
    const box = { x: pl.x - pl.width / 2, y: pl.y - pl.height, w: pl.width, h: pl.height };
    if (!wide || heads.some((h) => overlap(box, h) > 0)) pl.z = base - 0.001;
  }
  placed.sort((a, b) => a.z - b.z || a.index - b.index);
}

/**
 * dressing: koddan eklenen set eşyalarının varlık kimlikleri (TimelineVisual.dressing). Odanın parçasıdırlar: kadraj onlarsız
 * kurulur (geniş çekimin içeriğe yaklaşması, kadrajda kalacaklar, yakın çekimin çerçevesi), kesilebilirler.
 */
export function shotModel(
  vector: VectorShot,
  assets: Assets,
  lineStyle: LineStyle,
  width: number,
  height: number,
  overlay: boolean,
  dur: number,
  dressing: readonly string[] = [],
  vertical = false,
  panel?: 0 | 1,
  /** Panelde: çekimin en uzun kişisi (splitPanelSpecs); kişi ona oranla çizilir. */
  tallest?: VectorAsset,
): ShotModel {
  // Eski planlarda aynı karakterin kopyaları olabilir; render'da da tek kalır.
  const unique = uniqueCharacters(vector, (id) => assets[id]?.kind === "character");
  const room = unique.elementRoom ? unique.layers.filter((l) => assets[l.asset]?.kind === "character").length : undefined;
  const dialogue = unique.dialogueLayout ? dialogueFrame(unique.dialogueLayout, width, height, panel, room) : undefined;
  const stage = dialogue ? dialogueStage(unique, (id) => assets[id]?.kind === "character") : unique;
  // Varlıklar üretimde temizlenir; gömmeden önce bir kez daha (savunma derinliği).
  const safe: Assets = Object.fromEntries(
    Object.entries(assets).flatMap(([id, a]) => {
      // Arka plan da dahil bütün varlıklar aynı çizgi stiline getirilir; gerçek veriden üretilenler (harita, bayrak) hariç.
      // Bozuk tek varlık bütün vektör çekimlerini düşürmesin: o varlık atlanır.
      try {
        const svg = a.meta.exact ? sanitizeSvg(a.svg) : applyLineStyle(sanitizeSvg(a.svg), lineStyle);
        // Mobilyanın tablası çizimden ölçülür (layout tableTop: verilen yüzey çoğu kez tablanın altındaydı).
        const meta = a.kind === "prop" && a.meta.surface !== undefined ? { ...a.meta, top: tableTopOf(a) } : a.meta;
        return [[id, { ...a, svg, meta }]];
      } catch {
        return [];
      }
    }),
  );
  // Boş konuşma balonu nesnesi atılır (balonu kod çizer); sahne yeniden planlanır.
  const bubbled = dropEmptyBubbles(stage, safe);
  // Yönetmen planının saçma jestleri: elde tutma yerleşimi değiştirdiği için önce; işaret ve iş jesti yerleşimden sonra.
  const before = stageBefore(bubbled.spec, safe, dur);
  const laid = clearOfCounters(resolveLayout(before.spec, safe), before.spec, safe);
  // Diyalogda kameranın ve kişilerin yeri yerleşimden gelir: yönetmenin koordinatı yalnız sırayı belirler.
  const fixed = dialogue ? dialogueCamera(dialogue, floorYOf(before.spec, safe)) : undefined;
  if (dialogue && fixed) arrangeDialogue(laid, before.spec, safe, dialogue, fixed, width, height, dressing, tallest);
  const placed = dialogue?.seen && fixed ? wholeHeld(laid, before.spec, dialogue.seen, fixed, width, height) : laid;
  // Set eşyası odanın parçası: kadraja, jestin hedefine (işaret), iş yüzeyine ya da panoya sayılmaz.
  const framing = placed.filter((pl) => !dressing.includes(before.spec.layers[pl.index]!.asset));
  const tops = (o: PlacedLayer) => workTopOf(o, safe[before.spec.layers[o.index]!.asset]);
  const writable = (o: PlacedLayer) => isWritable(before.spec.layers[o.index]!.asset, safe[before.spec.layers[o.index]!.asset]);
  const after = stageAfter(before.spec, framing, safe, (i) => focusOf(before.spec, framing, i, (j) => safe[before.spec.layers[j]!.asset]?.kind, tops, writable).aim !== undefined, dur);
  const spec = after.spec;
  const problems = [...bubbled.problems, ...before.problems, ...after.problems];
  const bg = spec.background ? safe[spec.background] : undefined;
  // Figüranlar kadronun arkasında; arkalarında kalan katmanları (duvardakiler, odanın dibindekiler) örtmezler. Tohum oda ve
  // tarif: aynı odada art arda gelen çekimlerde aynı seyirci oturur.
  const crowd = spec.crowd
    ? (() => {
        const z = crowdZ(spec.crowd);
        const floorY = floorYOf(spec, safe);
        const behind = placed.filter((pl) => pl.z < z).map((pl) => ({ l: pl.x - pl.width / 2, r: pl.x + pl.width / 2, t: pl.y - pl.height, b: pl.y }));
        return { figures: crowdFigures(spec.crowd, `${spec.background ?? ""}-${JSON.stringify(spec.crowd)}`, floorY, behind), z, floorY };
      })()
    : undefined;
  const moving = (i: number) => movingLayer(spec, i);
  // Geniş çekimde kadrajda kalacaklar: karakterler ve sahnedeki küçük nesneler (yerde, elde, masada, duvarda ya da havada);
  // sahneye giren (yürüyen, kayan) ve set eşyası hariç. 5 Kas: duvar ve hava nesneleri sayılmıyordu; mevcut çekimlerde 38'i
  // (takvim, saat, pano, tabela, web sayfası) inceleme anında kadraj kenarında kesikti, notu olanların %64'ünde inceleme de
  // "kesik" diyordu.
  const keep = framing.filter((pl) => {
    const layer = spec.layers[pl.index]!;
    if (moving(pl.index)) return false;
    return safe[layer.asset]!.kind === "character" || pl.width < W * 0.4;
  });
  const { cam, centre, subject } = ((): { cam: VectorShot["camera"]; centre: boolean; subject?: number } => {
    if (fixed) return { cam: fixed, centre: false };
    const isPerson = (pl: PlacedLayer) => safe[spec.layers[pl.index]!.asset]!.kind === "character";
    const held = heldFraming(framing, spec.layers);
    const close = closeUpCamera(spec.camera, held, Boolean(bg?.meta.exact), (pl) => !isPerson(pl), (pl) => isPerson(pl) && !moving(pl.index), spec.key);
    if (bg?.meta.exact) return close;
    // Yerinde duranların yüzleri (dinlenme pozunda): kadrajın kenarında yarım kalmasın (faceSafe).
    const neutral = (pl: PlacedLayer): Motion => ({ tr: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, flip: spec.layers[pl.index]!.flip, squash: 1 });
    const still = placed.filter((pl) => isPerson(pl) && !moving(pl.index));
    const faces = still.map((pl) => boxOf(faceCorners(safe[spec.layers[pl.index]!.asset]!).map((c) => rigToCanvas(pl, spec.layers[pl.index]!, neutral(pl), c))));
    const bodies = still.map((pl) => ({ x: pl.x - pl.width / 2, y: pl.y - pl.height, w: pl.width, h: pl.height }));
    // Yerinde duran küçük nesneler (elde tutulan elle gider): kadraj kenarında ince şerit kalmasın.
    const props = keep.filter((pl) => !isPerson(pl) && pl.heldBy === undefined).map((pl) => ({ x: pl.x - pl.width / 2, y: pl.y - pl.height, w: pl.width, h: pl.height }));
    // Ayakta duranlar eklem yerinden kesilmez (oturanın bacağı masanın ardında, ona bakılmaz). Baş, çizimin ölçülen başının
    // tepesiyle kadrajda sayılır, en çok HEAD_TOP aşağıda (kutunun tepesindeki boşluk kesilebilir, saç ve şapka kesilmez).
    const people = placed.filter((pl) => isPerson(pl) && !pl.sitting);
    const headTop = (pl: PlacedLayer) => Math.min(HEAD_TOP, faceFor(safe[spec.layers[pl.index]!.asset]!).head.y / RIG.height);
    if (close.centre) return { ...close, cam: faceSafe(closeJointSafe(close.cam, people, keep, headTop), true, faces, true, bodies, props) };
    // Boş geniş çekim içeriğe yaklaşır; sahneye giren biri varsa yolu kadrajda kalsın diye yaklaşılmaz.
    const filled = placed.some((pl) => moving(pl.index)) ? undefined : fillWide(close.cam, framing, (pl) => safe[spec.layers[pl.index]!.asset]!.kind === "character");
    const wide = filled ?? { cam: frameWide(close.cam, keep), centre: false };
    // Anlatılan nesne okunmuyorsa ona yaklaşılır (keyCamera). Sahneye giren biri, kayan kamera, Manim tahtası (ortada
    // durur) ve figüranlı kalabalık çekimi (kalabalığın kendisi anlatılır) hariç.
    const key = held.find((pl) => pl.index === spec.key && !isPerson(pl));
    // Kayan kamera: geniş çekimi dolduran geçiş kaydırmayı bırakmışsa artık kaymıyor (6 Kas, Elon s3-sh2).
    const steady = !spec.math && !spec.crowd && wide.cam.panX === 0 && !placed.some((pl) => moving(pl.index));
    const keyed = key && steady ? keyCamera(wide.cam, wide.centre, key, held.filter(isPerson)) : undefined;
    const framed = keyed ?? wide;
    // Son olarak ayakta duranlar eklem yerinden kesilmez; nesne kadrajda kalır. Baş çizilen tepesiyle kadrajda sayılır
    // (4 Kas: kutunun tepesindeki boşluğu da isteyince içeri yaklaşan geniş çekimde hiçbir odak uymuyor, kişi baldırından
    // kesik kalıyordu).
    const joint = jointSafe(framed.cam, framed.centre, people, keyed ? [...keep, key!] : keep, headTop);
    return { cam: faceSafe(joint, framed.centre, faces, false, bodies, props), centre: framed.centre, ...(keyed ? { subject: key!.index } : {}) };
  })();
  const baseFit = dialogue ? Math.max(width / W, height / H) : stageFit(width, height, vertical);
  // 3D illüstrasyon kişilerin yüzünden, önündeki nesnelerden ve kadraj kenarından uzak, okunur boyda (threeSpot).
  const three = spec.three?.length && !bg?.meta.exact ? threeSpots(spec, safe, placed, cam, centre, verticalStrip(width, height, baseFit), bg) : undefined;
  // Dikey kadraj: geniş çekimde kenara düşen kişi/nesne kesilmesin diye sahne gerektiği kadar küçülür (contentFit).
  // Yakın çekim bilerek kırpar; harita tuvalin tamamıdır; tahta ekrana sabittir, sahneyle aynı ölçekte kalmalı. 3D de
  // sayılır (27 Kas: yana taşınan 3D dikey Short'ta 52 çekimin 31'inde şeridin dışında kalıyordu, plandakinde 23).
  const fit = (() => {
    const base = overlay && !dialogue ? stageFit(width, height) : baseFit;
    if (height <= width || overlay || dialogue || bg?.meta.exact || Math.max(cam.zoomFrom, cam.zoomTo) >= CLOSE_UP.zoom) return base;
    const edges = [...keep.map((pl) => [pl.x - pl.width / 2, pl.x + pl.width / 2, pl.y]), ...(three ?? []).map((t) => [contentBox(t).x, contentBox(t).x + contentBox(t).w, t.y])];
    const xs = edges.flatMap(([l, r, y]) => [0, 1].flatMap((q) => [l!, r!].map((x) => cameraPoint(cam, q, centre, [x, y!])[0])));
    return contentFit(width, base, xs);
  })();
  // Haritada ve Manim tahtalı çekimde makro yok.
  const kindOf = (i: number) => safe[spec.layers[i]!.asset]!.kind;
  const macro = bg?.meta.exact || overlay || dialogue ? undefined : macroOf(spec, placed, cam, centre, subject, (i) => kindOf(i) === "prop", (i) => kindOf(i) === "character");
  const staged = three ? { ...spec, three } : spec;
  const keys = keysOver(spec, placed, safe);
  const framedCrowd = crowd && { ...crowd, figures: crowdInFrame(crowd.figures, spec.crowd!, crowd.floorY, cam, centre) };
  return { spec: staged, safe, placed, framing, ...(dialogue ? { dialogue } : {}), ...(bg ? { bg } : {}), keep, cam, centre, ...(subject === undefined ? {} : { subject }), fit, problems, ...(framedCrowd ? { crowd: framedCrowd } : {}), ...(macro === undefined ? {} : { macro }), ...(keys.size ? { keys } : {}) };
}

/**
 * Dikey kadrajda tuvalin ekranda görünen yatay şeridi (tuval genişliğinin payı olarak), sahne ölçeği stageFit iken;
 * geniş çekimde contentFit sahneyi yalnız küçültür, şerit genişler. Öteki oranlarda bütün tuval. 3D yerleşimi dikeyde
 * buna göre arar (27 Kas: yana taşınan 3D, dikey Short'un yakın çekimlerinde şeridin dışında kalıyordu).
 */
export function verticalStrip(width: number, height: number, fit = stageFit(width, height)): [number, number] {
  if (height <= width) return [0, 1];
  const shown = width / (W * fit);
  return [(1 - shown) / 2, (1 + shown) / 2];
}

/**
 * Çekimdeki 3D illüstrasyonların yeri (placeThree): kişiler ve nesneler durdukları yerde (sahneye kayarak ya da yürüyerek
 * giren de çekimin çoğunda orada durur; Antik Mısır s7-sh4'te kayarak giren firavun sayılmadığı için halkalar boynundan
 * geçiyordu), kamera uçlarının görüşüyle.
 */
function threeSpots(spec: VectorShot, safe: Assets, still: PlacedLayer[], cam: VectorShot["camera"], centre: boolean, strip: readonly [number, number], bg: VectorAsset | undefined): SceneThree[] {
  const isPerson = (pl: PlacedLayer) => safe[spec.layers[pl.index]!.asset]!.kind === "character";
  const rest = (pl: PlacedLayer): Motion => ({ tr: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }, flip: spec.layers[pl.index]!.flip, squash: 1 });
  const people = still.filter(isPerson);
  const faces = people.map((pl) => boxOf(faceCorners(safe[spec.layers[pl.index]!.asset]!).map((c) => rigToCanvas(pl, spec.layers[pl.index]!, rest(pl), c))));
  const bodies = people.map((pl) => ({ x: pl.x - pl.width * 0.3, y: pl.y - pl.height, w: pl.width * 0.6, h: pl.height }));
  const covers = still
    .filter((pl) => !isPerson(pl))
    .map((pl) => {
      const box = { x: pl.x - pl.width / 2, y: pl.y - pl.height, w: pl.width, h: pl.height };
      const grid = gridFor(safe[spec.layers[pl.index]!.asset]!);
      // Ölçülemeyen çizimde kutusu sayılır.
      return grid ? (r: Box) => coverIn(grid, box, spec.layers[pl.index]!.flip, r) : (r: Box) => (Math.max(0, Math.min(r.x + r.w, box.x + box.w) - Math.max(r.x, box.x)) * Math.max(0, Math.min(r.y + r.h, box.y + box.h) - Math.max(r.y, box.y))) / (r.w * r.h);
    });
  const views = [0, 1].map((k) => {
    const v = viewAt(cam, k, centre);
    return { x: v.x0 + v.w * strip[0], y: v.y0, w: v.w * (strip[1] - strip[0]), h: v.h };
  });
  const scale = Math.min(cameraAt(cam, 0, centre).scale, cameraAt(cam, 1, centre).scale);
  const items = placeThree(spec.three!, { faces, bodies, covers, views, scale, height: H }).items;
  // Renk, yerleştiği bölgenin arka planına karşı okunur (threeContrast).
  return bg ? items.map((t) => contrastThree(t, bg, contentBox(t))) : items;
}

/** Çekimin bir karesi: katmanların hareketi, ekrandaki yazılar, elde tutulanların yeri ve büyütme balonu. */
export interface ShotFrame {
  p: number;
  t: number;
  /** Kamera hareketinin yumuşatılmış ilerlemesi. */
  k: number;
  dur: number;
  motions: Map<number, Motion>;
  texts: ReturnType<typeof layoutTexts>;
  drawnAt: Map<number, PlacedLayer>;
  inset?: { asset: VectorAsset; target: [number, number]; at: [number, number]; screen?: VectorScreen; person?: ScreenPerson; from?: number };
  /**
   * Makro ek çekim: nesnenin o anki kutusu (ekran px) ve ilerleme (0–1: arka planın bulanıklığı); nesne bir yüzeyde
   * duruyorsa yüzeyin aynı büyütmedeki çizimi (box) ve görünen şeridi (clip).
   */
  macroView?: { asset: VectorAsset; box: Box; q: number; screen?: VectorScreen; person?: ScreenPerson; surface?: { asset: VectorAsset; box: Box; clip: Box } };
  /** Bu karede açık konuşma/düşünce balonları (ekran px; bubble.ts). */
  bubbles: BubbleView[];
  /** Parçacıklı ekran efektinin yerleşimi (effectLayout); parçacık efekti yoksa yok. */
  fxLayout?: EffectLayout;
}

/**
 * Ekran efektlerinin (halka, kıvılcım, hız çizgisi, yıldız alanı) yerleşimi (27 Kas; kullanıcı: "daha tutarlı videolar").
 * Efektler hep karenin ortasından çıkıyordu; kişiler de çoğu zaman ortada durur: 64 bölümde 82 halkalı, 101 kıvılcımlı ve
 * 28 hız çizgili çekimde ortadaki kişinin yüzünden geçiyorlardı, inceleme "halka Stallman'ın başından geçiyor", "halkalar,
 * küreler ve çizgiler iki sunucuyla yarışıyor" diyordu. Efekt çekimin odağından çıkar: açık 3D illüstrasyon, yoksa anlatılan
 * nesne (key), yoksa yakın çekimin öznesi; yoksa karenin ortası. Halkaların ve kıvılcımların erişimi en yakın yüze
 * (her yandan pad × yüksekliği kadar genişletilmiş) margin px kala biter, en az minReach; noktalar ve çizgiler o yüz
 * kutularının üstüne çizilmez.
 */
export const EFFECT_SPACE = { pad: 0.25, margin: 30, minReach: 160 } as const;

function effectLayout(model: ShotModel, motions: Map<number, Motion>, drawnAt: Map<number, PlacedLayer>, k: number, p: number, dur: number): EffectLayout {
  const { spec, safe, placed, cam, centre } = model;
  const avoid = placed
    .filter((pl) => safe[spec.layers[pl.index]!.asset]!.kind === "character")
    .map((pl) => {
      const f = faceBox(model, motions, k, pl);
      const pad = f.h * EFFECT_SPACE.pad;
      return { x: f.x - pad, y: f.y - pad, w: f.w + 2 * pad, h: f.h + 2 * pad };
    });
  const centreOf = (i: number): [number, number] | undefined => {
    const at = drawnAt.get(i);
    if (!at) return undefined;
    const tr = motions.get(i)!.tr;
    return cameraPoint(cam, k, centre, [at.x + tr.x, at.y + tr.y - (at.height * tr.scale) / 2]);
  };
  const three = (spec.three ?? []).find((t) => effectAt(t, p, dur).active);
  const origin = three ? cameraPoint(cam, k, centre, [three.x, three.y]) : [spec.key, model.subject].flatMap((i) => (i === undefined ? [] : [centreOf(i)])).find(Boolean);
  const [ox, oy] = origin ?? [W / 2, H / 2];
  // Halka elips (ry = 0,55 rx): yüz kutusunun en yakın noktasının o elipsteki "yarıçapı".
  const reachOf = (b: Box) => {
    const dx = Math.max(b.x - ox, 0, ox - (b.x + b.w));
    const dy = Math.max(b.y - oy, 0, oy - (b.y + b.h));
    return Math.hypot(dx, dy / 0.55);
  };
  const near = Math.min(W * 0.48, ...avoid.map((b) => reachOf(b) - EFFECT_SPACE.margin));
  return { ...(origin ? { origin } : {}), reach: Math.max(EFFECT_SPACE.minReach, near), avoid };
}

/** Bir anın katman hareketleri (karenin çizimi; bilgi kartının yeri için örnek anlarda da). */
/** Bir anın konuşması: her karakterin sesi ve diyalogda sözün kimde olduğu (tek anlatıcıda `turn` yok). */
export interface ShotSpeech {
  voiceOf: (asset: string) => Voice | undefined;
  turn?: TurnNow;
  /** Diyalogda bu karakterin dinleme payı (1 − speakShare). */
  listening?: (asset: string) => number;
  /** Diyalogda tek konuşan: konuşan izleyiciye bakar. */
  lone?: boolean;
  /** Bölünmüş ekranda öteki panelin yönü. */
  panelGaze?: number;
  panelGazeY?: number;
}

function motionsAt(model: ShotModel, shotId: string, p: number, t: number, dur: number, fps: number, speech?: ShotSpeech): Map<number, Motion> {
  const { spec, safe, placed, framing } = model;
  return new Map(
    placed.map((pl) => {
      const layer = spec.layers[pl.index]!;
      const asset = safe[layer.asset]!;
      const focus: Focus =
        asset.kind === "character"
          ? focusOf(
              spec,
              framing,
              pl.index,
              (i) => safe[spec.layers[i]!.asset]?.kind,
              (o) => workTopOf(o, safe[spec.layers[o.index]!.asset]),
              (o) => isWritable(spec.layers[o.index]!.asset, safe[spec.layers[o.index]!.asset]),
            )
          : {};
      const prefix = `${shotId}-${pl.index}-`;
      const turn = speech?.turn;
      if (turn && asset.kind === "character") {
        // Konuşana bakış: kendi sözünde en yakın kişiye (tek konuşanda izleyiciye), başkasınınkinde konuşana döner.
        const toward = (speaker: string) => {
          if (speaker === layer.asset && speech.lone) return 0;
          const other = speaker === layer.asset ? undefined : placed.find((o) => spec.layers[o.index]!.asset === speaker);
          const x = other?.x ?? focus.lookX;
          return x === undefined ? 0 : Math.sign(x - pl.x);
        };
        focus.gaze = speech?.panelGaze ?? (toward(turn.from) * (1 - turn.k) + toward(turn.to) * turn.k);
        focus.turn = turnShare(turn, layer.asset);
        focus.listen = speech.listening?.(layer.asset);
      }
      if (!turn && asset.kind === "character" && speech?.panelGaze !== undefined) focus.gaze = speech.panelGaze;
      const motion = motionOf(layer, asset, pl, p, t, prefix, dur, focus, safe[sideAssetId(layer.asset)], speech?.voiceOf(layer.asset));
      if (speech?.panelGazeY && motion.pose?.eyes) motion.pose.eyes.ty += speech.panelGazeY * 3;
      return [pl.index, { ...motion, shift: layerShift(layer, asset, pl, p, t, prefix, dur, 1 / fps) }] as const;
    }),
  );
}

/** Kadrajdaki kişi: kafasının tepesi ve ayağı (tuval px), kalite kapısı kaydındaki adı. */
interface Head {
  at: readonly [number, number];
  foot: readonly [number, number];
  name: string;
  chin?: readonly [number, number];
}

/** Kişilerin kafa tepesi ve ayağı: kafanın tepesi kutunun tepesinden biraz aşağıda (kukla tuvali). */
function headsOf({ spec, safe, placed }: ShotModel, motions: Map<number, Motion>): Head[] {
  return placed
    .filter((pl) => safe[spec.layers[pl.index]!.asset]!.kind === "character")
    .map((pl) => {
      const tr = motions.get(pl.index)!.tr;
      const asset = safe[spec.layers[pl.index]!.asset]!;
      const name = asset.meta.check?.name ?? "";
      const top = pl.proportion ? Math.min(HEAD_TOP, faceFor(asset).head.y / RIG.height) : HEAD_TOP;
      const down = (y: number) => [pl.x + tr.x, pl.y + tr.y - pl.height * tr.scale * (1 - y)] as const;
      const chin = pl.proportion ? down(faceFor(asset).chin[1] / RIG.height) : undefined;
      return { at: down(top), foot: [pl.x + tr.x, pl.y + tr.y] as const, name, ...(chin ? { chin } : {}) };
    });
}

/** Kişinin yüzünün ekrandaki kutusu (faceCorners; gövde eğilmesi ve katman dönüşümü dahil). */
export function faceBox(model: ShotModel, motions: Map<number, Motion>, k: number, pl: PlacedLayer, whole = false): Box {
  const layer = model.spec.layers[pl.index]!;
  return boxOf(faceCorners(model.safe[layer.asset]!, whole, whole).map((c) => cameraPoint(model.cam, k, model.centre, rigToCanvas(pl, layer, motions.get(pl.index)!, c))));
}

/**
 * Kişi etiketinin dayanağı. Etiket yazı katmanında (kamera dışında) çizilir ama kişiye aittir: yönetmenin noktasına
 * en yakın kafaya bağlanır, kişi yürüdükçe ve kamera yaklaştıkça onunla gider. Eskiden tuval noktası ekran noktası
 * sayılıyordu; zoom'da etiket kafadan kopuyordu (Bilgisayarlar bölümü incelemesi: "etiket kafanın üstünde değil", 1 Kas).
 * Önce adı etikette geçen kişi ("Babbage" → Charles Babbage), yoksa noktaya yeterince yakın kafa.
 */
function tagAnchor({ spec, safe, placed, cam, centre }: ShotModel, heads: Head[], k: number): (text: VectorText) => TagAnchor | undefined {
  const present = new Set(placed.map((pl) => spec.layers[pl.index]!.asset));
  const absent = Object.entries(safe).flatMap(([id, a]) => (a.kind === "character" && !present.has(id) && a.meta.check?.name ? [a.meta.check.name] : []));
  return (text) => {
    const gap = (h: Head) => Math.hypot(h.at[0] - text.x, h.at[1] - text.y);
    const named = heads.find((h) => namesMatch(h.name, text.text));
    // Bölümün başka bir karakterinin adı ama o bu çekimde yok (ör. kopyası atıldı): etiket boşlukta asılı kalmasın.
    if (!named && absent.some((name) => namesMatch(name, text.text))) return undefined;
    const near = named ?? heads.filter((h) => gap(h) < TAG_SNAP).sort((a, b) => gap(a) - gap(b))[0];
    const [x, y] = cameraPoint(cam, k, centre, near?.at ?? [text.x, text.y]);
    // Yüzü kadrajda olmayan kişinin adı gösterilmez: yakın çekim masadaki gazeteye yaklaşınca Dell'in etiketi ekranın
    // üst kenarına yapışıyordu (Apple s6-sh6, 1 Kas).
    if (near && !faceOnScreen([x, y], cameraPoint(cam, k, centre, near.foot))) return undefined;
    return { x, y, head: near !== undefined, ...(near?.chin ? { under: cameraPoint(cam, k, centre, near.chin)[1] } : {}) };
  };
}

/** Bilgi kartının kaçındığı yerler (ekran px): yüzler ve etiketlerin kafa üstündeki yeri örtülmez; üst gövdeler. */
interface CardAvoid {
  faces: Box[];
  bodies: Box[];
}
const avoided = new WeakMap<ShotModel, CardAvoid>();

/**
 * Bilgi kartının çekim boyunca kaçınacağı yerler, CARD.samples anlarından (çekim başına bir kez; modelle önbellekte).
 * Kartın yeri kare kare seçilseydi kişi yürürken ya da kamera yaklaşırken kart köşeden köşeye atlardı. Kafalar ve
 * kaldırılan kollar (üst gövde) kartı karşı köşeye geçirir; yüzler ve etiket yerleri onu aradaki boşluğa da kaydırır.
 */
function cardAvoid(model: ShotModel, shotId: string, dur: number, fps: number, width: number, height: number): CardAvoid {
  const hit = avoided.get(model);
  if (hit) return hit;
  const { spec, safe, placed, cam, centre } = model;
  const bounds = tagBounds(width, height, model.fit);
  const faces: Box[] = [];
  const bodies: Box[] = [];
  for (const p of CARD.samples) {
    const k = interpolate(p, [0, 1], [0, 1], { easing: ease });
    const motions = motionsAt(model, shotId, p, p * dur, dur, fps);
    const heads = headsOf(model, motions);
    for (const pl of placed) if (safe[spec.layers[pl.index]!.asset]!.kind === "character") faces.push(faceBox(model, motions, k, pl));
    for (const h of heads) {
      const [x, y] = cameraPoint(cam, k, centre, h.at);
      const tall = cameraPoint(cam, k, centre, h.foot)[1] - y;
      bodies.push({ x: x - tall * 0.3, y: y - tall * 0.15, w: tall * 0.6, h: tall * 0.6 });
    }
    const anchor = tagAnchor(model, heads, k);
    for (const text of spec.texts) {
      const at = text.style === "label" ? anchor(text) : undefined;
      if (!at?.head) continue;
      // Etiket kartla yatayda TEXT_GAP'ten yakınsa kartın altına itilir (layoutTexts): yeri o pay kadar geniş.
      const s = tagSpot(text, at, bounds);
      faces.push({ x: s.x - s.half - TEXT_GAP, y: s.y - s.height / 2, w: 2 * (s.half + TEXT_GAP), h: s.height });
    }
    faces.push(...screensAt(model, motions, k), ...keyPropsAt(model, motions, k), ...threeAt(model, k));
  }
  const avoid = { faces, bodies };
  avoided.set(model, avoid);
  return avoid;
}

/**
 * İçerikli ekranların (layer.screen: kod, sayfa, panodaki yazı) bir andaki ekran kutusu. Kart onları da yüz gibi örtmez
 * (6 Kas, Elon s9-sh2: kart soldaki kişiden kaçıp sağ üste geçti, şövaledeki panonun "Tesla ve Twitter" başlığının üstüne
 * bindi; incelemede "ikisi de okunmuyor"). Ekranı bulunamayan nesnede içerik çizilmez, kutusu da yok.
 */
function screensAt(model: ShotModel, motions: Map<number, Motion>, k: number): Box[] {
  return [...drawnAtOf(model, motions).values()].flatMap((at) => screenAt(model, motions, k, at) ?? []);
}

/** Ekran yazısı verilmiş katmanın ekranının o anki kare kutusu; ekranı bulunmazsa undefined. */
function screenAt(model: ShotModel, motions: Map<number, Motion>, k: number, at: PlacedLayer): Box | undefined {
  const { spec, safe, cam, centre } = model;
  const layer = spec.layers[at.index]!;
  const asset = safe[layer.asset]!;
  const rect = layer.screen && asset.kind === "prop" ? screenFor(asset) : undefined;
  if (!rect) return undefined;
  const tr = motions.get(at.index)!.tr;
  const [w, h] = [at.width * tr.scale, at.height * tr.scale];
  const s = screenBox(asset.svg, rect, w, h);
  // Aynalı katmanda ekran da aynalanır (içeriği okunur kalır ama yeri yansır).
  const left = at.x + tr.x - w / 2 + (layer.flip ? w - s.x - s.w : s.x);
  const top = at.y + tr.y - h + s.y;
  const [x0, y0] = cameraPoint(cam, k, centre, [left, top]);
  const [x1, y1] = cameraPoint(cam, k, centre, [left + s.w, top + s.h]);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Kartın örtmediği nesneler: duvarın yarısından geniş olan (pano, savaş gemisi) kartın yerini belirlemez. */
export const CARD_PROPS = { wide: 0.6 } as const;

/**
 * Anlatılan nesnenin (key, yakın çekimin öznesi), elde tutulanın ve duvardaki/havadaki nesnenin (saat, takvim, ok,
 * tabela) bir andaki ekran kutusu. Kart onları da yüz gibi örtmez (7 Kas, inceleme karelerinde kart 22 çekimde böyle bir
 * nesnenin %10'undan fazlasını örtüyordu, 11'inde not düşülmüş: Netflix s2-sh1 "kart zarfı, anahtar nesneyi örtüyor",
 * Vue s3-sh5 "soru kartı Evan'ın tuttuğu kutunun üstünü kapatıyor"). Yerde ya da masada duran öteki eşyalar odadır.
 */
/**
 * 3D illüstrasyonların çizildiği bölgenin ekran kutusu (threeSpot contentBox). Kart onları da yüz gibi örtmez (27 Kas:
 * yerleşim 3D'yi yüzlerden uzağa, boş üst köşeye taşıyınca Avrupa Birliği s1-sh4'te ve Linux s14-sh1'de sağ üstteki kart
 * ağın üstüne oturdu).
 */
function threeAt(model: ShotModel, k: number): Box[] {
  return (model.spec.three ?? []).map((t) => {
    const b = contentBox(t);
    const [x0, y0] = cameraPoint(model.cam, k, model.centre, [b.x, b.y]);
    const [x1, y1] = cameraPoint(model.cam, k, model.centre, [b.x + b.w, b.y + b.h]);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  });
}

function keyPropsAt(model: ShotModel, motions: Map<number, Motion>, k: number): Box[] {
  const { spec, safe, cam, centre, subject } = model;
  return [...drawnAtOf(model, motions).values()].flatMap((at) => {
    if (safe[spec.layers[at.index]!.asset]!.kind !== "prop") return [];
    const air = !at.grounded && at.on === undefined;
    if (!air && at.heldBy === undefined && at.index !== spec.key && at.index !== subject) return [];
    const tr = motions.get(at.index)!.tr;
    const [w, h] = [at.width * tr.scale, at.height * tr.scale];
    const [x0, y0] = cameraPoint(cam, k, centre, [at.x + tr.x - w / 2, at.y + tr.y - h]);
    const [x1, y1] = cameraPoint(cam, k, centre, [at.x + tr.x + w / 2, at.y + tr.y]);
    return x1 - x0 > W * CARD_PROPS.wide ? [] : [{ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
  });
}

/** Bir anın yazıları (bilgi kartı ve etiketler; kartın yeri çekim boyunca bir kez seçilir). */
function textsAt(model: ShotModel, shotId: string, heads: Head[], k: number, dur: number, fps: number, width: number, height: number) {
  const avoid = cardAvoid(model, shotId, dur, fps, width, height);
  const bounds: TextBounds = model.dialogue ? dialogueBounds(model, width, height) : tagBounds(width, height, model.fit);
  const onHead = tagAnchor(model, heads, k);
  // Bölünmüş panelde ad etiketi sol alt köşededir: kafanın üstünde ortadaki altyazı bandı ya da platform arayüzü var.
  const anchor = model.dialogue?.panel
    ? (text: VectorText) => (onHead(text) ? { x: bounds.left, y: bounds.bottom! } : undefined)
    : onHead;
  return layoutTexts(model.spec.texts, height > width, anchor, bounds, avoid.bodies, avoid.faces, 1 / CARD.samples.length);
}

/** Diyalog güvenli alanının tuvaldeki karşılığı (yazı ve balon katmanı kameranın dışında, sahne ölçeğiyle çizilir). */
function dialogueBounds(model: ShotModel, width: number, height: number): Required<TextBounds> {
  const { safe, textScale, free, layout } = model.dialogue!;
  let { x, y } = safe;
  const [right, bottom] = [safe.x + safe.w, safe.y + safe.h];
  // Yazı, balon ve büyütme balonu öğe alanına (ve öğeli dikey karede altyazı bandına) girmez.
  if (free && (model.spec.elementRoom || layout === "card_speaker")) {
    if (free.w >= safe.w * 0.6) {
      const band = layout === "card_speaker" ? captionBand(model.spec, model.safe, width, height) : undefined;
      y = Math.max(y, free.y + free.h, band ? band.y + band.h : 0);
    } else x = Math.max(x, free.x + free.w);
  }
  const left = (width - W * model.fit) / 2;
  const top = (height - H * model.fit) / 2;
  return {
    left: (x - left) / model.fit,
    right: (right - left) / model.fit,
    top: (y - top) / model.fit,
    bottom: (bottom - top) / model.fit,
    scale: textScale,
  };
}

/**
 * Konuşanın yüzünün (whole: başının tamamının) ekrandaki kutusu, jestsiz: balon baş sallanırken titremez; kişi yürürken
 * ve kamerayla gider.
 */
function steadyFace(model: ShotModel, motions: Map<number, Motion>, k: number, pl: PlacedLayer, whole = false): Box {
  const layer = model.spec.layers[pl.index]!;
  const { tr, flip, squash } = motions.get(pl.index)!;
  return boxOf(faceCorners(model.safe[layer.asset]!, true, whole).map((c) => cameraPoint(model.cam, k, model.centre, rigToCanvas(pl, layer, { tr, flip, squash }, c))));
}

/** Balonların durabileceği alan: etiketlerin yatay bandı (dikeyde görünen kısım), yazıların üst sınırı, altyazının üstü. */
const bubbleBounds = (model: ShotModel, width: number, height: number): BubbleBounds => {
  if (!model.dialogue) return { ...tagBounds(width, height, model.fit), top: TEXT_TOP, bottom: TEXT_BOTTOM };
  const { left, right, top, bottom } = dialogueBounds(model, width, height);
  return { left, right, top, bottom };
};

/** Balonun yanı ve boyu çekim boyunca birdir. */
type SidedBubble = { side: BubbleSide; size: NonNullable<ReturnType<typeof bubbleSizeFor>> };
const sided = new WeakMap<ShotModel, Map<number, SidedBubble>>();

/**
 * Küçük panelde de balon yazısı ekran pikselinde okunur kalır. Güvenli alana sığmayan ya da yüzlerin yanında yer
 * bulamayan balon küçülür (shrink); panel büyütmesi olağan yazı boyunun altına inmez.
 */
function bubbleSizeFor(model: ShotModel, say: NonNullable<VectorLayer["say"]>, bounds: BubbleBounds, shrink = 1) {
  const size = bubbleSize(say);
  if (!size || !model.dialogue) return size;
  const scale = Math.min(Math.max(1, model.dialogue.textScale * shrink), (bounds.right - bounds.left) / size.w, (bounds.bottom - bounds.top) / size.h);
  return { ...size, w: size.w * scale, h: size.h * scale, size: size.size * scale };
}

/** Diyalogda balonun yazılarla ve yüzlerle çakışmayan, istenen yere en yakın yeri; yoksa balon çizilmez. */
function freeSpot(model: ShotModel, motions: Map<number, Motion>, k: number, box: Box, bounds: BubbleBounds, texts: readonly Box[]): Box | undefined {
  const occupied = [
    ...texts,
    ...model.placed.filter((pl) => model.safe[model.spec.layers[pl.index]!.asset]!.kind === "character").map((pl) => steadyFace(model, motions, k, pl, true)),
  ];
  const xs = [box.x, bounds.left, bounds.right - box.w, ...occupied.flatMap((b) => [b.x - box.w - 8, b.x + b.w + 8])];
  const ys = [box.y, bounds.top, bounds.bottom - box.h, ...occupied.flatMap((b) => [b.y - box.h - 8, b.y + b.h + 8])];
  const free = xs.flatMap((x) => ys.map((y) => ({ x, y, w: box.w, h: box.h }))).filter((b) =>
    b.x >= bounds.left && b.x + b.w <= bounds.right && b.y >= bounds.top && b.y + b.h <= bounds.bottom && occupied.every((o) => overlap(b, o) === 0));
  const away = (b: Box) => Math.hypot(b.x - box.x, b.y - box.y);
  return free.length ? free.reduce((best, b) => (away(b) < away(best) ? b : best)) : undefined;
}

function bubbleSides(model: ShotModel, shotId: string, dur: number, fps: number, width: number, height: number): Map<number, SidedBubble> {
  const hit = sided.get(model);
  if (hit) return hit;
  const { spec, safe, placed } = model;
  const bounds = bubbleBounds(model, width, height);
  const sides = new Map<number, SidedBubble>();
  const taken: Box[] = [];
  const isPerson = (pl: PlacedLayer) => safe[spec.layers[pl.index]!.asset]!.kind === "character";
  for (const pl of placed.filter(isPerson)) {
    const layer = spec.layers[pl.index]!;
    let size = layer.say && bubbleSizeFor(model, layer.say, bounds);
    const win = sayWindow(layer, dur);
    if (!size || !win) continue;
    const p = (win.start + win.end) / 2;
    const k = interpolate(p, [0, 1], [0, 1], { easing: ease });
    const motions = motionsAt(model, shotId, p, p * dur, dur, fps);
    const texts = textsAt(model, shotId, headsOf(model, motions), k, dur, fps, width, height).map(textBoxOf);
    const others = placed.filter((o) => o !== pl && isPerson(o));
    const faces = others.map((o) => faceBox(model, motions, k, o));
    // Öteki kişilerin üst gövdesi (başından beline, kolları açık kutu genişliği): işaret eden kolu örtmesin.
    const bodies = others.map((o) => {
      const tr = motions.get(o.index)!.tr;
      const top = o.y + tr.y - o.height * tr.scale;
      const half = (o.width * tr.scale) / 2;
      return boxOf([cameraPoint(model.cam, k, model.centre, [o.x + tr.x - half, top]), cameraPoint(model.cam, k, model.centre, [o.x + tr.x + half, top + o.height * tr.scale * 0.55])]);
    });
    const face = steadyFace(model, motions, k, pl);
    const head = steadyFace(model, motions, k, pl, true);
    const props = keyPropsAt(model, motions, k);
    const around = { faces, texts: [...texts, ...taken], bodies, props };
    let side = bubbleSide(face, size.w, size.h, around, bounds, head);
    // Bölünmüş panelde yüz karenin çoğunu kaplar: büyük yazılı balon sığmıyorsa boş yer bulunana kadar küçülür.
    for (const shrink of model.dialogue ? [0.75, 0.5] : []) {
      if (freeSpot(model, motions, k, bubbleAt(side, face, size.w, size.h, bounds, head), bounds, texts)) break;
      size = bubbleSizeFor(model, layer.say!, bounds, shrink)!;
      side = bubbleSide(face, size.w, size.h, around, bounds, head);
    }
    sides.set(pl.index, { side, size });
    taken.push(bubbleAt(side, face, size.w, size.h, bounds, head));
  }
  sided.set(model, sides);
  return sides;
}

/** Bu karede açık balonlar: yanı çekim boyunca sabit, yeri konuşanın o anki yüzüne göre; yüzü kadrajda olmayanınki yok. */
/** Katmanların bir andaki yeri: elde tutulan nesne tutan karakterin elini izler (avucun ortasından tutulur). */
function drawnAtOf({ spec, placed }: ShotModel, motions: Map<number, Motion>): Map<number, PlacedLayer> {
  return new Map(
    placed.map((pl) => {
      const holder = pl.heldBy === undefined ? undefined : placed.find((h) => h.index === pl.heldBy);
      if (!holder) return [pl.index, pl] as const;
      const [hx, hy] = handPoint(holder, spec.layers[holder.index]!, motions.get(holder.index)!);
      return [pl.index, { ...pl, x: hx, y: hy + pl.height * 0.45 }] as const;
    }),
  );
}

/**
 * Büyütme balonunun bir anı (ekran px): nesnenin noktası; kaçındıkları (nesnenin kendisi, yüzler, yazılar, konuşma
 * balonları); yüzler ayrıca ve üst gövdeler (göğüsten bele, calloutCost'ta yarı ağırlıkla).
 */
function insetScene(model: ShotModel, k: number, motions: Map<number, Motion>, drawnAt: Map<number, PlacedLayer>, heads: Head[], texts: ReturnType<typeof textsAt>, bubbles: BubbleView[], index: number) {
  const { cam, centre } = model;
  const at = drawnAt.get(index)!;
  const tr = motions.get(index)!.tr;
  const target = cameraPoint(cam, k, centre, [at.x + tr.x, at.y + tr.y - (at.height * tr.scale) / 2]);
  const scale = cameraAt(cam, k, centre).scale;
  const faces: Box[] = [];
  const bodies: Box[] = [];
  for (const h of heads) {
    const [x, y] = cameraPoint(cam, k, centre, h.at);
    const tall = cameraPoint(cam, k, centre, h.foot)[1] - y;
    faces.push({ x: x - tall * 0.12, y, w: tall * 0.24, h: tall * 0.22 });
    bodies.push({ x: x - tall * 0.16, y: y + tall * 0.2, w: tall * 0.32, h: tall * 0.35 });
  }
  const prop = { x: target[0] - (at.width * scale) / 2, y: target[1] - (at.height * scale) / 2, w: at.width * scale, h: at.height * scale };
  const avoid: Box[] = [
    prop,
    ...faces,
    ...texts.map(textBoxOf),
    ...bubbles.map((b) => b.box),
    ...otherProps(model, k, motions, drawnAt, index),
    // 3D illüstrasyon da bir nesne gibi örtülmez (27 Kas, GitHub s7-sh2: yerleşimden sonra ağ sağ üstteydi, balon tam
    // üstüne açılıp onu tümüyle gizledi).
    ...threeAt(model, k),
  ];
  return { target, avoid, faces, bodies, prop };
}

/**
 * Balonun örtmemesi gereken öteki nesneler (ekran px): hedef dışındaki nesneler; mobilya (masa, tezgâh), oda dekoru ve
 * duvarın yarısından geniş olanlar (pano, gemi) sayılmaz. 8 Kas: inceleme karelerinde 181 balonun 20'si başka bir nesnenin
 * dörtte birinden çoğunu örtüyordu, 7'sinde "balon prizi, krokiyi, kilidi örtüyor" notu (öteki balonlarda %9): Android
 * s15-sh4'te fişin takılacağı priz, IPv4 s7-sh6'da masadaki kroki balonun altında kaldı.
 */
function otherProps(model: ShotModel, k: number, motions: Map<number, Motion>, drawnAt: Map<number, PlacedLayer>, index: number): Box[] {
  const { spec, safe, cam, centre, framing } = model;
  return framing.flatMap((pl) => {
    const asset = safe[spec.layers[pl.index]!.asset]!;
    if (pl.index === index || asset.kind !== "prop" || isFurniture(asset)) return [];
    const at = drawnAt.get(pl.index)!;
    const tr = motions.get(pl.index)!.tr;
    const [w, h] = [at.width * tr.scale, at.height * tr.scale];
    const [x0, y0] = cameraPoint(cam, k, centre, [at.x + tr.x - w / 2, at.y + tr.y - h]);
    const [x1, y1] = cameraPoint(cam, k, centre, [at.x + tr.x + w / 2, at.y + tr.y]);
    return x1 - x0 > W * CARD_PROPS.wide ? [] : [{ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }];
  });
}

const insetSpots = new WeakMap<ShotModel, Map<number, readonly [number, number] | null>>();

/**
 * Büyütme balonunun yeri, çekim başına bir kez (modelle önbellekte). 5 Kas ölçümü: yer kare kare seçildiği için balonlu
 * 79 çekimin 25'inde balon çekimin ortasında köşeden köşeye atlıyordu (kamera yaklaşırken ya da kişi yürürken adayların
 * bedeli değişiyordu); 11'inde bir kişinin gövdesinin dörtte birinden çoğunu örtüyordu. Balonun açık olduğu anlarda
 * (from ya da appear'dan sonra, CARD.samples'a yayılmış) her adayın bedeli toplanır (calloutCost, gövdeler dahil). Seçilen
 * yer herhangi bir anda yakın çekimde bir yüze değecekse ya da bir kişinin üst gövdesinin bodyMax'ından çoğunu örtecekse
 * balon hiç açılmaz (eskiden kare kare açılıp kapanabilirdi; NVIDIA s6-sh3: "balon ikinci adamın gövdesini örtüyor").
 */
function insetSpot(model: ShotModel, shotId: string, dur: number, fps: number, width: number, height: number, index: number, from: number): readonly [number, number] | undefined {
  const cache = insetSpots.get(model) ?? new Map<number, readonly [number, number] | null>();
  insetSpots.set(model, cache);
  const known = cache.get(index);
  if (known !== undefined) return known ?? undefined;
  const lo = Math.max(CALLOUT.appear, from);
  const views = CARD.samples.map((q) => {
    const p = lo + (1 - lo) * q;
    const k = interpolate(p, [0, 1], [0, 1], { easing: ease });
    const motions = motionsAt(model, shotId, p, p * dur, dur, fps);
    const heads = headsOf(model, motions);
    const texts = textsAt(model, shotId, heads, k, dur, fps, width, height);
    const bubbles = bubblesAt(model, shotId, motions, k, p * dur, dur, fps, width, height);
    return insetScene(model, k, motions, drawnAtOf(model, motions), heads, texts, bubbles, index);
  });
  const cost = (c: readonly [number, number]) => views.reduce((n, v) => n + calloutCost(c, v.target, v.avoid, v.bodies, v.prop), 0);
  const near = Math.max(model.cam.zoomFrom, model.cam.zoomTo) >= CALLOUT.closeUp;
  // Engelli yer (yakında yüz, gövdenin çoğu, çizgisi bir yüzü kesen) hiç seçilmez; kalanların en ucuzu, yoksa balonsuz.
  const area = model.dialogue && dialogueBounds(model, width, height);
  const inside = ([x, y]: readonly [number, number]) =>
    !area || (x - CALLOUT.r >= area.left && x + CALLOUT.r <= area.right && y - CALLOUT.r >= area.top && y + CALLOUT.r <= area.bottom);
  const open = CALLOUT_SPOTS.filter((c) => inside(c) && !views.some((v) => calloutBlocked(c, v.faces, v.bodies, near, { target: v.target, prop: v.prop })));
  const chosen = open.length ? open.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : null;
  cache.set(index, chosen);
  return chosen ?? undefined;
}

/** Kuyruğu y çizgisinde keser (balon o çizginin üstündeyse). */
function cutTail(tail: NonNullable<BubbleView["tail"]>, y: number): NonNullable<BubbleView["tail"]> {
  const [bx, by] = [(tail.base[0][0] + tail.base[1][0]) / 2, (tail.base[0][1] + tail.base[1][1]) / 2];
  const [tx, ty] = tail.tip;
  if (ty <= y || by >= y) return tail;
  const q = (y - by) / (ty - by);
  return { base: tail.base, tip: [bx + (tx - bx) * q, y] };
}

function bubblesAt(model: ShotModel, shotId: string, motions: Map<number, Motion>, k: number, t: number, dur: number, fps: number, width: number, height: number): BubbleView[] {
  const { spec, placed } = model;
  const bounds = bubbleBounds(model, width, height);
  return [...bubbleSides(model, shotId, dur, fps, width, height)].flatMap(([index, { side, size }]) => {
    const layer = spec.layers[index]!;
    const timing = bubbleTiming(sayWindow(layer, dur)!, t, dur);
    const speaker = placed.find((pl) => pl.index === index)!;
    const face = steadyFace(model, motions, k, speaker);
    const cx = face.x + face.w / 2;
    if (!timing || cx < 0 || cx > W || face.y + face.h < 0 || face.y > H) return [];
    let box = bubbleAt(side, face, size.w, size.h, bounds, steadyFace(model, motions, k, speaker, true));
    if (model.dialogue) {
      const texts = textsAt(model, shotId, headsOf(model, motions), k, dur, fps, width, height).map(textBoxOf);
      const free = freeSpot(model, motions, k, box, bounds, texts);
      if (!free) return [];
      box = free;
    }
    let tail = bubbleTail(box, face);
    if (tail && model.dialogue) {
      // Büyük başta kuyruk ağza uzanırsa saçtan ve alından geçer: baş tepesinde biter.
      tail = cutTail(tail, steadyFace(model, motions, k, speaker, true).y);
      const tailBox = boxOf([...tail.base, tail.tip]);
      const labels = textsAt(model, shotId, headsOf(model, motions), k, dur, fps, width, height).map(textBoxOf);
      if (labels.some((label) => overlap(tailBox, label) > 0)) tail = undefined;
    }
    return [{ box, tail, rows: size.rows, size: size.size, kind: layer.say!.kind, ...timing }];
  });
}

export function shotFrame(
  model: ShotModel,
  o: { shotId: string; frame: number; fps: number; durationInFrames: number; speech?: ShotSpeech; width: number; height: number; insets: boolean; overlay: boolean },
): ShotFrame {
  const { spec, safe, placed, bg, cam, centre, subject, macro } = model;
  const { shotId, frame, fps, width, height, insets } = o;
  const p = Math.min(1, frame / Math.max(1, o.durationInFrames));
  const t = frame / fps;
  const k = interpolate(p, [0, 1], [0, 1], { easing: ease });
  const dur = o.durationInFrames / fps;
  const motions = motionsAt(model, shotId, p, t, dur, fps, o.speech);
  const heads = headsOf(model, motions);
  // Bilgi kartının yeri çekim boyunca bir kez seçilir (örnek anlardaki yüzler, etiketler ve üst gövdeler).
  const texts = textsAt(model, shotId, heads, k, dur, fps, width, height);
  // Konuşma balonları (küçük resimde yok: resmin yazısı başlıktır).
  const bubbles = insets ? bubblesAt(model, shotId, motions, k, t, dur, fps, width, height) : [];
  const drawnAt = drawnAtOf(model, motions);
  // Makro ek çekim: netlik nesneye çekilir, nesne sahnedeki yerinden karenin ortasına büyür (MACRO). Küçük resimde yok.
  const close = (() => {
    if (macro === undefined || !insets) return undefined;
    const layer = spec.layers[macro]!;
    const at = drawnAt.get(macro)!;
    const tr = motions.get(macro)!.tr;
    const [x0, y0] = cameraPoint(cam, k, centre, [at.x + tr.x - (at.width * tr.scale) / 2, at.y + tr.y - at.height * tr.scale]);
    const [x1, y1] = cameraPoint(cam, k, centre, [at.x + tr.x + (at.width * tr.scale) / 2, at.y + tr.y]);
    // Hedef: √alan target × kare yüksekliği, çizimin oranıyla; kareye sığmazsa küçülür.
    const ratio = Math.sqrt(at.width / at.height);
    const side = MACRO.target * H;
    const shrink = Math.min(1, (MACRO.maxW * W) / (side * ratio), (MACRO.maxH * H * ratio) / side);
    const w = side * ratio * shrink;
    const h = (side / ratio) * shrink;
    // Nesnenin girişi bitmeden açılmaz.
    const entered = Math.max(0, ...layer.anims.filter((a) => ENTRANCE_ANIMS.has(a.type)).map((a) => a.end)) * dur;
    const q = ease(Math.min(1, Math.max(0, (t - Math.max(MACRO.start, entered)) / MACRO.sec)));
    const mix = (a: number, b: number) => a + (b - a) * q;
    const box = { x: mix(x0, W / 2 - w / 2), y: mix(y0, MACRO.y * H - h / 2), w: mix(x1 - x0, w), h: mix(y1 - y0, h) };
    const person = screenPersonOf(safe, layer.screen?.person);
    // Nesne bir yüzeyde (masa) duruyorsa yüzeyin üst şeridi aynı büyütmeyle altında: dizüstü havada süzülmez (5 Kas
    // inceleme: makro çekimlerde "dizüstü küçük, ortada havada"). Başta gerçek yerinde, nesneyle birlikte büyür.
    const surface = (() => {
      const on = layer.on === undefined ? undefined : drawnAt.get(layer.on);
      if (!on) return undefined;
      const s = motions.get(on.index)!.tr;
      const f = box.w / (at.width * tr.scale);
      const [bx, by] = [box.x + box.w / 2, box.y + box.h];
      const [px, py] = [at.x + tr.x, at.y + tr.y];
      const sw = on.width * s.scale;
      const sh = on.height * s.scale;
      // Çizimin görünen tabanı kutunun altında değilse (Commons çizimlerinde boşluk) yüzey o kadar yukarı alınır: sahnede
      // birkaç px'lik boşluk büyütmede nesneyi yüzeyin üstünde asılı gösteriyordu.
      const lift = box.h - box.h * baseShare(safe[layer.asset]!, box.w, box.h);
      const sbox = { x: bx + (on.x + s.x - sw / 2 - px) * f, y: by - lift + (on.y + s.y - sh - py) * f, w: sw * f, h: sh * f };
      const clip = { x: bx - box.w * MACRO.spread, y: by - lift - box.h * 0.15, w: 2 * box.w * MACRO.spread, h: box.h * (0.15 + MACRO.under) };
      return { asset: safe[spec.layers[on.index]!.asset]!, box: sbox, clip };
    })();
    return { asset: safe[layer.asset]!, box, q, ...(layer.screen ? { screen: layer.screen } : {}), ...(person ? { person } : {}), ...(surface ? { surface } : {}) };
  })();
  // Büyütme balonu: anlatılan küçük nesne yuvarlak pencerede büyük; yüzleri, gövdeleri ve yazıları örtmeyen, çekim
  // başına bir kez seçilen yerde (insetSpot). Makro varsa nesne zaten büyük: balon açılmaz (inceleme: "balon aynı nesneyi
  // tekrar ediyor").
  const inset = (() => {
    if (!insets || bg?.meta.exact || o.overlay || close) return undefined;
    const zoom = Math.max(cam.zoomFrom, cam.zoomTo);
    // Mobilya (masa, tezgâh) balona girmez; içerikli ekranı olan her nesne girer.
    const isProp = (i: number) => {
      const a = safe[spec.layers[i]!.asset]!;
      return a.kind === "prop" && (!isFurniture(a) || spec.layers[i]!.screen !== undefined);
    };
    const index = calloutTarget(spec, placed, isProp, zoom, subject, (i) => screenShareOf(safe[spec.layers[i]!.asset]!));
    if (index === undefined) return undefined;
    const layer = spec.layers[index]!;
    // Ekranlı nesnenin balonu da çekimin ekran içeriğini gösterir.
    const person = screenPersonOf(safe, layer.screen?.person);
    // Balon nesne (üstünde durduğu yüzey, onu tutan) sahneye girdikten sonra açılır: sahne parça parça kurulurken (4 Kas)
    // NVIDIA s2-sh1'de çip masayla birlikte çekimin %31'inde belirirken balonu %10'da açılıp boş yeri gösteriyordu.
    const entered = [index, layer.on, layer.heldBy]
      .flatMap((i) => (i === undefined ? [] : spec.layers[i]!.anims))
      .reduce((end, a) => (ENTRANCE_ANIMS.has(a.type) ? Math.max(end, a.end) : end), 0);
    const spot = insetSpot(model, shotId, dur, fps, width, height, index, entered);
    if (!spot) return undefined;
    // İşaret çizgisi nesneyi kare kare izler; balonun kendisi yerinde durur. Ekran yazısında çizgi ekranın kenarında biter.
    const { target: point } = insetScene(model, k, motions, drawnAt, heads, texts, bubbles, index);
    const target = leaderTip(spot, point, screenAt(model, motions, k, drawnAt.get(index)!));
    return { asset: safe[layer.asset]!, target, at: [spot[0], spot[1]] as [number, number], ...(layer.screen ? { screen: layer.screen } : {}), ...(person ? { person } : {}), ...(entered ? { from: entered } : {}) };
  })();
  const particles = (spec.effects ?? []).some((e) => (PARTICLE_EFFECTS as readonly string[]).includes(e.kind));
  const fxLayout = particles ? effectLayout(model, motions, drawnAt, k, p, dur) : undefined;
  return { p, t, k, dur, motions, texts, drawnAt, ...(inset ? { inset } : {}), ...(close ? { macroView: close } : {}), bubbles, ...(fxLayout ? { fxLayout } : {}) };
}

/** Çekimin bir karesinin çizimi (shotModel + shotFrame'in sonucu). */
/** 2D kameranın k anındaki kırpması (sahnenin ekranda görünen dikdörtgeni): 3D kamerada lens kaydırması olur. */
export function cropAt(cam: VectorShot["camera"], k: number, centre: boolean): Crop {
  const { tx, ty, scale, panX } = cameraAt(cam, k, centre);
  return { x: -tx / scale - (panX / 100) * W, y: -ty / scale, scale };
}

/**
 * Kadrajın yan kenarında şerit kalacak figüran çizilmez: kameranın iki ucunda her figüran ya en az CROWD.sliver'ı kadar
 * kadrajda ya da (FACE_SAFE.out) dışarıda. Kalabalık kameradan önce dizilir; yer kamera kesinleşince ayıklanır.
 */
export function crowdInFrame(figures: readonly CrowdFigure[], crowd: NonNullable<VectorShot["crowd"]>, floorY: number, cam: VectorShot["camera"], centre: boolean): CrowdFigure[] {
  const ends = ([0, 1] as const).map((k) => {
    const c = cropAt(cam, k, centre);
    return { k, l: c.x, r: c.x + W / c.scale };
  });
  return figures.filter((f) =>
    ends.every(({ k, l, r }) => {
      const at = figureAt(f, crowd, k, floorY);
      const seen = Math.max(0, Math.min(at.x + at.w / 2, r) - Math.max(at.x - at.w / 2, l)) / at.w;
      return seen <= FACE_SAFE.out || seen >= CROWD.sliver;
    }),
  );
}

/** Çekimin 3D kurgusu (kareden bağımsız): kamera, katmanların rolü ve uzaklığı, kamera hareketi. */
export interface WorldSetup {
  cam: StageCam;
  layers: Map<number, WorldLayer>;
  move: WorldMove;
}

/**
 * 3D kurgu: odanın zemin çizgisinden kamera, katmanların uzaklığı, hareketin ekseni (yakın çekimin öznesi, yoksa anlatılan
 * nesne, yoksa kameranın odağına en yakın kişi; kimse yoksa kare ortası) ve iki uçta yüzleri ve oda boyasını tutan hareket.
 */
export function worldSetup(model: Pick<ShotModel, "spec" | "safe" | "placed" | "cam" | "centre" | "subject">, shotId: string): WorldSetup {
  const { spec, safe, placed, cam: cam2, centre, subject } = model;
  const cam = stageCam(floorYOf(spec, safe));
  const layers = worldLayers(model, cam);
  const people = placed.filter((pl) => safe[spec.layers[pl.index]!.asset]!.kind === "character");
  const focus: [number, number] = [cam2.focusX ?? W / 2, cam2.focusY ?? H / 2];
  const gap = (pl: PlacedLayer) => Math.hypot(pl.x - focus[0], pl.y - pl.height / 2 - focus[1]);
  const near = [...people].sort((a, b) => gap(a) - gap(b))[0];
  const hub = placed.find((pl) => pl.index === (subject ?? spec.key)) ?? near;
  const pivot = hub ? unproject(cam, hub.x, hub.y - hub.height / 2, layers.get(hub.index)!.d) : unproject(cam, W / 2, H / 2, cam.d0 * 1.5);
  const faces = people.map((pl) => faceKeep(cam, pl, layers.get(pl.index)!.d));
  const legs = people.filter((pl) => !pl.sitting).map((pl) => legKeep(cam, pl, layers.get(pl.index)!.d));
  // Yürüyen kişinin yönü (ilk yürüyen): kamera onunla birlikte kayar.
  const walk = people
    .map((pl) => spec.layers[pl.index]!.anims.find((a) => (a.type === "walk" || a.type === "move") && a.toX !== undefined && a.toX !== spec.layers[pl.index]!.x))
    .map((a, n) => (a ? a.toX! - spec.layers[people[n]!.index]!.x : 0))
    .find((d) => d !== 0);
  // Çekimin konusu bir nesne mi (yakın çekimin öznesi ya da anahtar nesne): yakın çekimde kamera ona yaklaşır.
  const topic = subject ?? spec.key;
  const detail = topic !== undefined && safe[spec.layers[topic]?.asset ?? ""]?.kind === "prop";
  const want = shotMove({ move: spec.camera.move, zoom: [cam2.zoomFrom, cam2.zoomTo], people: people.length, walk, detail, shotId });
  const move = moveFor(cam, want, pivot, [cropAt(cam2, 0, centre), cropAt(cam2, 1, centre)], faces, legs);
  return { cam, layers, move };
}

/** Karenin 3D hali: kırpma, kamera, öğeler, figürlerin pozları ve kafaya bağlı yazıların kayması. */
export interface WorldFrame {
  crop: Crop;
  view: ReturnType<typeof worldView>;
  items: WorldItem[];
  figures: Map<number, FigureState>;
  /** Kişi etiketi en yakın kafayla birlikte kayar (bilgi kartı yerinde kalır). */
  text: (t: PlacedText) => PlacedText;
  /** Konuşma balonu konuşanın kafasıyla birlikte kayar. */
  bubble: (b: BubbleView) => BubbleView;
  /** Büyüteç yerinde kalır, göstergesi nesnenin hareketli kameradaki yerine kayar. */
  inset: (i: NonNullable<ShotFrame["inset"]>) => NonNullable<ShotFrame["inset"]>;
  /**
   * Figüran kendi derinliğinde: ayakları ve başı hareketli kameradan yeniden izdüşer (28 Kas: kalabalık 2D kamerayla
   * kalıyordu, kamera kayınca ya da yaklaşınca oda ve kişiler hareket ederken figüranlar zeminde kayıyordu).
   */
  stand: (meters: number, at: CrowdAt) => CrowdAt;
  /**
   * Arka duvarın düzlemi (sahne px'inde CSS dönüşümü): havadaki 3D illüstrasyon kişilerin arkasında çizilir, duvarla
   * birlikte kayar ve büyür (28 Kas: 2D kırpmada kalıyor, kamera kayınca oda hareket ederken yerinde duruyordu).
   */
  wall: string;
}

/** Klavyedeki eller (keysOver): "behind" ön kolları gizler, { top } yalnız ön kolları masanın üstüne kadar çizer. */
type Hands = "behind" | { top: number };

/** Kafaya bağlı yazının en çok bu kadar uzaktaki kafaya bağlandığı sayılır (ekran px). */
export const WORLD_TAG = { reach: 360 } as const;

/** Levhanın piksel boyu: kameranın en büyük yaklaşmasında ekrandaki boyunun 1,25 katı, en çok 2048. */
export function rasterPx(w: number, h: number, zoom: number): [number, number] {
  const q = Math.min(1.25 * zoom, 2048 / Math.max(w, h, 1));
  return [Math.max(1, Math.ceil(w * q)), Math.max(1, Math.ceil(h * q))];
}

/**
 * Karenin 3D hali (worldSetup'tan): katmanların o anki kutuları dünyaya taşınır, kukla ve levhaların çizimi o anki
 * işaretlemeden (layerMarkup: iskelet pozu, konuşan ağız, elle çizim, ekran içeriği) rasterlanır.
 */
export function worldFrame(
  setup: WorldSetup,
  o: Pick<ShotModel, "spec" | "safe" | "placed" | "cam" | "centre" | "keys"> & {
    drawnAt: Map<number, PlacedLayer>;
    motions: Map<number, Motion>;
    k: number;
    p: number;
    dur: number;
    shotId: string;
    paper?: string | undefined;
    /** Alan derinliği: katmanın bulanıklığı (ekran px, depthOfField); levhanın dokusuna basılır. */
    blur?: Map<number, number> | undefined;
  },
): WorldFrame {
  const { spec, safe, placed, drawnAt, motions, k, p, dur, shotId, paper } = o;
  const crop = cropAt(o.cam, k, o.centre);
  const view = worldView(setup.cam, setup.move, k);
  const zoom = Math.max(o.cam.zoomFrom, o.cam.zoomTo);
  const boxes = new Map<number, WorldBox>();
  for (const pl of placed) {
    const d = drawnAt.get(pl.index)!;
    const m = motions.get(pl.index)!;
    const layer = spec.layers[pl.index]!;
    boxes.set(pl.index, { x: d.x + m.tr.x, y: d.y + m.tr.y, width: d.width * m.tr.scale, height: d.height * m.tr.scale, rotate: layer.rotate + m.tr.rotate, opacity: layer.opacity * m.tr.opacity, flip: m.flip });
  }
  const markup = (i: number, hands?: Hands) => {
    const layer = spec.layers[i]!;
    const d = drawnAt.get(i)!;
    const mk = layerMarkup({ layer, asset: safe[layer.asset]!, motion: motions.get(i)!, prefix: `${shotId}-${i}-`, paper, draw: drawOf(layer.anims, p), zoom, person: screenPersonOf(safe, layer.screen?.person), w: d.width, h: d.height, hands });
    return { layer, d, mk };
  };
  // Klavyedeki eller (keysOver, 2D'deki gibi): yazan kuklanın ön kolları levhasında gizlenir, cihazın hemen önündeki
  // ikinci levhada yalnız ön kollar ve eller, masanın üstüne kadar çizilir. Yoksa eller cihaz levhasının arkasında kalırdı.
  const typing = (i: number) => !motions.get(i)!.side && spec.layers[i]!.anims.some((a) => a.type === "typing" && gestureWeight(p, a, dur) > 0);
  const keys = [...(o.keys ?? [])].filter(([i]) => typing(i));
  const raster = (i: number, hands?: Hands): Raster | undefined => {
    const { layer, d, mk } = markup(i, hands);
    const draw = drawOf(layer.anims, p);
    const css = mk.css.rig + mk.css.speak + mk.css.hands + (mk.plan ? drawCss(mk.plan, draw!) : "");
    const flip = motions.get(i)!.flip;
    // Ekran içeriği: aynalanan levhada yazı düz okunsun diye önceden aynalanır; elle çizilirken çizim bitince açılır.
    const box = mk.face?.box;
    const face = mk.face && box && (draw === undefined || draw >= 1) ? `<g transform="translate(${flip ? box.x + box.w : box.x} ${box.y})${flip ? " scale(-1 1)" : ""}">${mk.face.svg}</g>` : "";
    const px = rasterPx(d.width, d.height, zoom);
    // Ekran px'i doku px'ine (dokunun kutuya oranı / kameranın ölçeği); yarım px adımla: her karede yeniden rasterlanmasın.
    const soft = Math.round((o.blur?.get(i) ?? 0) * 2) / 2;
    const blur = soft ? Math.round(((soft * px[0]) / d.width / lensScale(o.cam, k)) * 10) / 10 : 0;
    // Yalnız ön kollar: geri kalanı gizli (parçalar görünür kalır), masanın üstünden aşağısı kırpılır.
    const tr = motions.get(i)!.tr;
    const body = hands && hands !== "behind" ? `<defs><clipPath id="${shotId}-${i}-kc"><rect width="${d.width}" height="${Math.max(0, d.height - Math.max(0, (d.y + tr.y - hands.top) / tr.scale)).toFixed(2)}"/></clipPath></defs><g clip-path="url(#${shotId}-${i}-kc)" style="visibility:hidden">${mk.svg}</g>` : mk.svg + face;
    return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${px[0]}" height="${px[1]}" viewBox="0 0 ${d.width} ${d.height}">${css ? `<style>${css}</style>` : ""}${body}</svg>`, px, ...(blur ? { blur } : {}) };
  };
  const screen = (i: number): [number, number, number, number] | undefined => {
    const { d, mk } = markup(i);
    if (!mk.rect) return undefined;
    const b = screenBox(safe[spec.layers[i]!.asset]!.svg, mk.rect, d.width, d.height);
    return [b.x / d.width, b.y / d.height, (b.x + b.w) / d.width, (b.y + b.h) / d.height];
  };
  const behind = new Set(keys.map(([i]) => i));
  const items = worldItems({ spec, safe, placed }, setup.cam, setup.layers, boxes, { colour: (i) => mainColour(safe[spec.layers[i]!.asset]!), raster: (i) => raster(i, behind.has(i) ? "behind" : undefined), screen });
  for (const [i, kb] of keys) {
    // Yazan hep kukla (keysOver 3D figürü almaz). Taban kamerada kişinin levhasıyla aynı yere düşer (aynı kutu, daha yakın
    // uzaklıkta, o oranda küçük).
    const b = boxes.get(i)!;
    const d = setup.layers.get(kb.device)!.d - WORLD.stack;
    const m = d / setup.cam.f;
    items.push({ index: -1 - i, kind: "card", pos: unproject(setup.cam, b.x, b.y, d), opacity: b.opacity, w: b.width * m, h: b.height * m, flip: b.flip, rotate: b.rotate, raster: raster(i, { top: kb.top })! });
  }
  const figures = new Map<number, FigureState>();
  for (const item of items) {
    if (item.kind !== "figure") continue;
    const m = motions.get(item.index)!;
    figures.set(item.index, { spec: safe[spec.layers[item.index]!.asset]!.meta.figure!, pose: m.pose ?? {}, turn: m.turn, profile: m.profile });
  }
  // Kafalar: 2D'deki ekran yeri ve hareketli kameradaki kayması (ekran px).
  const heads = placed
    .filter((pl) => safe[spec.layers[pl.index]!.asset]!.kind === "character")
    .map((pl) => {
      const b = boxes.get(pl.index)!;
      const at: [number, number] = [b.x, b.y - b.height * (1 - (pl.proportion ? 0.025 : HEAD_TOP))];
      const [dx, dy] = shiftOf(setup.cam, view, at[0], at[1], setup.layers.get(pl.index)!.d);
      return { screen: toScreen(crop, at[0], at[1]), dx: dx * crop.scale, dy: dy * crop.scale };
    });
  const far = (h: (typeof heads)[number], x: number, y: number) => Math.hypot(h.screen[0] - x, h.screen[1] - y);
  const nearest = (x: number, y: number) => {
    const best = [...heads].sort((a, b) => far(a, x, y) - far(b, x, y))[0];
    return best && far(best, x, y) <= WORLD_TAG.reach ? best : undefined;
  };
  const text = (t: PlacedText): PlacedText => {
    const h = t.card ? undefined : nearest(t.x, t.y);
    return h ? { ...t, x: t.x + h.dx, y: t.y + h.dy } : t;
  };
  const bubble = (b: BubbleView): BubbleView => {
    const [x, y] = b.tail?.tip ?? [b.box.x + b.box.w / 2, b.box.y + b.box.h];
    const h = nearest(x, y);
    if (!h) return b;
    const mv = ([px, py]: readonly [number, number]): [number, number] => [px + h.dx, py + h.dy];
    return { ...b, box: { ...b.box, x: b.box.x + h.dx, y: b.box.y + h.dy }, ...(b.tail ? { tail: { base: [mv(b.tail.base[0]), mv(b.tail.base[1])], tip: mv(b.tail.tip) } } : {}) };
  };
  const inset = (i: NonNullable<ShotFrame["inset"]>): NonNullable<ShotFrame["inset"]> => {
    // Büyütecin nesnesi: aynı çizimi kullanan ilk katman (büyüteç her zaman bir katmanın nesnesine açılır).
    const index = spec.layers.findIndex((l) => safe[l.asset]?.id === i.asset.id);
    const [sx, sy] = [i.target[0] / crop.scale + crop.x, i.target[1] / crop.scale + crop.y];
    const [dx, dy] = shiftOf(setup.cam, view, sx, sy, setup.layers.get(index)!.d);
    return { ...i, target: [i.target[0] + dx * crop.scale, i.target[1] + dy * crop.scale] };
  };
  const stand = (meters: number, at: CrowdAt): CrowdAt => {
    // Taban kamerada boyu bu uzaklığa düşer (D = f × boy / px).
    const d = (setup.cam.f * meters) / at.h;
    const [fx, fy] = shiftOf(setup.cam, view, at.x, at.y, d);
    const [, hy] = shiftOf(setup.cam, view, at.x, at.y - at.h, d);
    const h = at.h + fy - hy;
    return { x: at.x + fx, y: at.y + fy, h, w: (at.w * h) / at.h };
  };
  // Duvar düzlemi: tek uzaklıkta öteleme ve ölçek (yörüngenin küçük eğikliği yok sayılır).
  const wallD = setup.cam.back - WORLD.wall;
  const [ax, ay] = shiftOf(setup.cam, view, W / 2, H / 2, wallD);
  const [bx] = shiftOf(setup.cam, view, W, H / 2, wallD);
  const s = (W / 2 + bx - ax) / (W / 2);
  const wall = `translate(${(W / 2 + ax - (s * W) / 2).toFixed(3)}px, ${(H / 2 + ay - (s * H) / 2).toFixed(3)}px) scale(${s.toFixed(5)})`;
  return { crop, view, items, figures, text, bubble, inset, stand, wall };
}

function ShotStage({
  visual,
  spec,
  safe,
  placed,
  keys,
  bg,
  cam,
  centre,
  fit,
  p,
  t,
  k,
  dur,
  motions,
  texts,
  drawnAt,
  inset,
  macroView,
  bubbles,
  fxLayout,
  lineStyle,
  ambience,
  grain,
  texture,
  paper,
  light,
  c0,
  c1,
  accent,
  width,
  height,
  crowd,
  subject,
  macro,
  craft,
  typography,
  world,
  dialogue,
}: ShotModel &
  ShotFrame & {
    world?: boolean;
    visual: Visual;
    craft?: StyleCraft;
    typography?: Typography;
    lineStyle: LineStyle;
    ambience: Visual["ambience"];
    grain: ReturnType<typeof textureLayer>;
    texture: Texture;
    /** Kâğıt rengi (suluboya paketleri): sahnenin zemini ve kişi/nesne boyasının altı. */
    paper: string | undefined;
    /** Paletin en açık rengi (içi boş makro nesnenin zemini). */
    light: string;
    c0: string;
    c1: string;
    accent: string;
    width: number;
    height: number;
  }) {
  // Sinematografi (lens.ts): kamera yaklaştıkça netlik özneye çekilir, önü ve arkası derinliğine göre bulanıklaşır;
  // kamera hafifçe nefes alır. Bulanıklık ekran px'i, kameranın içindeki öğeye ölçeğe bölünerek yazılır.
  const flat = craft?.material === "poster";
  const dof = flat ? undefined : depthOfField({ spec, safe, placed, cam, bg, subject, macro, crowd }, k, p);
  const local = (px: number) => px / lensScale(cam, k);
  const bgBlur = dof ? local(dof.bg) : 0;
  const crowdBlur = dof?.crowd ? local(dof.crowd) : 0;
  const crowdOf = (el: ReactElement) =>
    crowdBlur ? (
      <div key="crowd" style={{ position: "absolute", left: 0, top: 0, width: W, height: H, filter: `blur(${crowdBlur.toFixed(2)}px)` }}>
        {el}
      </div>
    ) : (
      el
    );
  // 3D sahne: WebGL açılamazsa çekim 2D çizilir (kimse kaybolmaz).
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  // Diyalog yerleşimi kişileri tuval üstünde büyütüp taşır: 3D sahne kurulmaz.
  const live3d = Boolean(world) && !failed && !bg?.meta.exact && !dialogue;
  const setup = useMemo(() => (live3d ? worldSetup({ spec, safe, placed, cam, centre, subject }, visual.shotId) : undefined), [live3d, spec, safe, placed, cam, centre, subject, visual.shotId]);
  const w3 = setup ? worldFrame(setup, { spec, safe, placed, cam, centre, keys, drawnAt, motions, k, p, dur, shotId: visual.shotId, paper, blur: dof?.layers }) : undefined;
  // Suluboyada odanın saydam boyası kâğıdın üstünde (koyu palet degradesi zemini çamur rengine çeviriyordu).
  const stage = (
    <AbsoluteFill style={{ overflow: "hidden", background: flat ? c0 : (paper ?? `linear-gradient(160deg, ${c0}, ${c1})`) }}>
      {lineStyle === "sketch" && (
        // El çizimi titreşimi: sabit gürültüyle konturlar hafifçe dalgalanır.
        <svg width={0} height={0} style={{ position: "absolute" }}>
          <filter id="ys-sketch">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves={1} seed={3} />
            <feDisplacementMap in="SourceGraphic" scale={3} />
          </filter>
        </svg>
      )}
      {w3 && setup ? (
        <>
          <WorldRoom cam={setup.cam} view={w3.view} crop={w3.crop} svg={bg?.svg} tint={c0} blur={dof?.bg ?? 0} onFail={fail} />
          {/* Odayla kişiler arasında 2D kalanlar: arkadaki atmosfer, 3D illüstrasyon, figüranlar (2D kamerayla). */}
          <AbsoluteFill style={{ transform: cameraTransform(cam, k, centre), transformOrigin: "0 0" }}>
            {BEHIND.has(ambience) && <Ambience kind={ambience} seed={visual.shotId} size={[W, H]} />}
            {DEPTH.has(ambience) && <Ambience kind={ambience} seed={visual.shotId} size={[W, H]} part="far" />}
            <AbsoluteFill style={{ transform: w3.wall, transformOrigin: "0 0" }}>
              <SceneIllustrations spec={spec} p={p} durationSec={dur} />
            </AbsoluteFill>
            {crowd && crowdOf(<Crowd crowd={spec.crowd!} figures={crowd.figures} p={p} t={t} prefix={`${visual.shotId}-cr-`} lineStyle={lineStyle} floorY={crowd.floorY} place={w3.stand} />)}
          </AbsoluteFill>
          <WorldStage cam={setup.cam} view={w3.view} crop={w3.crop} items={w3.items} figures={w3.figures} side={lightOf(bg)} onFail={fail} />
        </>
      ) : (
        <AbsoluteFill
          style={{
            // Yakın çekim: odak noktasına doğru yaklaşır ve onu ortalar. Kameranın nefesi ekran düzleminde, en sonda
            // (haritada yok: veri sabit durur).
            transform: `${craft || bg?.meta.exact ? "" : `${cameraDrift(visual.shotId, t)} `}${cameraTransform(cam, k, centre)}`,
            transformOrigin: "0 0",
            // Makro ek çekimde netlik nesneye çekilir: sahne bulanıklaşır ve kararır. Filtre ölçeklenen kamera div'inde
            // kameranın ölçeğiyle büyür (5 Kas: 10 px, 2,5 kat yakın çekimde ekranda 25 px'ti, kişiler "bulanık hayalet"):
            // MACRO.blur ekran px'idir.
            ...(macroView && macroView.q > 0 ? { filter: `blur(${local(MACRO.blur * macroView.q).toFixed(2)}px) brightness(${(1 - MACRO.dim * macroView.q).toFixed(3)})` } : {}),
          }}
        >
          {bg?.meta.globe && (
            // Küre three.js ile 3D çizilir; SVG'nin tabanı (küre, ülkeler) gizlenir, rotalar ve işaretler küre durunca belirir.
            <>
              <Globe3D globe={bg.meta.globe} p={p} seed={visual.shotId} />
              <style>{`#${visual.shotId}-bg-globe-base{display:none}`}</style>
            </>
          )}
          {bg && (
            <AbsoluteFill
              // Arka plan geri çekilir: soluk, düşük kontrastlı ve hafif koyu; dolu duvar detayı karakterle yarışmasın.
              // Harita bilgi taşır: renkleri olduğu gibi kalır.
              // Alan derinliğinde duvar da bulanıklaşır; kenarı saydamla karışıp açılmasın diye bulanıklık kadar büyütülür.
              style={{
                filter: dialogue?.soften ? "blur(14px) brightness(0.78)" : flat || bg.meta.exact ? undefined : `saturate(0.78) contrast(0.86) brightness(0.94)${bgBlur ? ` blur(${bgBlur.toFixed(2)}px)` : ""}`,
                opacity: bg.meta.globe ? clamp01((p - GLOBE_SETTLE) / 0.06) : undefined,
                // Bulanık oda kenarda açılmasın diye biraz büyütülür.
                ...(dialogue?.soften ? { transform: "scale(1.04)" } : bgBlur ? { transform: `scale(${(1 + (2 * bgBlur) / H).toFixed(4)})` } : {}),
              }}
              dangerouslySetInnerHTML={{ __html: prefixSvgIds(fitSvg(bg.svg, "slice"), `${visual.shotId}-bg-`) }}
            />
          )}
          {bg?.meta.exact && (
            // Harita 1920×1080 üretilir: etiket koordinatları tuvalle birebir, kamerayla birlikte yakınlaşır.
            <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
              <MapOverlay meta={bg.meta} p={bg.meta.globe ? overlayProgress(p) : p} prefix={`${visual.shotId}-bg-`} />
            </div>
          )}
          {BEHIND.has(ambience) && <Ambience kind={ambience} seed={visual.shotId} size={[W, H]} />}
          {DEPTH.has(ambience) && <Ambience kind={ambience} seed={visual.shotId} size={[W, H]} part="far" />}
          <SceneIllustrations spec={spec} p={p} durationSec={dur} />
          <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
            {placed.flatMap((pl, n) => {
              const layer = spec.layers[pl.index]!;
              const asset = safe[layer.asset]!;
              // Figüranlar ilk önlerindeki katmandan hemen önce (yoksa en sonda) çizilir.
              const extras =
                crowd && pl.z >= crowd.z && (n === 0 || placed[n - 1]!.z < crowd.z)
                  ? [crowdOf(<Crowd key="crowd" crowd={spec.crowd!} figures={crowd.figures} p={p} t={t} prefix={`${visual.shotId}-cr-`} lineStyle={lineStyle} floorY={crowd.floorY} />)]
                  : [];
              const props = (i: number) => {
                const l = spec.layers[i]!;
                const a = safe[l.asset]!;
                return {
                  layer: l,
                  asset: a,
                  placed: drawnAt.get(i)!,
                  motion: motions.get(i)!,
                  sketch: lineStyle === "sketch",
                  draw: drawOf(l.anims, p),
                  zoom: Math.max(cam.zoomFrom, cam.zoomTo),
                  person: screenPersonOf(safe, l.screen?.person),
                  blur: local(dof?.layers.get(i) ?? 0),
                  // Kişiler hareket bulanıklığı almaz: bacakları kendi adımıyla oynar, bütün gövdenin izi yüzü siliyordu.
                  streak: a.kind === "character" ? undefined : motionBlur(motions.get(i)!.shift, placed.find((o) => o.index === i)!.height, lensScale(cam, k)),
                  paper,
                  craft,
                  progress: printProgress(l.anims, p),
                };
              };
              // Klavyedeki eller (keysOver): yazarken ön kollar cihazdan hemen sonra çizilir.
              const typing = (i: number) => !motions.get(i)!.side && spec.layers[i]!.anims.some((a) => a.type === "typing" && gestureWeight(p, a, dur) > 0);
              const over = [...(keys ?? [])].filter(([i, kb]) => kb.device === pl.index && typing(i));
              return [
                ...extras,
                <Layer key={pl.index} {...props(pl.index)} prefix={`${visual.shotId}-${pl.index}-`} {...(keys?.has(pl.index) && typing(pl.index) ? { hands: "behind" as const } : {})} />,
                ...over.map(([i, kb]) => <Layer key={`${i}-k`} {...props(i)} prefix={`${visual.shotId}-${i}-k-`} hands={{ top: kb.top }} />),
              ];
            })}
            {crowd &&
              placed.every((pl) => pl.z < crowd.z) &&
              crowdOf(<Crowd crowd={spec.crowd!} figures={crowd.figures} p={p} t={t} prefix={`${visual.shotId}-cr-`} lineStyle={lineStyle} floorY={crowd.floorY} />)}
          </div>
          {/* Işık odanın bir yanından düşer (light.ts: pencerenin yanı, yoksa odaya bağlı); haritada yok. */}
          {bg && !bg.meta.exact && !flat && <AbsoluteFill data-light style={keyLight(lightOf(bg))} />}
        </AbsoluteFill>
      )}
      {!flat && <AbsoluteFill style={MOOD_GRADE[spec.mood]} />}
      {grain && (
        // Durağan doku katmanı resim olarak: tarayıcı bir kez rasterlar (satır içi SVG filtresi her karede yeniden
        // hesaplanıyordu: render %40–60 yavaşladı). Kameradan bağımsız, kağıt gibi sabit.
        <Img
          data-texture={texture}
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(grain.svg)}`}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: grain.opacity * (flat ? 0.25 : 1) }}
        />
      )}
      {!flat && <AbsoluteFill style={{ background: "radial-gradient(ellipse at center, rgba(0,0,0,0) 55%, rgba(0,0,0,0.32) 100%)" }} />}
      {!BEHIND.has(ambience) && <Ambience kind={ambience} seed={visual.shotId} size={[W, H]} {...(DEPTH.has(ambience) ? { part: "near" as const } : {})} />}
      <SceneEffects spec={spec} p={p} durationSec={dur} seed={visual.shotId} layout={fxLayout} />
      {/* 3D sahnede büyüteç kalır (göstergesi nesneyle kayar); makro yok (sahneyi büyüten 2D katmanlarıdır). */}
      {inset && <Callout {...(w3 ? w3.inset(inset) : inset)} p={p} prefix={`${visual.shotId}-co-`} accent={readable(accent) ?? "#ffd84d"} paper={paper} />}
      {macroView && macroView.q > 0 && !w3 && <Macro {...macroView} prefix={`${visual.shotId}-mc-`} paper={paper} light={light} />}
      {/* Konuşma balonları kameranın dışında (yazı karede hep aynı boyda); konuşanın yüzünün yanında. */}
      {bubbles.length > 0 && (
        <svg data-bubbles width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} dangerouslySetInnerHTML={{ __html: (w3 ? bubbles.map(w3.bubble) : bubbles).map(bubbleSvg).join("") }} />
      )}
      {/* Yazılar kamera hareketinin dışında: zoom onları altyazı bölgesine itmesin. */}
      <div style={{ position: "absolute", left: 0, top: 0, width: W, height: H }}>
        {(w3 ? texts.map(w3.text) : texts).map((placed, i) => (
          <Text key={i} placed={placed} p={p} t={t} seed={`${visual.shotId}-t${i}`} accent={accent} dur={dur} craft={craft} paperColor={c0} inkColor={c1} typography={typography} />
        ))}
      </div>
    </AbsoluteFill>
  );

  if (width === W && height === H) return stage;
  // Başka en-boy oranı (9:16 Shorts): sahne 1920×1080 tuvalde çizilir ve kırpılmadan ortaya sığdırılır; boşluğu aynı
  // arka planın bulanık, büyütülmüş kopyası doldurur. Yerleşim, yazı ve harita koordinatları değişmez.
  // Dikeyde tam sığdırma sahneyi çok küçültür: 1,3 kat yakın çekim (kenarlardan ~%12 kırpılır). İçerik zaten orta
  // bantta (x 420–1500, arka plan kuralı) yerleşir; yatay/kareye yakın oranlarda büyütme yapılmaz.
  return (
    <AbsoluteFill style={{ overflow: "hidden", background: flat ? c0 : `linear-gradient(160deg, ${c0}, ${c1})` }}>
      {bg && !flat && (
        <AbsoluteFill
          style={{ filter: "blur(28px) brightness(0.7) saturate(0.9)", transform: "scale(1.15)" }}
          dangerouslySetInnerHTML={{ __html: prefixSvgIds(fitSvg(bg.svg, "slice"), `${visual.shotId}-bd-`) }}
        />
      )}
      <div
        style={{
          position: "absolute",
          width: W,
          height: H,
          left: (width - W * fit) / 2,
          top: (height - H * fit) / 2,
          transform: `scale(${fit})`,
          transformOrigin: "0 0",
        }}
      >
        {stage}
      </div>
    </AbsoluteFill>
  );
}
