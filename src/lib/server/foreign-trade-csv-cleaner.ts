import { createHash } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { parse } from "csv-parse";
import { stringify } from "csv-stringify";

import {
  FOREIGN_TRADE_CLEANING_MAX_BYTES,
  FOREIGN_TRADE_CLEANING_MAX_ROWS,
  FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
  validateForeignTradeCleaningRules,
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import { openSafeForeignTradeLocalFile } from "@/lib/server/foreign-trade-local-path";

export type PreviewForeignTradeCsvCleaningInput = {
  sourceFilePath: string;
  rules: ForeignTradeCleaningRuleSet;
  allowedRoots?: string[];
  maxBytes?: number;
  maxRows?: number;
};

export type WriteForeignTradeCleanedCsvResult = {
  preview: ForeignTradeCleaningPreview;
  processedSourceFingerprint: string;
  outputFingerprint: string;
  outputSize: number;
};

const targetContract = dataContracts.find(
  ({ id }) => id === FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
);

if (!targetContract) {
  throw new Error(`Missing data contract: ${FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID}`);
}

const TARGET_FIELDS = targetContract.fields.map(({ key }) => key);
const TARGET_FIELD_SET = new Set(TARGET_FIELDS);
const REQUIRED_FIELDS = targetContract.fields.filter(({ required }) => required).map(({ key }) => key);

const INVALID_CSV_MESSAGE = "The CSV structure is invalid";
const INVALID_RULES_MESSAGE = "The cleaning rules are invalid for this CSV structure";
const INVALID_FILE_TYPE_MESSAGE = "The source file must be a CSV file";
const INVALID_LIMITS_MESSAGE = "The CSV processing limits are invalid";
const UNSUPPORTED_ENCODING_MESSAGE = "The CSV source must use valid UTF-8 encoding";
const FILE_TOO_LARGE_MESSAGE = "The CSV source exceeds the permitted size";
const ROW_LIMIT_MESSAGE = "The CSV source exceeds the permitted row limit";
const WRITE_FAILED_MESSAGE = "The cleaned CSV could not be written";

type ProcessingLimits = {
  maxBytes: number;
  maxRows: number;
};

type RowProcessorCallbacks = {
  onHeaders?: (headers: string[]) => Promise<void> | void;
  onRow?: (row: string[]) => Promise<void> | void;
};

type DedupeTrieNode = {
  children: Map<string, DedupeTrieNode>;
  terminal: boolean;
};

function typedError(code: ConstructorParameters<typeof ForeignTradeCleaningError>[0], message: string) {
  return new ForeignTradeCleaningError(code, message);
}

function requireCsvPath(filePath: string) {
  if (typeof filePath !== "string" || path.extname(filePath).toLowerCase() !== ".csv") {
    throw typedError("INVALID_RULES", INVALID_FILE_TYPE_MESSAGE);
  }
}

function positiveIntegerLimit(value: number | undefined, fallback: number) {
  const normalized = value ?? fallback;
  if (!Number.isSafeInteger(normalized) || normalized <= 0) {
    throw typedError("INVALID_RULES", INVALID_LIMITS_MESSAGE);
  }
  return normalized;
}

function normalizeLimits(input: { maxBytes?: number; maxRows?: number }): ProcessingLimits {
  return {
    maxBytes: positiveIntegerLimit(input.maxBytes, FOREIGN_TRADE_CLEANING_MAX_BYTES),
    maxRows: positiveIntegerLimit(input.maxRows, FOREIGN_TRADE_CLEANING_MAX_ROWS),
  };
}

function mapReadError(error: unknown): ForeignTradeCleaningError {
  if (error instanceof ForeignTradeCleaningError) return error;
  return typedError("INVALID_RULES", INVALID_CSV_MESSAGE);
}

function decodeUtf8(decoder: TextDecoder, chunk?: Uint8Array, stream = false) {
  try {
    return chunk ? decoder.decode(chunk, { stream }) : decoder.decode();
  } catch {
    throw typedError("UNSUPPORTED_ENCODING", UNSUPPORTED_ENCODING_MESSAGE);
  }
}

async function* decodedUtf8Chunks(
  source: Readable,
  maxBytes: number,
  hash: ReturnType<typeof createHash>,
  state: { bytesRead: number },
) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for await (const rawChunk of source) {
      const chunk = Buffer.isBuffer(rawChunk) ? rawChunk : Buffer.from(rawChunk as Uint8Array);
      state.bytesRead += chunk.length;
      if (state.bytesRead > maxBytes) throw typedError("FILE_TOO_LARGE", FILE_TOO_LARGE_MESSAGE);
      hash.update(chunk);
      const decoded = decodeUtf8(decoder, chunk, true);
      if (decoded) yield decoded;
    }
    const finalChunk = decodeUtf8(decoder);
    if (finalChunk) yield finalChunk;
  } catch (error) {
    source.destroy();
    throw mapReadError(error);
  }
}

