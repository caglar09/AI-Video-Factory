import { LIBRARY_KINDS, LIBRARY_PAGE, LIBRARY_SORTS, type LibraryKind, type LibraryQuery, type LibrarySort } from "./library-types";

// ---------------------------------------------------------------------------------------------------------------------
// Kütüphane 15: süzgeçlerin adresten okunması, birleşik sıra ve imleç. Saf işlevler, tarayıcıda da çalışır; sunucu
// yükleyicisi library-data.ts.

/** Adres ya da uç sorgusunun değeri (Next `searchParams`). */
type Params = Record<string, string | string[] | undefined>;
const one = (params: Params, key: string, max = 200): string | undefined => {
  const value = params[key];
  return typeof value === "string" ? value.trim().slice(0, max) || undefined : undefined;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Kütüphane süzgeçleri. Eski adresler de okunur: `/videos?series=…&q=…&style=…&sort=oldest` (videolar listesi
 * buraya yönlenir), eski galeri formunun `projectId`, `characterId`, `stylePack` ve eski video görünümünün `find` alanı.
 */
export function libraryQuery(params: Params): LibraryQuery {
  const kind = one(params, "kind") as LibraryKind | undefined;
  const sort = one(params, "sort");
  const legacySort = sort === "oldest" ? "old" : sort === "newest" ? "new" : sort;
  const from = one(params, "from"), to = one(params, "to");
  const query: LibraryQuery = {
    kind: kind && LIBRARY_KINDS.includes(kind) ? kind : "all",
    sort: LIBRARY_SORTS.includes(legacySort as LibrarySort) ? legacySort as LibrarySort : "new",
  };
  const set = (key: keyof LibraryQuery, value: string | undefined) => { if (value) (query as unknown as Record<string, string>)[key] = value; };
  set("q", one(params, "q", 500) ?? one(params, "find", 500));
  set("project", one(params, "project", 80) ?? one(params, "projectId", 80));
  set("character", one(params, "character", 80) ?? one(params, "characterId", 80));
  set("style", one(params, "style", 160) ?? one(params, "stylePack", 160));
  set("series", one(params, "series", 80));
  set("from", from && DAY.test(from) ? from : undefined);
  set("to", to && DAY.test(to) ? to : undefined);
  set("cursor", one(params, "cursor", 400));
  if (one(params, "uploads") === "1") query.uploads = true;
  if (one(params, "views") === "1") query.views = true;
  return query;
}

/**
 * Eski videolar listesinin kuyruk ve durum süzgeçleri bitmemiş videoları gösterirdi; onlar artık İşler'dedir (F25).
 * Dönen değer İşler'in `?group=` adıdır (`""`: grupsuz İşler); `undefined` ise adres Kütüphane'de kalır.
 */
export function legacyJobsGroup(params: Params): string | undefined {
  const queue = one(params, "queue");
  const status = one(params, "status");
  if (queue === "script" || queue === "concept" || queue === "preview" || status === "waiting") return "waiting";
  if (queue === "failed" || status === "error" || status === "stalled") return "error";
  if (status === "running") return "running";
  if (status === "idle") return "draft";
  // "Dosyası eksik" videonun İşler'de ayrı grubu yoktur.
  return queue === "missing" ? "" : undefined;
}

/** Kütüphane adresinin sorgusu: varsayılan değerler yazılmaz, imleç adrese girmez. */
export function libraryParams(query: Partial<LibraryQuery>): URLSearchParams {
  const params = new URLSearchParams();
  if (query.kind && query.kind !== "all") params.set("kind", query.kind);
  for (const key of ["q", "project", "character", "style", "series", "from", "to"] as const) if (query[key]) params.set(key, query[key]!);
  if (query.sort && query.sort !== "new") params.set("sort", query.sort);
  if (query.uploads) params.set("uploads", "1");
  if (query.views) params.set("views", "1");
  return params;
}

/** Birleşik listenin sıralanacak satırı: kartı yalnız gösterilecekse kurulur. */
export interface LibraryRow { uid: string; at: string; title: string }

/** İki satırın sırası; eşitlikte kimlik (aynı sorgu hep aynı sırayı verir, imleç kaymaz). */
export function compareRows(sort: LibrarySort, a: LibraryRow, b: LibraryRow): number {
  const primary = sort === "old" ? a.at.localeCompare(b.at)
    : sort === "name" ? a.title.localeCompare(b.title, "tr", { sensitivity: "base" }) || b.at.localeCompare(a.at)
      : b.at.localeCompare(a.at);
  return primary || a.uid.localeCompare(b.uid);
}

/** İmleç: sıralama anahtarı (tarih ya da ad) ve kimlik, araları son ":" ile ayrılır (kimlikte ":" yok). */
export const cursorOf = (sort: LibrarySort, row: LibraryRow): string => `${sort === "name" ? row.title : row.at}:${row.uid}`;

/** Satırları sıralar, imleçten sonrasını ve sayfayı verir. Bozuk imleç baştan başlatır. */
export function pageRows<T extends LibraryRow>(rows: readonly T[], sort: LibrarySort, cursor: string | undefined, limit = LIBRARY_PAGE): { rows: T[]; next: string | null; total: number } {
  const sorted = [...rows].sort((a, b) => compareRows(sort, a, b));
  const at = cursor?.lastIndexOf(":") ?? -1;
  // Tarihsiz kartın (eski banka karakteri) imleci ":<kimlik>" diye başlar: ":" 0. sırada da geçerli imleçtir.
  const after: LibraryRow | undefined = cursor && at >= 0
    ? { uid: cursor.slice(at + 1), at: sort === "name" ? "" : cursor.slice(0, at), title: sort === "name" ? cursor.slice(0, at) : "" }
    : undefined;
  // Ada göre sırada eşit adlar tarihle ayrılır; imleçte tarih yok, o yüzden aynı adlılarda imlecin kendisi aranır.
  const start = !after ? 0 : sort === "name"
    ? (() => { const index = sorted.findIndex((row) => row.uid === after.uid); return index >= 0 ? index + 1 : sorted.findIndex((row) => row.title.localeCompare(after.title, "tr", { sensitivity: "base" }) > 0); })()
    : sorted.findIndex((row) => compareRows(sort, row, after) > 0);
  const from = start < 0 ? sorted.length : start;
  const page = sorted.slice(from, from + limit);
  const more = from + limit < sorted.length;
  return { rows: page, next: more ? cursorOf(sort, page.at(-1)!) : null, total: sorted.length };
}

/** Türkçe büyük küçük harf ve noktasız ı farkı aramayı bozmasın (galeri indeksi aynı biçimde tutar). */
export const searchText = (value: string): string => value.toLocaleLowerCase("tr").replaceAll("ı", "i");
