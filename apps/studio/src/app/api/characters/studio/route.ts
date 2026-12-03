import { NewCharacter } from "@ys/core";
import { CharacterRepository } from "@ys/pipeline/light";
import { listGallery } from "@ys/pipeline/light";
import { errorResponse, readJson } from "../../../../lib/api";
import { store } from "../../../../lib/server";

export async function GET(req: Request) {
  try {
    const repo = new CharacterRepository(store());
    const characters = await Promise.all((await repo.list()).map(async (character) => {
      const identityCard = await repo.getIdentityCard(character.id);
      const ids = identityCard ? [identityCard.views.front, identityCard.views.side, identityCard.views.back, ...identityCard.expressions.map((item) => item.itemId), ...identityCard.poses.map((item) => item.itemId)].filter((id): id is string => !!id) : [];
      const gallery = await listGallery(store(), { characterId: character.id });
      return { ...character, identityCard, identityItems: gallery.filter((item) => ids.includes(item.id)) };
    }));
    return Response.json({ characters });
  } catch (error) {
    return errorResponse(req, error, 500);
  }
}

export async function POST(req: Request) {
  try {
    const body = await readJson<Record<string, unknown>>(req);
    const character = await new CharacterRepository(store()).create(NewCharacter.parse(body));
    return Response.json({ character, identityCard: null }, { status: 201 });
  } catch (error) {
    return errorResponse(req, error);
  }
}
