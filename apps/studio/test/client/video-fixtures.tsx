// Video panelinin (F12) iki test dosyasının ortak verisi: karakterler, projeler, sahte uçlar ve paneli çizen yardımcı.
import type { EpisodeEstimate, MotionMode } from "@ys/pipeline/light";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import type { StudioCharacter, StudioProject, VideoChoices } from "../../src/app/studio/types.ts";
import { VideoPanel, type VideoPanelProps } from "../../src/app/studio/video-panel.tsx";
import { json, makeEstimate, renderIn, row } from "./fixtures.tsx";

export const ITEM = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
export const picture = (n: number, title?: string) => ({ id: ITEM(n), image: `/api/assets/gallery/blobs/${String(n).repeat(64)}.png`, ...(title ? { title } : {}) });
/** Çizgi çiziminin kimliği (32 hex), eski formun `presenter` ve `bankCast` alanlarındaki gibi. */
export const DRAWN = (n: number) => String(n).repeat(32);

const drawn = (n: number, lineStyle = "flat", mascotOf: string[] = []) => ({ id: DRAWN(n), pack: "flat-explainer", lineStyle, image: `/drawn/${n}.svg`, mascotOf });
/** Evliya: iki görünüşü de var. Mira: yalnız gerçekçi. Kedi ve Dede: yalnız çizgi çizimi (Dede başka çizgide). */
export const people: StudioCharacter[] = [
  { id: "evliya", name: "Evliya", state: "ready", usable: true, order: 0, image: "/c/evliya.png", drawn: drawn(1) },
  { id: "mira", name: "Mira", state: "ready", usable: true, order: 1, image: "/c/mira.png" },
  { id: "kedi", name: "Kedi", state: "failed", usable: false, order: 2, drawn: drawn(2, "flat", ["Bilim Kısa"]) },
  { id: "dede", name: "Dede", state: "failed", usable: false, order: 3, drawn: drawn(3, "ink") },
];

export const projects: StudioProject[] = [
  { id: "p1", name: "Evliya", defaultStylePackId: "flat-explainer", defaultCharacterIds: ["evliya", "silinmis"], aspect: "9:16", lang: "en", voiceId: "", look: "animation" },
  { id: "p2", name: "Boş" },
  { id: "p3", name: "Gerçek", look: "realistic", aspect: "1:1" },
];

export const choices: VideoChoices = {
  customs: [{ id: "a".repeat(32), name: "Benim stilim", palette: ["#112233", "#445566", "#778899"] }],
  series: [
    { name: "Osmanlı Sırları", episodes: 3, videos: 2, lastAt: "2026-10-30T00:00:00Z", defaults: { lang: "pl", minutes: 4, tier: "premium", look: "animation", aspect: "9:16", motionMode: "still", stylePack: "noir", voiceId: "ozel-ses", budgetUsd: 7 } },
    { name: "Bilim Kısa", episodes: 1, videos: 0, lastAt: "2026-10-29T00:00:00Z", defaults: { lang: "de", minutes: 2, tier: "economy", look: "drawing", aspect: "16:9", motionMode: "vector", lineStyle: "ink", customStyleId: "a".repeat(32) } },
  ],
};

/** Her hareket seçiminin tahmini: "Hepsi"nin klipleri $4, "Önemli anlar"ın $0,80. */
export function videoEstimates(over: Partial<Record<MotionMode, Partial<EpisodeEstimate>>> = {}): Record<MotionMode, EpisodeEstimate> {
  const make = (mode: MotionMode, clips: number) => {
    const rows = [row({ stage: "script", providerId: "claude", costUsd: 0 }), row({ stage: "keyframes", providerId: "fal:flux", costUsd: 1 }), row({ stage: "clips", providerId: "fal:kling", costUsd: clips })];
    return makeEstimate(mode, { rows, totalUsd: 1 + clips, usd: 1 + clips, priceKnown: true, unknownProviders: [], totalSeconds: 720, ...over[mode] });
  };
  return { animated: make("animated", 4), mixed: make("mixed", 0.8), still: make("still", 0), vector: makeEstimate("vector", { rows: [row({ stage: "script", costUsd: 0 })], totalUsd: 0, usd: 0, priceKnown: true, unknownProviders: [], totalSeconds: 600, ...over.vector }) };
}

export interface VideoApi { estimates: Record<string, unknown>[]; creates: Record<string, unknown>[]; uploads: string[]; fetch: ReturnType<typeof vi.fn> }

/** Panelin konuştuğu uçlar: tahmin, video açma, model listesi, dosya yükleme, Kütüphane. */
export function videoApi({ estimate = () => json(videoEstimates()), create = () => json({ id: "v1", workId: "w1", projectId: "p1" }), upload = () => json({ key: "uploads/footage/k.mp4" }), gallery = [] }: {
  estimate?: () => Response | Promise<Response>;
  create?: () => Response | Promise<Response>;
  upload?: (name: string) => Response | Promise<Response>;
  gallery?: unknown[];
} = {}): VideoApi {
  const api: VideoApi = { estimates: [], creates: [], uploads: [], fetch: vi.fn() };
  api.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/model-options")) return json({ providers: [{ id: "fal:kling", name: "Kling", local: false, billing: "paid", price: { unit: "unknown" }, verified: true }, { id: "fal:veo", name: "Veo", local: false, billing: "paid", price: { unit: "unknown" }, verified: true }], agentOptions: [{ value: "claude-haiku-5-5", label: "Haiku", group: "Claude" }] });
    if (url === "/api/styles/custom") return json([]);
    if (url.startsWith("/api/gallery?")) return json({ items: gallery, nextOffset: null });
    if (url.startsWith("/api/assets/")) return url.includes("999") ? new Response("yok", { status: 404 }) : new Response(new Blob(["png"], { type: "image/png" }));
    if (url === "/api/footage") {
      const name = decodeURIComponent((init!.headers as Record<string, string>)["x-file-name"]!);
      api.uploads.push(name);
      return upload(name);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    if (url === "/api/estimate") { api.estimates.push(body); return estimate(); }
    api.creates.push(body);
    return create();
  });
  vi.stubGlobal("fetch", api.fetch);
  return api;
}

export const panel = (props: Partial<VideoPanelProps> = {}) => renderIn(<VideoPanel project="p2" projects={projects} characters={people} choices={choices} onStarted={vi.fn()} {...props} />);
export const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
export const radio = (name: string | RegExp) => screen.getByRole("radio", { name });
export const toggle = (name: string) => screen.getByRole("switch", { name });
/** "Gelişmiş" bölümünü açar: kapalıyken içindeki düğmeler ekranda değildir. */
export const advanced = () => fireEvent.click(button(/^Gelişmiş/));
export const isOn = (element: HTMLElement) => element.getAttribute("aria-checked") === "true";
export const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
export const valueOf = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).value;
/** Ana düğmeye basar ve açılan videonun istek gövdesini verir. */
export async function send(api: VideoApi, name: string | RegExp = "Senaryoyu yaz") {
  const before = api.creates.length;
  await act(async () => { fireEvent.click(button(name)); });
  await waitFor(() => { if (api.creates.length === before) throw new Error(`istek gitmedi: ${document.querySelector("[data-part=panel-alti]")?.textContent}`); });
  return api.creates.at(-1)!;
}
