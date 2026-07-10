import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
import {
  createServerBackedListState,
  type SyncTombstoneRecord,
} from "@/lib/server-backed-list-state";

export type ForeignTradeValidationRecordSource = "artifact" | "data-contract";

export type ForeignTradeValidationRecord = DataContractValidationResult & {
  id: string;
  source: ForeignTradeValidationRecordSource;
  artifactId?: string;
  createdAt: number;
  updatedAt: number;
};

type ValidationRecordTombstone = SyncTombstoneRecord;
type Listener = () => void;

const STORAGE_KEY = "openclaw.foreign-trade-validation-records.v1";
const MAX_RECORDS = 200;
let recordIdSequence = 0;

function sortRecords(items: ForeignTradeValidationRecord[]) {
  return items
    .slice()
    .sort(
      (left, right) =>
        right.checkedAt - left.checkedAt || right.createdAt - left.createdAt,
    )
    .slice(0, MAX_RECORDS);
}

const validationRecordState = createServerBackedListState<
  ForeignTradeValidationRecord,
  ValidationRecordTombstone
>({
  statusId: "foreign-trade-validation-records",
  statusLabel: "外贸字段校验记录",
  storageKey: STORAGE_KEY,
  eventName: "openclaw:foreign-trade-validation-records",
  maxItems: MAX_RECORDS,
  listPath: "/api/runtime/state/foreign-trade-validation-records",
  deletePath: (recordId) =>
    `/api/runtime/state/foreign-trade-validation-records/${encodeURIComponent(recordId)}`,
  itemBodyKey: "validationRecord",
  sortItems: sortRecords,
  parseHydrateData: (data) => {
    const payload = data as
      | null
      | {
          ok?: boolean;
          data?: {
            validationRecords?: ForeignTradeValidationRecord[];
            tombstones?: ValidationRecordTombstone[];
          };
        };
    return {
      items: Array.isArray(payload?.data?.validationRecords)
        ? payload.data.validationRecords
        : null,
      tombstones: Array.isArray(payload?.data?.tombstones)
        ? payload.data.tombstones
        : [],
    };
  },
  parseUpsertData: (data) => {
    const payload = data as
      | null
      | {
          data?: {
            validationRecord?: ForeignTradeValidationRecord | null;
            tombstone?: ValidationRecordTombstone | null;
          };
        };
    return {
      item: payload?.data?.validationRecord ?? null,
      tombstone: payload?.data?.tombstone ?? null,
    };
  },
});

export function hydrateForeignTradeValidationRecords(force = false) {
  return validationRecordState.hydrateFromServer(force);
}

export function subscribeForeignTradeValidationRecords(listener: Listener) {
  return validationRecordState.subscribe(listener);
}

export function getForeignTradeValidationRecords() {
  return validationRecordState.getItems();
}

export function recordForeignTradeValidationResult(input: {
  result: DataContractValidationResult;
  source: ForeignTradeValidationRecordSource;
  artifactId?: string;
}) {
  const now = Date.now();
  const record: ForeignTradeValidationRecord = {
    ...input.result,
    id: `${now}-${(recordIdSequence += 1).toString(16)}-${Math.random().toString(16).slice(2)}`,
    source: input.source,
    artifactId: input.artifactId,
    createdAt: now,
    updatedAt: now,
  };
  validationRecordState.saveLocal([record, ...validationRecordState.load()]);
  validationRecordState.emit();
  void validationRecordState.syncItemToServer(record);
  return record.id;
}

export function removeForeignTradeValidationRecord(recordId: string) {
  const currentRecords = validationRecordState.load();
  const current = currentRecords.find((record) => record.id === recordId);
  validationRecordState.saveLocal(
    currentRecords.filter((record) => record.id !== recordId),
  );
  validationRecordState.emit();
  if (current) {
    void validationRecordState.removeItemOnServer(recordId, current.updatedAt);
  }
}

export function clearForeignTradeValidationRecords() {
  const current = validationRecordState.load();
  validationRecordState.saveLocal([]);
  validationRecordState.emit();
  for (const record of current) {
    void validationRecordState.removeItemOnServer(record.id, record.updatedAt);
  }
}
