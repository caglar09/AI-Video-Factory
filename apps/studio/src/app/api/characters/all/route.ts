import { CharacterRepository } from "@ys/pipeline/light";
import { errorResponse } from "../../../../lib/api";
import { store } from "../../../../lib/server";

export async function GET(req: Request) {
  // Eski banka ve Studio kayıtlarını aynı kimlik alanında birleştirir.
  try {
    const repository = new CharacterRepository(store());
    const characters = await Promise.all((await repository.list()).map(async (character) => ({
      ...character,
      identityCard: await repository.getIdentityCard(character.id),
    })));
    return Response.json({ characters });
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}
