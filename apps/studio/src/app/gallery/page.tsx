import { redirect } from "next/navigation";

export default async function LegacyGalleryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) if (value) query.set(key, value);
  redirect(`/library${query.size ? `?${query}` : ""}`);
}
