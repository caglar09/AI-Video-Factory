import { TOOL_IDS, type ToolId } from "../ui/kit/icons";
import { projectHref, studioHref, videoStopHref } from "./routes";

/**
 * Git, tamamla, dön (plan §7.8, Q5). Panelden karakter kurmaya gidilir; adres `?return=<hedef>&project=<id>&pick=<karakter>`
 * taşır. `return` serbest adres değildir (açık yönlendirme olmaz): yalnız araç kimliği, `project-<id>` ya da
 * `cast-<videoId>`. Başka her değer (`https://…`, `//host`, kodlanmış biçimler, `javascript:`) yok sayılır; o zaman
 * "dön" bağlantısı da çıkmaz.
 */
export type ReturnTarget =
  | { kind: "tool"; tool: ToolId }
  | { kind: "project"; id: string }
  | { kind: "cast"; videoId: string };

export interface ReturnRequest { target: ReturnTarget; project?: string; pick?: string }

/** Kimlik biçimi: proje, video ve karakter kimlikleri küçük harf, rakam ve tire. */
const ID = /^[a-z0-9][a-z0-9-]{0,120}$/;
const id = (value: string | null | undefined): string | undefined => (value && ID.test(value) ? value : undefined);

export function parseReturn(value: string | null | undefined): ReturnTarget | undefined {
  if (!value) return undefined;
  const tool = TOOL_IDS.find((candidate) => candidate === value);
  if (tool) return { kind: "tool", tool };
  const match = /^(project|cast)-(.+)$/.exec(value);
  const ref = id(match?.[2]);
  if (!match || !ref) return undefined;
  return match[1] === "project" ? { kind: "project", id: ref } : { kind: "cast", videoId: ref };
}

export function returnValue(target: ReturnTarget): string {
  return target.kind === "tool" ? target.tool : target.kind === "project" ? `project-${target.id}` : `cast-${target.videoId}`;
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;
const one = (params: Params, name: string): string | undefined => {
  if (params instanceof URLSearchParams) return params.get(name) ?? undefined;
  const value = params[name];
  return Array.isArray(value) ? value[0] : value;
};

/** Gidilen sayfa (karakter kurma) adresten dönüş isteğini okur. Geçersiz hedefte istek yoktur. */
export function readReturn(params: Params): ReturnRequest | undefined {
  const target = parseReturn(one(params, "return"));
  if (!target) return undefined;
  const project = id(one(params, "project"));
  const pick = id(one(params, "pick"));
  return { target, ...(project ? { project } : {}), ...(pick ? { pick } : {}) };
}

/** Gidilecek iç adrese dönüş sorgusunu ekler. Adres iç adres değilse dokunulmaz (tarayıcı `/\host`'u da `//host` okur). */
export function withReturn(href: string, request: ReturnRequest): string {
  if (!href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return href;
  const [path, hash = ""] = href.split("#", 2) as [string, string?];
  const [base, search = ""] = path.split("?", 2) as [string, string?];
  const query = new URLSearchParams(search);
  query.set("return", returnValue(request.target));
  if (id(request.project)) query.set("project", request.project!);
  if (id(request.pick)) query.set("pick", request.pick!);
  return `${base}?${query}${hash ? `#${hash}` : ""}`;
}

/**
 * Dönülecek adres. Araç: `/?tool=<araç>&project=<id>&characterId=<karakter>`, panel `characterId`'yi taslaktaki seçime
 * ekler. Proje sayfası ve Kadro durağı da `characterId` alır. Dönüşte proje değişmişse adresteki proje geçerlidir.
 * `pick` verilmezse istekteki karakter kullanılır.
 */
export function returnHref(request: ReturnRequest, pick: string | undefined = request.pick): string {
  const characterId = id(pick);
  const { target } = request;
  if (target.kind === "tool") return studioHref({ tool: target.tool, project: id(request.project), characterId });
  if (target.kind === "cast") return videoStopHref(target.videoId, "cast", { characterId });
  const href = projectHref(target.id);
  return characterId ? `${href}?${new URLSearchParams({ characterId })}` : href;
}
