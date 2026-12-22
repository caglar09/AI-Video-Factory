"use client";

import { useState, type ReactNode } from "react";
import { useI18n } from "../locale-provider";
import { CatalogPanel } from "./catalog-panel";
import { ProvidersPanel } from "./providers-panel";
import { TaskRouting } from "./task-routing";

type TabId = "providers" | "catalog" | "routing";

/** Ayarlar → Modeller: 1 Sağlayıcılar → 2 Model kataloğu → 3 Görev yönlendirme. */
export function RoutingTabs({ children, initialTab = "providers" }: { children: ReactNode; initialTab?: TabId }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>(initialTab);
  const tabs = [
    { id: "providers", label: `1. ${t("route.tab.providers")}` },
    { id: "catalog", label: `2. ${t("route.tab.catalog")}` },
    { id: "routing", label: `3. ${t("route.tab")}` },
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
      {/* Gelişmiş ayar kartları sekme değişince durumunu kaybetmesin: gizlenir, kaldırılmaz. */}
      <div hidden={tab !== "providers"}><ProvidersPanel>{children}</ProvidersPanel></div>
      {tab === "catalog" && <CatalogPanel onGoProviders={() => setTab("providers")} />}
      {tab === "routing" && <TaskRouting onGoProviders={() => setTab("providers")} />}
    </div>
  );
}
