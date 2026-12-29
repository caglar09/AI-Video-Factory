import { VoysLityBusyError, type VoysLityError } from "@ys/media-gateway";
import { store, studioConfigState } from "../../../../lib/server";
import { VOICE_FILTERS, VOICE_PAGE_MAX, VOICE_SEARCH_MAX, type VoiceFilterName, type VoiceFilters, type VoiceListFailure } from "../../../../lib/voyslity-types";
import { searchVoices } from "../../../../lib/voyslity-voices";

/*
 * VoysLity ses listesi. Anahtar sunucuda kalır; her parametre izin listesinden geçer ve yanıtta yalnız ekranın
 * gösterdiği alanlar vardır. Hata yanıtı yalnız kod taşır, servisin gövdesi değil.
 */

const NAMES = new Set([...Object.keys(VOICE_FILTERS), "search", "page"]);

const fail = (code: VoiceListFailure, status: number, retryAfter?: number): Response =>
  Response.json({ code, ...(retryAfter ? { retryAfter } : {}) }, { status, headers: { "cache-control": "no-store", ...(retryAfter ? { "retry-after": String(retryAfter) } : {}) } });

/** İzin listesinden geçen sorgu; bilinmeyen ad ya da değer undefined. */
function readQuery(params: URLSearchParams): { filters: VoiceFilters; page: number } | undefined {
  if ([...params.keys()].some((name) => !NAMES.has(name) || params.getAll(name).length > 1)) return undefined;
  const search = (params.get("search") ?? "").trim();
  const page = Number(params.get("page") ?? "1");
  if (search.length > VOICE_SEARCH_MAX || /\p{Cc}/u.test(search) || !Number.isInteger(page) || page < 1 || page > VOICE_PAGE_MAX) return undefined;
  const filters = { search } as VoiceFilters;
  for (const name of Object.keys(VOICE_FILTERS) as VoiceFilterName[]) {
    const value = params.get(name) ?? "";
    if (value && !(VOICE_FILTERS[name] as readonly string[]).includes(value)) return undefined;
    filters[name] = value;
  }
  return { filters, page };
}

export async function GET(req: Request) {
  // Başka bir sitenin isteği yanıtı okuyamaz ama dakika sınırını tüketebilirdi.
  if (req.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const query = readQuery(new URL(req.url).searchParams);
  if (!query) return fail("filter", 400);
  const apiKey = studioConfigState().effectiveEnv.VOYSLITY_API_KEY?.trim();
  if (!apiKey) return fail("noKey", 409);
  try {
    const page = await searchVoices(query.filters, query.page, { apiKey, store: store(), fetch });
    return Response.json(page, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof VoysLityBusyError) return fail("busy", 429, Math.max(1, Math.ceil((error.retryAfterMs ?? 60_000) / 1000)));
    // Aramanın attığı her şey bir VoysLityError'dır; neden taşımayan yine "yanıt vermiyor" sayılır.
    const { reason } = error as VoysLityError;
    if (reason === "key" || reason === "licence") return fail(reason, 502);
    return reason === "request" ? fail("filter", 400) : fail("unavailable", 502);
  }
}
