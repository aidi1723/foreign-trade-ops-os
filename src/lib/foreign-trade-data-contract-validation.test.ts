import { describe, expect, it } from "vitest";

import {
  isDataContractValidationResult,
  type DataContractValidationResult,
} from "@/lib/foreign-trade-data-contract-validation";

function validationResult(): DataContractValidationResult {
  return {
    ok: false,
    status: "invalid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath: "/tmp/leads.csv",
    headers: ["lead_id"],
    expectedFields: ["lead_id", "country"],
    requiredFields: ["lead_id", "country"],
    missingFields: ["country"],
    missingRequiredFields: ["country"],
    extraHeaders: [],
    rowContentInspected: false,
    message: "缺少必填字段：country",
    checkedAt: 1_000,
  };
}

describe("data contract validation runtime contract", () => {
  it("accepts the complete validation result contract", () => {
    expect(isDataContractValidationResult(validationResult())).toBe(true);
  });

  it.each([
    null,
    { ...validationResult(), ok: "false" },
    { ...validationResult(), status: "network-error" },
    { ...validationResult(), contractId: null },
    { ...validationResult(), headers: ["lead_id", 42] },
    { ...validationResult(), rowContentInspected: true },
    { ...validationResult(), checkedAt: Number.POSITIVE_INFINITY },
  ])("rejects malformed validation result %#", (input) => {
    expect(isDataContractValidationResult(input)).toBe(false);
  });
});
