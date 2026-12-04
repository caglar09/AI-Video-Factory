import { Capability, MODEL_CHOICES, AGENT_ROLES, formatText, msg } from "@ys/core";
import { apiError, errorResponse } from "../../../lib/api";
import { catalog } from "../../../lib/server";

export async function GET(req: Request) {
  try {
    const capability = new URL(req.url).searchParams.get("capability");
    const requested = (capability ?? "").split(",").map((value) => Capability.safeParse(value));
    const capabilities = requested.flatMap((value) => value.success ? [value.data] : []);
    if (!requested.length || capabilities.length !== requested.length) return apiError(req, msg("api.badJson"));
    const { providers, skipped } = catalog();
    return Response.json({
      providers: providers.filter((provider) => capabilities.every((value) => provider.capabilities.includes(value))).map((provider) => ({
        id: provider.id,
        local: provider.local,
        billing: provider.billing ?? (provider.local ? "free" : "paid"),
        price: provider.price,
        verified: provider.verified ?? false,
        priceSource: provider.priceSource,
      })),
      unavailable: skipped.map((reason) => formatText(new URL(req.url).searchParams.get("locale") === "en" ? "en" : "tr", reason)),
      models: MODEL_CHOICES,
      roles: Object.keys(AGENT_ROLES),
    });
  } catch (error) {
    return errorResponse(req, error);
  }
}
