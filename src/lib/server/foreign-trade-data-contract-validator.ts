import { open, stat } from "node:fs/promises";
import path from "node:path";

import {
  dataContracts,
  foreignTradeProjects,
  type DataContract,
} from "@/lib/foreign-trade-workflows";

export type DataContractValidationStatus =
  | "valid"
  | "warning"
  | "invalid"
  | "missing-file"
  | "blocked-path"
  | "unsupported-file-type"
  | "unknown-contract";

export type DataContractValidationResult = {
  ok: boolean;
  status: DataContractValidationStatus;
  contractId: string;
  contractTitle: string;
  filePath: string;
  headers: string[];
  expectedFields: string[];
  requiredFields: string[];
  missingFields: string[];
  missingRequiredFields: string[];
  extraHeaders: string[];
  rowContentInspected: false;
  message: string;
  checkedAt: number;
};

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

function defaultAllowedRoots() {
  return Array.from(new Set(foreignTradeProjects.map((project) => project.localPath)));
}

function isPathInsideAllowedRoots(filePath: string, allowedRoots: string[]) {
  const resolvedFilePath = path.resolve(filePath);
  return allowedRoots.some((root) => {
    const resolvedRoot = path.resolve(root);
    const relative = path.relative(resolvedRoot, resolvedFilePath);
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });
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

async function readFirstLine(filePath: string) {
  const file = await open(filePath, "r");
  try {
    const buffer = Buffer.alloc(HEADER_READ_BYTES);
    const result = await file.read(buffer, 0, HEADER_READ_BYTES, 0);
    const text = buffer.subarray(0, result.bytesRead).toString("utf8");
    return text.split(/\r?\n/, 1)[0] ?? "";
  } finally {
    await file.close();
  }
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

  const allowedRoots = input.allowedRoots ?? defaultAllowedRoots();
  if (!isPathInsideAllowedRoots(input.filePath, allowedRoots)) {
    return emptyResult(input, contract, "blocked-path", buildMessage("blocked-path", [], []));
  }

  try {
    const fileStat = await stat(input.filePath);
    if (!fileStat.isFile()) {
      return emptyResult(input, contract, "missing-file", buildMessage("missing-file", [], []));
    }
  } catch {
    return emptyResult(input, contract, "missing-file", buildMessage("missing-file", [], []));
  }

  const headers = parseCsvHeader(await readFirstLine(input.filePath));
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
