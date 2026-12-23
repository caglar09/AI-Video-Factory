import { loadAgentSettings } from "@ys/pipeline/light";
import { loadClaudeModels } from "@ys/pipeline/refresh";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { ModelsForm } from "../../models/models-form";
import { RoutingTabs } from "../../models/routing-tabs";

export const dynamic = "force-dynamic";

/** Görev modelleri. Servis ayarları Bağlantılar'a taşındı (F26); bu ekranın yeni hâli F27'nin. */
export default async function SettingsModelsPage() {
  const [settings, claude, { t }] = await Promise.all([loadAgentSettings(store()), loadClaudeModels(store()), getI18n()]);
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("shell.settings.models")}</h1>
        <p className="mt-1 text-sm text-muted">{t("models.intro")}</p>
      </div>
      <RoutingTabs>
        <ModelsForm initial={settings.roleModels} acp={settings.acp} claude={claude} openaiProviders={settings.openaiProviders} />
      </RoutingTabs>
    </div>
  );
}
