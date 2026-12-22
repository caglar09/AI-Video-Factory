/** Ok tuşlarıyla gezilen listelerde (menü, seçenek grubu, proje listesi) sıradaki öğenin yeri; ilgisiz tuşta undefined. */
export function nextIndex(key: string, current: number, count: number): number | undefined {
  if (count === 0) return undefined;
  if (key === "ArrowDown" || key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowUp" || key === "ArrowLeft") return current <= 0 ? count - 1 : current - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return undefined;
}
