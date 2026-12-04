"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { MessageKey } from "../../../lib/i18n";
import { useI18n } from "../../locale-provider";

type Usage = { key: string; href: string; title: string; kind: string };

export function UsagePanel({ itemId, episodeId }: { itemId?: string; episodeId?: string }) {
  const target = itemId ? `itemId=${encodeURIComponent(itemId)}` : `episodeId=${encodeURIComponent(episodeId ?? "")}`;
  const { t } = useI18n();
  const [uses, setUses] = useState<Usage[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setUses(null);
    setFailed(false);
    fetch(`/api/usage?${target}`).then(async (response) => {
      if (!response.ok) throw new Error("usage");
      return response.json() as Promise<{ uses: Usage[]; truncated: boolean }>;
    }).then((result) => {
      if (active) {
        setUses(result.uses);
        setTruncated(result.truncated);
        setFailed(false);
      }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [target]);
  return <section className="min-w-0 space-y-3" aria-labelledby="usage-title"><h2 id="usage-title" className="text-lg font-semibold">{t("gallery.usageTitle")}</h2>{uses === null && !failed ? <p className="text-sm text-muted">{t("gallery.usageLoading")}</p> : failed ? <p role="alert" className="text-sm text-bad">{t("gallery.usageFailed")}</p> : uses?.length ? <ul className="grid min-w-0 gap-2">{uses.map((use) => <li key={use.key} className="min-w-0"><Link className="break-words text-sm text-accent hover:underline [overflow-wrap:anywhere]" href={use.href}>{use.title} · {t(`work.kind.${use.kind}.title` as MessageKey)}</Link></li>)}</ul> : <p className="text-sm text-muted">{t("gallery.usageEmpty")}</p>}{truncated && <p className="text-xs text-muted">{t("gallery.usageTruncated")}</p>}</section>;
}
