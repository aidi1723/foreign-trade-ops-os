import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { inspectForeignTradeArtifactHealth } from "@/lib/server/foreign-trade-artifact-health";
import type { ArtifactType } from "@/lib/foreign-trade-workflows";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-artifacts-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

function artifact(input: Partial<ArtifactType>): ArtifactType {
  return {
    id: input.id ?? "sample-artifact",
    label: input.label ?? "Sample Artifact",
    ownerModule: input.ownerModule ?? "Sample Owner",
    expectedPathPattern: input.expectedPathPattern ?? "artifacts/*.md",
    reuseAction: input.reuseAction ?? "reuse",
  };
}

describe("foreign trade artifact health", () => {
  it("lists recent matching files from the expected artifact directory", async () => {
    await mkdir(path.join(tmpDir, "artifacts", "reports"), { recursive: true });
    await writeFile(path.join(tmpDir, "artifacts", "reports", "first.md"), "first");
    await writeFile(path.join(tmpDir, "artifacts", "reports", "ignore.csv"), "ignore");

    const [health] = await inspectForeignTradeArtifactHealth({
      artifacts: [
        artifact({
          id: "duplicate-report",
          ownerModule: "Sample Owner",
          expectedPathPattern: "artifacts/reports/*.md",
        }),
      ],
      projectPathByOwnerModule: {
        "Sample Owner": tmpDir,
      },
      now: () => 1,
    });

    expect(health).toMatchObject({
      artifactId: "duplicate-report",
      status: "ready",
      projectPath: tmpDir,
      expectedDirectory: "artifacts/reports",
      message: "发现 1 个产物",
      checkedAt: 1,
    });
    expect(health.recentFiles).toEqual([
      expect.objectContaining({
        name: "first.md",
        relativePath: "artifacts/reports/first.md",
      }),
    ]);
  });

  it("marks missing project paths and missing artifact directories without creating them", async () => {
    const [missingProject, missingDirectory] = await inspectForeignTradeArtifactHealth({
      artifacts: [
        artifact({ id: "missing-project", ownerModule: "Missing Owner" }),
        artifact({ id: "missing-directory", ownerModule: "Sample Owner", expectedPathPattern: "exports/*.csv" }),
      ],
      projectPathByOwnerModule: {
        "Missing Owner": path.join(tmpDir, "missing-project"),
        "Sample Owner": tmpDir,
      },
      now: () => 2,
    });

    expect(missingProject).toMatchObject({
      artifactId: "missing-project",
      status: "missing-project",
      message: "负责项目路径不可用",
    });
    expect(missingDirectory).toMatchObject({
      artifactId: "missing-directory",
      status: "missing-directory",
      message: "产物目录不存在",
    });
  });
});
