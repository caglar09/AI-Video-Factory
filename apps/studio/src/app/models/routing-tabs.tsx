"use client";

import { useState, type ReactNode } from "react";
import { useI18n } from "../locale-provider";
import { TaskRouting } from "./task-routing";

/** Ayarlar → Modeller: "Görev yönlendirme" (varsayılan) ve eski "Bağlantılar ve ajan ayrıntıları" sekmeleri. */
export function RoutingTabs({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"routing" | "connections">("routing");
  const tabs = [
    { id: "routing", label: t("route.tab") },
    { id: "connections", label: t("route.tab.connections") },
  ] as const;
  return (
    <div className="grid gap-4">
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-line">
        {tabs.map((x) => (
          <button
            key={x.id}
            role="tab"
            type="button"
            aria-selected={tab === x.id}
            onClick={() => setTab(x.id)}
            className={`min-h-11 px-3 py-1.5 text-sm md:min-h-9 ${tab === x.id ? "border-b-2 border-accent text-white" : "text-muted hover:text-white"}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div hidden={tab !== "routing"}>{tab === "routing" && <TaskRouting />}</div>
      <div hidden={tab !== "connections"}>{children}</div>
    </div>
  );
}
