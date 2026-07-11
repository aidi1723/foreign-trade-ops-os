import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearForeignTradeValidationRecords,
  getForeignTradeValidationRecords,
  hydrateForeignTradeValidationRecords,
  isForeignTradeValidationRecord,
  recordForeignTradeValidationResult,
  recordForeignTradeValidationResultAuthoritatively,
  removeForeignTradeValidationRecord,
  type ForeignTradeValidationRecord,
} from "@/lib/foreign-trade-validation-records";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";

type ValidationRecordTombstone = {
  id: string;
  updatedAt: number;
  deletedAt: number;
};

const serverRecords = new Map<string, ForeignTradeValidationRecord>();
const serverTombstones = new Map<string, ValidationRecordTombstone>();
const deleteFailures = new Map<string, number>();
const offlineDeleteIds = new Set<string>();
const DELETION_BARRIERS_KEY =
  "openclaw.foreign-trade-validation-record-pending-deletions.v1";
const VALIDATION_RECORDS_KEY = "openclaw.foreign-trade-validation-records.v1";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function jsonResponse(data: unknown) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL) {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function createFetchMock() {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as {
        validationRecord: ForeignTradeValidationRecord;
      };
      serverRecords.set(body.validationRecord.id, body.validationRecord);
      return jsonResponse({
        ok: true,
        data: { validationRecord: body.validationRecord, tombstone: null },
      });
    }

    if (init?.method === "DELETE") {
      const recordId = decodeURIComponent(requestUrl(input).split("/").at(-1) ?? "");
      if (offlineDeleteIds.has(recordId)) throw new Error("offline");
      const failuresRemaining = deleteFailures.get(recordId) ?? 0;
      if (failuresRemaining > 0) {
        deleteFailures.set(recordId, failuresRemaining - 1);
        throw new Error("offline");
      }
      const { updatedAt } = JSON.parse(String(init.body)) as { updatedAt: number };
      const tombstone = { id: recordId, updatedAt, deletedAt: updatedAt };
      serverRecords.delete(recordId);
      serverTombstones.set(recordId, tombstone);
      return jsonResponse({
        ok: true,
        data: { validationRecord: null, tombstone },
      });
    }

    return jsonResponse({
      ok: true,
      data: {
        validationRecords: Array.from(serverRecords.values()),
        tombstones: Array.from(serverTombstones.values()),
      },
    });
  });
}

async function flushAsyncWork() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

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

function validationRecord(
  id: string,
  updatedAt = 1_000,
): ForeignTradeValidationRecord {
  return {
    ...result(updatedAt, `/tmp/${id}.csv`),
    id,
    source: "data-contract",
    createdAt: updatedAt,
    updatedAt,
  };
}

