import { NextResponse } from "next/server";

import { foreignTradeCleaningFailureResponse } from "@/app/api/runtime/foreign-trade/cleaning/route-helpers";
import { rejectUnauthorizedLocalApiRequest } from "@/lib/server/api-security";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import {
  isForeignTradeCleaningRuleSetStructure,
  previewForeignTradeCleaningFromRecord,
} from "@/lib/server/foreign-trade-cleaning-service";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
const REQUEST_KEYS = ["sourceValidationRecordId", "sourceFilePath", "targetContractId", "rules"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function parseBody(value: unknown) {
  if (!isRecord(value) || !exactKeys(value, REQUEST_KEYS) ||
    typeof value.sourceValidationRecordId !== "string" || value.sourceValidationRecordId.trim() === "" ||
    typeof value.sourceFilePath !== "string" || value.sourceFilePath.trim() === "" ||
    value.targetContractId !== "cleaned-lead" ||
    !isForeignTradeCleaningRuleSetStructure(value.rules)) return null;
  return {
    sourceValidationRecordId: value.sourceValidationRecordId,
    sourceFilePath: value.sourceFilePath,
    targetContractId: "cleaned-lead" as const,
    rules: value.rules,
  };
}

export async function POST(req: Request) {
  const forbidden = rejectUnauthorizedLocalApiRequest(req);
  if (forbidden) {
    return foreignTradeCleaningFailureResponse(
      new ForeignTradeCleaningError("UNSAFE_PATH", ""),
    );
  }

  try {
    const input = parseBody(await req.json());
    if (!input) {
      return foreignTradeCleaningFailureResponse(
        new ForeignTradeCleaningError("INVALID_RULES", ""),
      );
    }
    const preview = await previewForeignTradeCleaningFromRecord(input);
    return NextResponse.json({ ok: true, preview }, { headers: NO_STORE });
  } catch (cause) {
    return foreignTradeCleaningFailureResponse(cause instanceof SyntaxError
      ? new ForeignTradeCleaningError("INVALID_RULES", "")
      : cause);
  }
}
