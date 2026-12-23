"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { allLogsText, jobLogLines, logDownloadHref } from "../../lib/job-log-text";
import type { AllLogItem, AllLogs } from "../../lib/job-logs";
import { CopyButton, LogBox } from "../../ui/kit/attempts";
import { buttonClass, Dugme } from "../../ui/kit/button";
import { useI18n } from "../locale-provider";
import { Kutu, LogFilter } from "./job-detail";

/** "Bütün loglar" sekmesi: her işin denemeleri tek akışta, en yeni iş önce. */
export function AllLogsView() {
  const { t, locale } = useI18n();
  const [errors, setErrors] = useState(false);
  const [items, setItems] = useState<AllLogItem[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>(undefined);

  const load = useCallback(async (from?: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const query = new URLSearchParams({ view: "all", limit: "20", ...(errors ? { errors: "1" } : {}), ...(from ? { cursor: from } : {}) });
      const response = await fetch(`/api/jobs/logs?${query}`, { signal: controller.signal });
      if (!response.ok) throw new Error(String(response.status));
      const page = (await response.json()) as AllLogs;
      setItems((current) => (from ? [...current, ...page.items] : page.items));
      setCursor(page.nextCursor);
      setLoading(false);
    } catch {
      if (controller.signal.aborted) return;
      setFailed(true);
      setLoading(false);
    }
  }, [errors]);
  useEffect(() => {
    setItems([]);
    setCursor(undefined);
    void load();
    return () => request.current?.abort();
  }, [load]);

  const shown = items
    .map((item) => ({ item, text: jobLogLines(t, locale, item, { errors }).join("\n") }))
    .filter(({ text }) => text);
  return (
    <Kutu level={2} title={t("job-failure.attempts.log")} tools={<LogFilter errors={errors} onChange={setErrors} />}>
      <div className="flex flex-wrap items-center gap-2">
        <CopyButton text={allLogsText(t, locale, items, { errors })} />
        <a className={buttonClass("secondary", 36)} href={logDownloadHref("/api/jobs/logs?download=1", errors)} download>{t("job-failure.attempts.download")}</a>
      </div>
      {shown.map(({ item, text }) => (
        <section key={item.key} aria-label={item.title} className="flex flex-col gap-2">
          <h3 className="font-medium [overflow-wrap:anywhere]">{item.title}</h3>
          <LogBox text={text} />
        </section>
      ))}
      {failed && <p role="alert" className="text-kit text-kit-red">{t("jobs.view.logsFailed")}</p>}
      {loading && <p role="status" className="text-kit text-kit-soft">{t("common.loading")}</p>}
      {!loading && !failed && !shown.length && <p className="text-kit text-kit-soft">{t("jobs.view.logsEmpty")}</p>}
      {cursor && !loading && <div><Dugme size={40} onClick={() => void load(cursor)}>{t("jobs.view.logsMore")}</Dugme></div>}
    </Kutu>
  );
}
