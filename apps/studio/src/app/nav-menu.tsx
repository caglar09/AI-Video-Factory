"use client";

import { usePathname } from "next/navigation";
import { UstMenu, type NavId } from "../ui/kit/top-nav";
import { useJobCounts } from "./jobs-indicator";

const sections = new Map<string, NavId>([
  ["", "studio"], ["create", "studio"], ["series", "studio"],
  ["projects", "projects"], ["characters", "characters"],
  ["library", "library"], ["videos", "library"], ["episodes", "library"],
  ["jobs", "jobs"], ["settings", "settings"],
]);

/** `update`: yeni sürüm çıktı (kök yerleşim sorar), Ayarlar bağlantısında nokta görünür. */
export function NavMenu({ update }: { update?: boolean }) {
  const path = usePathname();
  const [, first = "", second] = path?.split("/") ?? [];
  // Bir videonun sayfası Stüdyo'dandır (ekran 08); video listesi Kütüphane'de kalır.
  const active = first === "videos" && second ? "studio" : sections.get(first);
  return <UstMenu active={active} counts={useJobCounts()} update={update} />;
}
