import { NextResponse } from "next/server";

import type { ForeignTradeCleaningErrorCode, ForeignTradeCleaningRuleSet } from "@/lib/foreign-trade-cleaning";
import { rejectUnauthorizedLocalApiRequest } from "@/lib/server/api-security";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import { executeForeignTradeCleaningFromRecord } from "@/lib/server/foreign-trade-cleaning-service";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
const REQUEST_KEYS = [
  "sourceValidationRecordId", "sourceFilePath", "targetContractId", "rules", "sourceFingerprint", "confirmed",
];
const RULE_KEYS = ["fieldMappings", "trimValues", "extraFieldMode", "dedupeEnabled", "dedupeKeys"];
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const STATUS: Record<ForeignTradeCleaningErrorCode, number> = {
  INPUT_CHANGED: 409,
  INVALID_RULES: 400,
  UNSUPPORTED_ENCODING: 415,
  FILE_TOO_LARGE: 413,
  ROW_LIMIT_EXCEEDED: 413,
  UNSAFE_PATH: 403,
  WRITE_FAILED: 500,
  OUTPUT_VALIDATION_FAILED: 422,
};
const INVALID_MESSAGE = "The cleaning request is invalid";
const WRITE_FAILED_MESSAGE = "The cleaning operation could not be completed";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function isRules(value: unknown): value is ForeignTradeCleaningRuleSet {
  if (!isRecord(value) || !exactKeys(value, RULE_KEYS) || !isRecord(value.fieldMappings)) return false;
  return Object.values(value.fieldMappings).every((mapping) => mapping === null || typeof mapping === "string") &&
    typeof value.trimValues === "boolean" &&
    (value.extraFieldMode === "retain" || value.extraFieldMode === "remove") &&
    typeof value.dedupeEnabled === "boolean" &&
    Array.isArray(value.dedupeKeys) && value.dedupeKeys.every((key) => typeof key === "string");
}

function parseBody(value: unknown) {
  if (!isRecord(value) || !exactKeys(value, REQUEST_KEYS) ||
    typeof value.sourceValidationRecordId !== "string" || value.sourceValidationRecordId.trim() === "" ||
    typeof value.sourceFilePath !== "string" || value.sourceFilePath.trim() === "" ||
    value.targetContractId !== "cleaned-lead" || !isRules(value.rules) ||
    typeof value.sourceFingerprint !== "string" || !SHA256_PATTERN.test(value.sourceFingerprint) ||
    value.confirmed !== true) return null;
  return {
    sourceValidationRecordId: value.sourceValidationRecordId,
    sourceFilePath: value.sourceFilePath,
    targetContractId: "cleaned-lead" as const,
    sourceFingerprint: value.sourceFingerprint,
    rules: value.rules,
    confirmed: true as const,
  };
}

function failure(cause: unknown) {
  const typed = cause instanceof ForeignTradeCleaningError
    ? cause
    : new ForeignTradeCleaningError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
  return NextResponse.json(
    { ok: false, error: { code: typed.code, message: typed.message } },
    { status: STATUS[typed.code], headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const forbidden = rejectUnauthorizedLocalApiRequest(req);
  if (forbidden) return forbidden;

  try {
    const input = parseBody(await req.json());
    if (!input) return failure(new ForeignTradeCleaningError("INVALID_RULES", INVALID_MESSAGE));
    const result = await executeForeignTradeCleaningFromRecord(input);
    return NextResponse.json({ ok: true, result }, { headers: NO_STORE });
  } catch (cause) {
    return failure(cause instanceof SyntaxError
      ? new ForeignTradeCleaningError("INVALID_RULES", INVALID_MESSAGE)
      : cause);
  }
}