function validateHeaders(record: unknown): string[] {
  if (!Array.isArray(record) || record.length === 0 || record.some((header) => typeof header !== "string")) {
    throw typedError("INVALID_RULES", INVALID_CSV_MESSAGE);
  }
  const headers = record as string[];
  if (headers.some((header) => header.trim() === "") || new Set(headers).size !== headers.length) {
    throw typedError("INVALID_RULES", INVALID_CSV_MESSAGE);
  }
  return headers;
}

function buildWarnings(
  requiredEmptyCounts: Record<string, number>,
  skippedDedupeRowCount: number,
  retainedExtraFields: string[],
) {
  const warnings: ForeignTradeCleaningPreview["warnings"] = [];
  if (Object.values(requiredEmptyCounts).some((count) => count > 0)) {
    warnings.push({
      code: "REQUIRED_VALUES_EMPTY",
      message: "Some output rows have empty values in required target fields.",
    });
  }
  if (skippedDedupeRowCount > 0) {
    warnings.push({
      code: "EMPTY_DEDUPE_KEYS",
      message: "Some output rows were not deduplicated because a dedupe key was empty.",
    });
  }
  if (retainedExtraFields.length > 0) {
    warnings.push({
      code: "EXTRA_FIELDS_RETAINED",
      message: "Source fields outside the target contract were retained.",
    });
  }
  return warnings;
}

function createDedupeTrieNode(): DedupeTrieNode {
  return { children: new Map(), terminal: false };
}

function isDuplicateTuple(root: DedupeTrieNode, values: string[]) {
  let node = root;
  for (const value of values) {
    let child = node.children.get(value);
    if (!child) {
      child = createDedupeTrieNode();
      node.children.set(value, child);
    }
    node = child;
  }
  if (node.terminal) return true;
  node.terminal = true;
  return false;
}

async function invokeWriterCallback(
  callback: ((values: string[]) => Promise<void> | void) | undefined,
  values: string[],
) {
  if (!callback) return;
  try {
    await callback(values);
  } catch (error) {
    if (error instanceof ForeignTradeCleaningError) throw error;
    throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
  }
}

