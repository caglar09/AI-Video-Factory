"use client";

import dynamic from "next/dynamic";

const Model3dViewer = dynamic(() => import("../../projects/[id]/works/[workId]/model3d-viewer"), { ssr: false });

export function LibraryModel3dPreview({ url, title }: { url: string; title: string }) {
  return <Model3dViewer url={url} title={title} />;
}
