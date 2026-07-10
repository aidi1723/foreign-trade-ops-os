import type { DataContractValidationStatus } from "@/lib/foreign-trade-data-contract-validation";
import type {
  ForeignTradeValidationRecord,
  ForeignTradeValidationRecordSource,
} from "@/lib/foreign-trade-validation-records";
import { readJsonFile, readModifyWrite } from "@/lib/server/json-store";

const FILE_NAME = "foreign-trade-validation-records.json";
const MAX_RECORDS = 200;
const MAX_ENTRIES = 400;
const SOURCES = new Set<ForeignTradeValidationRecordSource>([
  "artifact",
  "data-contract",
]);
const STATUSES = new Set<DataContractValidationStatus>([
  "valid",
  "warning",
  "invalid",
  "missing-file",
  "blocked-path",
  "unsupported-file-type",
  "unknown-contract",
]);

export type ForeignTradeValidationRecordTombstone = {
  id: string;
  updatedAt: number;
  deletedAt: number;
};

type ValidationRecordStoreEntry =
  | ForeignTradeValidationRecord
  | ForeignTradeValidationRecordTombstone;

function stringArray(input: unknown) {
  return Array.isArray(input)
    ? input.filter((item): item is string => typeof item === "string")
    : [];
}

function finiteNumber(input: unknown, fallback: number) {
  return typeof input === "number" && Number.isFinite(input) ? input : fallback;
}

function normalizeRecord(input: unknown): ForeignTradeValidationRecord | null {
  if (!input || typeof input !== "object") return null;
  const item = input as Record<string, unknown>;
  const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : null;
  const source =
    typeof item.source === "string" &&
    SOURCES.has(item.source as ForeignTradeValidationRecordSource)
      ? (item.source as ForeignTradeValidationRecordSource)
      : null;
  const status =
    typeof item.status === "string" &&
    STATUSES.has(item.status as DataContractValidationStatus)
      ? (item.status as DataContractValidationStatus)
      : null;
  const contractId =
    typeof item.contractId === "string" && item.contractId.trim()
      ? item.contractId.trim()
      : null;
  const filePath =
    typeof item.filePath === "string" && item.filePath.trim()
      ? item.filePath.trim()
      : null;
  if (
    !id ||
    !source ||
    !status ||
    !contractId ||
    !filePath ||
    item.rowContentInspected !== false
  ) {
    return null;
  }

  const now = Date.now();
  const checkedAt = finiteNumber(item.checkedAt, now);
  const createdAt = finiteNumber(item.createdAt, checkedAt);
  const updatedAt = finiteNumber(item.updatedAt, createdAt);
  return {
    id,
    source,
    artifactId:
      typeof item.artifactId === "string" && item.artifactId.trim()
        ? item.artifactId.trim()
        : undefined,
    ok: item.ok === true,
    status,
    contractId,
    contractTitle:
      typeof item.contractTitle === "string" ? item.contractTitle.trim() : "",
    filePath,
    headers: stringArray(item.headers),
    expectedFields: stringArray(item.expectedFields),
    requiredFields: stringArray(item.requiredFields),
    missingFields: stringArray(item.missingFields),
    missingRequiredFields: stringArray(item.missingRequiredFields),
    extraHeaders: stringArray(item.extraHeaders),
    rowContentInspected: false,
    message: typeof item.message === "string" ? item.message : "",
    checkedAt,
    createdAt,
    updatedAt,
  };
}

function normalizeTombstone(
  input: unknown,
): ForeignTradeValidationRecordTombstone | null {
  if (!input || typeof input !== "object") return null;
  const item = input as Record<string, unknown>;
  const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : null;
  const deletedAt =
    typeof item.deletedAt === "number" && Number.isFinite(item.deletedAt)
      ? item.deletedAt
      : null;
  if (!id || deletedAt === null) return null;
  return {
    id,
    updatedAt: Math.max(finiteNumber(item.updatedAt, deletedAt), deletedAt),
    deletedAt,
  };
}

function isTombstone(
  entry: ValidationRecordStoreEntry,
): entry is ForeignTradeValidationRecordTombstone {
  return "deletedAt" in entry;
}

function normalizeEntry(input: unknown): ValidationRecordStoreEntry | null {
  return normalizeTombstone(input) ?? normalizeRecord(input);
}

function compareIdsDescending(left: string, right: string) {
  if (left === right) return 0;
  return left < right ? 1 : -1;
}

function normalizeEntries(raw: unknown): ValidationRecordStoreEntry[] {
  if (!Array.isArray(raw)) return [];

  const deduped = new Map<string, ValidationRecordStoreEntry>();
  for (const item of raw) {
    const entry = normalizeEntry(item);
    if (!entry) continue;
    const existing = deduped.get(entry.id);
    if (
      !existing ||
      existing.updatedAt < entry.updatedAt ||
      (existing.updatedAt === entry.updatedAt &&
        !isTombstone(existing) &&
        isTombstone(entry))
    ) {
      deduped.set(entry.id, entry);
    }
  }

  const validationRecords = Array.from(deduped.values())
    .filter(
      (entry): entry is ForeignTradeValidationRecord => !isTombstone(entry),
    )
    .sort(
      (left, right) =>
        right.checkedAt - left.checkedAt ||
        right.createdAt - left.createdAt ||
        compareIdsDescending(left.id, right.id),
    )
    .slice(0, MAX_RECORDS);
  const tombstoneEntries = Array.from(deduped.values())
    .filter(isTombstone)
    .sort(
      (left, right) =>
        right.updatedAt - left.updatedAt ||
        compareIdsDescending(left.id, right.id),
    )
    .slice(0, MAX_ENTRIES - validationRecords.length);
  return [...validationRecords, ...tombstoneEntries];
}

