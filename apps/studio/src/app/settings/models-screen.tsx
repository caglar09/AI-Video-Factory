import { loadAgentSettings } from "@ys/pipeline/light";
import { loadClaudeModels } from "@ys/pipeline/refresh";
import { getStudioConfigSnapshot } from "../../lib/config-api";
import { getI18n } from "../../lib/locale";
import { store } from "../../lib/server";
import { ModelsForm } from "../models/models-form";
import { RoutingTabs } from "../models/routing-tabs";

export async function SettingsModelsScreen({ initialTab }: { initialTab?: "routing" }) {
  const [settings, claude, { t, locale }] = await Promise.all([loadAgentSettings(store()), loadClaudeModels(store()), getI18n()]);
  const initialConfig = getStudioConfigSnapshot(locale);
  return (
    <div className="grid max-w-4xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("models.title")}</h1>
        <p className="mt-1 text-sm text-muted">{t("models.intro")}</p>
      </div>
      <RoutingTabs initialTab={initialTab}>
      <ModelsForm
        initial={settings.roleModels}
        acp={settings.acp}
        claude={claude}
        openaiProviders={settings.openaiProviders}
        initialConfig={initialConfig}
      />
      </RoutingTabs>
    </div>
  );
}
