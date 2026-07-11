import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import path from "node:path";

import {
  FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
  type ForeignTradeCleaningExecutionResult,
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
import { foreignTradeProjects } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import {
  inspectForeignTradeCsvSource,
  writeForeignTradeCleanedCsv,
} from "@/lib/server/foreign-trade-csv-cleaner";
import { validateDataContractCsvFile } from "@/lib/server/foreign-trade-data-contract-validator";

export type CleaningManifestV1 = {
  schemaVersion: 1;
  engineVersion: string;
  createdAt: string;
  source: {
    filePath: string;
    sha256: string;
    size: number;
    validationRecordId: string;
  };
  targetContractId: "cleaned-lead";
  rules: ForeignTradeCleaningRuleSet;
  counts: {
    inputRows: number;
    outputRows: number;
    duplicateRows: number;
    skippedDedupeRows: number;
    requiredEmptyCounts: Record<string, number>;
  };
  outputs: Array<{ relativePath: string; sha256: string; size: number }>;
  validation: {
    status: "valid" | "warning";
    missingRequiredFields: string[];
    extraHeaders: string[];
  };
  sourceModified: false;
};

const ENGINE_VERSION = "foreign-trade-cleaner/0.1.0";
const SOURCE_CHANGED_MESSAGE = "The source CSV changed before publication";
const UNSAFE_PATH_MESSAGE = "The cleaning output path is unsafe";
const WRITE_FAILED_MESSAGE = "The cleaning artifacts could not be written";
const OUTPUT_VALIDATION_FAILED_MESSAGE = "The cleaned CSV did not pass output validation";

function typedError(
  code: ConstructorParameters<typeof ForeignTradeCleaningError>[0],
  message: string,
) {
  return new ForeignTradeCleaningError(code, message);
}

function cloneRules(rules: ForeignTradeCleaningRuleSet): ForeignTradeCleaningRuleSet {
  return {
    fieldMappings: { ...rules.fieldMappings },
    trimValues: rules.trimValues,
    extraFieldMode: rules.extraFieldMode,
    dedupeEnabled: rules.dedupeEnabled,
    dedupeKeys: [...rules.dedupeKeys],
  };
}

function acceptedValidation(
  validation: DataContractValidationResult,
): asserts validation is DataContractValidationResult & { status: "valid" | "warning" } {
  if (validation.status !== "valid" && validation.status !== "warning") {
    throw typedError("OUTPUT_VALIDATION_FAILED", OUTPUT_VALIDATION_FAILED_MESSAGE);
  }
}

export function buildForeignTradeCleaningReport(input: {
  sourceFilePath: string;
  sourceFingerprint: string;
  preview: ForeignTradeCleaningPreview;
  validation: DataContractValidationResult;
}): string {
  const mappings = input.preview.mappedFields
    .map(({ target, source }) => `- \`${target}\` <- ${source === null ? "(empty)" : `\`${source}\``}`)
    .join("\n");
  const requiredEmptyCounts = Object.entries(input.preview.requiredEmptyCounts)
    .map(([field, count]) => `- \`${field}\`: ${count}`)
    .join("\n");
  const list = (values: readonly string[]) => values.length > 0
    ? values.map((value) => `\`${value}\``).join(", ")
    : "none";

  return [
    "# Foreign Trade Cleaning Report",
    "",
    "源文件未修改",
    "",
    `- Source path: \`${input.sourceFilePath}\``,
    `- Source SHA-256: \`${input.sourceFingerprint}\``,
    `- Target contract: \`${FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID}\``,
    `- Validation: \`${input.validation.status}\``,
    `- Missing required fields: ${list(input.validation.missingRequiredFields)}`,
    `- Extra headers: ${list(input.validation.extraHeaders)}`,
    "",
    "## Fields",
    "",
    mappings,
    "",
    `- Added fields: ${list(input.preview.addedFields)}`,
    `- Retained extra fields: ${list(input.preview.retainedExtraFields)}`,
    `- Removed extra fields: ${list(input.preview.removedExtraFields)}`,
    "",
    "## Rules and Counts",
    "",
    `- Trim values: ${input.preview.normalizedRules.trimValues}`,
    `- Extra field mode: \`${input.preview.normalizedRules.extraFieldMode}\``,
    `- Dedupe enabled: ${input.preview.normalizedRules.dedupeEnabled}`,
    `- Dedupe keys: ${list(input.preview.normalizedRules.dedupeKeys)}`,
    `- Input rows: ${input.preview.inputRowCount}`,
    `- Output rows: ${input.preview.outputRowCount}`,
    `- Duplicate rows: ${input.preview.duplicateRowCount}`,
    `- Rows skipped by dedupe: ${input.preview.skippedDedupeRowCount}`,
    "",
    "## Required Empty Counts",
    "",
    requiredEmptyCounts || "none",
    "",
  ].join("\n");
}

