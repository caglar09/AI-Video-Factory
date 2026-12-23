// Bağlantılar ekranının istekleri. Hepsi ücretsizdir: kayıt, `/test`, model listesi. Üretim ucu burada çağrılmaz.
import type { AcpBackend, ModelSettings } from "@ys/core/models";
import type { ProbeResponse, StudioConfigSnapshot } from "../../../lib/config-types";
import { probeOf } from "../../../lib/connections";
import type { Locale, Translate } from "../../../lib/i18n";

export interface AcpSaved { acp: { backends: AcpBackend[] }; models: ModelSettings }
export interface OpenAiSaved { config?: StudioConfigSnapshot; models?: ModelSettings }

/** Bir denemenin ekrandaki sonucu. `models`: servisin bildirdiği model adları. */
export interface ProbeNote { status: "busy" | "ok" | "warn" | "fail"; text: string; models?: string[] }

/** Sunucunun JSON yanıtı; hata gövdesindeki metin fırlatılır, yoksa durum kodu. */
export async function call<T>(url: string, method: "PUT" | "POST" | "DELETE", body?: unknown, headers?: Record<string, string>): Promise<T> {
  const res = await fetch(url, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }) });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? String(res.status));
  return data;
}

/** Hatanın ekran metni: Stüdyo'ya ulaşılamadıysa tarayıcının İngilizce sözü yerine düz cümle. */
export const errorLine = (error: unknown, t: Translate): string => (error instanceof TypeError ? t("connections.probe.offline") : (error as Error).message);

/** Yazılan ama kaydedilmemiş adresin model listesi. Anahtar yazılmadıysa sunucu, adres aynıysa kayıtlı anahtarı kullanır. */
export async function draftModels(draft: { id: string; baseUrl: string }, apiKey: string): Promise<string[]> {
  const key = apiKey.trim();
  const { models } = await call<{ models?: string[] }>("/api/settings/openai-providers/probe", "POST", { draft: { id: draft.id.trim(), baseUrl: draft.baseUrl.trim(), ...(key ? { apiKey: key } : {}) } });
  return models ?? [];
}

/** Satırın ücretsiz denemesi. Komut satırı programının denemesi modellerini de yeniler (`acp` döner). */
export async function probeService(id: string, t: Translate, locale: Locale): Promise<{ note: ProbeNote; acp?: AcpSaved }> {
  const probe = probeOf(id);
  try {
    if (probe.type === "target") {
      const { status, detail } = await call<Partial<ProbeResponse>>("/api/settings/test", "POST", { target: probe.target }, { "accept-language": locale });
      return { note: { status: status ?? "fail", text: detail ?? "" } };
    }
    if (probe.type === "openai") {
      const { models = [] } = await call<{ models?: string[] }>("/api/settings/openai-providers/probe", "POST", { instanceId: probe.instanceId });
      return { note: { status: "ok", text: t("connections.probe.models", { n: models.length }), models } };
    }
    const acp = await call<AcpSaved>("/api/settings/acp/discover", "POST", { id: probe.id });
    const n = acp.acp.backends.find((b) => b.id === probe.id)?.models.length ?? 0;
    return { note: { status: "ok", text: t("connections.probe.models", { n }) }, acp };
  } catch (error) {
    return { note: { status: "fail", text: errorLine(error, t) } };
  }
}
