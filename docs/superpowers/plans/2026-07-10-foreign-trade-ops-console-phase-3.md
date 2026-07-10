# Foreign Trade Ops Console Phase 3 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Persist every formal CSV data-contract validation result as an independent, reviewable local record without adding noise to the task center or modifying source files.

**Architecture:** Extract the validation result types into a client-safe shared module, then add a dedicated server-backed validation-record list with JSON persistence and tombstone-based deletion. Both existing validation entry points append records only after a formal validator response; the data-contract tab renders a filterable history surface and keeps cleaning plans as separate action tasks.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Vitest, existing `createServerBackedListState`, existing JSON store and state-route factories, Tailwind CSS, Lucide icons.

---

## File Map

- Create `src/lib/foreign-trade-data-contract-validation.ts`
  - Own the client-safe validation status and result types.
- Modify `src/lib/server/foreign-trade-data-contract-validator.ts`
  - Import and re-export the shared types while keeping file inspection server-only.
- Create `src/lib/foreign-trade-validation-records.ts`
  - Define validation records and the server-backed client list API.
- Create `src/lib/foreign-trade-validation-records.test.ts`
  - Cover append-only behavior, ordering, retention, deletion, and clear-all.
- Create `src/lib/server/foreign-trade-validation-record-store.ts`
  - Normalize and persist validation records and tombstones.
- Create `src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts`
  - Cover schema validation, retention, upsert, and deletion.
- Create `src/app/api/runtime/state/foreign-trade-validation-records/route.ts`
  - Expose list, full-sync, and upsert handlers.
- Create `src/app/api/runtime/state/foreign-trade-validation-records/[recordId]/route.ts`
  - Expose single-record deletion.
- Create `src/__tests__/app/api/foreign-trade-validation-records-route.test.ts`
  - Verify route wiring and malformed-record rejection.
- Modify `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
  - Record both validation entry points, show transient request errors, hydrate history, and render history controls.
- Modify `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`
  - Cover automatic recording, error exclusion, history filtering, deletion, clear-all, and cleaning-plan reuse.
- Modify `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`
  - Mark validation-result history complete and retain the non-destructive boundary.

## Task 1: Shared Validation Contract And Client Record State

**Files:**
- Create: `src/lib/foreign-trade-data-contract-validation.ts`
- Create: `src/lib/foreign-trade-validation-records.ts`
- Create: `src/lib/foreign-trade-validation-records.test.ts`
- Modify: `src/lib/server/foreign-trade-data-contract-validator.ts:7-32`
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx:22`

- [ ] **Step 1: Write the failing client-record tests**

Create `src/lib/foreign-trade-validation-records.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearForeignTradeValidationRecords,
  getForeignTradeValidationRecords,
  recordForeignTradeValidationResult,
  removeForeignTradeValidationRecord,
} from "@/lib/foreign-trade-validation-records";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";

function result(checkedAt: number, filePath = "/tmp/leads.csv"): DataContractValidationResult {
  return {
    ok: true,
    status: "invalid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath,
    headers: ["lead_id", "extra"],
    expectedFields: ["lead_id", "country"],
    requiredFields: ["lead_id", "country"],
    missingFields: ["country"],
    missingRequiredFields: ["country"],
    extraHeaders: ["extra"],
    rowContentInspected: false,
    message: "缺少必填字段：country",
    checkedAt,
  };
}

describe("foreign trade validation records", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("appends repeated checks as independent records in newest-first order", () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.1).mockReturnValueOnce(0.2);

    recordForeignTradeValidationResult({ result: result(10), source: "data-contract" });
    recordForeignTradeValidationResult({ result: result(20), source: "data-contract" });

    const records = getForeignTradeValidationRecords();
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.checkedAt)).toEqual([20, 10]);
    expect(new Set(records.map((record) => record.id)).size).toBe(2);
  });

  it("keeps only the latest 200 records", () => {
    for (let index = 0; index < 201; index += 1) {
      recordForeignTradeValidationResult({
        result: result(index, `/tmp/${index}.csv`),
        source: "artifact",
        artifactId: "raw-lead-export",
      });
    }

    const records = getForeignTradeValidationRecords();
    expect(records).toHaveLength(200);
    expect(records[0]?.filePath).toBe("/tmp/200.csv");
    expect(records.some((record) => record.filePath === "/tmp/0.csv")).toBe(false);
  });

  it("removes one record and clears all records locally", () => {
    const firstId = recordForeignTradeValidationResult({ result: result(1), source: "data-contract" });
    recordForeignTradeValidationResult({ result: result(2), source: "data-contract" });

    removeForeignTradeValidationRecord(firstId);
    expect(getForeignTradeValidationRecords()).toHaveLength(1);

    clearForeignTradeValidationRecords();
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });
});
```