function liveRecords(entries: ValidationRecordStoreEntry[]) {
  return entries.filter(
    (entry): entry is ForeignTradeValidationRecord => !isTombstone(entry),
  );
}

function tombstones(entries: ValidationRecordStoreEntry[]) {
  return entries.filter(isTombstone);
}

export async function listForeignTradeValidationRecordStoreSnapshot() {
  const entries = normalizeEntries(
    await readJsonFile<unknown[]>(FILE_NAME, []),
  );
  return {
    validationRecords: liveRecords(entries),
    tombstones: tombstones(entries),
  };
}

export async function writeForeignTradeValidationRecordsToStore(input: unknown) {
  const incomingRecords = liveRecords(normalizeEntries(input));
  let validationRecords: ForeignTradeValidationRecord[] = [];
  await readModifyWrite<unknown[]>(FILE_NAME, [], (current) => {
    const existingTombstones = tombstones(normalizeEntries(current));
    const next = normalizeEntries([...incomingRecords, ...existingTombstones]);
    validationRecords = liveRecords(next);
    return next;
  });
  return validationRecords;
}

export async function upsertForeignTradeValidationRecordInStore(input: unknown) {
  const candidate = normalizeRecord(input);
  if (!candidate) {
    return { validationRecord: null, tombstone: null, accepted: false };
  }

  let validationRecord: ForeignTradeValidationRecord | null = candidate;
  let tombstone: ForeignTradeValidationRecordTombstone | null = null;
  let accepted = true;
  await readModifyWrite<unknown[]>(FILE_NAME, [], (current) => {
    const entries = normalizeEntries(current);
    const existing = entries.find((entry) => entry.id === candidate.id);
    if (
      existing &&
      (existing.updatedAt > candidate.updatedAt ||
        (existing.updatedAt === candidate.updatedAt && isTombstone(existing)))
    ) {
      accepted = false;
      if (isTombstone(existing)) {
        validationRecord = null;
        tombstone = existing;
      } else {
        validationRecord = existing;
      }
      return entries;
    }

    const next = normalizeEntries([
      candidate,
      ...entries.filter((entry) => entry.id !== candidate.id),
    ]);
    const storedEntry = next.find((entry) => entry.id === candidate.id) ?? null;
    if (!storedEntry) {
      validationRecord = null;
      tombstone = null;
      accepted = false;
    } else if (isTombstone(storedEntry)) {
      validationRecord = null;
      tombstone = storedEntry;
      accepted = false;
    } else {
      validationRecord = storedEntry;
      tombstone = null;
    }
    return next;
  });
  return { validationRecord, tombstone, accepted };
}

export async function removeForeignTradeValidationRecordFromStore(
  recordId: string,
  updatedAt?: number | null,
) {
  const id = recordId.trim();
  if (!id) {
    return {
      removed: false,
      conflict: false,
      validationRecord: null,
      tombstone: null,
    };
  }

  let removed = false;
  let conflict = false;
  let validationRecord: ForeignTradeValidationRecord | null = null;
  let tombstone: ForeignTradeValidationRecordTombstone | null = null;
  const requestedVersion =
    typeof updatedAt === "number" && Number.isFinite(updatedAt)
      ? updatedAt
      : null;
  await readModifyWrite<unknown[]>(FILE_NAME, [], (current) => {
    const entries = normalizeEntries(current);
    const existing = entries.find((entry) => entry.id === id) ?? null;
    if (existing && isTombstone(existing)) {
      tombstone = existing;
      if (requestedVersion === null || requestedVersion <= existing.updatedAt) {
        conflict =
          requestedVersion !== null && existing.updatedAt > requestedVersion;
        return entries;
      }
    }
    if (existing && !isTombstone(existing)) {
      validationRecord = existing;
      if (requestedVersion !== null && existing.updatedAt > requestedVersion) {
        conflict = true;
        return entries;
      }
    }

    const deletionVersion = Math.max(
      Date.now(),
      requestedVersion ?? Number.NEGATIVE_INFINITY,
      existing?.updatedAt ?? Number.NEGATIVE_INFINITY,
      existing && isTombstone(existing)
        ? existing.deletedAt
        : Number.NEGATIVE_INFINITY,
    );
    tombstone = {
      id,
      updatedAt: deletionVersion,
      deletedAt: deletionVersion,
    };
    removed = true;
    return normalizeEntries([
      tombstone,
      ...entries.filter((entry) => entry.id !== id),
    ]);
  });
  return { removed, conflict, validationRecord, tombstone };
}
