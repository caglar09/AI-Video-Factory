import type { ReactNode } from "react";
import { updateInfo } from "../../lib/update";
import { SettingsMenu } from "./settings-menu";

/** Ayarlar çatısı (17): solda menü ve sürüm, sağda seçili sayfa. */
export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { current, latest, available } = await updateInfo();
  return (
    <div className="mx-auto flex max-w-[1192px] flex-wrap items-start gap-9">
      <SettingsMenu version={current} latest={available ? latest : undefined} />
      <div className="min-w-0 flex-[999_1_560px]">{children}</div>
    </div>
  );
}
