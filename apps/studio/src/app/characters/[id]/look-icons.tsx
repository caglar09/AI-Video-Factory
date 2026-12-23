/** Görünüm kutularının simgeleri (tasarım 06): yönler, yüzler ve pozlar. Özel görünümde yıldız. */
const SKIN = "#d9c08a";
const INK = "#18181a";

const frontBody = <path d="M10 64c1-18 9-26 22-26s21 8 22 26z" />;
const sideHead = (
  <>
    <path d="M22 22a12 12 0 0 1 23-4l5 7-4 2v5q-2 4-9 3A12 12 0 0 1 22 22z" />
    <path d="M16 64c0-17 6-26 16-26 9 0 13 9 13 26z" />
    <path d="M41 21h.1" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
  </>
);
const face = (features: string) => (
  <g fill="none" stroke={INK} strokeWidth="2.6" strokeLinecap="round">
    <circle cx="32" cy="31" r="21" fill={SKIN} stroke="none" />
    <path d="M25 29h.1M39 29h.1" strokeWidth="4" />
    <path d={features} />
  </g>
);
const figure = (body: string, head = 32) => (
  <g fill="none" stroke={SKIN} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
    <circle cx={head} cy="11" r="6" fill={SKIN} stroke="none" />
    <path d={body} />
  </g>
);

const ICONS: Record<string, React.ReactNode> = {
  front: (
    <>
      <circle cx="32" cy="22" r="12" />
      {frontBody}
      <path d="M28 21h.1M36 21h.1M28 27q4 3 8 0" stroke={INK} strokeWidth="2.4" fill="none" strokeLinecap="round" />
    </>
  ),
  right: sideHead,
  left: <g transform="matrix(-1 0 0 1 64 0)">{sideHead}</g>,
  back: (
    <>
      <circle cx="32" cy="22" r="12" />
      {frontBody}
      <path d="M32 44v14" stroke={INK} strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  "expression-1": face("M24 36q8 8 16 0"),
  "expression-2": face("M26 38q6-4 12 0M22 25l8-3M42 25l-8-3"),
  "expression-3": face("M25 39q7-6 14 0M22 22l8 3M42 22l-8 3"),
  "expression-4": face("M32 37m-3 0a3 3.5 0 1 0 6 0a3 3.5 0 1 0-6 0M23 20h6M35 20h6"),
  "pose-1": figure("M32 22v20M32 42l-7 18M32 42l7 18M32 27l-8 12M32 27l8 12"),
  "pose-2": figure("M31 22l-1 20M30 42l-11 17M30 42l10 8 3 11M31 27l-10 9M31 27l11 8"),
  "pose-3": figure("M26 22v20h16v18M26 28l12 8M26 42v18", 26),
  "pose-4": figure("M32 22v20M32 42l-6 18M32 42l6 18M32 27l-8 12M32 27l15-7"),
};

const STAR = <path d="M32 10l6.5 13.5 14.5 2-10.5 10 2.6 14.5L32 43l-13.1 7 2.6-14.5-10.5-10 14.5-2z" />;

export function LookIcon({ slotId, size = 66 }: { slotId: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 64 64" fill={SKIN}>
      {ICONS[slotId] ?? STAR}
    </svg>
  );
}