export function buildForeignTradeCleaningManifest(input: {
  createdAt: Date;
  sourceFilePath: string;
  sourceFingerprint: string;
  sourceSize: number;
  sourceValidationRecordId: string;
  preview: ForeignTradeCleaningPreview;
  outputs: Array<{ relativePath: string; sha256: string; size: number }>;
  validation: DataContractValidationResult;
}): CleaningManifestV1 {
  acceptedValidation(input.validation);
  const expectedOutputPaths = new Set(["cleaned-leads.csv", "report.md"]);
  const actualOutputPaths = new Set(input.outputs.map(({ relativePath }) => relativePath));
  const hasInvalidOutput = (
    input.outputs.length !== expectedOutputPaths.size ||
    actualOutputPaths.size !== expectedOutputPaths.size ||
    [...expectedOutputPaths].some((relativePath) => !actualOutputPaths.has(relativePath)) ||
    input.outputs.some(({ relativePath, sha256, size }) => (
      !expectedOutputPaths.has(relativePath) ||
      !/^[0-9a-f]{64}$/.test(sha256) ||
      !Number.isSafeInteger(size) ||
      size < 0
    ))
  );
  if (hasInvalidOutput) {
    throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
  }
  return {
    schemaVersion: 1,
    engineVersion: ENGINE_VERSION,
    createdAt: input.createdAt.toISOString(),
    source: {
      filePath: input.sourceFilePath,
      sha256: input.sourceFingerprint,
      size: input.sourceSize,
      validationRecordId: input.sourceValidationRecordId,
    },
    targetContractId: FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
    rules: cloneRules(input.preview.normalizedRules),
    counts: {
      inputRows: input.preview.inputRowCount,
      outputRows: input.preview.outputRowCount,
      duplicateRows: input.preview.duplicateRowCount,
      skippedDedupeRows: input.preview.skippedDedupeRowCount,
      requiredEmptyCounts: { ...input.preview.requiredEmptyCounts },
    },
    outputs: input.outputs.map((output) => ({ ...output })),
    validation: {
      status: input.validation.status,
      missingRequiredFields: [...input.validation.missingRequiredFields],
      extraHeaders: [...input.validation.extraHeaders],
    },
    sourceModified: false,
  };
}

function isInside(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (
    !relative.startsWith(`..${path.sep}`) &&
    relative !== ".." &&
    !path.isAbsolute(relative)
  );
}

async function canonicalProjectRoot(configuredRoot?: string) {
  const projectRoot = configuredRoot ?? foreignTradeProjects
    .find(({ id }) => id === "agentcore-os")
    ?.localPath;
  if (!projectRoot || !path.isAbsolute(projectRoot)) throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
  try {
    const resolvedRoot = path.resolve(projectRoot);
    const parsedRoot = path.parse(resolvedRoot);
    let componentPath = parsedRoot.root;
    const components = resolvedRoot.slice(parsedRoot.root.length).split(path.sep).filter(Boolean);
    const rootStat = await fs.lstat(componentPath);
    if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
      throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
    }
    for (const component of components) {
      componentPath = path.join(componentPath, component);
      const componentStat = await fs.lstat(componentPath);
      if (componentStat.isSymbolicLink() || !componentStat.isDirectory()) {
        throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
      }
    }
    return {
      path: resolvedRoot,
      canonicalPath: await fs.realpath(resolvedRoot),
    };
  } catch (error) {
    if (error instanceof ForeignTradeCleaningError) throw error;
    throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
  }
}

