import { getI18n } from "../../lib/locale";
import { HUB_FILTERS } from "../../lib/jobs-hub-types";
import { JobsBoard } from "./jobs-board";

export const dynamic = "force-dynamic";

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ group?: string; job?: string }> }) {
  const [{ t }, { group, job }] = await Promise.all([getI18n(), searchParams]);
  const filter = HUB_FILTERS.find((item) => item === (group === "failed" ? "error" : group));
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("jobs.hub.title")}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{t("jobs.hub.intro")}</p>
      </div>
      <JobsBoard key={JSON.stringify([filter, job])} initialFilter={filter} initialJob={job} />
    </div>
  );
}
