import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearForeignTradeValidationRecords,
  getForeignTradeValidationRecords,
  hydrateForeignTradeValidationRecords,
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
    vi.spyOn(Date, "now").mockReturnValue(1_000);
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

  it("applies server tombstones during hydration so old local records do not revive", async () => {
    const recordId = recordForeignTradeValidationResult({
      result: result(1),
      source: "data-contract",
    });
    const [record] = getForeignTradeValidationRecords();

    const fetchMock = vi.mocked(fetch);
    fetchMock.mockClear();
    fetchMock.mockImplementation((_input, init) => {
      if (init?.method === "GET") {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              data: {
                validationRecords: [],
                tombstones: [
                  {
                    id: recordId,
                    updatedAt: record?.updatedAt,
                    deletedAt: record?.updatedAt,
                  },
                ],
              },
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
        );
      }
      return new Promise(() => undefined);
    });

    await hydrateForeignTradeValidationRecords(true);

    expect(getForeignTradeValidationRecords()).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/runtime/state/foreign-trade-validation-records",
      { method: "GET", cache: "no-store" },
    );
  });
});