async function safeChildDirectory(canonicalRoot: string, parent: string, segment: string) {
  const target = path.join(parent, segment);
  try {
    try {
      await fs.mkdir(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const targetStat = await fs.lstat(target);
    if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
      throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
    }
    const canonical = await fs.realpath(target);
    if (!isInside(canonicalRoot, canonical)) throw typedError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
    return target;
  } catch (error) {
    if (error instanceof ForeignTradeCleaningError) throw error;
    throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
  }
}

function versionTimestamp(date: Date) {
  const digits = (value: number) => String(value).padStart(2, "0");
  return [
    date.getUTCFullYear(),
    digits(date.getUTCMonth() + 1),
    digits(date.getUTCDate()),
    "-",
    digits(date.getUTCHours()),
    digits(date.getUTCMinutes()),
    digits(date.getUTCSeconds()),
  ].join("");
}

function isCollision(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "EEXIST" || code === "ENOTEMPTY";
}

async function exists(target: string) {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function publishTempDirectory(outputRoot: string, tempDirectory: string, createdAt: Date) {
  const timestamp = versionTimestamp(createdAt);
  for (let suffix = 1; ; suffix += 1) {
    const name = suffix === 1 ? timestamp : `${timestamp}-${suffix}`;
    const candidate = path.join(outputRoot, name);
    const lockPath = path.join(outputRoot, `.${name}.lock`);
    let lock: fs.FileHandle | undefined;
    try {
      try {
        lock = await fs.open(lockPath, "wx");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "EEXIST") continue;
        throw error;
      }
      if (await exists(candidate)) continue;
      try {
        await fs.rename(tempDirectory, candidate);
        return candidate;
      } catch (error) {
        if (isCollision(error)) continue;
        throw error;
      }
    } finally {
      await lock?.close().catch(() => undefined);
      if (lock) await fs.unlink(lockPath).catch(() => undefined);
    }
  }
}

async function cleanupOwnedTemp(outputRoot: string, tempDirectory: string | undefined) {
  if (!tempDirectory) return;
  if (
    path.dirname(tempDirectory) !== outputRoot ||
    !path.basename(tempDirectory).startsWith(".tmp-cleaning-")
  ) return;
  await fs.rm(tempDirectory, { recursive: true, force: true }).catch(() => undefined);
}

function mapExecutionError(error: unknown) {
  if (error instanceof ForeignTradeCleaningError) return error;
  return typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
}

export async function executeForeignTradeCleaningOutput(input: {
  sourceFilePath: string;
  sourceValidationRecordId: string;
  expectedSourceFingerprint: string;
  rules: ForeignTradeCleaningRuleSet;
  projectRoot?: string;
  allowedRoots?: string[];
  now?: () => Date;
}): Promise<ForeignTradeCleaningExecutionResult> {
  let outputRoot: string | undefined;
  let tempDirectory: string | undefined;
  try {
    const inspected = await inspectForeignTradeCsvSource({
      sourceFilePath: input.sourceFilePath,
      allowedRoots: input.allowedRoots,
    });
    if (inspected.sha256 !== input.expectedSourceFingerprint) {
      throw typedError("INPUT_CHANGED", SOURCE_CHANGED_MESSAGE);
    }
    const createdAt = (input.now ?? (() => new Date()))();

    const projectRoot = await canonicalProjectRoot(input.projectRoot);
    const artifactsRoot = await safeChildDirectory(projectRoot.canonicalPath, projectRoot.path, "artifacts");
    outputRoot = await safeChildDirectory(projectRoot.canonicalPath, artifactsRoot, "cleaned-leads");
    tempDirectory = await fs.mkdtemp(path.join(outputRoot, ".tmp-cleaning-"));
    const csvStagingPath = path.join(tempDirectory, "cleaned-leads.csv");

    const written = await writeForeignTradeCleanedCsv({
      sourceFilePath: input.sourceFilePath,
      destinationFilePath: csvStagingPath,
      rules: input.rules,
      allowedRoots: input.allowedRoots,
    });
    if (written.processedSourceFingerprint !== input.expectedSourceFingerprint) {
      throw typedError("INPUT_CHANGED", SOURCE_CHANGED_MESSAGE);
    }

    let validation: DataContractValidationResult;
    try {
      validation = await validateDataContractCsvFile({
        contractId: FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
        filePath: csvStagingPath,
        allowedRoots: [tempDirectory],
        now: () => createdAt.getTime(),
      });
      acceptedValidation(validation);
    } catch (error) {
      if (error instanceof ForeignTradeCleaningError) throw error;
      throw typedError("OUTPUT_VALIDATION_FAILED", OUTPUT_VALIDATION_FAILED_MESSAGE);
    }

    const report = buildForeignTradeCleaningReport({
      sourceFilePath: inspected.safeFilePath,
      sourceFingerprint: inspected.sha256,
      preview: written.preview,
      validation,
    });
    const reportBytes = Buffer.from(report, "utf8");
    const reportPath = path.join(tempDirectory, "report.md");
    await fs.writeFile(reportPath, reportBytes, { flag: "wx" });

    const manifest = buildForeignTradeCleaningManifest({
      createdAt,
      sourceFilePath: inspected.safeFilePath,
      sourceFingerprint: inspected.sha256,
      sourceSize: inspected.size,
      sourceValidationRecordId: input.sourceValidationRecordId,
      preview: written.preview,
      outputs: [
        {
          relativePath: "cleaned-leads.csv",
          sha256: written.outputFingerprint,
          size: written.outputSize,
        },
        {
          relativePath: "report.md",
          sha256: createHash("sha256").update(reportBytes).digest("hex"),
          size: reportBytes.length,
        },
      ],
      validation,
    });
    await fs.writeFile(
      path.join(tempDirectory, "manifest.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
      { flag: "wx" },
    );

    const finalDirectory = await publishTempDirectory(outputRoot, tempDirectory, createdAt);
    tempDirectory = undefined;
    const csvFilePath = path.join(finalDirectory, "cleaned-leads.csv");
    const finalValidation = { ...validation, filePath: csvFilePath };
    return {
      outputDirectory: finalDirectory,
      csvFilePath,
      reportFilePath: path.join(finalDirectory, "report.md"),
      manifestFilePath: path.join(finalDirectory, "manifest.json"),
      sourceFingerprint: inspected.sha256,
      outputFingerprint: written.outputFingerprint,
      inputRowCount: written.preview.inputRowCount,
      outputRowCount: written.preview.outputRowCount,
      duplicateRowCount: written.preview.duplicateRowCount,
      validation: finalValidation,
    };
  } catch (error) {
    throw mapExecutionError(error);
  } finally {
    if (outputRoot) await cleanupOwnedTemp(outputRoot, tempDirectory);
  }
}
