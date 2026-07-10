import { describe, expect, it, vi } from "vitest";

import {
  buildDefaultForeignTradeCleaningRules,
  isForeignTradeCleaningExecutionResult,
  isForeignTradeCleaningPreview,
  validateForeignTradeCleaningRules,
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleValidation,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";

const SOURCE_HEADERS = ["lead_id", "company_name", "email", "legacy_note"];
const TARGET_KEYS = [
  "lead_id",
  "normalized_company_name",
  "normalized_email",
  "duplicate_key",
  "duplicate_status",
  "field_quality_score",
  "email_validity_status",
  "cleaning_notes",
];

function rules(overrides: Partial<ForeignTradeCleaningRuleSet> = {}): ForeignTradeCleaningRuleSet {
  return {
    fieldMappings: Object.fromEntries(TARGET_KEYS.map((key) => [key, null])),
    trimValues: true,
    extraFieldMode: "retain",
    dedupeEnabled: false,
    dedupeKeys: [],
    ...overrides,
  };
}

function preview(): ForeignTradeCleaningPreview {
  return {
    sourceFingerprint: "sha256:source",
    sourceSize: 512,
    inputRowCount: 3,
    outputRowCount: 2,
    duplicateRowCount: 1,
    skippedDedupeRowCount: 0,
    addedFields: ["duplicate_key"],
    mappedFields: [{ target: "lead_id", source: "lead_id" }],
    retainedExtraFields: ["legacy_note"],
    removedExtraFields: [],
    requiredEmptyCounts: { normalized_company_name: 1 },
    normalizedRules: rules({ fieldMappings: { ...rules().fieldMappings, lead_id: "lead_id" } }),
    warnings: [{ code: "REQUIRED_VALUES_EMPTY", message: "One required value is empty." }],
  };
}

function validation(): DataContractValidationResult {
  return {
    ok: true,
    status: "valid",
    contractId: "cleaned-lead",
    contractTitle: "Cleaned Lead 清洗后线索",
    filePath: "/tmp/out/cleaned.csv",
    headers: TARGET_KEYS,
    expectedFields: TARGET_KEYS,
    requiredFields: ["lead_id"],
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: [],
    rowContentInspected: false,
    message: "Valid.",
    checkedAt: 1_000,
  };
}

function execution() {
  return {
    outputDirectory: "/tmp/out",
    csvFilePath: "/tmp/out/cleaned.csv",
    reportFilePath: "/tmp/out/report.json",
    manifestFilePath: "/tmp/out/manifest.json",
    sourceFingerprint: "sha256:source",
    outputFingerprint: "sha256:output",
    inputRowCount: 3,
    outputRowCount: 2,
    duplicateRowCount: 1,
    validation: validation(),
  };
}

describe("foreign trade cleaning rules", () => {
  it("builds conservative defaults from exact source headers", () => {
    const result = buildDefaultForeignTradeCleaningRules(SOURCE_HEADERS);

    expect(result).toMatchObject({
      trimValues: true,
      extraFieldMode: "retain",
      dedupeEnabled: false,
      dedupeKeys: [],
      fieldMappings: {
        lead_id: "lead_id",
        normalized_company_name: null,
        normalized_email: null,
      },
    });
    expect(Object.keys(result.fieldMappings)).toEqual(TARGET_KEYS);
  });

  it("falls back to case-insensitive exact header matches", () => {
    const result = buildDefaultForeignTradeCleaningRules(["LEAD_ID", "Normalized_Email"]);

    expect(result.fieldMappings.lead_id).toBe("LEAD_ID");
    expect(result.fieldMappings.normalized_email).toBe("Normalized_Email");
  });

  it("matches headers independently of locale-specific case folding", () => {
    const localeLowerCase = vi
      .spyOn(String.prototype, "toLocaleLowerCase")
      .mockImplementation(function localeSensitiveLowerCase(this: string) {
        return this.toString().replaceAll("I", "ı").toLowerCase();
      });

    try {
      expect(buildDefaultForeignTradeCleaningRules(["LEAD_ID"]).fieldMappings.lead_id).toBe("LEAD_ID");
    } finally {
      localeLowerCase.mockRestore();
    }
  });

  it("normalizes duplicate dedupe keys while preserving order", () => {
    const result: ForeignTradeCleaningRuleValidation = validateForeignTradeCleaningRules(
      rules({ dedupeEnabled: true, dedupeKeys: ["normalized_email", "lead_id", "normalized_email"] }),
      SOURCE_HEADERS,
    );

    expect(result).toEqual({
      ok: true,
      rules: rules({ dedupeEnabled: true, dedupeKeys: ["normalized_email", "lead_id"] }),
    });
  });

  it("rejects mappings to missing source headers", () => {
    const result = validateForeignTradeCleaningRules(
      rules({ fieldMappings: { ...rules().fieldMappings, lead_id: "missing_id" } }),
      SOURCE_HEADERS,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("missing_id");
  });

  it("rejects enabled dedupe with zero keys", () => {
    const result = validateForeignTradeCleaningRules(
      rules({ dedupeEnabled: true, dedupeKeys: [] }),
      SOURCE_HEADERS,
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(" ")).toContain("dedupe");
  });

  it.each([
    ["missing target", rules({ fieldMappings: Object.fromEntries(TARGET_KEYS.slice(1).map((key) => [key, null])) })],
    ["extra target", rules({ fieldMappings: { ...rules().fieldMappings, unexpected: null } })],
    ["invalid dedupe target", rules({ dedupeKeys: ["unexpected"] })],
    ["invalid boolean", { ...rules(), trimValues: "yes" }],
    ["invalid mode", { ...rules(), extraFieldMode: "archive" }],
    ["invalid mappings", { ...rules(), fieldMappings: [] }],
    ["invalid dedupe keys", { ...rules(), dedupeKeys: "lead_id" }],
  ])("rejects %s rule shapes", (_label, input) => {
    expect(validateForeignTradeCleaningRules(input, SOURCE_HEADERS).ok).toBe(false);
  });
});

describe("foreign trade cleaning runtime guards", () => {
  it("accepts representative preview and execution payloads", () => {
    expect(isForeignTradeCleaningPreview(preview())).toBe(true);
    expect(isForeignTradeCleaningExecutionResult(execution())).toBe(true);
  });

  it.each([
    { inputRowCount: 1 },
    { ...preview(), sourceSize: Number.NaN },
    { ...preview(), outputRowCount: Number.POSITIVE_INFINITY },
    { ...preview(), duplicateRowCount: -1 },
    { ...preview(), mappedFields: [{ target: "lead_id", source: 42 }] },
    { ...preview(), warnings: [{ code: "UNKNOWN", message: "Bad warning." }] },
    { ...preview(), requiredEmptyCounts: { lead_id: Number.NaN } },
    { ...preview(), normalizedRules: { ...rules(), dedupeKeys: [42] } },
    { ...preview(), unexpected: true },
  ])("rejects malformed preview %#", (input) => {
    expect(isForeignTradeCleaningPreview(input)).toBe(false);
  });

  it.each([
    { outputDirectory: "/tmp/out" },
    { ...execution(), inputRowCount: Number.NaN },
    { ...execution(), outputRowCount: -1 },
    { ...execution(), validation: { ...validation(), headers: [42] } },
    { ...execution(), unexpected: true },
  ])("rejects malformed execution result %#", (input) => {
    expect(isForeignTradeCleaningExecutionResult(input)).toBe(false);
  });
});
