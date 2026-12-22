"use client";

import { usePathname } from "next/navigation";
import { UstMenu, type NavId } from "../ui/kit/top-nav";
import { useJobCounts } from "./jobs-indicator";

const sections = new Map<string, NavId>([
  ["", "studio"], ["create", "studio"],
  ["projects", "projects"], ["characters", "characters"],
  ["library", "library"], ["videos", "library"], ["episodes", "library"],
  ["jobs", "jobs"], ["settings", "settings"],
]);

export function NavMenu() {
  const path = usePathname();
  const active = sections.get(path?.split("/")[1] ?? "");
  return <UstMenu active={active} counts={useJobCounts()} />;
}
