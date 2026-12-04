"use client";

import Link from "next/link";
import type { WorkState } from "@ys/pipeline/light";
import { tryAnotherModelHref } from "../lib/work-failure";
import { useI18n } from "../app/locale-provider";

export function WorkAlternateModelLink({ work }: { work: Pick<WorkState, "id" | "projectId" | "kind"> }) {
  const { t } = useI18n();
  return <Link className="btn-ghost w-fit px-3 py-1.5 text-xs" href={tryAnotherModelHref(work)}>{t("modelPicker.alternateAction")}</Link>;
}
