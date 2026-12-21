import { loadAgentSettings } from "@ys/pipeline/light";
import { getStudioConfigSnapshot } from "../../../lib/config-api";
import { getI18n } from "../../../lib/locale";
import { store } from "../../../lib/server";
import { ModelsForm } from "../../models/models-form";
import { RoutingTabs } from "../../models/routing-tabs";

export const dynamic = "force-dynamic";

export default async function SettingsAgentsPage() {
  const [settings, { t, locale }] = await Promise.all([loadAgentSettings(store()), getI18n()]);
  const initialConfig = getStudioConfigSnapshot(locale);
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("models.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("models.intro")}</p>
      </div>
      <RoutingTabs>
      <ModelsForm
        initial={settings.roleModels}
        acp={settings.acp}
        openaiProviders={settings.openaiProviders}
        initialConfig={initialConfig}
      />
      </RoutingTabs>
    </div>
  );
}
