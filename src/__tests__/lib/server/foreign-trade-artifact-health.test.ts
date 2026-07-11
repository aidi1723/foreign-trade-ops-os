import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { inspectForeignTradeArtifactHealth } from "@/lib/server/foreign-trade-artifact-health";
import {
  artifactTypes,
  type ArtifactType,
  type CleaningBundleFileName,
} from "@/lib/foreign-trade-workflows";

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
    discovery: input.discovery,
  };
}

const cleaningFiles = ["cleaned-leads.csv", "report.md", "manifest.json"] as const;

function versionedArtifact(id: string, fileName: CleaningBundleFileName): ArtifactType {
  return artifact({
    id,
    ownerModule: "Sample Owner",
    expectedPathPattern: `artifacts/cleaned-leads/*/${fileName}`,
    discovery: {
      kind: "versioned-file",
      baseDirectory: "artifacts/cleaned-leads",
      fileName,
    },
  });
}

async function createCompleteVersion(
  projectPath: string,
  version: string,
  modifiedAt: number,
) {
  const versionPath = path.join(projectPath, "artifacts", "cleaned-leads", version);
  await mkdir(versionPath, { recursive: true });
  for (const fileName of cleaningFiles) {
    const filePath = path.join(versionPath, fileName);
    await writeFile(filePath, `${version}-${fileName}`);
    await utimes(filePath, modifiedAt / 1000, modifiedAt / 1000);
  }
  return versionPath;
}

