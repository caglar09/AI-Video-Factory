import { z } from "zod";
import { STYLE_AUTO, STYLE_CUSTOM, STYLE_PACKS, stylePackOf, type StylePack } from "./styles.ts";

/*
 * Videonun görünümü (plan §7.6): Animasyon, Çizgi, Gerçekçi. Üretimin asıl alanı `motionMode`dur; görünüm ekranda hangi
 * kutunun seçili olduğunu söyler ve verilmeyen ayarların varsayılanını belirler. Eşleme yalnız bu dosyadadır.
 */
export const VideoLook = z.enum(["animation", "drawing", "realistic"]);
export type VideoLook = z.infer<typeof VideoLook>;

/** Gerçekçi görünümün varsayılan stili. Paket adı koddan yalnız burada geçer; kalan her yer `realistic` işaretini okur. */
export const DEFAULT_REALISTIC_STYLE_ID = "photoreal-cinematic";

/** "Önemli anlar"da hareketli çekim oranı. */
export const KEY_MOMENTS_RATIO = 0.2;

export const LOOK_MODES = { animation: "mixed", drawing: "vector", realistic: "animated" } as const satisfies Record<VideoLook, LookMotion>;
type LookMotion = "animated" | "mixed" | "still" | "vector";

/** Kayıtta görünüm yazmıyorsa eski ayarlardan okunur: vektör Çizgi'dir, gerçekçi paket Gerçekçi, kalanı Animasyon. */
export function lookOf(input: { look?: VideoLook; motionMode?: LookMotion; stylePack?: string }): VideoLook {
  return input.look ?? (input.motionMode === "vector" ? "drawing" : stylePackOf(input.stylePack)?.realistic ? "realistic" : "animation");
}

/** Hareket seçimi görünümü geçersiz kılıyorsa (çizgi yalnız vektörde, vektör yalnız çizgide) ona uyan görünüm. */
export function lookForMotion(look: VideoLook, motionMode: LookMotion, stylePack?: string): VideoLook {
  if (motionMode === "vector") return "drawing";
  return look === "drawing" ? lookOf({ motionMode, stylePack }) : look;
}

/** Görünümün izin verdiği hazır paketler: Gerçekçi yalnız gerçekçi işaretlileri, ötekiler kalanları. */
export const allowsStyle = (look: VideoLook, pack: Pick<StylePack, "realistic">): boolean => (look === "realistic") === Boolean(pack.realistic);

/** Açıkça seçilen bu stil gerçekçi videoya uymaz: hazır bir pakettir ve gerçekçi işaretli değildir. */
export function clashesWithRealistic(stylePack: string | undefined): boolean {
  const pack = stylePackOf(stylePack);
  return pack !== undefined && !allowsStyle("realistic", pack);
}

/** Stil penceresinin ve otomatik stil seçiminin listesi; çizgi görünümde fotoğraf stilleri dışarıda. */
export const stylePacksFor = (look: VideoLook | undefined, packs: readonly StylePack[] = STYLE_PACKS): StylePack[] =>
  packs.filter((pack) => (!look || allowsStyle(look, pack)) && (look !== "drawing" || pack.character.fit !== "photo"));

/** Görünüm değişince önerilen stil: Gerçekçi'de gerçekçi bir stil (kendi stilin kalır), ondan çıkınca önceki stil. */
export function styleForLook(look: VideoLook, stylePack: string, before: string = STYLE_AUTO): string {
  if (stylePack === STYLE_CUSTOM) return stylePack;
  const realistic = Boolean(stylePackOf(stylePack)?.realistic);
  if (look === "realistic") return realistic ? stylePack : DEFAULT_REALISTIC_STYLE_ID;
  return realistic ? before : stylePack;
}

/**
 * Görünümü üretim girdisine çevirir. Ayrıca verilen hareket seçimi görünümden önce gelir (MCP ve CLI uyumu).
 * Animasyon'dayken gerçekçi bir paket seçilirse görünüm Gerçekçi'ye geçer (plan §7.6). Gerçekçi: gerçekçi olmayan paket yerine varsayılanı alır (kendi stilin kalır), kare denetimi hep açıktır.
 */
export function inputForLook(look: VideoLook, options: { motionMode?: LookMotion; aiClipRatio?: number; stylePack?: string; qa?: boolean } = {}) {
  const { aiClipRatio = KEY_MOMENTS_RATIO, stylePack = STYLE_AUTO, qa = true } = options;
  const wanted = look === "animation" && stylePackOf(stylePack)?.realistic ? "realistic" : look;
  const { motionMode = LOOK_MODES[wanted] } = options;
  const shown = lookForMotion(wanted, motionMode, stylePack);
  const realistic = shown === "realistic";
  return {
    look: shown,
    motionMode,
    aiClipRatio,
    qa: realistic || qa,
    stylePack: realistic ? styleForLook(shown, stylePack) : stylePack,
  };
}
