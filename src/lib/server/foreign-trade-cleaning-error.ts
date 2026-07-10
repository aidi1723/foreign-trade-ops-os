import type { ForeignTradeCleaningErrorCode } from "@/lib/foreign-trade-cleaning";

export class ForeignTradeCleaningError extends Error {
  constructor(readonly code: ForeignTradeCleaningErrorCode, message: string) {
    super(message);
    this.name = "ForeignTradeCleaningError";
  }
}
