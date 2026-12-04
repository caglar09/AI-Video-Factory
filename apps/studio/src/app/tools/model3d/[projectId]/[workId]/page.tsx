import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function Model3dWorkPage({ params }: { params: Promise<{ projectId: string; workId: string }> }) {
  const { projectId, workId } = await params;
  redirect(`/projects/${projectId}/works/${workId}`);
}
