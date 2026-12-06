import { CHARACTER_BANK_ID } from "@ys/pipeline/light";
import { listBankCharacters, startBankCharacterAdd, type BankAddBody } from "@ys/pipeline/service";
import { errorResponse, readJson } from "../../../lib/api";
import { getJob, startJob, store } from "../../../lib/server";

/** Karakter bankası: kütüphanedeki onaylı karakterler ve banka çiziminin iş durumu. */
export async function GET() {
  return Response.json({ characters: await listBankCharacters(store()), job: getJob(CHARACTER_BANK_ID) ?? null });
}

/** Bankaya konudan bağımsız karakter çizdirir (CLI işi: plan → çizim → kalite kapısı; Claude ~$0.15–0.35). */
export async function POST(req: Request) {
  let b: BankAddBody;
  try {
    b = await readJson<BankAddBody>(req);
  } catch (e) {
    return errorResponse(req, e);
  }
  try {
    const { job } = await startBankCharacterAdd(
      { store: store(), startJob },
      b,
      { allowReferenceImages: false },
    );
    return Response.json({ job });
  } catch (e) {
    const status = typeof (e as { ysHttpStatus?: unknown })?.ysHttpStatus === "number"
      ? (e as { ysHttpStatus: number }).ysHttpStatus
      : 409;
    return errorResponse(req, e, status);
  }
}
