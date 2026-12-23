"use client";

import { useState, type ReactNode } from "react";
import { useI18n } from "../locale-provider";
import { CatalogPanel } from "./catalog-panel";
import { TaskRouting } from "./task-routing";

type TabId = "routing" | "catalog" | "roles";

/** Ayarlar → Görev modelleri: görevler, model kataloğu, adım adım model seçimi. Servisler Bağlantılar'dadır (F26); ekranı F27 yeniler. */
export function RoutingTabs({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<TabId>("routing");
  const tabs = [
    { id: "routing", label: `1. ${t("route.tab")}` },
    { id: "catalog", label: `2. ${t("route.tab.catalog")}` },
    { id: "roles", label: `3. ${t("route.tab.roles")}` },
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
      {tab === "routing" && <TaskRouting />}
      {tab === "catalog" && <CatalogPanel />}
      {/* Seçim formu sekme değişince durumunu kaybetmesin: gizlenir, kaldırılmaz. */}
      <div hidden={tab !== "roles"}>{children}</div>
    </div>
  );
}
