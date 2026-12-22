import { getI18n } from "../../lib/locale";
import { JobsBoard } from "./jobs-board";

export const dynamic = "force-dynamic";

export default async function JobsPage() {
  const { t } = await getI18n();
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("jobs.hub.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("jobs.hub.intro")}</p>
      </div>
      <JobsBoard />
    </div>
  );
}
