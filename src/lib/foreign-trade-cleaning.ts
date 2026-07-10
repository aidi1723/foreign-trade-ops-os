import {
  isDataContractValidationResult,
  type DataContractValidationResult,
} from "@/lib/foreign-trade-data-contract-validation";
import { dataContracts } from "@/lib/foreign-trade-workflows";

export const FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID = "cleaned-lead" as const;
export const FOREIGN_TRADE_CLEANING_MAX_BYTES = 25 * 1024 * 1024;
export const FOREIGN_TRADE_CLEANING_MAX_ROWS = 100_000;

export type ForeignTradeCleaningErrorCode =
  | "INPUT_CHANGED"
  | "INVALID_RULES"
  | "UNSUPPORTED_ENCODING"
  | "FILE_TOO_LARGE"
  | "ROW_LIMIT_EXCEEDED"
  | "UNSAFE_PATH"
  | "WRITE_FAILED"
  | "OUTPUT_VALIDATION_FAILED";

export type ForeignTradeCleaningRuleSet = {
  fieldMappings: Record<string, string | null>;
  trimValues: boolean;
  extraFieldMode: "retain" | "remove";
  dedupeEnabled: boolean;
  dedupeKeys: string[];
};

export type ForeignTradeCleaningWarningCode =
  | "REQUIRED_VALUES_EMPTY"
  | "EMPTY_DEDUPE_KEYS"
  | "EXTRA_FIELDS_RETAINED";

export type ForeignTradeCleaningWarning = {
  code: ForeignTradeCleaningWarningCode;
  message: string;
};

export type ForeignTradeCleaningPreview = {
  sourceFingerprint: string;
  sourceSize: number;
  inputRowCount: number;
  outputRowCount: number;
  duplicateRowCount: number;
  skippedDedupeRowCount: number;
  addedFields: string[];
  mappedFields: Array<{ target: string; source: string | null }>;
  retainedExtraFields: string[];
  removedExtraFields: string[];
  requiredEmptyCounts: Record<string, number>;
  normalizedRules: ForeignTradeCleaningRuleSet;
  warnings: ForeignTradeCleaningWarning[];
};

export type ForeignTradeCleaningExecutionResult = {
  outputDirectory: string;
  csvFilePath: string;
  reportFilePath: string;
  manifestFilePath: string;
  sourceFingerprint: string;
  outputFingerprint: string;
  inputRowCount: number;
  outputRowCount: number;
  duplicateRowCount: number;
  validation: DataContractValidationResult;
};

export type ForeignTradeCleaningApiError = {
  ok: false;
  error: {
    code: ForeignTradeCleaningErrorCode;
    message: string;
  };
};

export type ForeignTradeCleaningRuleValidationResult =
  | { ok: true; rules: ForeignTradeCleaningRuleSet }
  | { ok: false; errors: string[] };

const targetContract = dataContracts.find(
  (contract) => contract.id === FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
);

if (!targetContract) {
  throw new Error(`Missing data contract: ${FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID}`);
}

const TARGET_KEYS = targetContract.fields.map((field) => field.key);
const TARGET_KEY_SET = new Set(TARGET_KEYS);
const WARNING_CODE_SET = new Set<ForeignTradeCleaningWarningCode>([
  "REQUIRED_VALUES_EMPTY",
  "EMPTY_DEDUPE_KEYS",
  "EXTRA_FIELDS_RETAINED",
]);

function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === "object" && !Array.isArray(input);
}

function hasExactKeys(input: Record<string, unknown>, keys: readonly string[]): boolean {
  const actualKeys = Object.keys(input);
  return actualKeys.length === keys.length && keys.every((key) => Object.hasOwn(input, key));
}

function isStringArray(input: unknown): input is string[] {
  return Array.isArray(input) && input.every((item) => typeof item === "string");
}

function isNonNegativeFiniteNumber(input: unknown): input is number {
  return typeof input === "number" && Number.isFinite(input) && input >= 0;
}

function isRuleSetShape(input: unknown): input is ForeignTradeCleaningRuleSet {
  if (!isRecord(input) || !hasExactKeys(input, [
    "fieldMappings",
    "trimValues",
    "extraFieldMode",
    "dedupeEnabled",
    "dedupeKeys",
  ])) return false;
  if (!isRecord(input.fieldMappings) || !hasExactKeys(input.fieldMappings, TARGET_KEYS)) return false;
  if (!Object.values(input.fieldMappings).every((source) => source === null || typeof source === "string")) {
    return false;
  }
  return (
    typeof input.trimValues === "boolean" &&
    (input.extraFieldMode === "retain" || input.extraFieldMode === "remove") &&
    typeof input.dedupeEnabled === "boolean" &&
    isStringArray(input.dedupeKeys) &&
    input.dedupeKeys.every((key) => TARGET_KEY_SET.has(key)) &&
    (!input.dedupeEnabled || input.dedupeKeys.length > 0)
  );
}

export function buildDefaultForeignTradeCleaningRules(
  sourceHeaders: readonly string[],
): ForeignTradeCleaningRuleSet {
  const caseInsensitiveHeaders = new Map<string, string>();
  for (const header of sourceHeaders) {
    const normalizedHeader = header.toLocaleLowerCase();
    if (!caseInsensitiveHeaders.has(normalizedHeader)) {
      caseInsensitiveHeaders.set(normalizedHeader, header);
    }
  }

  return {
    fieldMappings: Object.fromEntries(
      TARGET_KEYS.map((target) => [
        target,
        sourceHeaders.includes(target) ? target : (caseInsensitiveHeaders.get(target.toLocaleLowerCase()) ?? null),
      ]),
    ),
    trimValues: true,
    extraFieldMode: "retain",
    dedupeEnabled: false,
    dedupeKeys: [],
  };
}

