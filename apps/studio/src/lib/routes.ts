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

// Araç panelleri hazır olana kadar mevcut formlar açık kalır.
export function toolHref(kind: string, query: Query = {}): string {
  return withQuery(`/create/${encodeURIComponent(kind)}`, query);
}

export function resultHref(id: string): string {
  return `/library/${encodeURIComponent(id)}`;
}

export function jobHref(query: { job?: string; group?: string; tab?: "logs" } = {}): string {
  return withQuery("/jobs", query);
}

export const CONNECTIONS_HREF = "/settings/connections";
export const MODELS_HREF = "/settings/models";
