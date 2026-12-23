"use client";

import { styleForLook, VideoLook } from "@ys/core/look";
import { useRef } from "react";
import { useI18n } from "../../app/locale-provider";
import { Secenek } from "./choice-group";
import { GorunumSimgesi } from "./icons";

/**
 * Videonun üç görünümü: Animasyon, Çizgi, Gerçekçi. `style` verilirse seçim değişince görünüme uyan stili
 * `onStyleSuggest` ile önerir: Gerçekçi'ye geçince gerçekçi bir stil, geri dönünce önceki stil (plan §7.6).
 */
export function GorunumKutusu({ value, onChange, style, onStyleSuggest, part }: {
  value: VideoLook;
  onChange: (look: VideoLook) => void;
  style?: string;
  onStyleSuggest?: (style: string) => void;
  part?: string;
}) {
  const { t } = useI18n();
  // Gerçekçi'ye geçmeden önceki stil; başka görünüme dönülünce geri verilir.
  const before = useRef<string | undefined>(undefined);
  const pick = (look: VideoLook) => {
    if (look === value) return;
    onChange(look);
    if (style === undefined) return;
    const next = styleForLook(look, style, before.current);
    if (look === "realistic") before.current = style;
    if (next !== style) onStyleSuggest?.(next);
  };
  return (
    <Secenek
      stacked
      label={t("look.title")}
      part={part}
      value={value}
      onChange={pick}
      options={VideoLook.options.map((look) => ({ value: look, label: t(`look.${look}`), hint: t(`look.${look}.hint`), icon: <GorunumSimgesi look={look} /> }))}
    />
  );
}
