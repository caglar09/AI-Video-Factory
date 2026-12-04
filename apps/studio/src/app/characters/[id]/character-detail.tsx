"use client";

import { useState } from "react";
import type { SharedCharacter, CharacterIdentityCard } from "@ys/core";
import { useI18n } from "../../locale-provider";

export function CharacterDetail({ character, videoId, card, identityItems, usedIn, packs }: { character: SharedCharacter; videoId?: string; card: CharacterIdentityCard | null; identityItems: { id: string; key: string; title?: string }[]; usedIn: { projectId: string; projectName: string; workId: string; kind: string }[]; packs: { id: string; name: string }[] }) {
  const { t } = useI18n();
  const [pack, setPack] = useState(character.stylePack ?? packs[0]?.id ?? "");
  const [error, setError] = useState("");
  const [started, setStarted] = useState(false);
  const [busy, setBusy] = useState(false);
  const linked = character.source.type === "bank" || Boolean(character.vector);
  const bankKey = character.vector?.bankKey ?? (character.source.type === "bank" ? character.source.key : undefined);
  const generateDrawing = async () => {
    if (!window.confirm(t("characters.drawingConfirm"))) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/characters/studio/${character.id}/vector`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmed: true, pack }) });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? t("character.jobFailed"));
      setStarted(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : t("character.jobFailed")); }
    finally { setBusy(false); }
  };
  return <section className="grid gap-4">
    <div className="card grid gap-3 sm:grid-cols-[minmax(0,1fr)_2fr]">
      {bankKey ? <img src={`/api/assets/${bankKey}`} alt={character.name} className="h-64 w-full rounded bg-panel-2 object-contain" /> : <div className="grid h-64 place-items-center rounded bg-panel-2 text-sm text-muted">{t("characters.noDrawing")}</div>}
      <div className="grid content-start gap-3"><p className="text-sm text-muted">{character.description}</p>{character.distinctive.length > 0 && <p className="text-sm">{character.distinctive.join(" · ")}</p>}
        <p className="text-sm">{t(linked ? "characters.video.ready" : "characters.video.missing")} · {t(card ? `characters.card.${card.status}` : "characters.card.none")}</p>
        <div className="flex flex-wrap gap-2">{videoId ? <a className="btn-primary px-3 py-2" href={`/episodes/new?kind=video&characterId=${encodeURIComponent(videoId)}`}>{t("characters.startVideo")}</a> : <span className="btn cursor-not-allowed px-3 py-2 opacity-50" aria-disabled="true">{t("characters.startVideo")}</span>}<a className="btn px-3 py-2" href={`/tools/photo?characterId=${encodeURIComponent(character.id)}`}>{t("characters.makePhoto")}</a><a className="btn px-3 py-2" href={`/tools/game-asset?characterId=${encodeURIComponent(character.id)}`}>{t("characters.makeGameAsset")}</a></div>
      </div>
    </div>
    {card && <div className="card grid gap-3"><h2 className="font-semibold">{t("characters.identityCard")}</h2><p className="text-sm text-muted" role={card.status === "draft" ? "status" : undefined}>{t(`characters.card.${card.status}`)}{card.status === "draft" ? ` · ${t("characters.draftWarning")}` : ""}</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{identityItems.map((item) => <img key={item.id} src={`/api/assets/${item.key}`} alt={item.title ?? character.name} className="aspect-square w-full rounded bg-panel-2 object-cover" />)}</div></div>}
    {!linked && card && <div className="card grid gap-3"><h2 className="font-semibold">{t("characters.generateDrawing")}</h2><p className="text-sm text-muted">{t("characters.drawingEstimate")}</p><label className="max-w-sm text-xs text-muted">{t("bank.add.pack")}<select className="field mt-1" value={pack} onChange={(event) => setPack(event.target.value)}>{packs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="button" className="btn-primary w-fit px-3 py-2" disabled={busy || !pack || started} onClick={() => void generateDrawing()}>{t("characters.generateDrawing")}</button>{started && <p role="status" className="text-sm text-ok">{t("characters.drawingStarted")}</p>}</div>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    <section className="card"><h2 className="font-semibold">{t("characters.usedIn")}</h2>{usedIn.length ? <ul className="mt-2 grid gap-2">{usedIn.map((item) => <li key={`${item.projectId}-${item.workId}`}><a className="text-sm text-accent underline" href={`/projects/${item.projectId}/works/${item.workId}`}>{item.projectName} · {t(`work.kind.${item.kind}.title` as never)}</a></li>)}</ul> : <p className="mt-2 text-sm text-muted">{t("characters.usedInEmpty")}</p>}</section>
  </section>;
}
