"use client";

import dynamic from "next/dynamic";
import type { Model3dGrab } from "../../projects/[id]/works/[workId]/model3d-viewer";

const Model3dViewer = dynamic(() => import("../../projects/[id]/works/[workId]/model3d-viewer"), { ssr: false });

/** Sonuç ekranının 3D göstericisi; `grab` o anki açıyı resme çevirir. */
export function LibraryModel3dPreview({ url, title, grab }: { url: string; title: string; grab?: Model3dGrab }) {
  return <Model3dViewer url={url} title={title} grab={grab} />;
}
