import { JobsView } from "./jobs-view";

export const dynamic = "force-dynamic";

/** İşler (16). `?job=` seçili iş, `?group=` üst menü sayacından gelinen grup, `?tab=logs` bütün loglar. */
export default async function JobsPage({ searchParams }: { searchParams: Promise<{ group?: string; job?: string; tab?: string }> }) {
  const { group, job, tab } = await searchParams;
  return <JobsView key={JSON.stringify([group, job, tab])} initialGroup={group} initialJob={job} initialTab={tab === "logs" ? "logs" : "jobs"} />;
}
