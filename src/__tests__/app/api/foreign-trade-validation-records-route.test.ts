import { beforeEach, describe, expect, it, vi } from "vitest";

const storeMocks = vi.hoisted(() => ({
  listSnapshot: vi.fn(),
  writeAll: vi.fn(),
  upsertOne: vi.fn(),
  removeOne: vi.fn(),
}));

vi.mock("@/lib/server/foreign-trade-validation-record-store", () => ({
  listForeignTradeValidationRecordStoreSnapshot: storeMocks.listSnapshot,
  writeForeignTradeValidationRecordsToStore: storeMocks.writeAll,
  upsertForeignTradeValidationRecordInStore: storeMocks.upsertOne,
  removeForeignTradeValidationRecordFromStore: storeMocks.removeOne,
}));

import {
  GET,
  POST,
  PUT,
  runtime as collectionRuntime,
} from "@/app/api/runtime/state/foreign-trade-validation-records/route";
import {
  DELETE,
  runtime as itemRuntime,
} from "@/app/api/runtime/state/foreign-trade-validation-records/[recordId]/route";

const validationRecord = {
  id: "record-1",
  source: "data-contract",
  ok: true,
  status: "valid",
  contractId: "lead",
  contractTitle: "Lead contract",
  filePath: "/tmp/lead.csv",
  headers: ["lead_id"],
  expectedFields: ["lead_id"],
  requiredFields: ["lead_id"],
  missingFields: [],
  missingRequiredFields: [],
  extraHeaders: [],
  rowContentInspected: false,
  message: "Contract valid",
  checkedAt: 100,
  createdAt: 100,
  updatedAt: 100,
};

const tombstone = {
  id: "record-deleted",
  updatedAt: 90,
  deletedAt: 90,
};

function jsonRequest(method: string, body?: unknown, headers?: Record<string, string>) {
  return new Request(
    "http://localhost:3000/api/runtime/state/foreign-trade-validation-records",
    {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
}

describe("foreign trade validation record state routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    storeMocks.listSnapshot.mockResolvedValue({
      validationRecords: [validationRecord],
      tombstones: [tombstone],
    });
    storeMocks.writeAll.mockResolvedValue([validationRecord]);
    storeMocks.upsertOne.mockResolvedValue({
      validationRecord,
      tombstone: null,
      accepted: true,
    });
    storeMocks.removeOne.mockResolvedValue({
      removed: true,
      conflict: false,
      validationRecord,
      tombstone,
    });
  });

  it("uses the Node.js runtime for collection and item handlers", () => {
    expect(collectionRuntime).toBe("nodejs");
    expect(itemRuntime).toBe("nodejs");
  });

  it("GET returns the validation record and tombstone snapshot", async () => {
    const response = await GET(jsonRequest("GET"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      data: {
        validationRecords: [validationRecord],
        tombstones: [tombstone],
      },
    });
    expect(storeMocks.listSnapshot).toHaveBeenCalledOnce();
  });

  it("POST upserts the validationRecord payload", async () => {
    const response = await POST(
      jsonRequest("POST", { validationRecord }),
    );

    expect(response.status).toBe(200);
    expect(storeMocks.upsertOne).toHaveBeenCalledWith(validationRecord);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      data: {
        validationRecord,
        tombstone: null,
        accepted: true,
      },
    });
  });

  it("POST returns 400 when the store rejects a malformed validation record", async () => {
    storeMocks.upsertOne.mockResolvedValue({
      validationRecord: null,
      tombstone: null,
      accepted: false,
    });
    const malformedRecord = { id: "record-1" };

    const response = await POST(
      jsonRequest("POST", { validationRecord: malformedRecord }),
    );

    expect(storeMocks.upsertOne).toHaveBeenCalledWith(malformedRecord);
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      ok: false,
      error: "Invalid validationRecord payload.",
    });
  });

  it("POST preserves the factory conflict response for a rejected older record", async () => {
    storeMocks.upsertOne.mockResolvedValue({
      validationRecord,
      tombstone: null,
      accepted: false,
    });

    const response = await POST(
      jsonRequest("POST", {
        validationRecord: { ...validationRecord, updatedAt: 99 },
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      data: {
        validationRecord,
        tombstone: null,
        accepted: false,
      },
    });
  });

  it("POST returns 400 when validationRecord is missing", async () => {
    storeMocks.upsertOne.mockResolvedValue({
      validationRecord: null,
      tombstone: null,
      accepted: false,
    });

    const response = await POST(jsonRequest("POST", {}));

    expect(storeMocks.upsertOne).toHaveBeenCalledWith(null);
    expect(response.status).toBe(400);
  });

  it("POST returns 400 for invalid JSON without calling the store", async () => {
    const response = await POST(
      new Request(
        "http://localhost:3000/api/runtime/state/foreign-trade-validation-records",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{invalid",
        },
      ),
    );

    expect(response.status).toBe(400);
    expect(storeMocks.upsertOne).not.toHaveBeenCalled();
  });

  it("PUT full-syncs the validationRecords payload", async () => {
    const response = await PUT(
      jsonRequest(
        "PUT",
        { validationRecords: [validationRecord] },
        { "x-agentcore-allow-full-replace": "1" },
      ),
    );

    expect(response.status).toBe(200);
    expect(storeMocks.writeAll).toHaveBeenCalledWith([validationRecord]);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      data: { validationRecords: [validationRecord] },
    });
  });

  it("DELETE forwards recordId and updatedAt", async () => {
    const response = await DELETE(jsonRequest("DELETE", { updatedAt: 100 }), {
      params: Promise.resolve({ recordId: "record-1" }),
    });

    expect(response.status).toBe(200);
    expect(storeMocks.removeOne).toHaveBeenCalledWith("record-1", 100);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      data: { removed: true, conflict: false },
    });
  });

  it("DELETE preserves the factory conflict response", async () => {
    storeMocks.removeOne.mockResolvedValue({
      removed: false,
      conflict: true,
      validationRecord,
      tombstone: null,
    });

    const response = await DELETE(jsonRequest("DELETE", { updatedAt: 99 }), {
      params: Promise.resolve({ recordId: "record-1" }),
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      ok: false,
      error: "conflict",
      data: { removed: false, conflict: true },
    });
  });

  it("DELETE accepts an empty body and forwards an undefined version", async () => {
    const response = await DELETE(jsonRequest("DELETE"), {
      params: Promise.resolve({ recordId: "record-1" }),
    });

    expect(response.status).toBe(200);
    expect(storeMocks.removeOne).toHaveBeenCalledWith("record-1", undefined);
  });

  it("DELETE returns 400 for invalid JSON without calling the store", async () => {
    const response = await DELETE(
      new Request(
        "http://localhost:3000/api/runtime/state/foreign-trade-validation-records/record-1",
        {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: "{invalid",
        },
      ),
      { params: Promise.resolve({ recordId: "record-1" }) },
    );

    expect(response.status).toBe(400);
    expect(storeMocks.removeOne).not.toHaveBeenCalled();
  });
});
