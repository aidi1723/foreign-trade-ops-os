import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const jsonStore = vi.hoisted(() => ({
  value: [] as unknown[],
  lastFileName: "",
}));

vi.mock("@/lib/server/json-store", () => ({
  readJsonFile: vi.fn(async (name: string) => {
    jsonStore.lastFileName = name;
    return jsonStore.value;
  }),
  writeJsonFile: vi.fn(async (name: string, value: unknown[]) => {
    jsonStore.lastFileName = name;
    jsonStore.value = value;
  }),
  readModifyWrite: vi.fn(
    async (
      name: string,
      _fallback: unknown[],
      update: (current: unknown[]) => unknown[],
    ) => {
      jsonStore.lastFileName = name;
      jsonStore.value = update(jsonStore.value);
      return jsonStore.value;
    },
  ),
}));

import {
  listForeignTradeValidationRecordStoreSnapshot,
  removeForeignTradeValidationRecordFromStore,
  upsertForeignTradeValidationRecordInStore,
  writeForeignTradeValidationRecordsToStore,
} from "@/lib/server/foreign-trade-validation-record-store";

function record(index: number, patch: Record<string, unknown> = {}) {
  return {
    id: `record-${index}`,
    source: "data-contract",
    artifactId: `artifact-${index}`,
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
    jsonStore.lastFileName = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("normalizes and stores a complete formal validation record", async () => {
    const result = await upsertForeignTradeValidationRecordInStore(
      record(1, {
        id: " record-1 ",
        source: "artifact",
        artifactId: " artifact-1 ",
        contractId: " lead ",
        contractTitle: " Lead 客户线索 ",
        filePath: " /tmp/lead.csv ",
      }),
    );

    expect(result).toMatchObject({
      accepted: true,
      validationRecord: {
        id: "record-1",
        source: "artifact",
        artifactId: "artifact-1",
        contractId: "lead",
        contractTitle: "Lead 客户线索",
        filePath: "/tmp/lead.csv",
        status: "valid",
        rowContentInspected: false,
      },
      tombstone: null,
    });
    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toMatchObject({
      validationRecords: [expect.objectContaining({ id: "record-1", status: "valid" })],
      tombstones: [],
    });
    expect(jsonStore.lastFileName).toBe("foreign-trade-validation-records.json");
  });

  it.each([
    ["an unknown status", { status: "other" }],
    ["an invalid source", { source: "manual" }],
    ["row content inspection", { rowContentInspected: true }],
    ["a missing id", { id: " " }],
    ["a missing contract id", { contractId: " " }],
    ["a missing file path", { filePath: " " }],
  ])("rejects %s", async (_label, patch) => {
    await expect(upsertForeignTradeValidationRecordInStore(record(1, patch))).resolves.toEqual({
      validationRecord: null,
      tombstone: null,
      accepted: false,
    });
    expect(jsonStore.value).toEqual([]);
  });

  it("normalizes arrays, booleans, optional text, and finite timestamp fallbacks", async () => {
    vi.spyOn(Date, "now").mockReturnValue(500);

    await upsertForeignTradeValidationRecordInStore(
      record(1, {
        artifactId: " ",
        ok: 1,
        headers: ["lead_id", 7, null, "email"],
        expectedFields: "lead_id",
        requiredFields: [false, "lead_id"],
        missingFields: null,
        missingRequiredFields: ["email", undefined],
        extraHeaders: [{}, "legacy"],
        contractTitle: 99,
        message: null,
        checkedAt: Number.NaN,
        createdAt: Number.POSITIVE_INFINITY,
        updatedAt: "later",
      }),
    );

    const { validationRecords } =
      await listForeignTradeValidationRecordStoreSnapshot();
    expect(validationRecords[0]).toEqual({
      id: "record-1",
      source: "data-contract",
      artifactId: undefined,
      ok: false,
      status: "valid",
      contractId: "lead",
      contractTitle: "",
      filePath: "/tmp/1.csv",
      headers: ["lead_id", "email"],
      expectedFields: [],
      requiredFields: ["lead_id"],
      missingFields: [],
      missingRequiredFields: ["email"],
      extraHeaders: ["legacy"],
      rowContentInspected: false,
      message: "",
      checkedAt: 500,
      createdAt: 500,
      updatedAt: 500,
    });
  });

  it("keeps the newest 200 live records in stable display order", async () => {
    const records = Array.from({ length: 201 }, (_, index) => record(index));
    records[199] = record(199, { checkedAt: 300, createdAt: 20, id: "record-a" });
    records[200] = record(200, { checkedAt: 300, createdAt: 20, id: "record-b" });

    await writeForeignTradeValidationRecordsToStore(records);
    const snapshot = await listForeignTradeValidationRecordStoreSnapshot();

    expect(snapshot.validationRecords).toHaveLength(200);
    expect(snapshot.validationRecords.slice(0, 2).map((item) => item.id)).toEqual([
      "record-b",
      "record-a",
    ]);
    expect(snapshot.validationRecords.some((item) => item.id === "record-0")).toBe(false);
  });

  it("rejects an older upsert and returns the authoritative live record", async () => {
    await upsertForeignTradeValidationRecordInStore(
      record(1, { updatedAt: 20, message: "newer" }),
    );

    await expect(
      upsertForeignTradeValidationRecordInStore(
        record(1, { updatedAt: 19, message: "older" }),
      ),
    ).resolves.toMatchObject({
      accepted: false,
      validationRecord: { id: "record-1", updatedAt: 20, message: "newer" },
      tombstone: null,
    });
  });

  it("does not report success when capacity trimming drops the upsert candidate", async () => {
    jsonStore.value = Array.from({ length: 200 }, (_, index) =>
      record(index, {
        checkedAt: 1_000 + index,
        createdAt: 1_000 + index,
        updatedAt: 1_000 + index,
      }),
    );

    await expect(
      upsertForeignTradeValidationRecordInStore(
        record(999, {
          id: "record-evicted",
          checkedAt: -1,
          createdAt: -1,
          updatedAt: 10_000,
        }),
      ),
    ).resolves.toEqual({
      validationRecord: null,
      tombstone: null,
      accepted: false,
    });
    expect(
      jsonStore.value.some(
        (item) =>
          Boolean(item) &&
          typeof item === "object" &&
          (item as { id?: unknown }).id === "record-evicted",
      ),
    ).toBe(false);
    expect(jsonStore.value).toHaveLength(200);
  });

  it("lets a same-version tombstone win over a live record and an upsert", async () => {
    jsonStore.value = [
      record(1, { updatedAt: 20 }),
      { id: "record-1", updatedAt: 20, deletedAt: 20 },
    ];

    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toEqual({
      validationRecords: [],
      tombstones: [{ id: "record-1", updatedAt: 20, deletedAt: 20 }],
    });
    await expect(
      upsertForeignTradeValidationRecordInStore(record(1, { updatedAt: 20 })),
    ).resolves.toEqual({
      validationRecord: null,
      tombstone: { id: "record-1", updatedAt: 20, deletedAt: 20 },
      accepted: false,
    });
  });

  it("creates a tombstone when deleting a record", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    await upsertForeignTradeValidationRecordInStore(record(1));

    await expect(
      removeForeignTradeValidationRecordFromStore(" record-1 ", 1),
    ).resolves.toMatchObject({
      removed: true,
      conflict: false,
      validationRecord: { id: "record-1" },
      tombstone: { id: "record-1", updatedAt: 100, deletedAt: 100 },
    });
    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toEqual({
      validationRecords: [],
      tombstones: [{ id: "record-1", updatedAt: 100, deletedAt: 100 }],
    });
  });

  it("keeps deletion versions monotonic when the client timestamp is ahead", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    await upsertForeignTradeValidationRecordInStore(
      record(1, { checkedAt: 10_000, createdAt: 10_000, updatedAt: 10_000 }),
    );

    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 10_000),
    ).resolves.toMatchObject({
      removed: true,
      conflict: false,
      tombstone: { id: "record-1", updatedAt: 10_000, deletedAt: 10_000 },
    });
    await expect(
      upsertForeignTradeValidationRecordInStore(
        record(1, { updatedAt: 10_000 }),
      ),
    ).resolves.toMatchObject({
      accepted: false,
      validationRecord: null,
      tombstone: { id: "record-1", updatedAt: 10_000, deletedAt: 10_000 },
    });
    await expect(
      upsertForeignTradeValidationRecordInStore(record(1, { updatedAt: 9_999 })),
    ).resolves.toMatchObject({ accepted: false, validationRecord: null });
  });

  it("advances an older tombstone for a newer remove request and stays idempotent", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    jsonStore.value = [{ id: "record-1", updatedAt: 200, deletedAt: 200 }];

    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 300),
    ).resolves.toMatchObject({
      removed: true,
      conflict: false,
      tombstone: { id: "record-1", updatedAt: 300, deletedAt: 300 },
    });
    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 300),
    ).resolves.toMatchObject({
      removed: false,
      conflict: false,
      tombstone: { id: "record-1", updatedAt: 300, deletedAt: 300 },
    });
    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 299),
    ).resolves.toMatchObject({
      removed: false,
      conflict: true,
      tombstone: { id: "record-1", updatedAt: 300, deletedAt: 300 },
    });
  });

  it("normalizes a tombstone updatedAt so it never precedes deletedAt", async () => {
    jsonStore.value = [{ id: "record-1", updatedAt: 100, deletedAt: 200 }];

    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toEqual({
      validationRecords: [],
      tombstones: [{ id: "record-1", updatedAt: 200, deletedAt: 200 }],
    });
  });

  it("preserves a newer live record when a stale delete conflicts", async () => {
    await upsertForeignTradeValidationRecordInStore(record(1, { updatedAt: 20 }));

    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 19),
    ).resolves.toMatchObject({
      removed: false,
      conflict: true,
      validationRecord: { id: "record-1", updatedAt: 20 },
      tombstone: null,
    });
    expect((await listForeignTradeValidationRecordStoreSnapshot()).validationRecords).toHaveLength(1);
  });

  it("makes repeated deletion idempotent and reports stale tombstone versions", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    await upsertForeignTradeValidationRecordInStore(record(1));
    await removeForeignTradeValidationRecordFromStore("record-1", 1);

    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 100),
    ).resolves.toMatchObject({
      removed: false,
      conflict: false,
      tombstone: { id: "record-1", updatedAt: 100, deletedAt: 100 },
    });
    await expect(
      removeForeignTradeValidationRecordFromStore("record-1", 99),
    ).resolves.toMatchObject({
      removed: false,
      conflict: true,
      tombstone: { id: "record-1", updatedAt: 100, deletedAt: 100 },
    });
    expect(jsonStore.value).toHaveLength(1);
  });

  it("does not delete an empty id", async () => {
    await expect(removeForeignTradeValidationRecordFromStore("  ")).resolves.toEqual({
      removed: false,
      conflict: false,
      validationRecord: null,
      tombstone: null,
    });
    expect(jsonStore.value).toEqual([]);
  });

  it("limits normalized live records and tombstones to 400 total entries", async () => {
    jsonStore.value = [
      ...Array.from({ length: 200 }, (_, index) =>
        record(index, { checkedAt: 1_000 + index }),
      ),
      ...Array.from({ length: 250 }, (_, index) => ({
        id: `deleted-${index}`,
        updatedAt: index === 249 ? Number.NaN : 2_000 + index,
        deletedAt: 2_000 + index,
      })),
    ];

    const snapshot = await listForeignTradeValidationRecordStoreSnapshot();

    expect(snapshot.validationRecords).toHaveLength(200);
    expect(snapshot.tombstones).toHaveLength(200);
    expect(snapshot.validationRecords.length + snapshot.tombstones.length).toBe(400);
    expect(snapshot.tombstones[0]).toEqual({
      id: "deleted-249",
      updatedAt: 2_249,
      deletedAt: 2_249,
    });
    expect(snapshot.tombstones.at(-1)?.id).toBe("deleted-50");
  });

  it("full-sync replaces live records while preserving server tombstone barriers", async () => {
    vi.spyOn(Date, "now").mockReturnValue(100);
    await upsertForeignTradeValidationRecordInStore(record(1, { updatedAt: 50 }));
    await upsertForeignTradeValidationRecordInStore(record(8, { updatedAt: 40 }));
    await upsertForeignTradeValidationRecordInStore(record(9, { updatedAt: 60 }));
    await removeForeignTradeValidationRecordFromStore("record-1", 50);
    await removeForeignTradeValidationRecordFromStore("record-8", 40);

    const staleSync = await writeForeignTradeValidationRecordsToStore([
      record(1, { updatedAt: 100, message: "stale" }),
      record(2, { updatedAt: 20 }),
    ]);

    expect(staleSync.map((item) => item.id)).toEqual(["record-2"]);
    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toEqual({
      validationRecords: [expect.objectContaining({ id: "record-2" })],
      tombstones: [
        { id: "record-8", updatedAt: 100, deletedAt: 100 },
        { id: "record-1", updatedAt: 100, deletedAt: 100 },
      ],
    });
    await expect(
      upsertForeignTradeValidationRecordInStore(
        record(1, { updatedAt: 100, message: "still stale" }),
      ),
    ).resolves.toEqual({
      validationRecord: null,
      tombstone: { id: "record-1", updatedAt: 100, deletedAt: 100 },
      accepted: false,
    });

    const newerSync = await writeForeignTradeValidationRecordsToStore([
      record(1, { updatedAt: 101, message: "newer" }),
      record(3, { updatedAt: 30 }),
    ]);

    expect(newerSync.map((item) => item.id)).toEqual(["record-3", "record-1"]);
    await expect(listForeignTradeValidationRecordStoreSnapshot()).resolves.toEqual({
      validationRecords: [
        expect.objectContaining({ id: "record-3" }),
        expect.objectContaining({ id: "record-1", updatedAt: 101, message: "newer" }),
      ],
      tombstones: [{ id: "record-8", updatedAt: 100, deletedAt: 100 }],
    });
  });
});
