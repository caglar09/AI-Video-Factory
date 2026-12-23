import { errorResponse, requestLocale } from "../../../../lib/api";
import { loadCharacterLibrary } from "../../../../lib/character-library";

export async function GET(req: Request) {
  // Eski banka ve Studio kayıtlarını aynı kimlik alanında birleştirir; her karaktere kart özeti eklenir (eksik, onay, çizgi çizimi, süren iş).
  try {
    return Response.json({ characters: await loadCharacterLibrary(requestLocale(req)) });
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
