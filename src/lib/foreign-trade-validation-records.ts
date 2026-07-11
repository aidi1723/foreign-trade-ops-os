import {
  isDataContractValidationResult,
  type DataContractValidationResult,
} from "@/lib/foreign-trade-data-contract-validation";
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

export function isForeignTradeValidationRecord(
  input: unknown,
): input is ForeignTradeValidationRecord {
  if (!isDataContractValidationResult(input)) return false;
  const item = input as unknown as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    (item.source === "artifact" || item.source === "data-contract") &&
    (item.artifactId === undefined || typeof item.artifactId === "string") &&
    typeof item.createdAt === "number" &&
    Number.isFinite(item.createdAt) &&
    typeof item.updatedAt === "number" &&
    Number.isFinite(item.updatedAt)
  );
}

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

function isValidationRecordTombstone(input: unknown): input is ValidationRecordTombstone {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const item = input as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.updatedAt === "number" &&
    Number.isFinite(item.updatedAt) &&
    typeof item.deletedAt === "number" &&
    Number.isFinite(item.deletedAt)
  );
}

function normalizeDeletionBarrier(input: unknown): ValidationRecordDeletionBarrier | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const item = input as Record<string, unknown>;
  if (
    typeof item.id !== "string" ||
    typeof item.updatedAt !== "number" ||
    !Number.isFinite(item.updatedAt) ||
    (item.confirmedDeletedAt !== undefined &&
      (typeof item.confirmedDeletedAt !== "number" ||
        !Number.isFinite(item.confirmedDeletedAt)))
  ) {
    return null;
  }
  return {
    id: item.id,
    updatedAt: item.updatedAt,
    ...(item.confirmedDeletedAt === undefined
      ? {}
      : { confirmedDeletedAt: item.confirmedDeletedAt }),
  };
}

