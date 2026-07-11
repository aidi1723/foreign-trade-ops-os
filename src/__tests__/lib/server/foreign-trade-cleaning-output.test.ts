import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fsFailureHooks = vi.hoisted(() => ({
  writeBasename: null as string | null,
  failRename: false,
  writes: [] as string[],
  renames: 0,
}));

vi.mock("node:fs/promises", async () => {
  const actual = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
  return {
    ...actual,
    writeFile: async (...args: Parameters<typeof actual.writeFile>) => {
      fsFailureHooks.writes.push(path.basename(String(args[0])));
      if (fsFailureHooks.writeBasename === path.basename(String(args[0]))) {
        throw new Error(`simulated ${fsFailureHooks.writeBasename} write failure`);
      }
      return actual.writeFile(...args);
    },
    rename: async (...args: Parameters<typeof actual.rename>) => {
      fsFailureHooks.renames += 1;
      if (fsFailureHooks.failRename) throw new Error("simulated rename failure");
      return actual.rename(...args);
    },
  };
});

import {
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import * as cleaner from "@/lib/server/foreign-trade-csv-cleaner";
import * as validator from "@/lib/server/foreign-trade-data-contract-validator";
import {
  buildForeignTradeCleaningManifest,
  buildForeignTradeCleaningReport,
  executeForeignTradeCleaningOutput,
} from "@/lib/server/foreign-trade-cleaning-output";

const fixedTime = new Date("2026-07-11T09:08:07.000Z");
const targetFields = dataContracts.find(({ id }) => id === "cleaned-lead")!.fields.map(({ key }) => key);

let temporaryDirectory: string;
let projectRoot: string;
let sourceRoot: string;

beforeEach(async () => {
  temporaryDirectory = await realpath(
    await mkdtemp(path.join(os.tmpdir(), "foreign-trade-cleaning-output-")),
  );
  projectRoot = path.join(temporaryDirectory, "project");
  sourceRoot = path.join(temporaryDirectory, "sources");
  await mkdir(projectRoot);
  await mkdir(sourceRoot);
});

afterEach(async () => {
  fsFailureHooks.writeBasename = null;
  fsFailureHooks.failRename = false;
  fsFailureHooks.writes = [];
  fsFailureHooks.renames = 0;
  vi.restoreAllMocks();
  await rm(temporaryDirectory, { recursive: true, force: true });
});

function sha256(bytes: string | Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function rules(): ForeignTradeCleaningRuleSet {
  return {
    fieldMappings: Object.fromEntries(targetFields.map((field) => [
      field,
      field === "lead_id" ? "lead_id" :
        field === "normalized_company_name" ? "company_name" :
          field === "normalized_email" || field === "duplicate_key" ? "email" : null,
    ])),
    trimValues: true,
    extraFieldMode: "remove",
    dedupeEnabled: true,
    dedupeKeys: ["duplicate_key"],
  };
}

function preview(): ForeignTradeCleaningPreview {
  return {
    sourceFingerprint: "a".repeat(64),
    sourceSize: 123,
    inputRowCount: 3,
    outputRowCount: 2,
    duplicateRowCount: 1,
    skippedDedupeRowCount: 0,
    addedFields: targetFields.filter((field) => rules().fieldMappings[field] === null),
    mappedFields: targetFields.map((target) => ({ target, source: rules().fieldMappings[target] })),
    retainedExtraFields: [],
    removedExtraFields: ["company_name", "email", "private_note"],
    requiredEmptyCounts: { duplicate_status: 2, field_quality_score: 2 },
    normalizedRules: rules(),
    warnings: [],
  };
}

function validation(status: "valid" | "warning" = "valid"): DataContractValidationResult {
  return {
    ok: true,
    status,
    contractId: "cleaned-lead",
    contractTitle: "Cleaned lead",
    filePath: "/staging/cleaned-leads.csv",
    headers: [...targetFields],
    expectedFields: [...targetFields],
    requiredFields: ["lead_id"],
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: status === "warning" ? ["legacy"] : [],
    rowContentInspected: false,
    message: status,
    checkedAt: fixedTime.getTime(),
  };
}

function manifestOutputs() {
  return [
    { relativePath: "cleaned-leads.csv", sha256: "b".repeat(64), size: 42 },
    { relativePath: "report.md", sha256: "c".repeat(64), size: 84 },
  ];
}

async function writeSource(content = [
  "lead_id,company_name,email,private_note",
  "lead-1,Private Customer,customer-fixture@example.com,secret sample",
  "lead-2,Duplicate,customer-fixture@example.com,another secret",
  "lead-3,Other,other@example.com,final secret",
].join("\n")) {
  const sourceFilePath = path.join(sourceRoot, "leads.csv");
  await writeFile(sourceFilePath, `${content}\n`);
  return sourceFilePath;
}

async function execute(sourceFilePath: string, expectedSourceFingerprint: string) {
  return executeForeignTradeCleaningOutput({
    sourceFilePath,
    sourceValidationRecordId: "validation-record-1",
    expectedSourceFingerprint,
    rules: rules(),
    projectRoot,
    allowedRoots: [sourceRoot],
    now: () => fixedTime,
  });
}

async function expectCleaningError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
    throw new Error("expected cleaning output to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(ForeignTradeCleaningError);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).not.toMatch(/Private Customer|customer-fixture|secret sample/);
  }
}

async function outputEntries() {
  const outputRoot = path.join(projectRoot, "artifacts", "cleaned-leads");
  try {
    return await readdir(outputRoot);
  } catch {
    return [];
  }
}

async function preparePreservedOutputState() {
  const outputRoot = path.join(projectRoot, "artifacts", "cleaned-leads");
  const existingVersion = path.join(outputRoot, "20200101-000000");
  const otherTemp = path.join(outputRoot, ".tmp-cleaning-other-request");
  await mkdir(existingVersion, { recursive: true });
  await mkdir(otherTemp);
  await writeFile(path.join(existingVersion, "keep.txt"), "existing version");
  await writeFile(path.join(otherTemp, "keep.txt"), "other request");
  await writeFile(path.join(outputRoot, "unrelated.txt"), "unrelated");
  return outputRoot;
}

async function expectPreservedFailureState(sourceFilePath: string, sourceBytes: Buffer) {
  expect((await outputEntries()).sort()).toEqual([
    ".tmp-cleaning-other-request",
    "20200101-000000",
    "unrelated.txt",
  ]);
  await expect(readFile(sourceFilePath)).resolves.toEqual(sourceBytes);
  await expect(readFile(path.join(
    projectRoot,
    "artifacts",
    "cleaned-leads",
    "20200101-000000",
    "keep.txt",
  ), "utf8")).resolves.toBe("existing version");
}

describe("cleaning report and manifest builders", () => {
  it("builds aggregate-only output metadata and defensive copies", () => {
    const sourceFilePath = "/sources/customer-fixture.csv";
    const output = manifestOutputs();
    const sourcePreview = preview();
    const sourceValidation = validation("warning");
    const manifest = buildForeignTradeCleaningManifest({
      createdAt: fixedTime,
      sourceFilePath,
      sourceFingerprint: "a".repeat(64),
      sourceSize: 123,
      sourceValidationRecordId: "record-1",
      preview: sourcePreview,
      outputs: output,
      validation: sourceValidation,
    });
    const report = buildForeignTradeCleaningReport({
      sourceFilePath,
      sourceFingerprint: "a".repeat(64),
      preview: sourcePreview,
      validation: sourceValidation,
    });

    expect(manifest).toEqual(expect.objectContaining({
      schemaVersion: 1,
      engineVersion: expect.stringMatching(/\S/),
      createdAt: fixedTime.toISOString(),
      source: { filePath: sourceFilePath, sha256: "a".repeat(64), size: 123, validationRecordId: "record-1" },
      targetContractId: "cleaned-lead",
      sourceModified: false,
      counts: {
        inputRows: 3,
        outputRows: 2,
        duplicateRows: 1,
        skippedDedupeRows: 0,
        requiredEmptyCounts: { duplicate_status: 2, field_quality_score: 2 },
      },
      outputs: output,
      validation: { status: "warning", missingRequiredFields: [], extraHeaders: ["legacy"] },
    }));
    expect(report).toContain("源文件未修改");
    expect(report).toContain("cleaned-lead");
    expect(report).toContain("duplicate_key");
    expect(report).not.toMatch(/Private Customer|customer-fixture@example\.com|secret sample/);

    sourcePreview.normalizedRules.dedupeKeys.push("lead_id");
    sourcePreview.requiredEmptyCounts.duplicate_status = 999;
    output[0].size = 999;
    sourceValidation.extraHeaders.push("later");
    expect(manifest.rules.dedupeKeys).toEqual(["duplicate_key"]);
    expect(manifest.counts.requiredEmptyCounts.duplicate_status).toBe(2);
    expect(manifest.outputs[0].size).toBe(42);
    expect(manifest.validation.extraHeaders).toEqual(["legacy"]);
  });

  it("rejects invalid validation status when building a manifest", () => {
    expect(() => buildForeignTradeCleaningManifest({
      createdAt: fixedTime,
      sourceFilePath: "/source.csv",
      sourceFingerprint: "a".repeat(64),
      sourceSize: 1,
      sourceValidationRecordId: "record",
      preview: preview(),
      outputs: manifestOutputs(),
      validation: { ...validation(), status: "invalid" },
    })).toThrow(ForeignTradeCleaningError);
  });

  it.each(["/absolute/cleaned.csv", "../escape.csv", "nested/../../escape.csv"])(
    "rejects a non-relative artifact path: %s",
    (relativePath) => {
      expect(() => buildForeignTradeCleaningManifest({
        createdAt: fixedTime,
        sourceFilePath: "/source.csv",
        sourceFingerprint: "a".repeat(64),
        sourceSize: 1,
        sourceValidationRecordId: "record",
        preview: preview(),
        outputs: [
          { relativePath, sha256: "b".repeat(64), size: 1 },
          manifestOutputs()[1],
        ],
        validation: validation(),
      })).toThrow(ForeignTradeCleaningError);
    },
  );

  it.each([
    ["missing report", [manifestOutputs()[0]]],
    ["duplicate CSV", [manifestOutputs()[0], manifestOutputs()[0]]],
    ["manifest self hash", [manifestOutputs()[0], {
      relativePath: "manifest.json",
      sha256: "c".repeat(64),
      size: 84,
    }]],
    ["extra output", [...manifestOutputs(), {
      relativePath: "extra.txt",
      sha256: "d".repeat(64),
      size: 1,
    }]],
    ["nested output", [manifestOutputs()[0], {
      ...manifestOutputs()[1],
      relativePath: "nested/report.md",
    }]],
  ])("rejects %s output metadata", (_name, outputs) => {
    expect(() => buildForeignTradeCleaningManifest({
      createdAt: fixedTime,
      sourceFilePath: "/source.csv",
      sourceFingerprint: "a".repeat(64),
      sourceSize: 1,
      sourceValidationRecordId: "record",
      preview: preview(),
      outputs,
      validation: validation(),
    })).toThrow(ForeignTradeCleaningError);
  });

  it.each([
    ["uppercase hash", { ...manifestOutputs()[0], sha256: "A".repeat(64) }],
    ["short hash", { ...manifestOutputs()[0], sha256: "b".repeat(63) }],
    ["negative size", { ...manifestOutputs()[0], size: -1 }],
    ["fractional size", { ...manifestOutputs()[0], size: 1.5 }],
    ["unsafe integer size", { ...manifestOutputs()[0], size: Number.MAX_SAFE_INTEGER + 1 }],
  ])("rejects %s", (_name, invalidOutput) => {
    expect(() => buildForeignTradeCleaningManifest({
      createdAt: fixedTime,
      sourceFilePath: "/source.csv",
      sourceFingerprint: "a".repeat(64),
      sourceSize: 1,
      sourceValidationRecordId: "record",
      preview: preview(),
      outputs: [invalidOutput, manifestOutputs()[1]],
      validation: validation(),
    })).toThrow(ForeignTradeCleaningError);
  });
});

describe("executeForeignTradeCleaningOutput", () => {
  it("publishes exact versioned files with correct hashes, validation, and unchanged source bytes", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    const sourceFingerprint = sha256(before);

    const result = await execute(sourceFilePath, sourceFingerprint);

    expect(result.outputDirectory).toBe(path.join(projectRoot, "artifacts", "cleaned-leads", "20260711-090807"));
    expect((await readdir(result.outputDirectory)).sort()).toEqual(["cleaned-leads.csv", "manifest.json", "report.md"]);
    expect(result).toMatchObject({
      sourceFingerprint,
      inputRowCount: 3,
      outputRowCount: 2,
      duplicateRowCount: 1,
      validation: { status: "valid", filePath: result.csvFilePath },
    });
    const csv = await readFile(result.csvFilePath);
    const report = await readFile(result.reportFilePath);
    const manifest = JSON.parse(await readFile(result.manifestFilePath, "utf8"));
    expect(csv.toString("utf8").split("\n", 1)[0].split(",")).toEqual(targetFields);
    expect(result.outputFingerprint).toBe(sha256(csv));
    expect(manifest.outputs).toEqual([
      { relativePath: "cleaned-leads.csv", sha256: sha256(csv), size: csv.length },
      { relativePath: "report.md", sha256: sha256(report), size: report.length },
    ]);
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      targetContractId: "cleaned-lead",
      sourceModified: false,
      rules: rules(),
      counts: { inputRows: 3, outputRows: 2, duplicateRows: 1, skippedDedupeRows: 0 },
      validation: { status: "valid", missingRequiredFields: [], extraHeaders: [] },
    });
    expect(JSON.stringify(manifest)).not.toMatch(/Private Customer|customer-fixture@example\.com|secret sample/);
    expect(report.toString("utf8")).not.toMatch(/Private Customer|customer-fixture@example\.com|secret sample/);
    expect(await readFile(sourceFilePath)).toEqual(before);
    expect((await outputEntries()).every((entry) => !entry.startsWith(".tmp-cleaning-") && !entry.endsWith(".lock"))).toBe(true);
  });

  it("uses unique suffixes without overwriting existing or concurrently reserved versions", async () => {
    const sourceFilePath = await writeSource();
    const sourceFingerprint = sha256(await readFile(sourceFilePath));
    const existing = path.join(projectRoot, "artifacts", "cleaned-leads", "20260711-090807");
    await mkdir(existing, { recursive: true });
    await writeFile(path.join(existing, "keep.txt"), "do-not-overwrite");

    const [first, second] = await Promise.all([
      execute(sourceFilePath, sourceFingerprint),
      execute(sourceFilePath, sourceFingerprint),
    ]);

    expect(new Set([path.basename(first.outputDirectory), path.basename(second.outputDirectory)])).toEqual(
      new Set(["20260711-090807-2", "20260711-090807-3"]),
    );
    await expect(readFile(path.join(existing, "keep.txt"), "utf8")).resolves.toBe("do-not-overwrite");
    expect((await outputEntries()).filter((entry) => entry.endsWith(".lock"))).toEqual([]);
  });

  it("rejects a source changed before execution without creating output state", async () => {
    const sourceFilePath = await writeSource();
    const oldFingerprint = sha256(await readFile(sourceFilePath));
    await writeFile(sourceFilePath, "lead_id\nchanged\n");

    await expectCleaningError(execute(sourceFilePath, oldFingerprint), "INPUT_CHANGED");
    expect(await outputEntries()).toEqual([]);
  });

  it("rejects a source changed between inspection and processing and removes only its request temp", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    const sourceFingerprint = sha256(before);
    const unrelatedTemp = path.join(projectRoot, "artifacts", "cleaned-leads", ".tmp-cleaning-other-request");
    await mkdir(unrelatedTemp, { recursive: true });
    await writeFile(path.join(unrelatedTemp, "keep"), "keep");
    const originalInspect = cleaner.inspectForeignTradeCsvSource;
    vi.spyOn(cleaner, "inspectForeignTradeCsvSource").mockImplementationOnce(async (input) => {
      const inspected = await originalInspect(input);
      appendFileSync(sourceFilePath, "lead-4,Late,late@example.com,late\n");
      return inspected;
    });

    await expectCleaningError(execute(sourceFilePath, sourceFingerprint), "INPUT_CHANGED");

    expect(await outputEntries()).toEqual([".tmp-cleaning-other-request"]);
    await expect(readFile(path.join(unrelatedTemp, "keep"), "utf8")).resolves.toBe("keep");
    expect(await readFile(sourceFilePath)).not.toEqual(before);
  });

  it.each(["project-root", "artifacts", "cleaned-leads"])("rejects a symlinked %s", async (location) => {
    const sourceFilePath = await writeSource();
    const sourceFingerprint = sha256(await readFile(sourceFilePath));
    const outside = path.join(temporaryDirectory, `outside-${location}`);
    await mkdir(outside);
    if (location === "project-root") {
      const linkedRoot = path.join(temporaryDirectory, "linked-project");
      await symlink(outside, linkedRoot);
      projectRoot = linkedRoot;
    } else if (location === "artifacts") {
      await symlink(outside, path.join(projectRoot, "artifacts"));
    } else {
      await mkdir(path.join(projectRoot, "artifacts"));
      await symlink(outside, path.join(projectRoot, "artifacts", "cleaned-leads"));
    }

    await expectCleaningError(execute(sourceFilePath, sourceFingerprint), "UNSAFE_PATH");
    expect(await readdir(outside)).toEqual([]);
  });

  it("rejects a configured project root beneath a symlinked ancestor", async () => {
    const sourceFilePath = await writeSource();
    const sourceFingerprint = sha256(await readFile(sourceFilePath));
    const realParent = path.join(temporaryDirectory, "real-parent");
    const realProject = path.join(realParent, "project");
    const linkedParent = path.join(temporaryDirectory, "linked-parent");
    await mkdir(realProject, { recursive: true });
    await symlink(realParent, linkedParent);
    projectRoot = path.join(linkedParent, "project");

    await expectCleaningError(execute(sourceFilePath, sourceFingerprint), "UNSAFE_PATH");

    expect(await readdir(realProject)).toEqual([]);
  });

  it("maps malformed processing to its typed error and preserves source, existing versions, unrelated files and temps", async () => {
    const sourceFilePath = await writeSource("lead_id,company_name,email\n1,Private Customer,x@example.com\nmalformed,row,extra,value");
    const before = await readFile(sourceFilePath);
    const sourceFingerprint = sha256(before);
    const outputRoot = path.join(projectRoot, "artifacts", "cleaned-leads");
    const existing = path.join(outputRoot, "20200101-000000");
    const otherTemp = path.join(outputRoot, ".tmp-cleaning-other");
    await mkdir(existing, { recursive: true });
    await mkdir(otherTemp);
    await writeFile(path.join(existing, "keep"), "version");
    await writeFile(path.join(outputRoot, "unrelated.txt"), "unrelated");

    await expectCleaningError(execute(sourceFilePath, sourceFingerprint), "INVALID_RULES");

    expect((await outputEntries()).sort()).toEqual([".tmp-cleaning-other", "20200101-000000", "unrelated.txt"]);
    await expect(readFile(sourceFilePath)).resolves.toEqual(before);
    await expect(readFile(path.join(existing, "keep"), "utf8")).resolves.toBe("version");
  });

  it("rejects invalid output validation and removes request-owned staging", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    vi.spyOn(validator, "validateDataContractCsvFile").mockResolvedValueOnce({
      ...validation(),
      ok: true,
      status: "invalid",
      missingRequiredFields: ["lead_id"],
    });

    await expectCleaningError(execute(sourceFilePath, sha256(before)), "OUTPUT_VALIDATION_FAILED");

    expect(await outputEntries()).toEqual([]);
    await expect(readFile(sourceFilePath)).resolves.toEqual(before);
  });

  it("maps output validation failures to OUTPUT_VALIDATION_FAILED and cleans staging", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    vi.spyOn(validator, "validateDataContractCsvFile").mockRejectedValueOnce(new Error("validator failed"));

    await expectCleaningError(execute(sourceFilePath, sha256(before)), "OUTPUT_VALIDATION_FAILED");

    expect(await outputEntries()).toEqual([]);
    await expect(readFile(sourceFilePath)).resolves.toEqual(before);
  });

  it.each(["UNSAFE_PATH", "WRITE_FAILED"] as const)(
    "preserves a typed %s validator failure",
    async (code) => {
      const sourceFilePath = await writeSource();
      const before = await readFile(sourceFilePath);
      await preparePreservedOutputState();
      vi.spyOn(validator, "validateDataContractCsvFile").mockRejectedValueOnce(
        new ForeignTradeCleaningError(code, "typed validator failure"),
      );

      await expectCleaningError(execute(sourceFilePath, sha256(before)), code);

      await expectPreservedFailureState(sourceFilePath, before);
    },
  );

  it("preserves a typed parser failure and cleans only request-owned state", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    await preparePreservedOutputState();
    vi.spyOn(cleaner, "writeForeignTradeCleanedCsv").mockRejectedValueOnce(
      new ForeignTradeCleaningError("INVALID_RULES", "The CSV structure is invalid"),
    );

    await expectCleaningError(execute(sourceFilePath, sha256(before)), "INVALID_RULES");

    await expectPreservedFailureState(sourceFilePath, before);
  });

  it.each([
    ["typed cleaner write", new ForeignTradeCleaningError("WRITE_FAILED", "typed writer failure")],
    ["raw cleaner write", new Error("raw writer failure")],
  ])("cleans only request state after %s failure", async (_name, failure) => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    await preparePreservedOutputState();
    vi.spyOn(cleaner, "writeForeignTradeCleanedCsv").mockRejectedValueOnce(failure);

    await expectCleaningError(execute(sourceFilePath, sha256(before)), "WRITE_FAILED");

    await expectPreservedFailureState(sourceFilePath, before);
  });

  it.each(["report.md", "manifest.json"])(
    "cleans only request state after %s write failure",
    async (basename) => {
      const sourceFilePath = await writeSource();
      const before = await readFile(sourceFilePath);
      await preparePreservedOutputState();
      fsFailureHooks.writeBasename = basename;

      const execution = execute(sourceFilePath, sha256(before));
      await execution.catch(() => undefined);
      expect(fsFailureHooks.writes).toContain(basename);
      await expectCleaningError(execution, "WRITE_FAILED");

      await expectPreservedFailureState(sourceFilePath, before);
    },
  );

  it("cleans request temp and reservation lock after rename failure", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    await preparePreservedOutputState();
    fsFailureHooks.failRename = true;

    const execution = execute(sourceFilePath, sha256(before));
    await execution.catch(() => undefined);
    expect(fsFailureHooks.renames).toBe(1);
    await expectCleaningError(execution, "WRITE_FAILED");

    await expectPreservedFailureState(sourceFilePath, before);
  });

  it("rejects a non-directory configured project root", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    projectRoot = path.join(temporaryDirectory, "project-file");
    await writeFile(projectRoot, "not a directory");

    await expectCleaningError(execute(sourceFilePath, sha256(before)), "UNSAFE_PATH");
    await expect(readFile(sourceFilePath)).resolves.toEqual(before);
  });

  it("samples the execution clock once", async () => {
    const sourceFilePath = await writeSource();
    const before = await readFile(sourceFilePath);
    const now = vi.fn(() => fixedTime);

    const result = await executeForeignTradeCleaningOutput({
      sourceFilePath,
      sourceValidationRecordId: "validation-record-1",
      expectedSourceFingerprint: sha256(before),
      rules: rules(),
      projectRoot,
      allowedRoots: [sourceRoot],
      now,
    });

    expect(now).toHaveBeenCalledTimes(1);
    expect(JSON.parse(await readFile(result.manifestFilePath, "utf8")).createdAt).toBe(fixedTime.toISOString());
    expect(result.validation.checkedAt).toBe(fixedTime.getTime());
  });
});
