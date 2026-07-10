import { removeForeignTradeValidationRecordFromStore } from "@/lib/server/foreign-trade-validation-record-store";
import { createDeleteHandler } from "@/lib/server/state-route-factory";

export const runtime = "nodejs";

export const DELETE = createDeleteHandler({
  resourceName: "validationRecord",
  paramName: "recordId",
  removeOne: removeForeignTradeValidationRecordFromStore,
});
