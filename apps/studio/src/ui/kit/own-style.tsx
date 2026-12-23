"use client";

import { ImageProfile, paperPosterRecipe, SavedStyle, StyleRecipe, type SavedStyle as Saved, type StyleRecipe as Recipe } from "@ys/core";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../app/locale-provider";
import { Dugme } from "./button";

const MAX_IMAGE = 4 * 1024 * 1024;
const TEXT_FIELDS = ["artStyle", "promptPrefix", "lighting", "lensLanguage", "designNotes", "motionRules", "typographyRules"] as const;

/** Kendi stilin: renk ölçümü yereldeki ücretsiz uçta, isteğe bağlı çözümleme yazı modeliyle yapılır. */
export function OwnStyle({ onSaved, onBack }: { onSaved: (saved: Saved) => void; onBack: () => void }) {
  const { t, fmt } = useI18n();
  const [recipe, setRecipe] = useState<Recipe>(() => ({ ...paperPosterRecipe(), name: "", artStyle: "Illustration using the chosen colors and line style", promptPrefix: "Illustrate in the user-selected style.", lighting: "Neutral lighting", lensLanguage: "Clear composition", designNotes: "Use the selected colors and line style.", palette: [], motionRules: "Use clear, motivated motion.", typographyRules: "Keep text legible.", reviewRules: ["Follow the selected visual style"], negativeRules: [], texture: "none", craftPreset: undefined }));
  const [file, setFile] = useState<File>();
  const [referenceKey, setReferenceKey] = useState<string>();
  const [phase, setPhase] = useState<"measure" | "analyze" | "save">();
  const [error, setError] = useState("");
  const [cost, setCost] = useState<number>();
  const [few, setFew] = useState(false);
  const revision = useRef(0);
  const lineChosen = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function analyze(image: File, measure: boolean) {
    const version = ++revision.current;
    setPhase(measure ? "measure" : "analyze"); setError("");
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]!);
        reader.onerror = () => reject(new Error(t("custom.failed")));
        reader.readAsDataURL(image);
      });
      const response = await fetch(measure ? "/api/styles/measure" : "/api/styles/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mimeType: image.type, base64 }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? t("custom.failed"));
      const profile = body.profile ? ImageProfile.parse(body.profile) : undefined;
      const analyzed = measure ? undefined : StyleRecipe.parse(body.recipe);
      if (revision.current !== version) return;
      setReferenceKey(body.referenceKey);
      const measured = profile?.palette.slice(0, 8).map((swatch) => swatch.color) ?? [];
      // Ölçüm her zaman bu resmin renklerini yazar (üçten azsa kayıt "Elle düzelt"e kalır); çözümleme kullanıcının
      // adını, gerçekçi işaretini ve seçtiği çizgiyi değiştirmez.
      setRecipe((old) => analyzed
        ? { ...analyzed, name: old.name || analyzed.name, realistic: old.realistic, ...(lineChosen.current ? { lineStyle: old.lineStyle } : {}), ...(measured.length >= 3 ? { palette: measured } : {}) }
        : { ...old, palette: measured });
      setFew(measure && measured.length < 3);
      setCost(measure ? undefined : body.cached ? 0 : body.costUsd);
    } catch (reason) { if (revision.current === version) setError(reason instanceof Error ? reason.message : t("custom.failed")); }
    finally { if (revision.current === version) setPhase(undefined); }
  }
  function choose(image: File | undefined) {
    if (!image) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(image.type) || !image.size || image.size > MAX_IMAGE) { setError(t("custom.badImage")); return; }
    setFile(image); setReferenceKey(undefined); setCost(undefined); setFew(false); void analyze(image, true);
  }
  async function save() {
    const parsed = StyleRecipe.safeParse(recipe);
    if (!parsed.success) { setError(t("custom.invalid")); return; }
    setPhase("save"); setError("");
    try {
      const response = await fetch("/api/styles/custom", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ recipe: parsed.data, referenceKey }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? t("custom.failed"));
      const saved = SavedStyle.parse(body);
      // Pencere kaydetme sürerken kapatıldıysa seçim değişmez; stil yine kayıtlıdır.
      if (alive.current) onSaved(saved);
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("custom.failed")); }
    finally { setPhase(undefined); }
  }
  return <div className="grid gap-4" data-part="kendi-stilin">
    <button type="button" onClick={onBack} className="justify-self-start text-kit-accent">← {t("tools.own.back")}</button>
    <div className="grid gap-4 md:grid-cols-2">
      <label onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); choose(event.dataTransfer.files[0]); }} className="grid min-h-40 cursor-pointer place-items-center rounded-2xl border border-dashed border-kit-line p-4 text-center text-kit-soft">
        <span>{file?.name ?? t("tools.own.drop")}</span><input type="file" className="sr-only" accept="image/png,image/jpeg,image/webp" disabled={Boolean(phase)} onChange={(event) => { choose(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      </label>
      <div className="grid gap-3"><div><span className="label">{t("tools.own.colors")}</span><div className="flex gap-2">{recipe.palette.map((color, index) => <span key={`${color}-${index}`} title={color} className="size-8 rounded border border-kit-line" style={{ backgroundColor: color }} />)}</div></div>
        <label className="grid gap-1"><span>{t("custom.field.lineStyle")}</span><select className="field" value={recipe.lineStyle} onChange={(event) => { lineChosen.current = true; setRecipe({ ...recipe, lineStyle: event.target.value as Recipe["lineStyle"] }); }}>{(["outline", "flat", "sketch", "ink"] as const).map((line) => <option key={line} value={line}>{t(`line.${line}`)}</option>)}</select></label>
        <label className="grid gap-1"><span>{t("custom.field.name")}</span><input className="field" value={recipe.name} maxLength={80} onChange={(event) => setRecipe({ ...recipe, name: event.target.value })} /></label>
        <label className="flex gap-2"><input type="checkbox" checked={Boolean(recipe.realistic)} onChange={(event) => setRecipe({ ...recipe, realistic: event.target.checked })} />{t("tools.own.realistic")}</label>
      </div>
    </div>
    <div className="flex flex-wrap gap-2"><Dugme disabled={!file || Boolean(phase)} onClick={() => void analyze(file!, false)}>{t(phase === "analyze" ? "custom.analyzing" : "tools.own.describe")}</Dugme>{phase === "measure" && <span role="status">{t("custom.measuring")}</span>}{cost !== undefined && <span role="status">{t("custom.cost", { cost: fmt.usd(cost) })}</span>}</div>
    <details><summary className="cursor-pointer">{t("tools.own.manual")}</summary><div className="mt-3 grid gap-3 md:grid-cols-2">{TEXT_FIELDS.map((field) => <label key={field} className="grid gap-1"><span>{t(`custom.field.${field}`)}</span><textarea className="field" value={recipe[field]} onChange={(event) => setRecipe({ ...recipe, [field]: event.target.value })} /></label>)}<label className="grid gap-1"><span>{t("custom.field.palette")}</span><input className="field" value={recipe.palette.join(", ")} onChange={(event) => setRecipe({ ...recipe, palette: event.target.value.split(",").map((color) => color.trim()) })} /></label></div></details>
    {few && <p role="status" className="text-kit-small text-kit-soft">{t("custom.fewColors")}</p>}
    {error && <p role="alert" className="text-kit-red">{error}</p>}
    <Dugme look="primary" disabled={!file || !referenceKey || !recipe.name.trim() || Boolean(phase)} onClick={() => void save()}>{t(phase === "save" ? "custom.saving" : "tools.own.save")}</Dugme>
  </div>;
}
