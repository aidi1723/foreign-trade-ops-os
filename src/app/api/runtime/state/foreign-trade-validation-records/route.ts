import {
  listForeignTradeValidationRecordStoreSnapshot,
  upsertForeignTradeValidationRecordInStore,
  writeForeignTradeValidationRecordsToStore,
} from "@/lib/server/foreign-trade-validation-record-store";
import { createStateRouteHandlers } from "@/lib/server/state-route-factory";

export const runtime = "nodejs";

export const { GET, PUT, POST } = createStateRouteHandlers({
  resourceName: "validationRecord",
  pluralName: "validationRecords",
  listSnapshot: listForeignTradeValidationRecordStoreSnapshot,
  writeAll: writeForeignTradeValidationRecordsToStore,
  upsertOne: upsertForeignTradeValidationRecordInStore,
});
