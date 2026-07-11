import { NextResponse } from "next/server";

import type { ForeignTradeCleaningErrorCode } from "@/lib/foreign-trade-cleaning";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";

export const FOREIGN_TRADE_CLEANING_ERROR_STATUS: Record<
  ForeignTradeCleaningErrorCode,
  number
> = {
  INPUT_CHANGED: 409,
  INVALID_RULES: 400,
  UNSUPPORTED_ENCODING: 415,
  FILE_TOO_LARGE: 413,
  ROW_LIMIT_EXCEEDED: 413,
  UNSAFE_PATH: 403,
  WRITE_FAILED: 500,
  OUTPUT_VALIDATION_FAILED: 422,
};

export const FOREIGN_TRADE_CLEANING_PUBLIC_MESSAGE: Record<
  ForeignTradeCleaningErrorCode,
  string
> = {
  INPUT_CHANGED: "The source file changed. Preview it again before cleaning.",
  INVALID_RULES: "The cleaning request or rules are invalid.",
  UNSUPPORTED_ENCODING: "The source CSV must use supported UTF-8 encoding.",
  FILE_TOO_LARGE: "The source CSV exceeds the permitted size.",
  ROW_LIMIT_EXCEEDED: "The source CSV exceeds the permitted row limit.",
  UNSAFE_PATH: "The cleaning request is not permitted.",
  WRITE_FAILED: "The cleaning output could not be written.",
  OUTPUT_VALIDATION_FAILED: "The cleaned output did not pass validation.",
};

export function foreignTradeCleaningFailureResponse(cause: unknown) {
  const code: ForeignTradeCleaningErrorCode = cause instanceof ForeignTradeCleaningError
    ? cause.code
    : "WRITE_FAILED";
  return NextResponse.json(
    {
      ok: false,
      error: { code, message: FOREIGN_TRADE_CLEANING_PUBLIC_MESSAGE[code] },
    },
    {
      status: FOREIGN_TRADE_CLEANING_ERROR_STATUS[code],
      headers: { "Cache-Control": "no-store" },
    },
  );
}
