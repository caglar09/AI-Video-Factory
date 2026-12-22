// Tasarım HTML'lerindeki simgeler. Hepsi süstür (aria-hidden); anlamı yanındaki yazı ya da aria-label taşır.
import type { ReactNode } from "react";

export type ToolId = "video" | "photo" | "character" | "game-asset" | "model3d";

/** Araçların rayda ve seçicilerde görünen sırası; "tool" sorgusunun değerleri. */
export const TOOL_IDS: readonly ToolId[] = ["video", "photo", "character", "game-asset", "model3d"];

const TOOL_SHAPES: Record<ToolId, ReactNode> = {
  video: <><rect x="3" y="6" width="12" height="12" rx="2.5" /><path d="M15 10.5l6-3v9l-6-3z" /></>,
  photo: <><rect x="3" y="4" width="18" height="16" rx="2.5" /><circle cx="8.5" cy="9.5" r="1.7" /><path d="M4 17l5-4.5 3.5 3 3.5-4 4.5 5" /></>,
  character: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" /></>,
  "game-asset": <><rect x="3" y="3" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="3" width="7.5" height="7.5" rx="2" /><rect x="3" y="13.5" width="7.5" height="7.5" rx="2" /><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" /></>,
  model3d: <><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /><path d="M4 7.5l8 4.5 8-4.5M12 12v9" /></>,
};

function Svg({ size, stroke, children }: { size: number; stroke: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" className="flex-none">
      {children}
    </svg>
  );
}

export function AracSimgesi({ tool, size = 22 }: { tool: ToolId; size?: number }) {
  return <Svg size={size} stroke={1.6}>{TOOL_SHAPES[tool]}</Svg>;
}

export function OkSimgesi() {
  return <Svg size={16} stroke={2}><path d="M6 9l6 6 6-6" /></Svg>;
}

export function TikSimgesi({ size = 14 }: { size?: number }) {
  return <Svg size={size} stroke={3}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>;
}

export function KapatSimgesi() {
  return <Svg size={20} stroke={1.8}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
}
