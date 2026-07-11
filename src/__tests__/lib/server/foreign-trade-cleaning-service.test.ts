import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listSnapshot: vi.fn(),
  preview: vi.fn(),
  execute: vi.fn(),
}));

vi.mock("@/lib/server/foreign-trade-validation-record-store", () => ({
  listForeignTradeValidationRecordStoreSnapshot: mocks.listSnapshot,
}));
vi.mock("@/lib/server/foreign-trade-csv-cleaner", () => ({
  previewForeignTradeCsvCleaning: mocks.preview,
}));
vi.mock("@/lib/server/foreign-trade-cleaning-output", () => ({
  executeForeignTradeCleaningOutput: mocks.execute,
}));

import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import {
  executeForeignTradeCleaningFromRecord,
  previewForeignTradeCleaningFromRecord,
} from "@/lib/server/foreign-trade-cleaning-service";

const targetFields = dataContracts.find(({ id }) => id === "cleaned-lead")!.fields.map(({ key }) => key);
const filePath = "/tmp/authoritative-leads.csv";

function record(patch: Record<string, unknown> = {}) {
  return {
    id: "record-1",
    source: "data-contract",
    ok: false,
    status: "invalid",
    contractId: "lead",
    contractTitle: "Lead",
    filePath,
    headers: ["lead_id", "email", "company_name", "legacy"],
    expectedFields: ["lead_id", "source"],
    requiredFields: ["lead_id", "source"],
    missingFields: ["source"],
    missingRequiredFields: ["source"],
    extraHeaders: ["legacy"],
    rowContentInspected: false,
    message: "invalid",
    checkedAt: 1,
    createdAt: 1,
    updatedAt: 1,
    ...patch,
  };
}

function rules(patch: Record<string, unknown> = {}) {
  return {
    fieldMappings: Object.fromEntries(targetFields.map((field) => [
      field,
      field === "lead_id" ? "lead_id" : field === "normalized_email" ? "email" : null,
    ])),
    trimValues: true,
    extraFieldMode: "remove" as const,
    dedupeEnabled: true,
    dedupeKeys: ["lead_id", "lead_id", "normalized_email"],
    ...patch,
  };
}

function previewInput(patch: Record<string, unknown> = {}) {
  return {
    sourceValidationRecordId: "record-1",
    sourceFilePath: filePath,
    targetContractId: "cleaned-lead" as const,
    rules: rules(),
    ...patch,
  };
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toMatchObject({ code });
}

describe("foreign trade cleaning service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [record()], tombstones: [] });
    mocks.preview.mockResolvedValue({ sourceFingerprint: "a".repeat(64) });
    mocks.execute.mockResolvedValue({ outputDirectory: "/tmp/output" });
  });

  it("rejects a missing authoritative record without invoking processing", async () => {
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [], tombstones: [] });

    await expectCode(previewForeignTradeCleaningFromRecord(previewInput()), "INVALID_RULES");
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    "missing-file",
    "blocked-path",
    "unsupported-file-type",
    "unknown-contract",
  ])("rejects the ineligible %s status", async (status) => {
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [record({ status })], tombstones: [] });
    await expectCode(previewForeignTradeCleaningFromRecord(previewInput()), "INVALID_RULES");
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it.each(["valid", "warning", "invalid"])("accepts the formal %s status", async (status) => {
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [record({ status })], tombstones: [] });
    await previewForeignTradeCleaningFromRecord(previewInput());
    expect(mocks.preview).toHaveBeenCalledOnce();
  });

  it.each(["lead", "cleaned-lead"])("accepts the %s source contract", async (contractId) => {
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [record({ contractId })], tombstones: [] });
    await previewForeignTradeCleaningFromRecord(previewInput());
    expect(mocks.preview).toHaveBeenCalledOnce();
  });

  it.each([
    ["another contract", { contractId: "outreach-draft" }],
    ["blank headers", { headers: [] }],
    ["blank header value", { headers: ["lead_id", " "] }],
    ["blank file path", { filePath: "" }],
    ["no schema anomaly", { missingRequiredFields: [], extraHeaders: [] }],
  ])("rejects an ineligible record with %s", async (_label, recordPatch) => {
    mocks.listSnapshot.mockResolvedValue({ validationRecords: [record(recordPatch)], tombstones: [] });
    await expectCode(previewForeignTradeCleaningFromRecord(previewInput()), "INVALID_RULES");
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("rejects a request path mismatch and never trusts the alternate path", async () => {
    await expectCode(previewForeignTradeCleaningFromRecord(previewInput({
      sourceFilePath: "/tmp/customer-fixture.csv",
    })), "INPUT_CHANGED");
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("rejects a mismatched target contract and malformed rules generically", async () => {
    await expectCode(previewForeignTradeCleaningFromRecord(previewInput({
      targetContractId: "lead",
    })), "INVALID_RULES");
    await expect(previewForeignTradeCleaningFromRecord(previewInput({
      rules: rules({ fieldMappings: { lead_id: "missing-private-header" } }),
    }))).rejects.toEqual(expect.objectContaining({
      code: "INVALID_RULES",
      message: expect.not.stringContaining("missing-private-header"),
    }));
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it("previews with the authoritative path and normalized deduplicated rules only", async () => {
    const result = await previewForeignTradeCleaningFromRecord(previewInput());

    expect(result).toEqual({ sourceFingerprint: "a".repeat(64) });
    expect(mocks.preview).toHaveBeenCalledWith({
      sourceFilePath: filePath,
      rules: expect.objectContaining({ dedupeKeys: ["lead_id", "normalized_email"] }),
    });
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("executes with authoritative arguments and never invokes preview", async () => {
    const result = await executeForeignTradeCleaningFromRecord({
      ...previewInput(),
      sourceFingerprint: "b".repeat(64),
      confirmed: true,
    });

    expect(result).toEqual({ outputDirectory: "/tmp/output" });
    expect(mocks.execute).toHaveBeenCalledWith({
      sourceFilePath: filePath,
      sourceValidationRecordId: "record-1",
      expectedSourceFingerprint: "b".repeat(64),
      rules: expect.objectContaining({ dedupeKeys: ["lead_id", "normalized_email"] }),
    });
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it.each([
    ["confirmation", { confirmed: false }],
    ["uppercase fingerprint", { sourceFingerprint: "A".repeat(64) }],
    ["short fingerprint", { sourceFingerprint: "a".repeat(63) }],
    ["non-hex fingerprint", { sourceFingerprint: "g".repeat(64) }],
  ])("rejects invalid execute %s before publication", async (_label, patch) => {
    await expectCode(executeForeignTradeCleaningFromRecord({
      ...previewInput(),
      sourceFingerprint: "a".repeat(64),
      confirmed: true,
      ...patch,
    } as Parameters<typeof executeForeignTradeCleaningFromRecord>[0]), "INVALID_RULES");
    expect(mocks.execute).not.toHaveBeenCalled();
  });

  it("preserves stable typed errors and hides unknown internal failures", async () => {
    const typed = new ForeignTradeCleaningError("UNSUPPORTED_ENCODING", "Public generic message");
    mocks.preview.mockRejectedValueOnce(typed);
    await expect(previewForeignTradeCleaningFromRecord(previewInput())).rejects.toBe(typed);

    mocks.preview.mockRejectedValueOnce(new Error("customer-fixture@example.com secret row"));
    await expect(previewForeignTradeCleaningFromRecord(previewInput())).rejects.toEqual(
      expect.objectContaining({ code: "WRITE_FAILED", message: expect.not.stringContaining("customer-fixture") }),
    );
  });
});
