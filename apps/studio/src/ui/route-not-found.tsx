import Link from "next/link";
import type { MessageKey } from "../lib/i18n";
import { getI18n } from "../lib/locale";
import { EmptyState } from "./work-shell";

/** Kök ve bölüm 404 sayfaları için paylaşılan sunucu görünümü. */
export async function RouteNotFound({
  backHref = "/",
  backKey = "state.backHome",
}: {
  backHref?: string;
  backKey?: MessageKey;
}) {
  const { t } = await getI18n();
  return (
    <section className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">{t("state.notFoundTitle")}</h1>
      <EmptyState
        action={
          <Link href={backHref} className="btn-primary inline-flex px-4 py-2">
            {t(backKey)}
          </Link>
        }
      >
        {t("state.notFoundBody")}
      </EmptyState>
    </section>
  );
}
