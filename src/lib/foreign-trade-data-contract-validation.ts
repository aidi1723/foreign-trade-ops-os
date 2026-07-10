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

const DATA_CONTRACT_VALIDATION_STATUSES = new Set<DataContractValidationStatus>([
  "valid",
  "warning",
  "invalid",
  "missing-file",
  "blocked-path",
  "unsupported-file-type",
  "unknown-contract",
]);

function isStringArray(input: unknown): input is string[] {
  return Array.isArray(input) && input.every((item) => typeof item === "string");
}

export function isDataContractValidationResult(
  input: unknown,
): input is DataContractValidationResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const item = input as Record<string, unknown>;
  return (
    typeof item.ok === "boolean" &&
    typeof item.status === "string" &&
    DATA_CONTRACT_VALIDATION_STATUSES.has(
      item.status as DataContractValidationStatus,
    ) &&
    typeof item.contractId === "string" &&
    typeof item.contractTitle === "string" &&
    typeof item.filePath === "string" &&
    isStringArray(item.headers) &&
    isStringArray(item.expectedFields) &&
    isStringArray(item.requiredFields) &&
    isStringArray(item.missingFields) &&
    isStringArray(item.missingRequiredFields) &&
    isStringArray(item.extraHeaders) &&
    item.rowContentInspected === false &&
    typeof item.message === "string" &&
    typeof item.checkedAt === "number" &&
    Number.isFinite(item.checkedAt)
  );
}
