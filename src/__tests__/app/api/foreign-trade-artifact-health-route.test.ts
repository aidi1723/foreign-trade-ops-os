import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/runtime/foreign-trade/artifacts/health/route";

vi.mock("@/lib/server/foreign-trade-artifact-health", () => ({
  inspectForeignTradeArtifactHealth: vi.fn(async () => [
    {
      artifactId: "cleaned-lead-table",
      label: "清洗后客户表",
      ownerModule: "客户清洗",
      projectPath: "/Volumes/MacSSD/项目开发/外贸全流程",
      expectedPathPattern: "artifacts/leads/*.csv",
      expectedDirectory: "artifacts/leads",
      status: "ready",
      recentFiles: [],
      message: "发现 1 个产物",
      checkedAt: 1,
    },
  ]),
}));

function request(url: string) {
  return new Request(url);
}

describe("/api/runtime/foreign-trade/artifacts/health", () => {
  const previousToken = process.env.AGENTCORE_API_AUTH_TOKEN;

  afterEach(() => {
    if (previousToken === undefined) {
      delete process.env.AGENTCORE_API_AUTH_TOKEN;
    } else {
      process.env.AGENTCORE_API_AUTH_TOKEN = previousToken;
    }
  });

  it("rejects remote artifact reads when API token protection is enabled", async () => {
    process.env.AGENTCORE_API_AUTH_TOKEN = "secret";

    const res = await GET(request("http://evil.example/api/runtime/foreign-trade/artifacts/health"));

    expect(res.status).toBe(403);
  });

  it("returns artifact health for local requests", async () => {
    const res = await GET(request("http://localhost/api/runtime/foreign-trade/artifacts/health"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      health: [
        expect.objectContaining({
          artifactId: "cleaned-lead-table",
          status: "ready",
        }),
      ],
    });
  });
});
