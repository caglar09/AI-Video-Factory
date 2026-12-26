type Query = URLSearchParams | Record<string, string | undefined>;

function withQuery(path: string, query: Query): string {
  const params = new URLSearchParams();
  if (query instanceof URLSearchParams) {
    query.forEach((value, key) => params.append(key, value));
  } else {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) params.set(key, value);
    }
  }
  return params.size ? `${path}?${params}` : path;
}

export function videoHref(id: string, tab?: string): string {
  const path = `/videos/${encodeURIComponent(id)}`;
  return tab ? `${path}#${tab}` : path;
}

// Araç Stüdyo'da açılır (`/?tool=photo`).
export function toolHref(kind: string, query: Query = {}): string {
  const params = query instanceof URLSearchParams ? query : new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined));
  return studioHref(new URLSearchParams([["tool", kind], ...params]));
}

// Stüdyo'nun kendisi, sorguyla (`/?tool=…&project=…`): araçtan gidip dönen akışın dönüş adresi (§7.8).
export function studioHref(query: Query = {}): string {
  return withQuery("/", query);
}

// Araç seçimi Stüdyo'nun rayındadır.
export function toolsHref(query: Query = {}): string {
  return studioHref(query);
}

/** 3D modelin durağan kart resmi (`key` galerideki GLB'nin anahtarı); `/api/assets` yerine bu kullanılır. */
export function model3dThumbHref(key: string): string {
  return withQuery("/api/gallery/thumb", { key });
}

/** Depo anahtarının `<img>` adresi: 3D modelin (`.glb`) resmi çizilmiş PNG'sidir, ötekiler dosyanın kendisidir. */
export function pictureSrc(key: string): string {
  return key.endsWith(".glb") ? model3dThumbHref(key) : `/api/assets/${key}`;
}

export function resultHref(id: string): string {
  return `/library/${encodeURIComponent(id)}`;
}

/** Kütüphane, süzgeçleriyle (`/library?kind=video&series=…`). Sorguyu `libraryParams` kurar. */
export function libraryHref(query: Query = {}): string {
  return withQuery("/library", query);
}

export function jobHref(query: { job?: string; group?: string; tab?: "logs" } = {}): string {
  return withQuery("/jobs", query);
}

export const CONNECTIONS_HREF = "/settings/connections";
export const MODELS_HREF = "/settings/models";
export const MCP_HREF = "/settings/mcp";

export const PROJECT_TABS = {
  video: "videos", photo: "photos", character: "characters", "game-asset": "game-assets", model3d: "models",
} as const;

export function projectHref(id: string, tab?: string): string {
  const kind = Object.entries(PROJECT_TABS).find(([, value]) => value === tab)?.[0];
  return withQuery(`/projects/${encodeURIComponent(id)}`, { kind });
}

// Videonun bir durağı, sorguyla (`/videos/<id>/cast?characterId=…`).
export function videoStopHref(id: string, stop: keyof typeof VIDEO_STOP_TABS, query: Query = {}): string {
  return withQuery(`${videoHref(id)}/${stop}`, query);
}

/** Seri sayfaları: liste, kurulum ve bir serinin sayfası. */
export function seriesHref(id?: string): string {
  return id === undefined ? "/series" : `/series/${encodeURIComponent(id)}`;
}

export function newSeriesHref(name?: string): string {
  return withQuery("/series/new", { name });
}

export function seriesEditHref(id: string): string {
  return `${seriesHref(id)}/edit`;
}

export function workDetailHref(projectId: string, workId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/works/${encodeURIComponent(workId)}?detail=1`;
}

export function characterHref(id: string): string {
  return `/characters/${encodeURIComponent(id)}`;
}

/** Kalite kontrolünden geçemeyen banka çizimi. */
export function characterDrawingHref(id: string): string {
  return `/characters/drawing/${encodeURIComponent(id)}`;
}

// Karakter kurma (06): adım verilmezse iş durumundan seçilir; onay (07) karakter sayfasındadır.
export function characterBuildHref(id: string, step?: "describe" | "main" | "views"): string {
  return withQuery(`${characterHref(id)}/build`, { step });
}

/** Yeni karakter kurmanın alanları: örnek fotoğraf ve çizgi çizimi formunun ön dolguları (başarısız denemenin bağlantısı). */
export interface NewCharacterQuery { photo?: string; kind?: "video"; name?: string; description?: string; role?: string; pack?: string; lineStyle?: string; reference?: string }

// Yeni karakter kurma: Stüdyo'nun karakter paneli (`/?tool=character`).
export function newCharacterHref(query: NewCharacterQuery = {}): string {
  return toolHref("character", { ...query });
}

/** Video çatısının adresleri (durak ya da Ayrıntı) ve her birinin istediği yanıt paneli (§7.5, F16). */
export const VIDEO_STOP_TABS = {
  script: "script", cast: "concept", preview: "shots", done: "overview",
  edit: "script", analysis: "youtube", shorts: "youtube", details: "details",
} as const;

// Eski sekme karmaları: maliyet ve günlük Ayrıntı'ya taşındı. Türde olmayan durağa giden adres sunucuda etkin durağa döner.
const LEGACY_VIDEO_STOPS = new Map([
  ["#script", "script"], ["#concept", "cast"], ["#shots", "preview"], ["#overview", "done"],
  ["#costs", "details"], ["#activity", "details"], ["#youtube", "analysis"],
]);

export function legacyVideoStopHref(location: Pick<Location, "pathname" | "hash" | "search">, id: string): string | undefined {
  const stop = LEGACY_VIDEO_STOPS.get(location.hash);
  const video = videoHref(id);
  // Doğrudan durak adresinde eski ekranın diğer sekmeleri karmayla çalışmaya devam eder.
  if (stop && (location.pathname === video || location.pathname === `/episodes/${encodeURIComponent(id)}`)) {
    return `${video}/${stop}${location.search}`;
  }
}
