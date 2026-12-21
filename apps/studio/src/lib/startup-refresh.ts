import { refreshAllModels } from "@ys/pipeline/refresh";
import { store } from "./server";

const KEY = Symbol.for("ys.modelRefreshStarted");

/** Süreç başına bir kez, beklemeden çalışır (hata yutulur: kayıtlı liste kullanılmaya devam eder). */
export function refreshOnStartup(run: () => Promise<unknown> = () => refreshAllModels(store())): void {
  const g = globalThis as Record<symbol, unknown>;
  if (g[KEY]) return;
  g[KEY] = true;
  void run().catch(() => {});
}
