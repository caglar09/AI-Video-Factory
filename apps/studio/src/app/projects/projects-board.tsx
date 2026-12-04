"use client";

import { FolderPlus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { ProjectSummary } from "@ys/pipeline/light";
import { useI18n } from "../locale-provider";
import { ProjectCard } from "./project-card";

/** Projeler listesi: yeni proje oluşturma, arama, boş durum ve otomatik video projeleri grubu. */
export function ProjectsBoard({ initialProjects }: { initialProjects: ProjectSummary[] }) {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createProject(projectName: string) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: projectName }),
      });
      let body: { error?: string } = {};
      try {
        body = (await res.json()) as { error?: string };
      } catch {
        // Bozuk/boş gövdede yedek hata mesajı kullanılır.
      }
      if (!res.ok) throw new Error(body.error ?? t("common.actionFailed"));
      setName("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("common.actionFailed"));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void createProject(name);
  }

  const term = search.trim().toLocaleLowerCase("tr");
  const matches = (item: ProjectSummary) => !term || item.project.name.toLocaleLowerCase("tr").includes(term);
  const regular = initialProjects.filter((item) => !item.autoVideo && matches(item));
  const auto = initialProjects.filter((item) => item.autoVideo && matches(item));
  const hasAnyRegular = initialProjects.some((item) => !item.autoVideo);
  const hasAnyAuto = initialProjects.some((item) => item.autoVideo);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("projects.title")}</h1>
          <p className="mt-1 text-sm text-muted">{t("projects.subtitle")}</p>
        </div>
      </header>

      <div className="card grid gap-4 md:grid-cols-[minmax(0,1fr)_280px]">
        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 w-full flex-1 sm:w-auto">
            <label className="label" htmlFor="new-project-name">
              {t("projects.new")}
            </label>
            <input
              id="new-project-name"
              className="field"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={100}
              required
              placeholder={t("projects.newPlaceholder")}
            />
          </div>
          <button type="submit" className="btn-primary" disabled={busy}>
            <Plus size={15} /> {t("projects.create")}
          </button>
        </form>

        <div>
          <label className="label" htmlFor="search-projects">
            {t("projects.search")}
          </label>
          <input
            id="search-projects"
            type="search"
            className="field"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("projects.searchHint")}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-bad/50 bg-bad/10 px-4 py-2 text-sm text-bad">
          {error}
        </p>
      )}

      {!hasAnyRegular && (
        <div className="card grid justify-items-center gap-3 py-10 text-center">
          <FolderPlus size={28} className="text-muted" />
          <h2 className="text-lg font-semibold">{t("projects.empty")}</h2>
          <p className="max-w-lg text-sm text-muted">
            {hasAnyAuto ? t("projects.onlyAutoHint") : t("projects.emptyHint")}
          </p>
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => void createProject(t("projects.defaultName"))}
          >
            <Plus size={15} /> {t("projects.createDefault")}
          </button>
        </div>
      )}

      {hasAnyRegular && regular.length === 0 && auto.length === 0 && (
        <p role="status" className="card text-center text-sm text-muted">
          {t("projects.noMatches")}
        </p>
      )}

      {regular.length > 0 && (
        <section className="grid gap-4">
          {regular.map((summary) => (
            <ProjectCard key={summary.project.id} summary={summary} />
          ))}
        </section>
      )}

      {auto.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer select-none text-sm font-medium text-muted hover:text-white">
            {t("projects.autoGroup", { n: auto.length })}
          </summary>
          <div className="mt-4 grid gap-4">
            {auto.map((summary) => (
              <ProjectCard key={summary.project.id} summary={summary} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
