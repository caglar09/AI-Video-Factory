import { notFound, redirect } from "next/navigation";
import { loadCharacterBuild } from "../../../../lib/character-build";
import { buildStep, keepReturn, parseBuildStep } from "../../../../lib/character-steps";
import { getI18n } from "../../../../lib/locale";
import { readReturn } from "../../../../lib/return-to";
import { characterHref } from "../../../../lib/routes";
import { BuildView } from "./build-view";

export const dynamic = "force-dynamic";

// 06: karakter kurma. Adım iş durumundan çıkar; onay adımı karakter sayfasındadır.
export default async function CharacterBuildPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const query = (await searchParams) ?? {};
  const [{ id }, { locale }] = await Promise.all([params, getI18n()]);
  const build = await loadCharacterBuild(id, locale);
  if (!build) notFound();
  const ret = readReturn(query);
  const step = buildStep(build, parseBuildStep(typeof query.step === "string" ? query.step : undefined));
  if (step === "review") redirect(keepReturn(characterHref(id), ret));
  return <BuildView build={build} step={step} ret={ret} />;
}
