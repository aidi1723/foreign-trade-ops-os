import {
  FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
  validateForeignTradeCleaningRules,
  type ForeignTradeCleaningExecutionResult,
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import type { ForeignTradeValidationRecord } from "@/lib/foreign-trade-validation-records";
import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import { executeForeignTradeCleaningOutput } from "@/lib/server/foreign-trade-cleaning-output";
import { previewForeignTradeCsvCleaning } from "@/lib/server/foreign-trade-csv-cleaner";
import { listForeignTradeValidationRecordStoreSnapshot } from "@/lib/server/foreign-trade-validation-record-store";

const INVALID_RULES_MESSAGE = "The cleaning request or rules are invalid";
const INPUT_CHANGED_MESSAGE = "The selected validation record no longer matches the source file";
const WRITE_FAILED_MESSAGE = "The cleaning operation could not be completed";
const FORMAL_STATUSES = new Set(["valid", "warning", "invalid"]);
const SOURCE_CONTRACTS = new Set(["lead", "cleaned-lead"]);
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const RULE_KEYS = ["fieldMappings", "trimValues", "extraFieldMode", "dedupeEnabled", "dedupeKeys"];
const TARGET_KEYS = dataContracts.find(
  ({ id }) => id === FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
)?.fields.map(({ key }) => key) ?? [];
const TARGET_KEY_SET = new Set(TARGET_KEYS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

export function isForeignTradeCleaningRuleSetStructure(
  value: unknown,
): value is ForeignTradeCleaningRuleSet {
  if (!isRecord(value) || !hasExactKeys(value, RULE_KEYS) || !isRecord(value.fieldMappings)) {
    return false;
  }
  if (!hasExactKeys(value.fieldMappings, TARGET_KEYS) ||
    !Object.values(value.fieldMappings).every((mapping) => mapping === null || typeof mapping === "string") ||
    typeof value.trimValues !== "boolean" ||
    (value.extraFieldMode !== "retain" && value.extraFieldMode !== "remove") ||
    typeof value.dedupeEnabled !== "boolean" ||
    !Array.isArray(value.dedupeKeys) ||
    !value.dedupeKeys.every((key) => typeof key === "string" && TARGET_KEY_SET.has(key)) ||
    new Set(value.dedupeKeys).size !== value.dedupeKeys.length) {
    return false;
  }
  return !value.dedupeEnabled || value.dedupeKeys.length > 0;
}

function error(code: ConstructorParameters<typeof ForeignTradeCleaningError>[0], message: string) {
  return new ForeignTradeCleaningError(code, message);
}

function isEligibleRecord(record: ForeignTradeValidationRecord) {
  return (
    SOURCE_CONTRACTS.has(record.contractId) &&
    FORMAL_STATUSES.has(record.status) &&
    record.filePath.trim() !== "" &&
    record.headers.length > 0 &&
    record.headers.every((header) => header.trim() !== "") &&
    (record.missingRequiredFields.length > 0 || record.extraHeaders.length > 0)
  );
}

async function prepare(input: {
  sourceValidationRecordId: string;
  sourceFilePath: string;
  targetContractId: "cleaned-lead";
  rules: ForeignTradeCleaningRuleSet;
}) {
  if (input.targetContractId !== FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID) {
    throw error("INVALID_RULES", INVALID_RULES_MESSAGE);
  }

  const snapshot = await listForeignTradeValidationRecordStoreSnapshot();
  const record = snapshot.validationRecords.find(({ id }) => id === input.sourceValidationRecordId);
  if (!record || !isEligibleRecord(record)) {
    throw error("INVALID_RULES", INVALID_RULES_MESSAGE);
  }
  if (input.sourceFilePath !== record.filePath) {
    throw error("INPUT_CHANGED", INPUT_CHANGED_MESSAGE);
  }

  const validation = validateForeignTradeCleaningRules(input.rules, record.headers);
  if (!validation.ok) throw error("INVALID_RULES", INVALID_RULES_MESSAGE);
  return { record, rules: validation.rules };
}

function mapInternalError(cause: unknown) {
  if (cause instanceof ForeignTradeCleaningError) return cause;
  return error("WRITE_FAILED", WRITE_FAILED_MESSAGE);
}

export async function previewForeignTradeCleaningFromRecord(input: {
  sourceValidationRecordId: string;
  sourceFilePath: string;
  targetContractId: "cleaned-lead";
  rules: ForeignTradeCleaningRuleSet;
}): Promise<ForeignTradeCleaningPreview> {
  try {
    const prepared = await prepare(input);
    return await previewForeignTradeCsvCleaning({
      sourceFilePath: prepared.record.filePath,
      rules: prepared.rules,
    });
  } catch (cause) {
    throw mapInternalError(cause);
  }
}

export async function executeForeignTradeCleaningFromRecord(input: {
  sourceValidationRecordId: string;
  sourceFilePath: string;
  targetContractId: "cleaned-lead";
  sourceFingerprint: string;
  rules: ForeignTradeCleaningRuleSet;
  confirmed: true;
}): Promise<ForeignTradeCleaningExecutionResult> {
  try {
    if (input.confirmed !== true || !SHA256_PATTERN.test(input.sourceFingerprint)) {
      throw error("INVALID_RULES", INVALID_RULES_MESSAGE);
    }
    const prepared = await prepare(input);
    return await executeForeignTradeCleaningOutput({
      sourceFilePath: prepared.record.filePath,
      sourceValidationRecordId: prepared.record.id,
      expectedSourceFingerprint: input.sourceFingerprint,
      rules: prepared.rules,
    });
  } catch (cause) {
    throw mapInternalError(cause);
  }
}