describe("foreign trade artifact health", () => {
  it("lists recent matching files from the expected artifact directory", async () => {
    await mkdir(path.join(tmpDir, "artifacts", "reports"), { recursive: true });
    await writeFile(path.join(tmpDir, "artifacts", "reports", "customer-duplicate-review.md"), "first");
    await writeFile(path.join(tmpDir, "artifacts", "reports", "general.md"), "general");
    await writeFile(path.join(tmpDir, "artifacts", "reports", "ignore.csv"), "ignore");
    await mkdir(path.join(tmpDir, "artifacts", "reports", "folder-duplicate.md"));
    await symlink(
      path.join(tmpDir, "artifacts", "reports", "general.md"),
      path.join(tmpDir, "artifacts", "reports", "linked-duplicate.md"),
    );

    const [health] = await inspectForeignTradeArtifactHealth({
      artifacts: [
        artifact({
          id: "duplicate-report",
          ownerModule: "Sample Owner",
          expectedPathPattern: "artifacts/reports/*duplicate*.md",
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
        name: "customer-duplicate-review.md",
        relativePath: "artifacts/reports/customer-duplicate-review.md",
      }),
    ]);
  });

  it("treats regex punctuation in flat patterns as literal text", async () => {
    await mkdir(path.join(tmpDir, "artifacts", "reports"), { recursive: true });
    await writeFile(path.join(tmpDir, "artifacts", "reports", "report.v1+final.md"), "match");
    await writeFile(path.join(tmpDir, "artifacts", "reports", "reportXv111final.md"), "ignore");

    const [health] = await inspectForeignTradeArtifactHealth({
      artifacts: [
        artifact({
          ownerModule: "Sample Owner",
          expectedPathPattern: "artifacts/reports/report.v1+*.md",
          discovery: { kind: "flat-pattern" },
        }),
      ],
      projectPathByOwnerModule: { "Sample Owner": tmpDir },
    });

    expect(health.recentFiles.map((file) => file.name)).toEqual(["report.v1+final.md"]);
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

  it("defines the published cleaning bundle as three versioned artifact types", () => {
    expect(artifactTypes.filter((item) => item.ownerModule === "客户清洗")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "cleaned-lead-table",
          expectedPathPattern: "artifacts/cleaned-leads/*/cleaned-leads.csv",
          dataContractIds: ["cleaned-lead"],
          discovery: {
            kind: "versioned-file",
            baseDirectory: "artifacts/cleaned-leads",
            fileName: "cleaned-leads.csv",
          },
        }),
        expect.objectContaining({
          id: "cleaning-report",
          expectedPathPattern: "artifacts/cleaned-leads/*/report.md",
          discovery: {
            kind: "versioned-file",
            baseDirectory: "artifacts/cleaned-leads",
            fileName: "report.md",
          },
        }),
        expect.objectContaining({
          id: "cleaning-manifest",
          expectedPathPattern: "artifacts/cleaned-leads/*/manifest.json",
          discovery: {
            kind: "versioned-file",
            baseDirectory: "artifacts/cleaned-leads",
            fileName: "manifest.json",
          },
        }),
      ]),
    );
    expect(artifactTypes).toContainEqual(
      expect.objectContaining({
        id: "duplicate-report",
        expectedPathPattern: "artifacts/reports/*duplicate*.md",
      }),
    );
  });

  it("lists each fixed file from complete formal versions by its own mtime", async () => {
    await createCompleteVersion(tmpDir, "20260711-090000", 1_000);
    await createCompleteVersion(tmpDir, "20260711-100000", 3_000);
    await createCompleteVersion(tmpDir, "20260711-100000-2", 2_000);

    const health = await inspectForeignTradeArtifactHealth({
      artifacts: [
        versionedArtifact("cleaned-lead-table", "cleaned-leads.csv"),
        versionedArtifact("cleaning-report", "report.md"),
        versionedArtifact("cleaning-manifest", "manifest.json"),
      ],
      projectPathByOwnerModule: { "Sample Owner": tmpDir },
    });

    for (const item of health) {
      const fileName = item.expectedPathPattern.split("/").at(-1);
      expect(item.status).toBe("ready");
      expect(item.expectedDirectory).toBe("artifacts/cleaned-leads");
      expect(item.recentFiles.map((file) => file.relativePath)).toEqual([
        `artifacts/cleaned-leads/20260711-100000/${fileName}`,
        `artifacts/cleaned-leads/20260711-100000-2/${fileName}`,
        `artifacts/cleaned-leads/20260711-090000/${fileName}`,
      ]);
    }
  });

  it("shares one complete-bundle inventory per base and refreshes it on the next inspection", async () => {
    let inventoryScans = 0;
    const artifacts = [
      versionedArtifact("cleaned-lead-table", "cleaned-leads.csv"),
      versionedArtifact("cleaning-report", "report.md"),
      versionedArtifact("cleaning-manifest", "manifest.json"),
    ];
    await createCompleteVersion(tmpDir, "20260711-110000", 1_000);

    const firstHealth = await inspectForeignTradeArtifactHealth({
      artifacts,
      projectPathByOwnerModule: { "Sample Owner": tmpDir },
      onVersionInventoryScan: () => {
        inventoryScans += 1;
      },
    });

    expect(firstHealth.every((item) => item.recentFiles.length === 1)).toBe(true);
    expect(inventoryScans).toBe(1);

    await createCompleteVersion(tmpDir, "20260711-120000", 2_000);
    const secondHealth = await inspectForeignTradeArtifactHealth({
      artifacts,
      projectPathByOwnerModule: { "Sample Owner": tmpDir },
      onVersionInventoryScan: () => {
        inventoryScans += 1;
      },
    });

    expect(secondHealth.every((item) => item.recentFiles.length === 2)).toBe(true);
    expect(inventoryScans).toBe(2);
  });

  it("limits versioned results to five with a deterministic path tie breaker", async () => {
    for (let index = 0; index < 6; index += 1) {
      await createCompleteVersion(tmpDir, `20260711-12000${index}`, 1_000);
    }

    const [health] = await inspectForeignTradeArtifactHealth({
      artifacts: [versionedArtifact("cleaning-report", "report.md")],
      projectPathByOwnerModule: { "Sample Owner": tmpDir },
    });

    expect(health.recentFiles.map((file) => file.relativePath)).toEqual([
      "artifacts/cleaned-leads/20260711-120000/report.md",
      "artifacts/cleaned-leads/20260711-120001/report.md",
      "artifacts/cleaned-leads/20260711-120002/report.md",
      "artifacts/cleaned-leads/20260711-120003/report.md",
      "artifacts/cleaned-leads/20260711-120004/report.md",
    ]);
  });

  it("ignores symlinks, nesting, temporary names, malformed names, and incomplete bundles", async () => {
    const projectPath = path.join(tmpDir, "project");
    const basePath = path.join(projectPath, "artifacts", "cleaned-leads");
    await mkdir(basePath, { recursive: true });

    const outsideVersion = await createCompleteVersion(
      path.join(tmpDir, "outside-project"),
      "outside-source",
      1_000,
    );
    const insideVersion = await createCompleteVersion(projectPath, "inside-source", 1_000);
    await symlink(outsideVersion, path.join(basePath, "20260711-130000"));
    await symlink(insideVersion, path.join(basePath, "20260711-130001"));

    const symlinkedFileVersion = path.join(basePath, "20260711-130002");
    await mkdir(symlinkedFileVersion);
    await writeFile(path.join(symlinkedFileVersion, "report.md"), "report");
    await writeFile(path.join(symlinkedFileVersion, "manifest.json"), "manifest");
    await symlink(
      path.join(insideVersion, "cleaned-leads.csv"),
      path.join(symlinkedFileVersion, "cleaned-leads.csv"),
    );

    await createCompleteVersion(projectPath, ".tmp-cleaning-20260711-130003", 1_000);
    await createCompleteVersion(projectPath, "manual-output", 1_000);
    await mkdir(path.join(basePath, "20260711-130004"));
    await writeFile(path.join(basePath, "20260711-130004", "report.md"), "partial");
    await writeFile(path.join(basePath, "20260711-130005"), "not a directory");
    await mkdir(path.join(basePath, "nested", "20260711-130006"), { recursive: true });
    for (const fileName of cleaningFiles) {
      await writeFile(path.join(basePath, "nested", "20260711-130006", fileName), "nested");
    }

    const health = await inspectForeignTradeArtifactHealth({
      artifacts: cleaningFiles.map((fileName) => versionedArtifact(fileName, fileName)),
      projectPathByOwnerModule: { "Sample Owner": projectPath },
    });

    expect(health.every((item) => item.status === "empty")).toBe(true);
    expect(health.every((item) => item.recentFiles.length === 0)).toBe(true);
  });

  it("rejects absolute, traversal, and backslash version metadata without escaping the project", async () => {
    const projectPath = path.join(tmpDir, "project");
    const outsidePath = path.join(tmpDir, "outside");
    await mkdir(projectPath);
    await createCompleteVersion(outsidePath, "20260711-140000", 1_000);

    const malicious = [
      { baseDirectory: "../outside/artifacts/cleaned-leads", fileName: "report.md" },
      { baseDirectory: path.join(outsidePath, "artifacts", "cleaned-leads"), fileName: "report.md" },
      { baseDirectory: "artifacts\\cleaned-leads", fileName: "report.md" },
      { baseDirectory: "artifacts/cleaned-leads", fileName: "../../../outside/report.md" },
    ];
    const health = await inspectForeignTradeArtifactHealth({
      artifacts: malicious.map((discovery, index) =>
        artifact({
          id: `malicious-${index}`,
          ownerModule: "Sample Owner",
          discovery: { kind: "versioned-file", ...discovery } as unknown as ArtifactType["discovery"],
        }),
      ),
      projectPathByOwnerModule: { "Sample Owner": projectPath },
    });

    expect(health.every((item) => item.recentFiles.length === 0)).toBe(true);
    expect(health.every((item) => item.status !== "ready")).toBe(true);
  });
});
