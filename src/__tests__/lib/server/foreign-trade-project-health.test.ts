import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { inspectForeignTradeProjectHealth } from "@/lib/server/foreign-trade-project-health";
import type { ForeignTradeProject } from "@/lib/foreign-trade-workflows";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-health-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

function project(input: Partial<ForeignTradeProject>): ForeignTradeProject {
  return {
    id: input.id ?? "sample",
    name: input.name ?? "Sample",
    localPath: input.localPath ?? tmpDir,
    responsibility: "test",
    maturity: "test",
    safeActions: [],
    blockedActions: [],
    relatedOutputs: [],
  };
}

describe("foreign trade project health", () => {
  it("marks a project ready when its path and expected indicators exist", async () => {
    await writeFile(path.join(tmpDir, "package.json"), "{}");
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(path.join(tmpDir, "src", "index.ts"), "");

    const [health] = await inspectForeignTradeProjectHealth({
      projects: [project({ id: "ready-project" })],
      indicatorsByProjectId: {
        "ready-project": ["package.json", "src/index.ts"],
      },
    });

    expect(health).toMatchObject({
      projectId: "ready-project",
      pathExists: true,
      status: "ready",
      missingIndicators: [],
    });
  });

  it("marks a project degraded when the path exists but expected indicators are missing", async () => {
    const [health] = await inspectForeignTradeProjectHealth({
      projects: [project({ id: "degraded-project" })],
      indicatorsByProjectId: {
        "degraded-project": ["package.json", "src/index.ts"],
      },
    });

    expect(health).toMatchObject({
      projectId: "degraded-project",
      pathExists: true,
      status: "degraded",
      missingIndicators: ["package.json", "src/index.ts"],
    });
  });

  it("marks a project missing when its local path is unavailable", async () => {
    const [health] = await inspectForeignTradeProjectHealth({
      projects: [project({ id: "missing-project", localPath: path.join(tmpDir, "missing") })],
      indicatorsByProjectId: {
        "missing-project": ["package.json"],
      },
    });

    expect(health).toMatchObject({
      projectId: "missing-project",
      pathExists: false,
      status: "missing",
    });
  });
});
