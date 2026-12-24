import { msg, safeErrorText } from "@ys/core";
import { jobLog, jobLogs, safeLogActivity } from "@ys/pipeline/light";
import { apiError } from "../../../../lib/api";
import { translator } from "../../../../lib/i18n";
import { allLogsText, jobLogLines, safeTimeZone } from "../../../../lib/job-log-text";
import { allLogs, type AllLogItem } from "../../../../lib/job-logs";
import { isDrawingJob, scanJobsCached } from "../../../../lib/jobs-hub";
import { getI18n } from "../../../../lib/locale";
import { getJob, store } from "../../../../lib/server";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

const textFile = (body: string, name: string) => new Response(body ? `${body}\n` : "", {
  headers: { ...HEADERS, "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.log"` },
});

/** Bütün işlerin logu tek dosyada: ekranda henüz yüklenmemiş sayfalar da girer. */
async function everyLog(errors: boolean, timeZone: string | undefined): Promise<string> {
  const { locale } = await getI18n();
  const items: AllLogItem[] = [];
  let cursor: string | undefined;
  do {
    const page = await allLogs(locale, { cursor, limit: 20, errors });
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return allLogsText(translator(locale), locale, items, { errors, timeZone });
}

/**
 * `job` verilirse tek işin logu, verilmezse sayfalı bütün loglar (`view=all`: İşler ekranının sırası ve adları).
 * `download=1` ekranda yazan düz metni `.log` dosyası olarak verir; `tz` ekrandaki saat dilimidir.
 */
export async function GET(req: Request) {
  try {
    const params = new URL(req.url).searchParams;
    const job = params.get("job");
    const errors = params.get("errors") === "1";
    const download = params.get("download") === "1";
    const timeZone = safeTimeZone(params.get("tz"));
    const projectId = params.get("project") ?? undefined;
    const limit = Math.min(20, Math.max(1, Math.trunc(Number(params.get("limit"))) || 10));
    const cursor = params.get("cursor") ?? undefined;
    if (!job && download) return textFile(await everyLog(errors, timeZone), "job-logs");
    if (!job && params.get("view") === "all") {
      const { locale } = await getI18n();
      return Response.json(await allLogs(locale, { cursor, limit, errors }), { headers: HEADERS });
    }
    // Karakter bankasına çizim ve reddedilen çizim iş kaydı tutmaz: log İşler listesindeki karttan gelir (404 değil).
    if (job && isDrawingJob(job)) {
      const { locale } = await getI18n();
      const item = (await scanJobsCached(locale)).items.find((entry) => entry.id === job);
      if (!item) return apiError(req, msg("err.work.recordMissing"), 404);
      const result = { id: item.id, attempts: null, activity: safeLogActivity(item.activity, errors) };
      if (download) return textFile(jobLogLines(translator(locale), locale, result, { errors, timeZone }).join("\n"), `job-${item.id}`);
      return Response.json(result, { headers: HEADERS });
    }
    const storage = store();
    const possibleId = job?.replace(/-[0-9a-f]{8}$/, "");
    const id = possibleId && possibleId !== job && getJob(possibleId)?.jobId === job ? possibleId : job;
    if (!id) return Response.json(await jobLogs(storage, { cursor, limit, errors }), { headers: HEADERS });
    const result = await jobLog(storage, id, projectId, errors);
    if (!result) return apiError(req, msg("err.work.recordMissing"), 404);
    if (download) {
      const { locale } = await getI18n();
      // Kimlik `jobLog`'un kabul ettiği harf, rakam, `-` ve `_`dan oluşur; dosya adında güvenlidir.
      return textFile(jobLogLines(translator(locale), locale, result, { errors, timeZone }).join("\n"), `job-${result.id}`);
    }
    return Response.json(result, { headers: HEADERS });
  } catch (error) {
    return apiError(req, safeErrorText(error), 500);
  }
}
