import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import { resolveSafeForeignTradeLocalFile } from "@/lib/server/foreign-trade-local-path";

let tmpDir: string;
let allowedRoot: string;
let outsideRoot: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-local-path-"));
  allowedRoot = path.join(tmpDir, "root");
  outsideRoot = path.join(tmpDir, "outside");
  await Promise.all([mkdir(allowedRoot), mkdir(outsideRoot)]);
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

async function expectUnsafe(filePath: string, roots = [allowedRoot]) {
  try {
    await resolveSafeForeignTradeLocalFile(filePath, roots);
    throw new Error("expected path resolution to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(ForeignTradeCleaningError);
    expect(error).toMatchObject({ code: "UNSAFE_PATH" });
  }
}

describe("resolveSafeForeignTradeLocalFile", () => {
  it("returns the canonical path for a regular file inside an allowed root", async () => {
    const filePath = path.join(allowedRoot, "nested", "leads.csv");
    await mkdir(path.dirname(filePath));
    await writeFile(filePath, "lead_id\n");

    await expect(resolveSafeForeignTradeLocalFile(filePath, [allowedRoot])).resolves.toBe(await realpath(filePath));
  });

  it("rejects a regular file outside the allowed roots with a typed error", async () => {
    const filePath = path.join(outsideRoot, "leads.csv");
    await writeFile(filePath, "lead_id\n");

    await expectUnsafe(filePath);
  });

  it("rejects a directory", async () => {
    await expectUnsafe(allowedRoot);
  });

  it("rejects a missing path", async () => {
    await expectUnsafe(path.join(allowedRoot, "missing.csv"));
  });

  it("rejects a symlink file pointing outside the allowed root", async () => {
    const outsideFile = path.join(outsideRoot, "leads.csv");
    const linkedFile = path.join(allowedRoot, "leads.csv");
    await writeFile(outsideFile, "lead_id\n");
    await symlink(outsideFile, linkedFile);

    await expectUnsafe(linkedFile);
  });

  it("rejects a symlink file pointing inside the allowed root", async () => {
    const targetFile = path.join(allowedRoot, "target.csv");
    const linkedFile = path.join(allowedRoot, "leads.csv");
    await writeFile(targetFile, "lead_id\n");
    await symlink(targetFile, linkedFile);

    await expectUnsafe(linkedFile);
  });

  it.each(["inside", "outside"])("rejects an intermediate symlink directory pointing %s", async (target) => {
    const realDirectory = path.join(target === "inside" ? allowedRoot : outsideRoot, "real");
    const linkedDirectory = path.join(allowedRoot, "linked");
    await mkdir(realDirectory);
    await writeFile(path.join(realDirectory, "leads.csv"), "lead_id\n");
    await symlink(realDirectory, linkedDirectory);

    await expectUnsafe(path.join(linkedDirectory, "leads.csv"));
  });

  it("does not treat a lexical prefix sibling as inside the allowed root", async () => {
    const siblingRoot = `${allowedRoot}-other`;
    const filePath = path.join(siblingRoot, "leads.csv");
    await mkdir(siblingRoot);
    await writeFile(filePath, "lead_id\n");

    await expectUnsafe(filePath);
  });

  it("allows an in-root path component whose name starts with two dots", async () => {
    const filePath = path.join(allowedRoot, "..archive", "leads.csv");
    await mkdir(path.dirname(filePath));
    await writeFile(filePath, "lead_id\n");

    await expect(resolveSafeForeignTradeLocalFile(filePath, [allowedRoot])).resolves.toBe(await realpath(filePath));
  });

  it("rejects a configured root that is itself a symlink", async () => {
    const actualRoot = path.join(tmpDir, "actual-root");
    const linkedRoot = path.join(tmpDir, "linked-root");
    await mkdir(actualRoot);
    await writeFile(path.join(actualRoot, "leads.csv"), "lead_id\n");
    await symlink(actualRoot, linkedRoot);

    await expectUnsafe(path.join(linkedRoot, "leads.csv"), [linkedRoot]);
  });
});