function loadDeletionBarriers() {
  if (typeof window === "undefined") return [] as ValidationRecordDeletionBarrier[];
  try {
    const parsed = JSON.parse(
      window.localStorage.getItem(PENDING_DELETIONS_KEY) ?? "[]",
    ) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeDeletionBarrier)
      .filter((item): item is ValidationRecordDeletionBarrier => item !== null);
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

function deletionBarrierVersion(item: ValidationRecordDeletionBarrier) {
  return Math.max(item.updatedAt, item.confirmedDeletedAt ?? -Infinity);
}

function saveDeletionBarriers(items: ValidationRecordDeletionBarrier[]) {
  if (typeof window === "undefined") return;
  const byId = new Map<string, ValidationRecordDeletionBarrier>();
  for (const candidate of items) {
    const item = normalizeDeletionBarrier(candidate);
    if (!item) continue;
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
  saveDeletionBarriers([
    ...loadDeletionBarriers(),
    ...items.flatMap((item) => {
      const normalized = normalizeDeletionBarrier(item);
      return normalized ? [normalized] : [];
    }),
  ]);
}

function clearDeletionBarriersForNewerRecords(items: ForeignTradeValidationRecord[]) {
  if (items.length === 0) return;
  const itemById = new Map(items.map((item) => [item.id, item]));
  const current = loadDeletionBarriers();
  const next = current.filter((barrier) => {
    const item = itemById.get(barrier.id);
    return !item || item.updatedAt <= deletionBarrierVersion(barrier);
  });
  if (next.length !== current.length) saveDeletionBarriers(next);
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
  const deletionBarrierById = new Map(
    loadDeletionBarriers().map((item) => [item.id, item]),
  );
  return items
    .filter(isForeignTradeValidationRecord)
    .filter((item) => {
      const barrier = deletionBarrierById.get(item.id);
      return !barrier || item.updatedAt > deletionBarrierVersion(barrier);
    })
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
    const rawItems = payload?.data?.validationRecords;
    const items = Array.isArray(rawItems)
      ? rawItems.filter(isForeignTradeValidationRecord)
      : null;
    if (items) clearDeletionBarriersForNewerRecords(items);
    const rawTombstones = payload?.data?.tombstones;
    return {
      items,
      tombstones: Array.isArray(rawTombstones)
        ? rawTombstones.filter(isValidationRecordTombstone)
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
    const item = payload?.data?.validationRecord;
    const tombstone = payload?.data?.tombstone;
    return {
      item: isForeignTradeValidationRecord(item) ? item : null,
      tombstone: isValidationRecordTombstone(tombstone) ? tombstone : null,
    };
  },
  parseDeleteData: (data) => {
    const payload = data as
      | null
      | {
          data?: {
            validationRecord?: ForeignTradeValidationRecord | null;
            tombstone?: ValidationRecordTombstone | null;
          };
        };
    const rawItem = payload?.data?.validationRecord;
    const item = isForeignTradeValidationRecord(rawItem) ? rawItem : null;
    if (item) clearDeletionBarriersForNewerRecords([item]);
    const tombstone = payload?.data?.tombstone;
    return {
      item,
      tombstone: isValidationRecordTombstone(tombstone) ? tombstone : null,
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
  shouldResyncLocalItem: (item, context) => {
    if (!isForeignTradeValidationRecord(item)) return false;
    const barrier = loadDeletionBarriers().find((candidate) => candidate.id === item.id);
    if (barrier && item.updatedAt <= deletionBarrierVersion(barrier)) return false;
    const tombstone = context.tombstoneById.get(item.id);
    if (tombstone && tombstone.deletedAt >= item.updatedAt) return false;
    const serverItem = context.serverById.get(item.id);
    return !isForeignTradeValidationRecord(serverItem) || item.updatedAt > serverItem.updatedAt;
  },
});

function loadValidRecords() {
  return validationRecordState.load().filter(isForeignTradeValidationRecord);
}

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

type RecordForeignTradeValidationResultInput = {
  result: DataContractValidationResult;
  source: ForeignTradeValidationRecordSource;
  artifactId?: string;
};

function buildForeignTradeValidationRecord(
  input: RecordForeignTradeValidationResultInput,
) {
  if (
    !isDataContractValidationResult(input.result) ||
    (input.source !== "artifact" && input.source !== "data-contract") ||
    (input.artifactId !== undefined && typeof input.artifactId !== "string")
  ) {
    throw new TypeError("Invalid foreign trade validation result");
  }
  const now = Date.now();
  const record: ForeignTradeValidationRecord = {
    ...input.result,
    id: `${now}-${(recordIdSequence += 1).toString(16)}-${Math.random().toString(16).slice(2)}`,
    source: input.source,
    artifactId: input.artifactId,
    createdAt: now,
    updatedAt: now,
  };
  if (!isForeignTradeValidationRecord(record)) {
    throw new TypeError("Invalid foreign trade validation record");
  }
  return record;
}

export function recordForeignTradeValidationResult(
  input: RecordForeignTradeValidationResultInput,
) {
  const record = buildForeignTradeValidationRecord(input);
  validationRecordState.saveLocal([record, ...loadValidRecords()]);
  validationRecordState.emit();
  void validationRecordState.syncItemToServer(record);
  return record.id;
}

export async function recordForeignTradeValidationResultAuthoritatively(
  input: RecordForeignTradeValidationResultInput,
) {
  const record = buildForeignTradeValidationRecord(input);
  const persisted = await validationRecordState.syncItemToServer(record);
  if (!persisted) {
    throw new Error("Foreign trade validation record persistence failed");
  }
  const authoritativeRecord = validationRecordState
    .getItems()
    .find((candidate) => candidate.id === record.id);
  if (!authoritativeRecord) {
    throw new Error("Foreign trade validation record was not accepted");
  }
  return authoritativeRecord;
}

export function removeForeignTradeValidationRecord(recordId: string) {
  const currentRecords = loadValidRecords();
  const current = currentRecords.find((record) => record.id === recordId);
  if (current) addDeletionBarriers([{ id: current.id, updatedAt: current.updatedAt }]);
  validationRecordState.saveLocal(
    currentRecords.filter((record) => record.id !== recordId),
  );
  validationRecordState.emit();
  if (current) {
    void retryDeletion(current);
  }
}

export function clearForeignTradeValidationRecords() {
  const current = loadValidRecords();
  addDeletionBarriers(
    current.map((record) => ({ id: record.id, updatedAt: record.updatedAt })),
  );
  validationRecordState.saveLocal([]);
  validationRecordState.emit();
  for (const record of current) {
    void retryDeletion(record);
  }
}