async function processForeignTradeCsv(
  input: PreviewForeignTradeCsvCleaningInput,
  callbacks: RowProcessorCallbacks = {},
): Promise<ForeignTradeCleaningPreview> {
  requireCsvPath(input.sourceFilePath);
  const limits = normalizeLimits(input);
  const opened = await openSafeForeignTradeLocalFile(input.sourceFilePath, input.allowedRoots);
  const hash = createHash("sha256");
  const byteState = { bytesRead: 0 };
  let sourceStream: Readable | undefined;

  try {
    const preflight = await opened.fileHandle.stat();
    if (preflight.size > limits.maxBytes) {
      throw typedError("FILE_TOO_LARGE", FILE_TOO_LARGE_MESSAGE);
    }

    sourceStream = opened.fileHandle.createReadStream({ autoClose: false });
    const decodedSource = Readable.from(decodedUtf8Chunks(sourceStream, limits.maxBytes, hash, byteState));
    const parser = decodedSource.pipe(parse({
      bom: true,
      columns: false,
      delimiter: ",",
      relax_column_count: false,
      skip_empty_lines: true,
    }));
    decodedSource.on("error", (error) => parser.destroy(error));

    let headers: string[] | undefined;
    let normalizedRules: ForeignTradeCleaningRuleSet | undefined;
    let sourceIndexes = new Map<string, number>();
    let retainedExtraFields: string[] = [];
    let removedExtraFields: string[] = [];
    let inputRowCount = 0;
    let outputRowCount = 0;
    let duplicateRowCount = 0;
    let skippedDedupeRowCount = 0;
    const requiredEmptyCounts = Object.fromEntries(REQUIRED_FIELDS.map((field) => [field, 0]));
    const dedupeTrie = createDedupeTrieNode();

    try {
      for await (const parsedRecord of parser) {
        if (!headers) {
          headers = validateHeaders(parsedRecord);
          sourceIndexes = new Map(headers.map((header, index) => [header, index]));
          const validation = validateForeignTradeCleaningRules(input.rules, headers);
          if (!validation.ok) throw typedError("INVALID_RULES", INVALID_RULES_MESSAGE);
          normalizedRules = validation.rules;

          const extraFields = headers.filter((header) => !TARGET_FIELD_SET.has(header));
          retainedExtraFields = normalizedRules.extraFieldMode === "retain" ? extraFields : [];
          removedExtraFields = normalizedRules.extraFieldMode === "remove" ? extraFields : [];
          await invokeWriterCallback(callbacks.onHeaders, [...TARGET_FIELDS, ...retainedExtraFields]);
          continue;
        }

        inputRowCount += 1;
        if (inputRowCount > limits.maxRows) {
          throw typedError("ROW_LIMIT_EXCEEDED", ROW_LIMIT_MESSAGE);
        }
        if (!Array.isArray(parsedRecord) || parsedRecord.length !== headers.length) {
          throw typedError("INVALID_RULES", INVALID_CSV_MESSAGE);
        }

        const record = parsedRecord as string[];
        const targetValues = Object.fromEntries(TARGET_FIELDS.map((target) => {
          const sourceHeader = normalizedRules!.fieldMappings[target];
          const sourceValue = sourceHeader === null ? "" : record[sourceIndexes.get(sourceHeader)!];
          return [target, normalizedRules!.trimValues ? sourceValue.trim() : sourceValue];
        })) as Record<string, string>;

        if (normalizedRules!.dedupeEnabled) {
          const dedupeValues = normalizedRules!.dedupeKeys.map((key) => targetValues[key]);
          if (dedupeValues.some((value) => value === "")) {
            skippedDedupeRowCount += 1;
          } else if (isDuplicateTuple(dedupeTrie, dedupeValues)) {
            duplicateRowCount += 1;
            continue;
          }
        }

        for (const requiredField of REQUIRED_FIELDS) {
          if (targetValues[requiredField] === "") requiredEmptyCounts[requiredField] += 1;
        }
        const extraValues = retainedExtraFields.map((header) => {
          const value = record[sourceIndexes.get(header)!];
          return normalizedRules!.trimValues ? value.trim() : value;
        });
        await invokeWriterCallback(
          callbacks.onRow,
          [...TARGET_FIELDS.map((target) => targetValues[target]), ...extraValues],
        );
        outputRowCount += 1;
      }
    } catch (error) {
      parser.destroy();
      decodedSource.destroy();
      throw mapReadError(error);
    }

    if (!headers || !normalizedRules) throw typedError("INVALID_RULES", INVALID_CSV_MESSAGE);

    return {
      sourceFingerprint: hash.digest("hex"),
      sourceSize: byteState.bytesRead,
      inputRowCount,
      outputRowCount,
      duplicateRowCount,
      skippedDedupeRowCount,
      addedFields: TARGET_FIELDS.filter((target) => normalizedRules.fieldMappings[target] === null),
      mappedFields: TARGET_FIELDS.map((target) => ({
        target,
        source: normalizedRules.fieldMappings[target],
      })),
      retainedExtraFields,
      removedExtraFields,
      requiredEmptyCounts,
      normalizedRules,
      warnings: buildWarnings(requiredEmptyCounts, skippedDedupeRowCount, retainedExtraFields),
    };
  } finally {
    sourceStream?.destroy();
    await opened.fileHandle.close().catch(() => undefined);
  }
}

