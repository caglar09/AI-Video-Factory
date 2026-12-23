"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { useI18n } from "../../app/locale-provider";
import { AracSimgesi, TOOL_IDS, type ToolId } from "./icons";

/** Beş araç. Geniş ekranda solda 92 px'lik kolon, 1100 px altında altta sabit şerit. onPick verilmezse öğeler düz bağlantıdır. */
export function AracRayi({ active, onPick }: { active?: ToolId; onPick?: (tool: ToolId) => void }) {
  const { t } = useI18n();
  const pick = (event: MouseEvent, tool: ToolId) => {
    // Yeni sekmede açma tuşlarına karışılmaz.
    if (!onPick || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    onPick(tool);
  };
  return (
    <nav
      aria-label={t("common.tools")}
      data-part="arac-rayi"
      className="flex flex-[0_0_92px] flex-col gap-1 border-r border-kit-line bg-kit-ground px-2 py-4 max-[1100px]:fixed max-[1100px]:inset-x-0 max-[1100px]:bottom-0 max-[1100px]:z-30 max-[1100px]:flex-row max-[1100px]:border-t max-[1100px]:border-r-0 max-[1100px]:py-1"
    >
      {TOOL_IDS.map((tool) => (
        <Link
          key={tool}
          href={`/?tool=${tool}`}
          aria-current={active === tool ? "true" : undefined}
          onClick={(event) => pick(event, tool)}
          className={`kit-focus flex flex-col items-center gap-1.5 rounded-xl px-1 py-3 text-center text-kit-tiny max-[1100px]:min-w-0 max-[1100px]:flex-1 max-[1100px]:py-2 ${active === tool ? "bg-kit-field text-kit-accent" : "text-kit-soft hover:text-kit-text"}`}
        >
          <AracSimgesi tool={tool} />
          {t(`common.tool.${tool}`)}
        </Link>
      ))}
    </nav>
  );
}
