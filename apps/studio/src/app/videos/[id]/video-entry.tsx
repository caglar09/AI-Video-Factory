"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { legacyVideoStopHref } from "../../../lib/routes";
import { useI18n } from "../../locale-provider";

/** Etkin durağa ya da eski karmanın durağına yönlenir; geçmişte ara adres kalmaz. */
export function VideoEntry({ id, href }: { id: string; href: string }) {
  const { t } = useI18n();
  const router = useRouter();
  useEffect(() => {
    router.replace(legacyVideoStopHref(window.location, id) ?? href);
  }, [id, href, router]);
  return <p className="mx-auto max-w-[1360px] px-6 pt-7 text-kit text-kit-soft">{t("common.loading")}</p>;
}
