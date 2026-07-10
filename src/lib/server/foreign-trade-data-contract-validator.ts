import { lstat, type FileHandle } from "node:fs/promises";
import path from "node:path";

import type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";
import {
  dataContracts,
  type DataContract,
} from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import {
  defaultForeignTradeAllowedRoots,
  isForeignTradeLocalPathLexicallyAllowed,
  openSafeForeignTradeLocalFile,
} from "@/lib/server/foreign-trade-local-path";

export type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";

export type ValidateDataContractCsvFileInput = {
  contractId: string;
  filePath: string;
  allowedRoots?: string[];
  now?: () => number;
};

const HEADER_READ_BYTES = 64 * 1024;

function getDataContract(contractId: string) {
  return dataContracts.find((contract) => contract.id === contractId) ?? null;
}

function emptyResult(
  input: ValidateDataContractCsvFileInput,
  contract: DataContract | null,
  status: DataContractValidationStatus,
  message: string,
): DataContractValidationResult {
  const expectedFields = contract?.fields.map((field) => field.key) ?? [];
  const requiredFields = contract?.fields.filter((field) => field.required).map((field) => field.key) ?? [];
  return {
    ok: false,
    status,
    contractId: input.contractId,
    contractTitle: contract?.title ?? "",
    filePath: input.filePath,
    headers: [],
    expectedFields,
    requiredFields,
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: [],
    rowContentInspected: false,
    message,
    checkedAt: (input.now ?? Date.now)(),
  };
}

async function readFirstLine(file: FileHandle) {
  const buffer = Buffer.alloc(HEADER_READ_BYTES);
  const result = await file.read(buffer, 0, HEADER_READ_BYTES, 0);
  const text = buffer.subarray(0, result.bytesRead).toString("utf8");
  return text.split(/\r?\n/, 1)[0] ?? "";
}

function parseCsvHeader(line: string) {
  const fields: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === "\"" && quoted && next === "\"") {
      current += "\"";
      index += 1;
      continue;
    }
    if (char === "\"") {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      fields.push(current.trim().replace(/^\uFEFF/, ""));
      current = "";
      continue;
    }
    current += char;
  }
  fields.push(current.trim().replace(/^\uFEFF/, ""));
  return fields.filter(Boolean);
}

function buildMessage(status: DataContractValidationStatus, missingRequiredFields: string[], extraHeaders: string[]) {
  if (status === "valid") return "字段合同通过";
  if (status === "warning") return `发现额外字段：${extraHeaders.join(", ")}`;
  if (status === "invalid") return `缺少必填字段：${missingRequiredFields.join(", ")}`;
  if (status === "missing-file") return "CSV 文件不存在";
  if (status === "blocked-path") return "文件路径不在允许检查的项目目录内";
  if (status === "unsupported-file-type") return "当前只支持 CSV 表头检查";
  return "未知数据合同";
}

export async function validateDataContractCsvFile(
  input: ValidateDataContractCsvFileInput,
): Promise<DataContractValidationResult> {
  const contract = getDataContract(input.contractId);
  if (!contract) {
    return emptyResult(input, contract, "unknown-contract", buildMessage("unknown-contract", [], []));
  }

  if (path.extname(input.filePath).toLowerCase() !== ".csv") {
    return emptyResult(input, contract, "unsupported-file-type", buildMessage("unsupported-file-type", [], []));
  }

  const allowedRoots = input.allowedRoots ?? defaultForeignTradeAllowedRoots();
  if (!isForeignTradeLocalPathLexicallyAllowed(input.filePath, allowedRoots)) {
    return emptyResult(input, contract, "blocked-path", buildMessage("blocked-path", [], []));
  }

  try {
    const fileStat = await lstat(input.filePath);
    if (!fileStat.isFile() && !fileStat.isSymbolicLink()) {
      return emptyResult(input, contract, "missing-file", buildMessage("missing-file", [], []));
    }
  } catch {
    return emptyResult(input, contract, "missing-file", buildMessage("missing-file", [], []));
  }

  let openedFile;
  try {
    openedFile = await openSafeForeignTradeLocalFile(input.filePath, allowedRoots);
  } catch (error) {
    if (error instanceof ForeignTradeCleaningError && error.code === "UNSAFE_PATH") {
      return emptyResult(input, contract, "blocked-path", buildMessage("blocked-path", [], []));
    }
    throw error;
  }

  let headers: string[];
  try {
    headers = parseCsvHeader(await readFirstLine(openedFile.fileHandle));
  } finally {
    await openedFile.fileHandle.close();
  }
  const expectedFields = contract.fields.map((field) => field.key);
  const requiredFields = contract.fields.filter((field) => field.required).map((field) => field.key);
  const missingFields = expectedFields.filter((field) => !headers.includes(field));
  const missingRequiredFields = requiredFields.filter((field) => !headers.includes(field));
  const extraHeaders = headers.filter((header) => !expectedFields.includes(header));
  const status: DataContractValidationStatus =
    missingRequiredFields.length > 0 ? "invalid" : extraHeaders.length > 0 ? "warning" : "valid";

  return {
    ok: true,
    status,
    contractId: contract.id,
    contractTitle: contract.title,
    filePath: input.filePath,
    headers,
    expectedFields,
    requiredFields,
    missingFields,
    missingRequiredFields,
    extraHeaders,
    rowContentInspected: false,
    message: buildMessage(status, missingRequiredFields, extraHeaders),
    checkedAt: (input.now ?? Date.now)(),
  };
}
