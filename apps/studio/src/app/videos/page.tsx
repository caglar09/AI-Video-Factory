import { redirect } from "next/navigation";
import { libraryHref } from "../../lib/routes";

export const dynamic = "force-dynamic";

/**
 * Videolar listesi Kütüphane'nin "Video" çipine taşındı (F24). `next.config.ts` adresi yönlendirir; bu sayfa yalnız o
 * yönlendirme çalışmadığında (önbellek, eski bağlantı) aynı sorguyla Kütüphane'ye gönderir.
 */
export default async function VideosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = new URLSearchParams([["kind", "video"]]);
  for (const [key, value] of Object.entries(await searchParams)) if (typeof value === "string" && key !== "kind") params.set(key, value);
  redirect(libraryHref(params));
}
