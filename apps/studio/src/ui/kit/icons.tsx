// Tasarım HTML'lerindeki simgeler. Hepsi süstür (aria-hidden); anlamı yanındaki yazı ya da aria-label taşır.
import type { VideoLook } from "@ys/core/look";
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

const LOOK_SHAPES: Record<VideoLook, ReactNode> = {
  animation: <><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M10 9l5 3-5 3z" /></>,
  drawing: <><path d="M5 19l1-4.5L16.5 4a2.1 2.1 0 0 1 3 3L9 17.5z" /><path d="M14.5 6l3 3M13 20h7" /></>,
  realistic: <><path d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.5" /></>,
};

export function GorunumSimgesi({ look }: { look: VideoLook }) {
  return <Svg size={40} stroke={1.4}>{LOOK_SHAPES[look]}</Svg>;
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

export function AramaSimgesi({ size = 18 }: { size?: number }) {
  return <Svg size={size} stroke={1.8}><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></Svg>;
}

export function UyariSimgesi({ size = 16 }: { size?: number }) {
  return <Svg size={size} stroke={2}><path d="M12 4l9 16H3zM12 10v4M12 17.2v.1" /></Svg>;
}

/** "Senaryo seçsin" kutusunun simgesi. */
export function YildizSimgesi() {
  return <Svg size={22} stroke={1.8}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z" /></Svg>;
}

const SOURCE_SHAPES = {
  topic: "M4 6h16M4 12h16M4 18h9",
  footage: "M4 5h16v14H4zM4 9h16M8 5v4M16 5v4",
  youtube: "M3 7h18v10H3zM10 10l5 2-5 2z",
  motion: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  dialogue: "M3 4h12v9H8l-5 3zM18 9h3v9h-1v3l-4-3h-6v-2",
} as const;

/** Videonun başlangıcı (04): bir konu, kendi çekimlerim, YouTube videosu, yazı ve grafik, hazır diyalog. */
export function KaynakSimgesi({ source }: { source: keyof typeof SOURCE_SHAPES }) {
  return <Svg size={20} stroke={1.8}><path d={SOURCE_SHAPES[source]} /></Svg>;
}
