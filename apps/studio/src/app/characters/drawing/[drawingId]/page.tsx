import { notFound } from "next/navigation";
import { loadDrawing } from "../../../../lib/drawing-screen";
import { DrawingView } from "./drawing-view";

export const dynamic = "force-dynamic";

// Kalite kontrolünden geçemeyen karakter çizimi: resim, nedenler, "Yine de kullan" ve "Notla düzelt".
export default async function DrawingPage({ params }: { params: Promise<{ drawingId: string }> }) {
  const data = await loadDrawing((await params).drawingId);
  if (!data) notFound();
  return <DrawingView data={data} />;
}