- [ ] **Step 2: Run the client-record tests to verify RED**

Run:

```bash
npm test -- src/lib/foreign-trade-validation-records.test.ts
```

Expected: FAIL because the shared validation module and record module do not exist.

- [ ] **Step 3: Extract the shared validation types**

Create `src/lib/foreign-trade-data-contract-validation.ts`:

```ts
export type DataContractValidationStatus =
  | "valid"
  | "warning"
  | "invalid"
  | "missing-file"
  | "blocked-path"
  | "unsupported-file-type"
  | "unknown-contract";

export type DataContractValidationResult = {
  ok: boolean;
  status: DataContractValidationStatus;
  contractId: string;
  contractTitle: string;
  filePath: string;
  headers: string[];
  expectedFields: string[];
  requiredFields: string[];
  missingFields: string[];
  missingRequiredFields: string[];
  extraHeaders: string[];
  rowContentInspected: false;
  message: string;
  checkedAt: number;
};
```

Remove the duplicate type declarations from `src/lib/server/foreign-trade-data-contract-validator.ts`, then add:

```ts
import type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";

export type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";
```

Change the type-only import in `ForeignTradeOpsConsoleAppWindow.tsx` to:

```ts
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
```

- [ ] **Step 4: Implement the server-backed client record module**

Create `src/lib/foreign-trade-validation-records.ts`:

```ts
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
    .sort((left, right) =>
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
  const current = validationRecordState.load().find((record) => record.id === recordId);
  validationRecordState.saveLocal(
    validationRecordState.load().filter((record) => record.id !== recordId),
  );
  validationRecordState.emit();
  if (current) void validationRecordState.removeItemOnServer(recordId, current.updatedAt);
}

export function clearForeignTradeValidationRecords() {
  const current = validationRecordState.load();
  validationRecordState.saveLocal([]);
  validationRecordState.emit();
  for (const record of current) {
    void validationRecordState.removeItemOnServer(record.id, record.updatedAt);
  }
}
```

- [ ] **Step 5: Run focused tests and existing validator tests**

Run:

```bash
npm test -- src/lib/foreign-trade-validation-records.test.ts src/__tests__/lib/server/foreign-trade-data-contract-validator.test.ts src/__tests__/app/api/foreign-trade-data-contract-validate-route.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 1**

```bash
git add src/lib/foreign-trade-data-contract-validation.ts src/lib/foreign-trade-validation-records.ts src/lib/foreign-trade-validation-records.test.ts src/lib/server/foreign-trade-data-contract-validator.ts src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx
git commit -m "feat: add foreign trade validation record state"
```

## Task 2: Server Validation Record Store

**Files:**
- Create: `src/lib/server/foreign-trade-validation-record-store.ts`
- Create: `src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts`

- [ ] **Step 1: Write failing server-store tests**

Create `src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts` with an in-memory mock for `json-store`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

const jsonStore = vi.hoisted(() => ({ value: [] as unknown[] }));

vi.mock("@/lib/server/json-store", () => ({
  readJsonFile: vi.fn(async () => jsonStore.value),
  writeJsonFile: vi.fn(async (_name: string, value: unknown[]) => {
    jsonStore.value = value;
  }),
  readModifyWrite: vi.fn(async (
    _name: string,
    _fallback: unknown[],
    update: (current: unknown[]) => unknown[],
  ) => {
    jsonStore.value = update(jsonStore.value);
    return jsonStore.value;
  }),
}));

import {
  listForeignTradeValidationRecordStoreSnapshot,
  removeForeignTradeValidationRecordFromStore,
  upsertForeignTradeValidationRecordInStore,
} from "@/lib/server/foreign-trade-validation-record-store";

function record(index: number, patch: Record<string, unknown> = {}) {
  return {
    id: `record-${index}`,
    source: "data-contract",
    ok: true,
    status: "valid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath: `/tmp/${index}.csv`,
    headers: ["lead_id"],
    expectedFields: ["lead_id"],
    requiredFields: ["lead_id"],
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: [],
    rowContentInspected: false,
    message: "字段合同通过",
    checkedAt: index,
    createdAt: index,
    updatedAt: index,
    ...patch,
  };
}

describe("foreign trade validation record store", () => {
  beforeEach(() => {
    jsonStore.value = [];
  });

  it("normalizes and stores a formal validation record", async () => {
    const result = await upsertForeignTradeValidationRecordInStore(record(1));
    expect(result.accepted).toBe(true);
    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toMatchObject({
      validationRecords: [expect.objectContaining({ id: "record-1", status: "valid" })],
    });
  });

  it("rejects unknown statuses, invalid sources, and row inspection", async () => {
    await expect(upsertForeignTradeValidationRecordInStore(record(1, { status: "other" })))
      .resolves.toMatchObject({ accepted: false });
    await expect(upsertForeignTradeValidationRecordInStore(record(2, { source: "other" })))
      .resolves.toMatchObject({ accepted: false });
    await expect(upsertForeignTradeValidationRecordInStore(record(3, { rowContentInspected: true })))
      .resolves.toMatchObject({ accepted: false });
  });

  it("keeps the newest 200 live records", async () => {
    for (let index = 0; index < 201; index += 1) {
      await upsertForeignTradeValidationRecordInStore(record(index));
    }
    const snapshot = await listForeignTradeValidationRecordStoreSnapshot();
    expect(snapshot.validationRecords).toHaveLength(200);
    expect(snapshot.validationRecords[0]?.id).toBe("record-200");
    expect(snapshot.validationRecords.some((item) => item.id === "record-0")).toBe(false);
  });

  it("creates a tombstone when deleting a record", async () => {
    await upsertForeignTradeValidationRecordInStore(record(1));
    const result = await removeForeignTradeValidationRecordFromStore("record-1", 1);
    expect(result).toMatchObject({ removed: true, conflict: false });
    const snapshot = await listForeignTradeValidationRecordStoreSnapshot();
    expect(snapshot.validationRecords).toEqual([]);
    expect(snapshot.tombstones[0]).toMatchObject({ id: "record-1" });
  });
});
```

