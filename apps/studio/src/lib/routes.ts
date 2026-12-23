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

/** Paneli Stüdyo'da hazır olan araçlar (F10 fotoğraf, F12 video; F13 kalanları ekler). */
export const STUDIO_TOOLS: readonly string[] = ["photo", "video"];

// Paneli hazır araç Stüdyo'da açılır (`/?tool=photo`); kalanlar hazır olana kadar eski formlarda.
export function toolHref(kind: string, query: Query = {}): string {
  if (STUDIO_TOOLS.includes(kind)) {
    const params = query instanceof URLSearchParams ? query : new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined));
    return studioHref(new URLSearchParams([["tool", kind], ...params]));
  }
  return withQuery(`/create/${encodeURIComponent(kind)}`, query);
}

// Stüdyo'nun kendisi, sorguyla (`/?tool=…&project=…`): araçtan gidip dönen akışın dönüş adresi (§7.8).
export function studioHref(query: Query = {}): string {
  return withQuery("/", query);
}

// Araç seçim ekranı; araçlar Stüdyo'ya taşınınca (F13) yalnız burası değişir.
export function toolsHref(query: Query = {}): string {
  return withQuery("/create", query);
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

export const PROJECT_TABS = {
  video: "videos", photo: "photos", character: "characters", "game-asset": "game-assets", model3d: "models", library: "library",
} as const;

export function projectHref(id: string, tab?: string): string {
  const kind = Object.entries(PROJECT_TABS).find(([, value]) => value === tab)?.[0];
  // Galeri bir üretim türü değildir: eski adresin yönlendirmesi de `view` kullanır, `kind` galeri süzgecine kalır.
  return withQuery(`/projects/${encodeURIComponent(id)}`, kind === "library" ? { view: kind } : { kind });
}

// Videonun bir durağı, sorguyla (`/videos/<id>/cast?characterId=…`).
export function videoStopHref(id: string, stop: keyof typeof VIDEO_STOP_TABS, query: Query = {}): string {
  return withQuery(`${videoHref(id)}/${stop}`, query);
}

export function workDetailHref(projectId: string, workId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/works/${encodeURIComponent(workId)}?detail=1`;
}

export function characterHref(id: string): string {
  return `/characters/${encodeURIComponent(id)}`;
}

// Karakterin görünüm ekleme ve onay akışı (06, 07); F15'e kadar bugünkü karakter sayfasını açar.
export function characterBuildHref(id: string): string {
  return `${characterHref(id)}/build`;
}

/** Yeni karakter kurmanın alanları: örnek fotoğraf ve çizgi çizimi formunun ön dolguları (başarısız denemenin bağlantısı). */
export interface NewCharacterQuery { photo?: string; kind?: "video"; name?: string; description?: string; role?: string; pack?: string; lineStyle?: string; reference?: string }

// Yeni karakter kurma; F13 karakter panelini Stüdyo'ya taşıyınca toolHref kendiliğinden `/?tool=character` verir.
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
