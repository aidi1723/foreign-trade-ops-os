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
type PendingValidationRecordDeletion = Pick<SyncTombstoneRecord, "id" | "updatedAt">;
type Listener = () => void;

const STORAGE_KEY = "openclaw.foreign-trade-validation-records.v1";
const PENDING_DELETIONS_KEY =
  "openclaw.foreign-trade-validation-record-pending-deletions.v1";
const MAX_RECORDS = 200;
let recordIdSequence = 0;

function loadPendingDeletions() {
  if (typeof window === "undefined") return [] as PendingValidationRecordDeletion[];
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(PENDING_DELETIONS_KEY) ?? "[]",
    ) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PendingValidationRecordDeletion =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as PendingValidationRecordDeletion).id === "string" &&
        Number.isFinite((item as PendingValidationRecordDeletion).updatedAt),
    );
  } catch {
    return [];
  }
}

function savePendingDeletions(items: PendingValidationRecordDeletion[]) {
  if (typeof window === "undefined") return;
  const byId = new Map<string, PendingValidationRecordDeletion>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing || existing.updatedAt <= item.updatedAt) byId.set(item.id, item);
  }
  try {
    window.localStorage.setItem(
      PENDING_DELETIONS_KEY,
      JSON.stringify(Array.from(byId.values())),
    );
  } catch {
    // ignore
  }
}

function addPendingDeletions(items: PendingValidationRecordDeletion[]) {
  savePendingDeletions([...loadPendingDeletions(), ...items]);
}

function clearPendingDeletions(tombstones: ValidationRecordTombstone[]) {
  if (tombstones.length === 0) return;
  const deletedAtById = new Map(
    tombstones.map((tombstone) => [tombstone.id, tombstone.deletedAt]),
  );
  savePendingDeletions(
    loadPendingDeletions().filter(
      (item) => (deletedAtById.get(item.id) ?? -Infinity) < item.updatedAt,
    ),
  );
}

function sortRecords(items: ForeignTradeValidationRecord[]) {
  const pendingDeletionIds = new Set(loadPendingDeletions().map((item) => item.id));
  return items
    .filter((item) => !pendingDeletionIds.has(item.id))
    .sort(
      (left, right) =>
        right.checkedAt - left.checkedAt ||
        right.createdAt - left.createdAt ||
        (left.id === right.id ? 0 : left.id < right.id ? 1 : -1),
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
  applyTombstones: (items, tombstones) => {
    clearPendingDeletions(tombstones);
    const latestTombstones = new Map<string, ValidationRecordTombstone>();
    for (const tombstone of tombstones) {
      const existing = latestTombstones.get(tombstone.id);
      if (!existing || existing.deletedAt <= tombstone.deletedAt) {
        latestTombstones.set(tombstone.id, tombstone);
      }
    }
    return sortRecords(
      items.filter((item) => {
        const tombstone = latestTombstones.get(item.id);
        return !tombstone || item.updatedAt > tombstone.deletedAt;
      }),
    );
  },
});

async function retryPendingDeletions() {
  await Promise.all(
    loadPendingDeletions().map((item) =>
      validationRecordState.removeItemOnServer(item.id, item.updatedAt),
    ),
  );
}

export async function hydrateForeignTradeValidationRecords(force = false) {
  await retryPendingDeletions();
  const records = await validationRecordState.hydrateFromServer(force);
  await retryPendingDeletions();
  return records;
}

export function subscribeForeignTradeValidationRecords(listener: Listener) {
  void retryPendingDeletions();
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
  if (current) addPendingDeletions([current]);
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
  addPendingDeletions(current);
  validationRecordState.saveLocal([]);
  validationRecordState.emit();
  for (const record of current) {
    void validationRecordState.removeItemOnServer(record.id, record.updatedAt);
  }
}
