import { SettingsModelsScreen } from "../models-screen";

export const dynamic = "force-dynamic";

export default function SettingsModelsPage() {
  return SettingsModelsScreen({ initialTab: "routing" });
}
