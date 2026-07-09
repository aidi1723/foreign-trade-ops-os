import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/runtime/foreign-trade/data-contracts/validate/route";

vi.mock("@/lib/server/foreign-trade-data-contract-validator", () => ({
  validateDataContractCsvFile: vi.fn(async () => ({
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
  })),
}));

function request(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
  });
}

describe("/api/runtime/foreign-trade/data-contracts/validate", () => {
  const previousToken = process.env.AGENTCORE_API_AUTH_TOKEN;

  afterEach(() => {
    if (previousToken === undefined) {
      delete process.env.AGENTCORE_API_AUTH_TOKEN;
    } else {
      process.env.AGENTCORE_API_AUTH_TOKEN = previousToken;
    }
  });

  it("rejects remote validation reads when API token protection is enabled", async () => {
    process.env.AGENTCORE_API_AUTH_TOKEN = "secret";

    const res = await POST(
      request("http://evil.example/api/runtime/foreign-trade/data-contracts/validate", {
        contractId: "lead",
        filePath: "/tmp/leads.csv",
      }),
    );

    expect(res.status).toBe(403);
  });

  it("returns validation result for local requests", async () => {
    const res = await POST(
      request("http://localhost/api/runtime/foreign-trade/data-contracts/validate", {
        contractId: "lead",
        filePath: "/tmp/leads.csv",
      }),
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      result: expect.objectContaining({
        contractId: "lead",
        status: "valid",
      }),
    });
  });
});