describe("foreign trade validation records", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-10T00:00:00.000Z"));
    window.localStorage.clear();
    serverRecords.clear();
    serverTombstones.clear();
    deleteFailures.clear();
    offlineDeleteIds.clear();
    vi.stubGlobal("fetch", createFetchMock());
  });

  afterEach(async () => {
    deleteFailures.clear();
    offlineDeleteIds.clear();
    await vi.runOnlyPendingTimersAsync();
    await flushAsyncWork();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("appends repeated checks as independent records in newest-first order", () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    vi.spyOn(Math, "random").mockReturnValue(0.1);

    recordForeignTradeValidationResult({ result: result(10), source: "data-contract" });
    recordForeignTradeValidationResult({ result: result(20), source: "data-contract" });

    const records = getForeignTradeValidationRecords();
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.checkedAt)).toEqual([20, 10]);
    expect(new Set(records.map((record) => record.id)).size).toBe(2);
  });

  it("does not expose an authoritative record until the server upsert succeeds", async () => {
    const upsertResponse = deferred<Response>();
    vi.mocked(fetch).mockImplementationOnce(() => upsertResponse.promise);

    const recording = recordForeignTradeValidationResultAuthoritatively({
      result: result(10),
      source: "data-contract",
    });

    expect(getForeignTradeValidationRecords()).toEqual([]);
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body)) as {
      validationRecord: ForeignTradeValidationRecord;
    };
    upsertResponse.resolve(jsonResponse({
      ok: true,
      data: { validationRecord: body.validationRecord, tombstone: null },
    }));

    await expect(recording).resolves.toEqual(body.validationRecord);
    expect(getForeignTradeValidationRecords()).toEqual([body.validationRecord]);
  });

  it("rejects an unsuccessful authoritative upsert without exposing the record", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(recordForeignTradeValidationResultAuthoritatively({
      result: result(10),
      source: "data-contract",
    })).rejects.toThrow("persistence failed");

    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("does not retry a failed authoritative upsert in the background", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: false }), {
      status: 503,
      headers: { "Content-Type": "application/json" },
    }));

    await expect(recordForeignTradeValidationResultAuthoritatively({
      result: result(10),
      source: "data-contract",
    })).rejects.toThrow("persistence failed");
    await vi.runAllTimersAsync();
    await flushAsyncWork();

    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("returns the authoritative record when local caching fails", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage unavailable");
    });

    const authoritativeRecord = await recordForeignTradeValidationResultAuthoritatively({
      result: result(10),
      source: "data-contract",
    });

    expect(authoritativeRecord).toMatchObject({
      ...result(10),
      source: "data-contract",
    });
    expect(setItem).toHaveBeenCalled();
  });

  it("validates complete records and rejects malformed runtime fields", () => {
    const record = validationRecord("record-1");
    expect(isForeignTradeValidationRecord(record)).toBe(true);
    expect(isForeignTradeValidationRecord({ ...record, source: "unknown" })).toBe(false);
    expect(isForeignTradeValidationRecord({ ...record, artifactId: 42 })).toBe(false);
    expect(isForeignTradeValidationRecord({ ...record, headers: ["lead_id", 42] })).toBe(false);
    expect(isForeignTradeValidationRecord({ ...record, updatedAt: Infinity })).toBe(false);
  });

  it("rejects malformed record input without persisting or syncing it", () => {
    expect(() =>
      recordForeignTradeValidationResult({
        result: { ...result(1), headers: ["lead_id", 42] } as DataContractValidationResult,
        source: "data-contract",
      }),
    ).toThrow(TypeError);
    expect(getForeignTradeValidationRecords()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("drops malformed local records without exposing or resyncing them", async () => {
    window.localStorage.setItem(
      VALIDATION_RECORDS_KEY,
      JSON.stringify([{ ...validationRecord("corrupt-local"), ok: "yes" }]),
    );
    const fetchMock = vi.mocked(fetch);

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords()).toEqual([]);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(0);
  });

  it("filters malformed records from hydration responses", async () => {
    const valid = validationRecord("valid-server");
    const invalid = { ...validationRecord("invalid-server"), checkedAt: "now" };
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({
        ok: true,
        data: { validationRecords: [invalid, valid], tombstones: [] },
      }),
    );

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords().map((record) => record.id)).toEqual([
      valid.id,
    ]);
  });

  it("does not clear a deletion barrier from a failed hydration body", async () => {
    const oldRecord = validationRecord("failed-hydration", 1_000);
    const newerServerRecord = { ...oldRecord, updatedAt: 2_000 };
    window.localStorage.setItem(VALIDATION_RECORDS_KEY, JSON.stringify([oldRecord]));
    window.localStorage.setItem(DELETION_BARRIERS_KEY, JSON.stringify([{
      id: oldRecord.id,
      updatedAt: oldRecord.updatedAt,
      confirmedDeletedAt: oldRecord.updatedAt,
    }]));
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({
      ok: false,
      data: { validationRecords: [newerServerRecord], tombstones: [] },
    }), { status: 503, headers: { "Content-Type": "application/json" } }));
    expect(getForeignTradeValidationRecords()).toEqual([]);

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords()).toEqual([]);
    expect(JSON.parse(window.localStorage.getItem(DELETION_BARRIERS_KEY) ?? "[]"))
      .toEqual([expect.objectContaining({ id: oldRecord.id })]);
  });

  it("ignores a malformed record returned by an upsert response", async () => {
    const fallbackFetch = createFetchMock();
    let returnedMalformedRecord = false;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      if (init?.method === "POST" && !returnedMalformedRecord) {
        returnedMalformedRecord = true;
        const body = JSON.parse(String(init.body)) as {
          validationRecord: ForeignTradeValidationRecord;
        };
        return jsonResponse({
          ok: true,
          data: {
            validationRecord: { ...body.validationRecord, headers: [42] },
            tombstone: null,
          },
        });
      }
      return fallbackFetch(input, init);
    });

    recordForeignTradeValidationResult({ result: result(1), source: "data-contract" });
    await flushAsyncWork();

    expect(getForeignTradeValidationRecords()[0]?.headers).toEqual([
      "lead_id",
      "extra",
    ]);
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

  it("uses id as a deterministic tie-breaker before applying the 200-record limit", async () => {
    const timestamp = 1_000;
    const records = Array.from({ length: 201 }, (_, index) => {
      const id = `record-${index.toString().padStart(3, "0")}`;
      return {
        ...result(timestamp, `/tmp/${id}.csv`),
        id,
        source: "data-contract" as const,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
    });
    for (const record of records) serverRecords.set(record.id, record);

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords().map((record) => record.id)).toEqual(
      records
        .map((record) => record.id)
        .sort((left, right) => right.localeCompare(left, "en"))
        .slice(0, 200),
    );
  });

  it("removes a record locally and syncs its tombstone contract", () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();

    removeForeignTradeValidationRecord(recordId);

    expect(getForeignTradeValidationRecords()).toEqual([]);
    const deleteCall = vi
      .mocked(fetch)
      .mock.calls.find(([, init]) => init?.method === "DELETE");
    expect(deleteCall?.[0]).toBe(
      `/api/runtime/state/foreign-trade-validation-records/${encodeURIComponent(recordId)}`,
    );
    expect(deleteCall?.[1]).toMatchObject({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ updatedAt: record?.updatedAt }),
    });
    const barriers = JSON.parse(
      window.localStorage.getItem(DELETION_BARRIERS_KEY) ?? "[]",
    ) as Record<string, unknown>[];
    expect(Object.keys(barriers[0] ?? {}).sort()).toEqual(["id", "updatedAt"]);
  });

  it("clears locally and syncs one deletion for each previous record", () => {
    const firstId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const secondId = recordForeignTradeValidationResult({
      result: result(2),
      source: "data-contract",
    });
    const updatedAtById = new Map(
      getForeignTradeValidationRecords().map((record) => [record.id, record.updatedAt]),
    );

    clearForeignTradeValidationRecords();

    expect(getForeignTradeValidationRecords()).toEqual([]);
    const deleteCalls = vi
      .mocked(fetch)
      .mock.calls.filter(([, init]) => init?.method === "DELETE");
    expect(deleteCalls).toHaveLength(2);
    expect(
      deleteCalls.map(([url, init]) => ({ url, body: init?.body })),
    ).toEqual(
      expect.arrayContaining(
        [firstId, secondId].map((recordId) => ({
          url: `/api/runtime/state/foreign-trade-validation-records/${encodeURIComponent(recordId)}`,
          body: JSON.stringify({ updatedAt: updatedAtById.get(recordId) }),
        })),
      ),
    );
  });

  it("keeps a locally deleted record hidden when DELETE fails and hydration sees the server copy", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    await flushAsyncWork();
    deleteFailures.set(recordId, 3);

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    await hydrateForeignTradeValidationRecords(true);

    expect(serverRecords.has(recordId)).toBe(true);
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("retries a failed deletion after module reload without reviving the record", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    await flushAsyncWork();
    deleteFailures.set(recordId, 1);

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    vi.resetModules();
    const reloadedRecords = await import("@/lib/foreign-trade-validation-records");

    await reloadedRecords.hydrateForeignTradeValidationRecords(true);
    await flushAsyncWork();

    expect(reloadedRecords.getForeignTradeValidationRecords()).toEqual([]);
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
    ).toBe(true);
    expect(serverRecords.has(recordId)).toBe(false);
  });

  it("clears a pending deletion intent when hydration receives its server tombstone", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();
    await flushAsyncWork();
    deleteFailures.set(recordId, 2);

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    serverRecords.delete(recordId);
    serverTombstones.set(recordId, {
      id: recordId,
      updatedAt: record.updatedAt,
      deletedAt: record.updatedAt,
    });
    await hydrateForeignTradeValidationRecords(true);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    vi.resetModules();
    const reloadedRecords = await import("@/lib/foreign-trade-validation-records");

    await reloadedRecords.hydrateForeignTradeValidationRecords(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(reloadedRecords.getForeignTradeValidationRecords()).toEqual([]);
  });

  it("shows a newer authoritative server record beyond a confirmed barrier", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();
    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    const newer = { ...record, updatedAt: record.updatedAt + 1 };
    serverRecords.set(recordId, newer);

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords()).toEqual([newer]);
    const barriers = JSON.parse(
      window.localStorage.getItem(DELETION_BARRIERS_KEY) ?? "[]",
    ) as { id?: string }[];
    expect(barriers.some((barrier) => barrier.id === recordId)).toBe(false);
  });

  it("accepts a newer authoritative record returned by DELETE conflict", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();
    await flushAsyncWork();
    const newer = { ...record, updatedAt: record.updatedAt + 1 };
    const fallbackFetch = createFetchMock();
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (init?.method === "DELETE") {
        serverRecords.set(recordId, newer);
        return Promise.resolve(
          jsonResponse({
            ok: false,
            data: { validationRecord: newer, tombstone: null },
          }),
        );
      }
      return fallbackFetch(input, init);
    });

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();

    expect(getForeignTradeValidationRecords()).toEqual([newer]);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    await hydrateForeignTradeValidationRecords(true);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE"),
    ).toHaveLength(0);
  });

  it("rejects a malformed authoritative record returned by DELETE", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();
    await flushAsyncWork();
    const fallbackFetch = createFetchMock();
    let returnedMalformedRecord = false;
    vi.mocked(fetch).mockImplementation((input, init) => {
      if (init?.method === "DELETE" && !returnedMalformedRecord) {
        returnedMalformedRecord = true;
        return Promise.resolve(
          jsonResponse({
            ok: false,
            data: {
              validationRecord: {
                ...record,
                updatedAt: record.updatedAt + 1,
                headers: [42],
              },
              tombstone: null,
            },
          }),
        );
      }
      return fallbackFetch(input, init);
    });

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();

    expect(getForeignTradeValidationRecords()).toEqual([]);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    await hydrateForeignTradeValidationRecords(true);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE"),
    ).toHaveLength(1);
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("keeps a confirmed deletion barrier when an older POST response arrives late", async () => {
    const postResponse = deferred<Response>();
    const fallbackFetch = createFetchMock();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") return postResponse.promise;
      return fallbackFetch(input, init);
    });
    vi.stubGlobal("fetch", fetchMock);
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();

    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    serverRecords.set(recordId, record);
    postResponse.resolve(
      jsonResponse({
        ok: true,
        data: { validationRecord: record, tombstone: null },
      }),
    );
    await flushAsyncWork();

    expect(getForeignTradeValidationRecords()).toEqual([]);
    fetchMock.mockClear();
    vi.resetModules();
    const reloadedRecords = await import("@/lib/foreign-trade-validation-records");
    await reloadedRecords.hydrateForeignTradeValidationRecords(true);

    expect(reloadedRecords.getForeignTradeValidationRecords()).toEqual([]);
    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE"),
    ).toHaveLength(0);
  });

  it("actively retries each unconfirmed deletion only once per hydration", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    await flushAsyncWork();
    offlineDeleteIds.add(recordId);
    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();

    await hydrateForeignTradeValidationRecords(true);

    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE"),
    ).toHaveLength(1);
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("does not confirm a newer deletion intent with an older server tombstone", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();
    await flushAsyncWork();
    offlineDeleteIds.add(recordId);
    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();
    serverTombstones.set(recordId, {
      id: recordId,
      updatedAt: record.updatedAt - 1,
      deletedAt: record.updatedAt - 1,
    });
    await hydrateForeignTradeValidationRecords(true);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    vi.resetModules();
    const reloadedRecords = await import("@/lib/foreign-trade-validation-records");

    await reloadedRecords.hydrateForeignTradeValidationRecords(true);

    expect(
      fetchMock.mock.calls.filter(([, init]) => init?.method === "DELETE"),
    ).toHaveLength(1);
    expect(reloadedRecords.getForeignTradeValidationRecords()).toEqual([]);
  });

  it("caps confirmed deletion barriers at 400 entries", async () => {
    for (let index = 0; index < 401; index += 1) {
      const recordId = recordForeignTradeValidationResult({
        result: result(index, `/tmp/${index}.csv`),
        source: "data-contract",
      });
      removeForeignTradeValidationRecord(recordId);
      await flushAsyncWork();
    }

    const barriers = JSON.parse(
      window.localStorage.getItem(DELETION_BARRIERS_KEY) ?? "[]",
    ) as unknown[];
    expect(barriers).toHaveLength(400);
    expect(getForeignTradeValidationRecords()).toEqual([]);
  });

  it("normalizes legacy deletion entries on the next barrier save", async () => {
    const legacy = validationRecord("legacy-deletion");
    window.localStorage.setItem(
      DELETION_BARRIERS_KEY,
      JSON.stringify([{ ...legacy, confirmedDeletedAt: legacy.updatedAt }]),
    );
    const recordId = recordForeignTradeValidationResult({
      result: result(2),
      source: "data-contract",
    });
    removeForeignTradeValidationRecord(recordId);
    await flushAsyncWork();

    const barriers = JSON.parse(
      window.localStorage.getItem(DELETION_BARRIERS_KEY) ?? "[]",
    ) as Record<string, unknown>[];
    for (const barrier of barriers) {
      expect(Object.keys(barrier).sort()).toEqual(
        barrier.confirmedDeletedAt === undefined
          ? ["id", "updatedAt"]
          : ["confirmedDeletedAt", "id", "updatedAt"],
      );
      expect(barrier).not.toHaveProperty("filePath");
      expect(barrier).not.toHaveProperty("headers");
      expect(barrier).not.toHaveProperty("message");
    }
  });
});
