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
