import { NextResponse } from "next/server";

import { rejectUnauthorizedLocalApiRequest } from "@/lib/server/api-security";
import { validateDataContractCsvFile } from "@/lib/server/foreign-trade-data-contract-validator";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const forbidden = rejectUnauthorizedLocalApiRequest(req);
  if (forbidden) return forbidden;

  try {
    const body = (await req.json()) as { contractId?: unknown; filePath?: unknown };
    if (typeof body.contractId !== "string" || typeof body.filePath !== "string") {
      return NextResponse.json(
        { ok: false, error: "contractId and filePath are required." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await validateDataContractCsvFile({
      contractId: body.contractId,
      filePath: body.filePath,
    });
    return NextResponse.json(
      { ok: true, result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to validate foreign trade data contract.";
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