export function validateForeignTradeCleaningRules(
  input: unknown,
  sourceHeaders: readonly string[],
): ForeignTradeCleaningRuleValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) return { ok: false, errors: ["Rules must be an object."] };

  const fieldMappings = input.fieldMappings;
  if (!isRecord(fieldMappings)) {
    errors.push("fieldMappings must be an object.");
  } else {
    const mappingKeys = Object.keys(fieldMappings);
    for (const target of TARGET_KEYS) {
      if (!Object.hasOwn(fieldMappings, target)) errors.push(`fieldMappings is missing target field: ${target}.`);
    }
    for (const target of mappingKeys) {
      if (!TARGET_KEY_SET.has(target)) errors.push(`fieldMappings contains unknown target field: ${target}.`);
    }
    const sourceHeaderSet = new Set(sourceHeaders);
    for (const [target, source] of Object.entries(fieldMappings)) {
      if (source !== null && typeof source !== "string") {
        errors.push(`Mapping for ${target} must be a source header or null.`);
      } else if (typeof source === "string" && !sourceHeaderSet.has(source)) {
        errors.push(`Mapping for ${target} references missing source header: ${source}.`);
      }
    }
  }

  if (typeof input.trimValues !== "boolean") errors.push("trimValues must be a boolean.");
  if (input.extraFieldMode !== "retain" && input.extraFieldMode !== "remove") {
    errors.push('extraFieldMode must be "retain" or "remove".');
  }
  if (typeof input.dedupeEnabled !== "boolean") errors.push("dedupeEnabled must be a boolean.");

  const dedupeKeys = input.dedupeKeys;
  if (!isStringArray(dedupeKeys)) {
    errors.push("dedupeKeys must be an array of target field names.");
  } else {
    for (const key of dedupeKeys) {
      if (!TARGET_KEY_SET.has(key)) errors.push(`dedupeKeys contains unknown target field: ${key}.`);
    }
    if (input.dedupeEnabled === true && dedupeKeys.length === 0) {
      errors.push("At least one dedupe key is required when dedupe is enabled.");
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    rules: {
      fieldMappings: Object.fromEntries(
        TARGET_KEYS.map((target) => [target, (fieldMappings as Record<string, string | null>)[target]]),
      ),
      trimValues: input.trimValues as boolean,
      extraFieldMode: input.extraFieldMode as "retain" | "remove",
      dedupeEnabled: input.dedupeEnabled as boolean,
      dedupeKeys: [...new Set(dedupeKeys as string[])],
    },
  };
}

export function isForeignTradeCleaningPreview(input: unknown): input is ForeignTradeCleaningPreview {
  if (!isRecord(input) || !hasExactKeys(input, [
    "sourceFingerprint",
    "sourceSize",
    "inputRowCount",
    "outputRowCount",
    "duplicateRowCount",
    "skippedDedupeRowCount",
    "addedFields",
    "mappedFields",
    "retainedExtraFields",
    "removedExtraFields",
    "requiredEmptyCounts",
    "normalizedRules",
    "warnings",
  ])) return false;

  return (
    typeof input.sourceFingerprint === "string" &&
    isNonNegativeFiniteNumber(input.sourceSize) &&
    isNonNegativeFiniteNumber(input.inputRowCount) &&
    isNonNegativeFiniteNumber(input.outputRowCount) &&
    isNonNegativeFiniteNumber(input.duplicateRowCount) &&
    isNonNegativeFiniteNumber(input.skippedDedupeRowCount) &&
    isStringArray(input.addedFields) &&
    Array.isArray(input.mappedFields) &&
    input.mappedFields.every((mapping) =>
      isRecord(mapping) &&
      hasExactKeys(mapping, ["target", "source"]) &&
      typeof mapping.target === "string" &&
      (mapping.source === null || typeof mapping.source === "string")
    ) &&
    isStringArray(input.retainedExtraFields) &&
    isStringArray(input.removedExtraFields) &&
    isRecord(input.requiredEmptyCounts) &&
    Object.values(input.requiredEmptyCounts).every(isNonNegativeFiniteNumber) &&
    isRuleSetShape(input.normalizedRules) &&
    Array.isArray(input.warnings) &&
    input.warnings.every((warning) =>
      isRecord(warning) &&
      hasExactKeys(warning, ["code", "message"]) &&
      typeof warning.code === "string" &&
      WARNING_CODE_SET.has(warning.code as ForeignTradeCleaningWarningCode) &&
      typeof warning.message === "string"
    )
  );
}

export function isForeignTradeCleaningExecutionResult(
  input: unknown,
): input is ForeignTradeCleaningExecutionResult {
  if (!isRecord(input) || !hasExactKeys(input, [
    "outputDirectory",
    "csvFilePath",
    "reportFilePath",
    "manifestFilePath",
    "sourceFingerprint",
    "outputFingerprint",
    "inputRowCount",
    "outputRowCount",
    "duplicateRowCount",
    "validation",
  ])) return false;

  return (
    typeof input.outputDirectory === "string" &&
    typeof input.csvFilePath === "string" &&
    typeof input.reportFilePath === "string" &&
    typeof input.manifestFilePath === "string" &&
    typeof input.sourceFingerprint === "string" &&
    typeof input.outputFingerprint === "string" &&
    isNonNegativeFiniteNumber(input.inputRowCount) &&
    isNonNegativeFiniteNumber(input.outputRowCount) &&
    isNonNegativeFiniteNumber(input.duplicateRowCount) &&
    isDataContractValidationResult(input.validation)
  );
}
