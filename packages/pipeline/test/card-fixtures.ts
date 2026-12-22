import sharp from "sharp";
import { CharacterIdentityCard, msg, withCardSlots, type CharacterCardSlot } from "@ys/core";
import type { AssetStore } from "@ys/storage";
import { CharacterRepository } from "../src/characters.ts";
import { addGalleryItem } from "../src/works.ts";

/** Tek renkli, boyutu belli bir PNG (kart görseli sahtesi); gerçek sharp ile okunup birleştirilebilir. */
export async function png(color: string, width = 600, height = 800): Promise<Uint8Array> {
  return new Uint8Array(await sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer());
}

const COLORS = ["#c33", "#3c3", "#33c", "#cc3", "#3cc", "#c3c", "#888", "#444", "#bbb", "#a63", "#36a"];

/** Hazır kimlik kartlı bir karakter yazar: ön, yan, arka + 4 ifade + 4 poz (her biri ayrı renkli görsel). */
export async function putReadyCard(store: AssetStore, name: string, opts: { status?: "ready" | "draft"; skip?: "side" } = {}): Promise<{ id: string; itemIds: string[] }> {
  const repo = new CharacterRepository(store);
  const character = await repo.create({ name, description: `${name} look`, distinctive: ["mole on left cheek"] });
  const itemIds: string[] = [];
  let n = 0;
  const item = async (label: string) => {
    const color = COLORS[n++ % COLORS.length]!;
    const created = await addGalleryItem(store, await png(color), {
      media: "image", mimeType: "image/png",
      source: { kind: "character", projectId: "proj-1", workId: "work-1", stage: "generate" },
      title: `${name} · ${label}`, prompt: label, characterIds: [character.id], tags: ["identity-card"],
    } as never);
    itemIds.push(created.id);
    return created.id;
  };
  const front = await item("front");
  const side = opts.skip === "side" ? undefined : await item("side");
  const back = await item("back");
  const expressions = [];
  for (const label of ["happy", "sad", "angry", "surprised"]) expressions.push({ id: `expression-${expressions.length + 1}`, label, itemId: await item(label) });
  const poses = [];
  for (const label of ["standing", "walking", "sitting", "gesturing"]) poses.push({ id: `pose-${poses.length + 1}`, label, itemId: await item(label) });
  const now = new Date().toISOString();
  const status = opts.status ?? "ready";
  const card = CharacterIdentityCard.parse({
    id: `${character.id}-card`, characterId: character.id,
    views: { front, ...(side ? { side } : {}), back }, expressions, poses,
    status: status === "ready" && opts.skip ? "draft" : status, createdAt: now, updatedAt: now,
  });
  await repo.saveIdentityCard(character.id, card);
  return { id: character.id, itemIds };
}

export interface SlotSpec { id: string; color: string; group?: CharacterCardSlot["group"]; label?: string; description?: string; flawed?: boolean; accepted?: boolean }

/** `slots[]` biçiminde (yeni) kartlı bir karakter yazar; `ids` yuva kimliğinden galeri öğesine gider. */
export async function putSlotCard(store: AssetStore, name: string, specs: SlotSpec[]): Promise<{ id: string; ids: Record<string, string> }> {
  const repo = new CharacterRepository(store);
  const character = await repo.create({ name, description: `${name} look`, distinctive: ["mole"] });
  const ids: Record<string, string> = {};
  const slots: CharacterCardSlot[] = [];
  for (const spec of specs) {
    const item = await addGalleryItem(store, await png(spec.color, 60, 80), {
      media: "image", mimeType: "image/png",
      source: { kind: "character", projectId: "proj-1", workId: "work-1", stage: "generate" },
      title: `${name} · ${spec.id}`, prompt: spec.id, characterIds: [character.id], tags: ["identity-card"],
    } as never);
    ids[spec.id] = item.id;
    const at = "2026-12-22T00:00:00.000Z";
    slots.push({
      slotId: spec.id, group: spec.group ?? "direction", label: spec.label ?? spec.id, itemId: item.id,
      ...(spec.description ? { description: spec.description } : {}),
      ...(spec.flawed ? { issues: [{ code: "wrong_person", text: msg("err.character.cardMismatch") }] } : {}),
      ...(spec.accepted ? { acceptedAt: at } : {}),
    });
  }
  const now = "2026-12-22T00:00:00.000Z";
  const empty = CharacterIdentityCard.parse({ id: `${character.id}-card`, characterId: character.id, views: {}, expressions: [], poses: [], status: "draft", createdAt: now, updatedAt: now });
  await repo.saveIdentityCard(character.id, withCardSlots(empty, slots, now));
  return { id: character.id, ids };
}
