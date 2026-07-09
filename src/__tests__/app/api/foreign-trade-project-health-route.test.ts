import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/runtime/foreign-trade/projects/health/route";

vi.mock("@/lib/server/foreign-trade-project-health", () => ({
  inspectForeignTradeProjectHealth: vi.fn(async () => [
    {
      projectId: "agentcore-os",
      projectName: "AgentCore OS",
      localPath: "/Volumes/MacSSD/项目开发/外贸全流程",
      status: "ready",
      pathExists: true,
      checkedIndicators: ["package.json"],
      missingIndicators: [],
      message: "项目可用",
      checkedAt: 1,
    },
  ]),
}));

function request(url: string) {
  return new Request(url);
}

describe("/api/runtime/foreign-trade/projects/health", () => {
  const previousToken = process.env.AGENTCORE_API_AUTH_TOKEN;

  afterEach(() => {
    if (previousToken === undefined) {
      delete process.env.AGENTCORE_API_AUTH_TOKEN;
    } else {
      process.env.AGENTCORE_API_AUTH_TOKEN = previousToken;
    }
  });

  it("rejects remote health reads when API token protection is enabled", async () => {
    process.env.AGENTCORE_API_AUTH_TOKEN = "secret";

    const res = await GET(request("http://evil.example/api/runtime/foreign-trade/projects/health"));

    expect(res.status).toBe(403);
  });

  it("returns project health for local requests", async () => {
    const res = await GET(request("http://localhost/api/runtime/foreign-trade/projects/health"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      ok: true,
      health: [
        expect.objectContaining({
          projectId: "agentcore-os",
          status: "ready",
        }),
      ],
    });
  });
});