export async function inspectForeignTradeCsvSource(input: {
  sourceFilePath: string;
  allowedRoots?: string[];
  maxBytes?: number;
}): Promise<{ safeFilePath: string; size: number; sha256: string }> {
  requireCsvPath(input.sourceFilePath);
  const maxBytes = positiveIntegerLimit(input.maxBytes, FOREIGN_TRADE_CLEANING_MAX_BYTES);
  const opened = await openSafeForeignTradeLocalFile(input.sourceFilePath, input.allowedRoots);
  const hash = createHash("sha256");
  const state = { bytesRead: 0 };
  let sourceStream: Readable | undefined;

  try {
    const preflight = await opened.fileHandle.stat();
    if (preflight.size > maxBytes) throw typedError("FILE_TOO_LARGE", FILE_TOO_LARGE_MESSAGE);
    sourceStream = opened.fileHandle.createReadStream({ autoClose: false });
    for await (const _chunk of decodedUtf8Chunks(sourceStream, maxBytes, hash, state)) {
      // Decoding and hashing happen in decodedUtf8Chunks; inspection retains no content.
    }
    return {
      safeFilePath: opened.safeFilePath,
      size: state.bytesRead,
      sha256: hash.digest("hex"),
    };
  } finally {
    sourceStream?.destroy();
    await opened.fileHandle.close().catch(() => undefined);
  }
}

export async function previewForeignTradeCsvCleaning(
  input: PreviewForeignTradeCsvCleaningInput,
): Promise<ForeignTradeCleaningPreview> {
  return processForeignTradeCsv(input);
}

/**
 * Writes to a caller-provided, request-owned staging path. A failed write may
 * leave a partial destination file; the caller owns removal of its staging
 * directory after either success or failure.
 */
export async function writeForeignTradeCleanedCsv(input: {
  sourceFilePath: string;
  destinationFilePath: string;
  rules: ForeignTradeCleaningRuleSet;
  allowedRoots?: string[];
  maxBytes?: number;
  maxRows?: number;
}): Promise<WriteForeignTradeCleanedCsvResult> {
  let stringifier: ReturnType<typeof stringify> | undefined;
  let outputPipeline: Promise<void> | undefined;
  let outputFailure: unknown;
  const outputHash = createHash("sha256");
  let outputSize = 0;

  const startOutput = async (headers: string[]) => {
    stringifier = stringify({ delimiter: ",", record_delimiter: "\n" });
    const outputCounter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        outputHash.update(chunk);
        outputSize += chunk.length;
        callback(null, chunk);
      },
    });
    const destination = createWriteStream(input.destinationFilePath, { flags: "wx" });
    outputPipeline = pipeline(stringifier, outputCounter, destination).catch((error) => {
      outputFailure = error;
      throw error;
    });
    outputPipeline.catch(() => undefined);
    await writeRecord(headers);
  };

  const writeRecord = async (record: string[]) => {
    if (!stringifier || outputFailure) throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
    if (!stringifier.write(record)) {
      await Promise.race([
        once(stringifier, "drain"),
        outputPipeline!.then(
          () => { throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE); },
          () => { throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE); },
        ),
      ]);
    }
  };

  try {
    const preview = await processForeignTradeCsv(input, {
      onHeaders: startOutput,
      onRow: writeRecord,
    });
    if (!stringifier || !outputPipeline) throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
    stringifier.end();
    await outputPipeline;
    return {
      preview,
      processedSourceFingerprint: preview.sourceFingerprint,
      outputFingerprint: outputHash.digest("hex"),
      outputSize,
    };
  } catch (error) {
    stringifier?.destroy();
    await outputPipeline?.catch(() => undefined);
    if (error instanceof ForeignTradeCleaningError && error.code !== "WRITE_FAILED") throw error;
    throw typedError("WRITE_FAILED", WRITE_FAILED_MESSAGE);
  }
}
