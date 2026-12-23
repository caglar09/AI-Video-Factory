"use client";

import type { ModelCatalog } from "@ys/core/model-catalog";
import { useCallback, useEffect, useState } from "react";

/** 401/403 geldiyse en olası neden: anahtar girilmemiş. Hatanın yanına ne yapılacağı eklenir. */
export const authHint = (error: string, hint: string): string => (/\b(401|403)\b|authentication|unauthorized/i.test(error) ? `${error} ${hint}` : error);

/** Model kataloğunu yükler ve yeniler. */
export function useCatalog(initial?: ModelCatalog) {
  const [catalog, setCatalog] = useState<ModelCatalog | undefined>(initial);
  const [error, setError] = useState(false);
  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/settings/catalog");
      if (!res.ok) throw new Error(String(res.status));
      setCatalog((await res.json()) as ModelCatalog);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    if (!initial) void reload();
  }, [initial, reload]);
  return { catalog, error, reload };
}