- [ ] **Step 2: Run the store tests to verify RED**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts
```

Expected: FAIL because the server store does not exist.

- [ ] **Step 3: Implement the normalized server store**

Create `src/lib/server/foreign-trade-validation-record-store.ts`:

```ts
import type {
  ForeignTradeValidationRecord,
  ForeignTradeValidationRecordSource,
} from "@/lib/foreign-trade-validation-records";
import type { DataContractValidationStatus } from "@/lib/foreign-trade-data-contract-validation";
import { readJsonFile, readModifyWrite, writeJsonFile } from "@/lib/server/json-store";

const FILE_NAME = "foreign-trade-validation-records.json";
const MAX_RECORDS = 200;
const MAX_ENTRIES = 400;
const SOURCES = new Set<ForeignTradeValidationRecordSource>(["artifact", "data-contract"]);
const STATUSES = new Set<DataContractValidationStatus>([
  "valid", "warning", "invalid", "missing-file", "blocked-path",
  "unsupported-file-type", "unknown-contract",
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
    typeof item.source === "string" && SOURCES.has(item.source as ForeignTradeValidationRecordSource)
      ? (item.source as ForeignTradeValidationRecordSource)
      : null;
  const status =
    typeof item.status === "string" && STATUSES.has(item.status as DataContractValidationStatus)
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
  if (!id || !source || !status || !contractId || !filePath || item.rowContentInspected !== false) {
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
    contractTitle: typeof item.contractTitle === "string" ? item.contractTitle.trim() : "",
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

function normalizeTombstone(input: unknown): ForeignTradeValidationRecordTombstone | null {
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
    deletedAt,
    updatedAt: finiteNumber(item.updatedAt, deletedAt),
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
      (existing.updatedAt === entry.updatedAt && !isTombstone(existing) && isTombstone(entry))
    ) {
      deduped.set(entry.id, entry);
    }
  }

  const validationRecords = Array.from(deduped.values())
    .filter((entry): entry is ForeignTradeValidationRecord => !isTombstone(entry))
    .sort((left, right) =>
      right.checkedAt - left.checkedAt || right.createdAt - left.createdAt,
    )
    .slice(0, MAX_RECORDS);
  const tombstones = Array.from(deduped.values())
    .filter(isTombstone)
    .sort((left, right) => right.updatedAt - left.updatedAt)
    .slice(0, MAX_ENTRIES - validationRecords.length);
  return [...validationRecords, ...tombstones];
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
  const entries = normalizeEntries(await readJsonFile<unknown[]>(FILE_NAME, []));
  return {
    validationRecords: liveRecords(entries),
    tombstones: tombstones(entries),
  };
}

export async function writeForeignTradeValidationRecordsToStore(input: unknown) {
  const validationRecords = liveRecords(normalizeEntries(input));
  await writeJsonFile(FILE_NAME, validationRecords);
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
    validationRecord = liveRecords(next).find((entry) => entry.id === candidate.id) ?? candidate;
    tombstone = null;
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
  await readModifyWrite<unknown[]>(FILE_NAME, [], (current) => {
    const entries = normalizeEntries(current);
    const existing = entries.find((entry) => entry.id === id) ?? null;
    if (existing && isTombstone(existing)) {
      tombstone = existing;
      conflict =
        typeof updatedAt === "number" &&
        Number.isFinite(updatedAt) &&
        existing.updatedAt > updatedAt;
      return entries;
    }
    if (existing && !isTombstone(existing)) {
      validationRecord = existing;
      if (
        typeof updatedAt === "number" &&
        Number.isFinite(updatedAt) &&
        existing.updatedAt > updatedAt
      ) {
        conflict = true;
        return entries;
      }
    }

    const deletedAt = Date.now();
    tombstone = { id, updatedAt: deletedAt, deletedAt };
    removed = true;
    return normalizeEntries([tombstone, ...entries.filter((entry) => entry.id !== id)]);
  });
  return { removed, conflict, validationRecord, tombstone };
}
```

- [ ] **Step 4: Run the store tests to verify GREEN**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/lib/server/foreign-trade-validation-record-store.ts src/__tests__/lib/server/foreign-trade-validation-record-store.test.ts
git commit -m "feat: persist foreign trade validation records"
```

## Task 3: Validation Record State Routes

**Files:**
- Create: `src/app/api/runtime/state/foreign-trade-validation-records/route.ts`
- Create: `src/app/api/runtime/state/foreign-trade-validation-records/[recordId]/route.ts`
- Create: `src/__tests__/app/api/foreign-trade-validation-records-route.test.ts`

- [ ] **Step 1: Write failing route tests**

Create `src/__tests__/app/api/foreign-trade-validation-records-route.test.ts`:

```ts
import { describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({
  list: vi.fn(async () => ({ validationRecords: [], tombstones: [] })),
  write: vi.fn(async () => []),
  upsert: vi.fn(async (input: unknown) =>
    input ? { validationRecord: input, tombstone: null, accepted: true } : { validationRecord: null, accepted: false },
  ),
  remove: vi.fn(async () => ({ removed: true, conflict: false })),
}));

vi.mock("@/lib/server/foreign-trade-validation-record-store", () => ({
  listForeignTradeValidationRecordStoreSnapshot: store.list,
  writeForeignTradeValidationRecordsToStore: store.write,
  upsertForeignTradeValidationRecordInStore: store.upsert,
  removeForeignTradeValidationRecordFromStore: store.remove,
}));

import { GET, POST } from "@/app/api/runtime/state/foreign-trade-validation-records/route";
import { DELETE } from "@/app/api/runtime/state/foreign-trade-validation-records/[recordId]/route";

describe("foreign trade validation record state routes", () => {
  it("lists and appends validation records", async () => {
    const getResponse = await GET(new Request("http://localhost/api/runtime/state/foreign-trade-validation-records"));
    expect(getResponse.status).toBe(200);

    const postResponse = await POST(new Request(
      "http://localhost/api/runtime/state/foreign-trade-validation-records",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validationRecord: { id: "record-1" } }),
      },
    ));
    expect(postResponse.status).toBe(200);
    expect(store.upsert).toHaveBeenCalledWith({ id: "record-1" });
  });

  it("returns 400 when the store rejects a malformed record", async () => {
    const response = await POST(new Request(
      "http://localhost/api/runtime/state/foreign-trade-validation-records",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ validationRecord: null }),
      },
    ));
    expect(response.status).toBe(400);
  });

  it("deletes a record by id", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/runtime/state/foreign-trade-validation-records/record-1", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: 10 }),
      }),
      { params: Promise.resolve({ recordId: "record-1" }) },
    );
    expect(response.status).toBe(200);
    expect(store.remove).toHaveBeenCalledWith("record-1", 10);
  });
});
```

- [ ] **Step 2: Run the route tests to verify RED**

```bash
npm test -- src/__tests__/app/api/foreign-trade-validation-records-route.test.ts
```

Expected: FAIL because both routes are missing.

- [ ] **Step 3: Create the collection route**

Create `src/app/api/runtime/state/foreign-trade-validation-records/route.ts`:

```ts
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
```

- [ ] **Step 4: Create the item delete route**

Create `src/app/api/runtime/state/foreign-trade-validation-records/[recordId]/route.ts`:

```ts
import { removeForeignTradeValidationRecordFromStore } from "@/lib/server/foreign-trade-validation-record-store";
import { createDeleteHandler } from "@/lib/server/state-route-factory";

export const runtime = "nodejs";

export const DELETE = createDeleteHandler({
  resourceName: "validationRecord",
  paramName: "recordId",
  removeOne: removeForeignTradeValidationRecordFromStore,
});
```

- [ ] **Step 5: Run route and state-factory tests**

```bash
npm test -- src/__tests__/app/api/foreign-trade-validation-records-route.test.ts src/__tests__/lib/server/state-route-factory.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 3**

```bash
git add src/app/api/runtime/state/foreign-trade-validation-records src/__tests__/app/api/foreign-trade-validation-records-route.test.ts
git commit -m "feat: expose foreign trade validation record routes"
```

## Task 4: Record Both Validation Entry Points

**Files:**
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx:1-30,1212-1238,1361-1385`
- Modify: `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx:1-40,455-706`

- [ ] **Step 1: Add validation-record mocks and failing component tests**

Extend the hoisted mock object in `ForeignTradeOpsConsoleAppWindow.test.tsx`:

```ts
const validationRecordMocks = vi.hoisted(() => ({
  record: vi.fn(),
  getRecords: vi.fn(() => []),
  hydrate: vi.fn(() => new Promise<void>(() => undefined)),
  subscribe: vi.fn(() => () => undefined),
  remove: vi.fn(),
  clear: vi.fn(),
}));

vi.mock("@/lib/foreign-trade-validation-records", () => ({
  recordForeignTradeValidationResult: validationRecordMocks.record,
  getForeignTradeValidationRecords: validationRecordMocks.getRecords,
  hydrateForeignTradeValidationRecords: validationRecordMocks.hydrate,
  subscribeForeignTradeValidationRecords: validationRecordMocks.subscribe,
  removeForeignTradeValidationRecord: validationRecordMocks.remove,
  clearForeignTradeValidationRecords: validationRecordMocks.clear,
}));
```

In `beforeEach`, clear `validationRecordMocks.record` and reset `getRecords` to `[]`.

Add assertions to the existing artifact and data-contract validation tests:

```ts
expect(validationRecordMocks.record).toHaveBeenCalledWith({
  result: expect.objectContaining({ contractId: "cleaned-lead", status: "invalid" }),
  source: "artifact",
  artifactId: "cleaned-lead-table",
});
```

```ts
expect(validationRecordMocks.record).toHaveBeenCalledWith({
  result: expect.objectContaining({ contractId: "lead", status: "invalid" }),
  source: "data-contract",
});
```

Add a network-error test:

```tsx
it("does not record transport failures as validation history", async () => {
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/data-contracts/validate")) return { ok: false, json: async () => ({ ok: false }) };
    return { ok: true, json: async () => ({ ok: true, health: [] }) };
  }));

  render(<ForeignTradeOpsConsoleAppWindow {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
  const lead = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article") as HTMLElement;
  fireEvent.change(within(lead).getByLabelText("Lead 客户线索 CSV 路径"), {
    target: { value: "/tmp/leads.csv" },
  });
  fireEvent.click(within(lead).getByRole("button", { name: "检查 CSV 表头" }));

  await waitFor(() => expect(within(lead).getByText("检查失败，请重试")).toBeInTheDocument());
  expect(validationRecordMocks.record).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Run the component tests to verify RED**

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: FAIL because neither validation path records results or renders transport errors.

- [ ] **Step 3: Record formal artifact validation results**

Import `recordForeignTradeValidationResult`. Add this state to `Artifacts`:

```ts
const [validationErrorByFilePath, setValidationErrorByFilePath] = useState<Record<string, string>>({});
```

Replace `validateArtifactCsv` with:

```ts
const validateArtifactCsv = async (
  artifact: ArtifactType,
  contract: DataContract,
  projectPath: string,
  relativePath: string,
) => {
  const filePath = artifactFilePath(projectPath, relativePath);
  setValidatingFilePath(filePath);
  setValidationErrorByFilePath((current) => ({ ...current, [filePath]: "" }));
  try {
    const res = await fetch("/api/runtime/foreign-trade/data-contracts/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contractId: contract.id, filePath }),
    });
    const payload = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: DataContractValidationResult }
      | null;
    if (!res.ok || !payload?.ok || !payload.result) {
      setValidationErrorByFilePath((current) => ({
        ...current,
        [filePath]: "检查失败，请重试",
      }));
      return;
    }
    setValidationByFilePath((current) => ({ ...current, [filePath]: payload.result! }));
    recordForeignTradeValidationResult({
      result: payload.result,
      source: "artifact",
      artifactId: artifact.id,
    });
  } catch {
    setValidationErrorByFilePath((current) => ({
      ...current,
      [filePath]: "检查失败，请重试",
    }));
  } finally {
    setValidatingFilePath(null);
  }
};
```

Change the click handler to:

```tsx
onClick={() => void validateArtifactCsv(artifact, contract, health.projectPath, file.relativePath)}
```

Render the file-specific error before the validation result:

```tsx
{validationErrorByFilePath[filePath] ? (
  <div role="alert" className="w-full text-sm text-rose-200">
    {validationErrorByFilePath[filePath]}
  </div>
) : null}
```

- [ ] **Step 4: Record formal data-contract validation results**

Add this state to `DataContracts`:

```ts
const [validationErrorByContractId, setValidationErrorByContractId] = useState<Record<string, string>>({});
```

Replace `validateCsvHeader` with:

```ts
const validateCsvHeader = async (contract: DataContract) => {
  const filePath = csvPathByContractId[contract.id]?.trim();
  if (!filePath) return;
  setValidatingContractId(contract.id);
  setValidationErrorByContractId((current) => ({ ...current, [contract.id]: "" }));
  try {
    const res = await fetch("/api/runtime/foreign-trade/data-contracts/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contractId: contract.id, filePath }),
    });
    const payload = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: DataContractValidationResult }
      | null;
    if (!res.ok || !payload?.ok || !payload.result) {
      setValidationErrorByContractId((current) => ({
        ...current,
        [contract.id]: "检查失败，请重试",
      }));
      return;
    }
    setValidationByContractId((current) => ({ ...current, [contract.id]: payload.result! }));
    recordForeignTradeValidationResult({
      result: payload.result,
      source: "data-contract",
    });
  } catch {
    setValidationErrorByContractId((current) => ({
      ...current,
      [contract.id]: "检查失败，请重试",
    }));
  } finally {
    setValidatingContractId(null);
  }
};
```

Render the contract-specific error immediately before the validation result:

```tsx
{validationErrorByContractId[contract.id] ? (
  <div role="alert" className="mt-3 text-sm text-rose-200">
    {validationErrorByContractId[contract.id]}
  </div>
) : null}
```

Do not call the record function in an effect.

- [ ] **Step 5: Run the component tests to verify GREEN**

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit Task 4**

```bash
git add src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
git commit -m "feat: record foreign trade field checks"
```

## Task 5: Render And Manage Validation History

**Files:**
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
- Modify: `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`

- [ ] **Step 1: Add failing history UI tests**

Add a fixture to the component test:

```ts
const validationRecords = [
  {
    id: "validation-2",
    source: "artifact",
    artifactId: "cleaned-lead-table",
    ok: true,
    status: "invalid",
    contractId: "cleaned-lead",
    contractTitle: "Cleaned Lead 清洗后线索",
    filePath: "/tmp/cleaned.csv",
    headers: ["lead_id", "extra"],
    expectedFields: ["lead_id", "duplicate_key"],
    requiredFields: ["lead_id", "duplicate_key"],
    missingFields: ["duplicate_key"],
    missingRequiredFields: ["duplicate_key"],
    extraHeaders: ["extra"],
    rowContentInspected: false,
    message: "缺少必填字段：duplicate_key",
    checkedAt: 2,
    createdAt: 2,
    updatedAt: 2,
  },
  {
    id: "validation-1",
    source: "data-contract",
    ok: true,
    status: "valid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath: "/tmp/leads.csv",
    headers: ["lead_id"],
    expectedFields: ["lead_id"],
    requiredFields: ["lead_id"],
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: [],
    rowContentInspected: false,
    message: "字段合同通过",
    checkedAt: 1,
    createdAt: 1,
    updatedAt: 1,
  },
];
```

Add these tests:

```tsx
it("shows filterable validation history outside the task queue", () => {
  validationRecordMocks.getRecords.mockReturnValue(validationRecords);
  render(<ForeignTradeOpsConsoleAppWindow {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

  expect(screen.getByRole("heading", { name: "校验历史" })).toBeInTheDocument();
  expect(screen.getByText("2 条记录")).toBeInTheDocument();
  expect(screen.getByText("/tmp/cleaned.csv")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("筛选校验状态"), { target: { value: "valid" } });
  expect(screen.getByText("/tmp/leads.csv")).toBeInTheDocument();
  expect(screen.queryByText("/tmp/cleaned.csv")).not.toBeInTheDocument();
});

it("deletes one record and confirms before clearing all history", () => {
  validationRecordMocks.getRecords.mockReturnValue(validationRecords);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<ForeignTradeOpsConsoleAppWindow {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

  fireEvent.click(screen.getByRole("button", { name: "删除校验记录：validation-2" }));
  expect(validationRecordMocks.remove).toHaveBeenCalledWith("validation-2");

  fireEvent.click(screen.getByRole("button", { name: "清空全部校验记录" }));
  expect(window.confirm).toHaveBeenCalledWith("只清空校验历史，不会删除或修改任何 CSV 文件。确认继续？");
  expect(validationRecordMocks.clear).toHaveBeenCalled();
});

it("creates a cleaning plan from an abnormal history record", () => {
  validationRecordMocks.getRecords.mockReturnValue(validationRecords);
  workflowRunMocks.createTask.mockClear();
  render(<ForeignTradeOpsConsoleAppWindow {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
  fireEvent.click(screen.getByRole("button", { name: "为 validation-2 生成清洗计划" }));

  expect(workflowRunMocks.createTask).toHaveBeenCalledWith(expect.objectContaining({
    name: "外贸清洗计划：Cleaned Lead 清洗后线索",
    detail: expect.stringContaining("不得覆盖源文件"),
  }));
});
```

- [ ] **Step 2: Run the component tests to verify RED**

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: FAIL because validation history is not hydrated or rendered.

- [ ] **Step 3: Hydrate validation records in the app window**

Import the record list functions and `ForeignTradeValidationRecord`. Add root state:

```ts
const [validationRecords, setValidationRecords] = useState<ForeignTradeValidationRecord[]>(
  () => getForeignTradeValidationRecords(),
);
```

Add the same open-window hydration/subscription pattern used by tasks:

```ts
useEffect(() => {
  if (props.state !== "open" && props.state !== "opening") return;
  const sync = () => setValidationRecords(getForeignTradeValidationRecords());
  sync();
  void hydrateForeignTradeValidationRecords().then(sync);
  return subscribeForeignTradeValidationRecords(sync);
}, [props.state]);
```

Pass records, removal, clear-all, and `createCleaningPlanTask` to `DataContracts`.

- [ ] **Step 4: Implement the history surface**

Add `Trash2` to the Lucide import. Add these helpers:

```ts
function validationStatusLabel(status: DataContractValidationStatus) {
  if (status === "valid") return "通过";
  if (status === "warning") return "警告";
  if (status === "invalid") return "缺少必填字段";
  if (status === "missing-file") return "文件不存在";
  if (status === "blocked-path") return "路径受限";
  if (status === "unsupported-file-type") return "格式不支持";
  return "未知合同";
}

function validationStatusClassName(status: DataContractValidationStatus) {
  if (status === "valid") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-100";
  if (status === "warning") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  return "border-rose-400/40 bg-rose-400/10 text-rose-100";
}
```

Create this component:

```tsx
function ValidationHistory({
  records,
  onRemoveRecord,
  onClearRecords,
  onCreateCleaningPlanTask,
}: {
  records: ForeignTradeValidationRecord[];
  onRemoveRecord: (recordId: string) => void;
  onClearRecords: () => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
}) {
  const [contractFilter, setContractFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const filteredRecords = records.filter(
    (record) =>
      (contractFilter === "all" || record.contractId === contractFilter) &&
      (statusFilter === "all" || record.status === statusFilter),
  );
  const contractOptions = Array.from(
    new Map(records.map((record) => [record.contractId, record.contractTitle])).entries(),
  );
  const clearHistory = () => {
    if (!window.confirm("只清空校验历史，不会删除或修改任何 CSV 文件。确认继续？")) return;
    onClearRecords();
  };

  return (
    <section aria-labelledby="foreign-trade-validation-history" className="border-b border-white/10 pb-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="foreign-trade-validation-history" className="text-base font-semibold text-white">
            校验历史
          </h3>
          <p className="mt-1 text-sm text-slate-400">{records.length} 条记录</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-400">
            筛选数据合同
            <select
              aria-label="筛选数据合同"
              value={contractFilter}
              onChange={(event) => setContractFilter(event.target.value)}
              className="mt-1 block h-9 rounded-md border border-white/10 bg-slate-950 px-2 text-sm text-slate-100"
            >
              <option value="all">全部合同</option>
              {contractOptions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
            </select>
          </label>
          <label className="text-xs text-slate-400">
            筛选校验状态
            <select
              aria-label="筛选校验状态"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="mt-1 block h-9 rounded-md border border-white/10 bg-slate-950 px-2 text-sm text-slate-100"
            >
              <option value="all">全部状态</option>
              <option value="valid">通过</option>
              <option value="warning">警告</option>
              <option value="invalid">缺少必填字段</option>
              <option value="missing-file">文件不存在</option>
              <option value="blocked-path">路径受限</option>
              <option value="unsupported-file-type">格式不支持</option>
              <option value="unknown-contract">未知合同</option>
            </select>
          </label>
          <button
            type="button"
            aria-label="清空全部校验记录"
            disabled={!records.length}
            onClick={clearHistory}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-rose-300/30 bg-rose-300/10 px-3 text-sm text-rose-100 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" />
            清空全部
          </button>
        </div>
      </div>

      {filteredRecords.length ? (
        <div className="mt-4 divide-y divide-white/10 border-y border-white/10">
          {filteredRecords.map((record) => {
            const hasProblems = record.missingRequiredFields.length > 0 || record.extraHeaders.length > 0;
            return (
              <article key={record.id} className="grid gap-3 py-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-start">
                <span className={`inline-flex w-fit rounded-md border px-2 py-1 text-[11px] ${validationStatusClassName(record.status)}`}>
                  {validationStatusLabel(record.status)}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-slate-100">{record.contractTitle || record.contractId}</span>
                    <span className="text-xs text-slate-500">{record.source === "artifact" ? "产物入口" : "数据合同入口"}</span>
                    <time className="text-xs text-slate-500">{new Date(record.checkedAt).toLocaleString()}</time>
                  </div>
                  <div className="mt-1 break-all font-mono text-xs text-slate-400">{record.filePath}</div>
                  {record.missingRequiredFields.length ? (
                    <div className="mt-2 text-sm text-amber-100">缺少必填字段：{record.missingRequiredFields.join(", ")}</div>
                  ) : null}
                  {record.extraHeaders.length ? (
                    <div className="mt-1 text-sm text-slate-300">额外字段：{record.extraHeaders.join(", ")}</div>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-2 md:justify-end">
                  {hasProblems ? (
                    <button
                      type="button"
                      aria-label={`为 ${record.id} 生成清洗计划`}
                      onClick={() => onCreateCleaningPlanTask(record)}
                      className="inline-flex h-8 items-center gap-2 rounded-md border border-amber-300/30 bg-amber-300/10 px-2 text-xs text-amber-100"
                    >
                      <FileText className="h-4 w-4" />
                      生成清洗计划
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`删除校验记录：${record.id}`}
                    title="删除校验记录"
                    onClick={() => onRemoveRecord(record.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 text-slate-300 hover:border-rose-300/30 hover:text-rose-100"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="mt-4 border-y border-white/10 py-8 text-center text-sm text-slate-500">
          {records.length ? "当前筛选条件下没有记录" : "还没有字段校验记录"}
        </div>
      )}
    </section>
  );
}
```

Render `<ValidationHistory />` before the existing data-contract card grid. Use the existing panel borders, semantic colors, wrapping paths, and responsive stacked rows. Do not introduce nested cards or a new component library.

- [ ] **Step 5: Run component and record tests**

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx src/lib/foreign-trade-validation-records.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 5**

```bash
git add src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
git commit -m "feat: add foreign trade validation history"
```

## Task 6: Documentation And Full Verification

**Files:**
- Modify: `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`

- [ ] **Step 1: Update the capability table and next-phase priorities**

Add this completed capability row:

```md
| 校验结果沉淀 | 已完成 | 每次正式字段检查结果进入独立本地历史，支持筛选、单条删除、确认后清空和异常记录生成清洗计划。 |
```

Update the follow-up priority list so the next item is the safe new-file output strategy. Keep external actions approval-gated.

- [ ] **Step 2: Run all tests**

```bash
npm test
```

Expected: all tests pass with zero failed files and zero failed tests.

- [ ] **Step 3: Run lint**

```bash
npm run lint
```

Expected: exit code 0. The existing unrelated `<img>` warning in `src/__tests__/components/ShellUI.test.tsx` may remain.

- [ ] **Step 4: Run the production build**

```bash
npm run build
```

Expected: Next.js production build completes successfully.

- [ ] **Step 5: Run the UI consistency check**

Start the development server on an unused port, then use the Playwright CLI to verify:

```text
- desktop 1440x900: history header, filters, rows, and actions do not overlap
- narrow 390x844: paths wrap and actions remain reachable
- valid, warning/invalid, empty, filtered, and confirmation states are legible
- a synthetic CSV header creates exactly one real local history record
- removing the synthetic file does not remove its history record
```

Remove the synthetic CSV after the check. Do not click any external send, publish, upload, delete-customer-data, or overwrite action.

- [ ] **Step 6: Run final repository checks**

```bash
git diff --check
rg -n "T[B]D|T[O]DO|F[I]XME|playwright-phase3" src docs artifacts 2>/dev/null
git status --short --branch
```

Expected: no whitespace errors, no temporary sample files or incomplete markers, and only intentional documentation changes remain uncommitted.

- [ ] **Step 7: Commit documentation**

```bash
git add docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md
git commit -m "docs: align foreign trade validation history status"
```

## Acceptance Criteria

- Both CSV validation entry points append one independent history record for each formal validator response.
- Every formal validation status is recordable; transport and server errors are not recorded.
- Rechecking the same file appends a new record instead of replacing the previous result.
- Records persist in local storage and `.openclaw-data/foreign-trade-validation-records.json`.
- At most 200 live records are retained in newest-first order.
- Users can filter history by contract and status.
- Users can delete one record and clear all records after explicit confirmation.
- Abnormal history records can generate the existing non-destructive cleaning-plan task.
- Validation history remains separate from the task center.
- No CSV row content is read or stored.
- No source file is modified, moved, deleted, or overwritten.
- No email, batch campaign, publishing, upload, entitlement, or customer-data deletion action is introduced.
- Tests, lint, build, and desktop/narrow Playwright checks pass.
