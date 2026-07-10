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
type ValidationRecordDeletionBarrier = Pick<SyncTombstoneRecord, "id" | "updatedAt"> & {
  confirmedDeletedAt?: number;
};
type Listener = () => void;

const STORAGE_KEY = "openclaw.foreign-trade-validation-records.v1";
const PENDING_DELETIONS_KEY =
  "openclaw.foreign-trade-validation-record-pending-deletions.v1";
const MAX_RECORDS = 200;
const MAX_CONFIRMED_DELETION_BARRIERS = 400;
let recordIdSequence = 0;
const deletionRetryById = new Map<string, Promise<boolean>>();

function loadDeletionBarriers() {
  if (typeof window === "undefined") return [] as ValidationRecordDeletionBarrier[];
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(PENDING_DELETIONS_KEY) ?? "[]",
    ) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ValidationRecordDeletionBarrier =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as ValidationRecordDeletionBarrier).id === "string" &&
        Number.isFinite((item as ValidationRecordDeletionBarrier).updatedAt) &&
        ((item as ValidationRecordDeletionBarrier).confirmedDeletedAt === undefined ||
          Number.isFinite(
            (item as ValidationRecordDeletionBarrier).confirmedDeletedAt,
          )),
    );
  } catch {
    return [];
  }
}

function isConfirmedDeletionBarrier(item: ValidationRecordDeletionBarrier) {
  return (
    item.confirmedDeletedAt !== undefined &&
    item.confirmedDeletedAt >= item.updatedAt
  );
}

function saveDeletionBarriers(items: ValidationRecordDeletionBarrier[]) {
  if (typeof window === "undefined") return;
  const byId = new Map<string, ValidationRecordDeletionBarrier>();
  for (const item of items) {
    const existing = byId.get(item.id);
    if (!existing || existing.updatedAt < item.updatedAt) {
      byId.set(item.id, item);
    } else if (existing.updatedAt === item.updatedAt) {
      const confirmedDeletedAt = Math.max(
        existing.confirmedDeletedAt ?? -Infinity,
        item.confirmedDeletedAt ?? -Infinity,
      );
      byId.set(item.id, {
        ...item,
        confirmedDeletedAt: Number.isFinite(confirmedDeletedAt)
          ? confirmedDeletedAt
          : undefined,
      });
    }
  }
  const barriers = Array.from(byId.values());
  const unconfirmed = barriers.filter((item) => !isConfirmedDeletionBarrier(item));
  const confirmed = barriers
    .filter(isConfirmedDeletionBarrier)
    .sort(
      (left, right) =>
        (right.confirmedDeletedAt ?? 0) - (left.confirmedDeletedAt ?? 0) ||
        (left.id === right.id ? 0 : left.id < right.id ? 1 : -1),
    )
    .slice(0, MAX_CONFIRMED_DELETION_BARRIERS);
  try {
    window.localStorage.setItem(
      PENDING_DELETIONS_KEY,
      JSON.stringify([...unconfirmed, ...confirmed]),
    );
  } catch {
    // ignore
  }
}

function addDeletionBarriers(items: ValidationRecordDeletionBarrier[]) {
  saveDeletionBarriers([...loadDeletionBarriers(), ...items]);
}

function confirmDeletionBarriers(tombstones: ValidationRecordTombstone[]) {
  if (tombstones.length === 0) return;
  const deletedAtById = new Map<string, number>();
  for (const tombstone of tombstones) {
    deletedAtById.set(
      tombstone.id,
      Math.max(deletedAtById.get(tombstone.id) ?? -Infinity, tombstone.deletedAt),
    );
  }
  saveDeletionBarriers(
    loadDeletionBarriers().map((item) => {
      const deletedAt = deletedAtById.get(item.id);
      if (deletedAt === undefined || deletedAt < item.updatedAt) return item;
      return {
        ...item,
        confirmedDeletedAt: Math.max(item.confirmedDeletedAt ?? -Infinity, deletedAt),
      };
    }),
  );
}

function sortRecords(items: ForeignTradeValidationRecord[]) {
  const deletionBarrierIds = new Set(loadDeletionBarriers().map((item) => item.id));
  return items
    .filter((item) => !deletionBarrierIds.has(item.id))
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
    confirmDeletionBarriers(tombstones);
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

function retryDeletion(item: ValidationRecordDeletionBarrier) {
  const existing = deletionRetryById.get(item.id);
  if (existing) return existing;
  const request = validationRecordState.removeItemOnServer(item.id, item.updatedAt);
  deletionRetryById.set(item.id, request);
  void request.finally(() => {
    if (deletionRetryById.get(item.id) === request) deletionRetryById.delete(item.id);
  });
  return request;
}

async function retryPendingDeletions() {
  await Promise.all(
    loadDeletionBarriers()
      .filter((item) => !isConfirmedDeletionBarrier(item))
      .map(retryDeletion),
  );
}

export async function hydrateForeignTradeValidationRecords(force = false) {
  const records = await validationRecordState.hydrateFromServer(force);
  await retryPendingDeletions();
  return records;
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
  if (current) addDeletionBarriers([current]);
  validationRecordState.saveLocal(
    currentRecords.filter((record) => record.id !== recordId),
  );
  validationRecordState.emit();
  if (current) {
    void retryDeletion(current);
  }
}

export function clearForeignTradeValidationRecords() {
  const current = validationRecordState.load();
  addDeletionBarriers(current);
  validationRecordState.saveLocal([]);
  validationRecordState.emit();
  for (const record of current) {
    void retryDeletion(record);
  }
}
