# Foreign Trade Ops Console Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a confirmed, deterministic CSV cleaning workflow that reads local Lead rows and writes versioned Cleaned Lead artifacts without modifying the source file, while splitting the data-contract UI into focused components.

**Architecture:** A client-safe contract defines rules, previews, results, guards, and stable error codes. Server-only modules validate safe local paths, stream CSV rows through `csv-parse`/`csv-stringify`, compute previews, and publish a temporary directory only after fingerprint revalidation and output-contract checks. Two protected local APIs drive a dedicated cleaning workspace; generated CSV/report/manifest files are discovered by the existing artifact surface.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Vitest, Node.js streams and filesystem APIs, `csv-parse`, `csv-stringify`, Tailwind CSS, Lucide icons, Playwright CLI.

---

## Scope Boundaries

- Input contracts: `lead` and `cleaned-lead` only.
- Output contract: `cleaned-lead` only.
- Input: UTF-8 or UTF-8 BOM comma-separated CSV, at most 25 MB and 100,000 data rows.
- Transformations: explicit field mapping, trim, missing-column fill, retain/remove extra columns, exact dedupe.
- Output: a new `artifacts/cleaned-leads/<version>/` directory containing `cleaned-leads.csv`, `report.md`, and `manifest.json`.
- Never modify, rename, move, delete, or overwrite the source file.
- Never send email, batch-send, reply, publish, upload, or delete customer data.

## File Map

### Client-safe domain

- Create `src/lib/foreign-trade-cleaning.ts`
  - Own constants, rule/preview/result/error types, default-rule construction, rule validation, and runtime guards.
- Create `src/lib/foreign-trade-cleaning.test.ts`
  - Cover defaults, rules, guards, and error response parsing.

### Server domain

- Create `src/lib/server/foreign-trade-local-path.ts`
  - Reuse one realpath/symlink-safe local-file boundary for validation and cleaning.
- Create `src/lib/server/foreign-trade-cleaning-error.ts`
  - Provide one stable typed error shared by the path, CSV, output, service, and route layers.
- Create `src/__tests__/lib/server/foreign-trade-local-path.test.ts`
  - Cover allowed roots, traversal, files, directories, and symlinks.
- Modify `src/lib/server/foreign-trade-data-contract-validator.ts`
  - Replace lexical path checks with the shared safe-file helper.
- Modify `src/__tests__/lib/server/foreign-trade-data-contract-validator.test.ts`
  - Preserve validator behavior and add symlink rejection.
- Create `src/lib/server/foreign-trade-csv-cleaner.ts`
  - Inspect UTF-8 source bytes, parse rows, apply deterministic rules, preview counts, and stream cleaned rows.
- Create `src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts`
  - Cover CSV syntax, transformations, limits, fingerprinting, and privacy.
- Create `src/lib/server/foreign-trade-cleaning-output.ts`
  - Build reports/manifests, safely stage output, validate it, publish a version directory, and clean only request-owned temporary files.
- Create `src/__tests__/lib/server/foreign-trade-cleaning-output.test.ts`
  - Cover source immutability, collisions, output files, failures, and symlink boundaries.
- Create `src/lib/server/foreign-trade-cleaning-service.ts`
  - Resolve eligible validation records and coordinate preview/execute behavior.
- Create `src/__tests__/lib/server/foreign-trade-cleaning-service.test.ts`
  - Cover eligibility, source-record authority, fingerprint changes, and orchestration.

### API

- Create `src/app/api/runtime/foreign-trade/cleaning/preview/route.ts`
  - Protected local preview endpoint; never writes files.
- Create `src/app/api/runtime/foreign-trade/cleaning/execute/route.ts`
  - Protected confirmed execution endpoint.
- Create `src/__tests__/app/api/foreign-trade-cleaning-routes.test.ts`
  - Cover authorization, request validation, success, error status mapping, and response privacy.

### Artifact discovery

- Modify `src/lib/foreign-trade-workflows.ts`
  - Add explicit versioned-file discovery metadata and cleaning report/manifest artifact types.
- Modify `src/lib/server/foreign-trade-artifact-health.ts`
  - Discover files one directory below `artifacts/cleaned-leads/` without following symlinks.
- Modify `src/__tests__/lib/server/foreign-trade-artifact-health.test.ts`
  - Cover versioned outputs, sorting, fixed filenames, and legacy flat patterns.

### UI

- Create `src/components/apps/foreign-trade/ForeignTradeStatusBadge.tsx`
  - Provide the shared text-plus-semantic-color status primitive used by validation and cleaning states.
- Create `src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`
  - Own the data-contract cards and validation history currently embedded in the app window.
- Create `src/components/apps/foreign-trade/ForeignTradeCleaningWorkspace.tsx`
  - Own editing, preview, confirmation, writing, error, and success states.
- Create `src/components/apps/foreign-trade/ForeignTradeCleaningConfirmDialog.tsx`
  - Own the final non-overwrite confirmation.
- Create `src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx`
  - Cover the workspace state machine and controls.
- Modify `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
  - Integrate extracted data-contract UI, artifact refresh, task creation, and successful output validation history.
- Modify `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`
  - Preserve current behavior and cover end-to-end UI wiring.

### Documentation

- Modify `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`
  - Mark safe new-file cleaning output complete and retain approval boundaries.

## Task 1: CSV Dependencies And Client-Safe Cleaning Contract

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `src/lib/foreign-trade-cleaning.ts`
- Create: `src/lib/foreign-trade-cleaning.test.ts`

- [ ] **Step 1: Install the proven CSV packages**

Run:

```bash
npm install csv-parse csv-stringify
```

Expected: `csv-parse` and `csv-stringify` appear in `dependencies`, and the lockfile contains exact resolved versions. Do not add a browser CSV dependency; both packages are used only by server modules.

- [ ] **Step 2: Write the failing client-contract tests**

Create `src/lib/foreign-trade-cleaning.test.ts` with focused tests using this fixture:

```ts
import { describe, expect, it } from "vitest";

import {
  buildDefaultForeignTradeCleaningRules,
  isForeignTradeCleaningExecutionResult,
  isForeignTradeCleaningPreview,
  validateForeignTradeCleaningRules,
} from "@/lib/foreign-trade-cleaning";

const sourceHeaders = ["lead_id", "company_name", "email", "legacy_note"];

describe("foreign trade cleaning contract", () => {
  it("builds conservative defaults from exact header matches", () => {
    expect(buildDefaultForeignTradeCleaningRules(sourceHeaders)).toMatchObject({
      trimValues: true,
      extraFieldMode: "retain",
      dedupeEnabled: false,
      dedupeKeys: [],
      fieldMappings: {
        lead_id: "lead_id",
        normalized_company_name: null,
        normalized_email: null,
      },
    });
  });

  it("requires valid source mappings and explicit dedupe keys", () => {
    expect(
      validateForeignTradeCleaningRules(
        {
          fieldMappings: { lead_id: "missing_source" },
          trimValues: true,
          extraFieldMode: "retain",
          dedupeEnabled: true,
          dedupeKeys: [],
        },
        sourceHeaders,
      ),
    ).toEqual({ ok: false, errors: expect.arrayContaining([expect.any(String)]) });
  });

  it("rejects malformed preview and execution payloads", () => {
    expect(isForeignTradeCleaningPreview({ inputRowCount: 1 })).toBe(false);
    expect(isForeignTradeCleaningExecutionResult({ outputDirectory: "/tmp/out" })).toBe(false);
  });
});
```

- [ ] **Step 3: Run the contract tests to verify RED**

Run:

```bash
npm test -- src/lib/foreign-trade-cleaning.test.ts
```

Expected: FAIL because `@/lib/foreign-trade-cleaning` does not exist.

- [ ] **Step 4: Implement the shared contract**

Create `src/lib/foreign-trade-cleaning.ts` with these exported contracts and constants:

```ts
import { dataContracts } from "@/lib/foreign-trade-workflows";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";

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

export type ForeignTradeCleaningWarning = {
  code: "REQUIRED_VALUES_EMPTY" | "EMPTY_DEDUPE_KEYS" | "EXTRA_FIELDS_RETAINED";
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
  error: { code: ForeignTradeCleaningErrorCode; message: string };
};

export type ForeignTradeCleaningRuleValidation =
  | { ok: true; rules: ForeignTradeCleaningRuleSet }
  | { ok: false; errors: string[] };

const targetContract = dataContracts.find(
  (contract) => contract.id === FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID,
);

export function buildDefaultForeignTradeCleaningRules(
  sourceHeaders: string[],
): ForeignTradeCleaningRuleSet {
  const lowerSource = new Map(sourceHeaders.map((header) => [header.toLowerCase(), header]));
  const fieldMappings = Object.fromEntries(
    (targetContract?.fields ?? []).map((field) => [
      field.key,
      sourceHeaders.includes(field.key) ? field.key : lowerSource.get(field.key.toLowerCase()) ?? null,
    ]),
  );
  return {
    fieldMappings,
    trimValues: true,
    extraFieldMode: "retain",
    dedupeEnabled: false,
    dedupeKeys: [],
  };
}
```

Implement `validateForeignTradeCleaningRules()` so it:

- requires exactly the Cleaned Lead target keys in `fieldMappings`;
- accepts only source headers or `null` as mapping values;
- accepts only target fields as dedupe keys;
- requires at least one dedupe key when enabled;
- removes duplicate dedupe keys while preserving order;
- returns `{ ok: true, rules }` or `{ ok: false, errors }`.

Implement strict `isForeignTradeCleaningPreview()` and `isForeignTradeCleaningExecutionResult()` guards. Every number must be finite, every string-array member must be a string, and the execution validation must pass `isDataContractValidationResult()`.

- [ ] **Step 5: Run contract tests to verify GREEN**

Run:

```bash
npm test -- src/lib/foreign-trade-cleaning.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 1**

```bash
git add package.json package-lock.json src/lib/foreign-trade-cleaning.ts src/lib/foreign-trade-cleaning.test.ts
git commit -m "feat: define foreign trade cleaning contract"
```

## Task 2: Realpath-Safe Source Inspection

**Files:**
- Create: `src/lib/server/foreign-trade-local-path.ts`
- Create: `src/lib/server/foreign-trade-cleaning-error.ts`
- Create: `src/__tests__/lib/server/foreign-trade-local-path.test.ts`
- Modify: `src/lib/server/foreign-trade-data-contract-validator.ts:1-145`
- Modify: `src/__tests__/lib/server/foreign-trade-data-contract-validator.test.ts`

- [ ] **Step 1: Write failing safe-path tests**

Create `src/__tests__/lib/server/foreign-trade-local-path.test.ts`:

```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { resolveSafeForeignTradeLocalFile } from "@/lib/server/foreign-trade-local-path";

let root: string;
let outside: string;

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-safe-root-"));
  outside = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-outside-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
});

describe("resolveSafeForeignTradeLocalFile", () => {
  it("accepts a regular file inside an allowed root", async () => {
    const filePath = path.join(root, "leads.csv");
    await writeFile(filePath, "lead_id\n1\n");
    await expect(resolveSafeForeignTradeLocalFile(filePath, [root])).resolves.toBe(filePath);
  });

  it("rejects traversal, directories, and symlinks", async () => {
    const outsideFile = path.join(outside, "outside.csv");
    await writeFile(outsideFile, "lead_id\n1\n");
    await mkdir(path.join(root, "folder"));
    await symlink(outsideFile, path.join(root, "linked.csv"));

    await expect(resolveSafeForeignTradeLocalFile(outsideFile, [root])).rejects.toThrow("UNSAFE_PATH");
    await expect(resolveSafeForeignTradeLocalFile(path.join(root, "folder"), [root])).rejects.toThrow("UNSAFE_PATH");
    await expect(resolveSafeForeignTradeLocalFile(path.join(root, "linked.csv"), [root])).rejects.toThrow("UNSAFE_PATH");
  });
});
```

- [ ] **Step 2: Run safe-path tests to verify RED**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-local-path.test.ts
```

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the safe local-file helper**

Create `src/lib/server/foreign-trade-cleaning-error.ts` first:

```ts
import type { ForeignTradeCleaningErrorCode } from "@/lib/foreign-trade-cleaning";

export class ForeignTradeCleaningError extends Error {
  constructor(
    readonly code: ForeignTradeCleaningErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ForeignTradeCleaningError";
  }
}
```

Create `src/lib/server/foreign-trade-local-path.ts` with:

```ts
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

import { foreignTradeProjects } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";

export function defaultForeignTradeAllowedRoots() {
  return Array.from(new Set(foreignTradeProjects.map((project) => project.localPath)));
}

function isInside(root: string, target: string) {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export async function resolveSafeForeignTradeLocalFile(
  filePath: string,
  allowedRoots = defaultForeignTradeAllowedRoots(),
) {
  const resolvedInput = path.resolve(filePath);
  for (const configuredRoot of allowedRoots) {
    const resolvedRoot = await realpath(configuredRoot).catch(() => null);
    if (!resolvedRoot || !isInside(path.resolve(configuredRoot), resolvedInput)) continue;
    const relativeSegments = path.relative(path.resolve(configuredRoot), resolvedInput).split(path.sep);
    let cursor = path.resolve(configuredRoot);
    let containsSymlink = false;
    for (const segment of relativeSegments) {
      cursor = path.join(cursor, segment);
      const entry = await lstat(cursor).catch(() => null);
      if (!entry || entry.isSymbolicLink()) {
        containsSymlink = true;
        break;
      }
    }
    if (containsSymlink) continue;
    const inputRealPath = await realpath(resolvedInput).catch(() => null);
    const inputStat = inputRealPath ? await lstat(inputRealPath).catch(() => null) : null;
    if (inputRealPath && inputStat?.isFile() && isInside(resolvedRoot, inputRealPath)) {
      return inputRealPath;
    }
  }
  throw new ForeignTradeCleaningError(
    "UNSAFE_PATH",
    "File is outside allowed roots or uses a symbolic link.",
  );
}
```

Do not silently convert a missing file to `UNSAFE_PATH` in the existing validator. Update `validateDataContractCsvFile()` to retain its current `missing-file` result for missing regular paths, then call the helper after existence/type checks to classify a present but unsafe path as `blocked-path`.

- [ ] **Step 4: Add validator symlink regression tests**

Add a test that places a symlink inside an allowed root and points it at a real CSV outside the root. Expected result:

```ts
expect(result).toMatchObject({
  ok: false,
  status: "blocked-path",
  rowContentInspected: false,
});
```

- [ ] **Step 5: Run path and validator tests**

```bash
npm test -- \
  src/__tests__/lib/server/foreign-trade-local-path.test.ts \
  src/__tests__/lib/server/foreign-trade-data-contract-validator.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 2**

```bash
git add src/lib/server/foreign-trade-cleaning-error.ts src/lib/server/foreign-trade-local-path.ts src/__tests__/lib/server/foreign-trade-local-path.test.ts src/lib/server/foreign-trade-data-contract-validator.ts src/__tests__/lib/server/foreign-trade-data-contract-validator.test.ts
git commit -m "fix: harden foreign trade local file paths"
```

## Task 3: Deterministic CSV Preview And Write Engine

**Files:**
- Create: `src/lib/server/foreign-trade-csv-cleaner.ts`
- Create: `src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts`

- [ ] **Step 1: Write failing preview tests**

Create a temporary UTF-8 CSV containing BOM, quoted commas, CRLF, a quoted newline, whitespace, duplicate keys, and one empty dedupe key. Assert this exact preview contract:

```ts
const preview = await previewForeignTradeCsvCleaning({
  sourceFilePath,
  allowedRoots: [tmpDir],
  rules: {
    fieldMappings: {
      lead_id: "lead_id",
      normalized_company_name: "company_name",
      normalized_email: "email",
      duplicate_key: "email",
      duplicate_status: null,
      field_quality_score: null,
      email_validity_status: null,
      cleaning_notes: null,
    },
    trimValues: true,
    extraFieldMode: "retain",
    dedupeEnabled: true,
    dedupeKeys: ["duplicate_key"],
  },
});

expect(preview).toMatchObject({
  inputRowCount: 4,
  outputRowCount: 3,
  duplicateRowCount: 1,
  skippedDedupeRowCount: 1,
  addedFields: ["duplicate_status", "field_quality_score", "email_validity_status", "cleaning_notes"],
  retainedExtraFields: ["company_name", "email", "legacy_note"],
  removedExtraFields: [],
  requiredEmptyCounts: {
    normalized_company_name: 0,
    duplicate_key: 1,
    duplicate_status: 3,
    field_quality_score: 3,
  },
});
expect(JSON.stringify(preview)).not.toContain("Acme, Inc");
```

Also add tests for:

- preview leaving the containing directory byte-for-byte unchanged and creating no file or directory;
- `extraFieldMode: "remove"`;
- invalid UTF-8 bytes -> `UNSUPPORTED_ENCODING`;
- 25 MB size rejection without row parsing;
- 100,001 rows -> `ROW_LIMIT_EXCEEDED`;
- malformed row width -> `INVALID_RULES` with a CSV-structure message;
- source SHA-256 stability.
- `writeForeignTradeCleanedCsv()` producing the same counts/rules as preview, returning source/output fingerprints and size, and writing no report or manifest.
- multi-column dedupe values containing `\u001f` remaining distinct rather than colliding through delimiter concatenation.

- [ ] **Step 2: Run preview tests to verify RED**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts
```

Expected: FAIL because the preview engine does not exist.

- [ ] **Step 3: Implement source inspection and row processing**

Create `src/lib/server/foreign-trade-csv-cleaner.ts` with these public functions:

```ts
export type PreviewForeignTradeCsvCleaningInput = {
  sourceFilePath: string;
  rules: ForeignTradeCleaningRuleSet;
  allowedRoots?: string[];
  maxBytes?: number;
  maxRows?: number;
};

export async function inspectForeignTradeCsvSource(input: {
  sourceFilePath: string;
  allowedRoots?: string[];
  maxBytes?: number;
}): Promise<{
  safeFilePath: string;
  size: number;
  sha256: string;
}>;

export async function previewForeignTradeCsvCleaning(
  input: PreviewForeignTradeCsvCleaningInput,
): Promise<ForeignTradeCleaningPreview>;

export type WriteForeignTradeCleanedCsvResult = {
  preview: ForeignTradeCleaningPreview;
  processedSourceFingerprint: string;
  outputFingerprint: string;
  outputSize: number;
};

export async function writeForeignTradeCleanedCsv(input: {
  sourceFilePath: string;
  destinationFilePath: string;
  rules: ForeignTradeCleaningRuleSet;
  allowedRoots?: string[];
  maxBytes?: number;
  maxRows?: number;
}): Promise<WriteForeignTradeCleanedCsvResult>;
```

`inspectForeignTradeCsvSource()` must:

1. resolve the file through `resolveSafeForeignTradeLocalFile()`;
2. reject non-`.csv` files;
3. reject `stat.size > maxBytes` before opening a parser;
4. stream bytes through `createHash("sha256")`;
5. run the same bytes through `new TextDecoder("utf-8", { fatal: true })` with `{ stream: true }` and a final decoder flush;
6. return no file content.

Implement one internal `processRows()` function used by both preview and `writeForeignTradeCleanedCsv()`. Preview passes no destination writer. Writing opens `destinationFilePath` with `createWriteStream(..., { flags: "wx" })`, streams normalized records through `csv-stringify`, hashes the exact source bytes consumed during that pass, and hashes/counts the output bytes. During the same source pass, enforce the byte limit and pipe decoded text through `new TextDecoder("utf-8", { fatal: true })`; invalid bytes or a file that grows beyond the limit must fail before a result is returned. Parse with:

```ts
parse({
  bom: true,
  columns: false,
  delimiter: ",",
  relax_column_count: false,
  skip_empty_lines: true,
});
```

Treat the first parsed record as headers. Reject empty or duplicate headers. For every data row:

1. map target fields;
2. fill `null` mappings with `""`;
3. trim mapped and retained string values when enabled;
4. append retained extra fields in input order;
5. count required empty values;
6. serialize the ordered dedupe-value array with `JSON.stringify()` to form an unambiguous exact tuple;
7. skip dedupe when any key is empty;
8. keep the first non-empty duplicate key;
9. preserve input order;
10. stop before accepting row 100,001.

Do not include row objects or sample values in `ForeignTradeCleaningPreview`.
Use the fingerprint produced by the same `processRows()` pass as `preview.sourceFingerprint`; the preflight inspection may reject size/encoding early, but a fingerprint from a separate earlier read must not describe later parsed rows.

- [ ] **Step 4: Run preview tests to verify GREEN**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/lib/server/foreign-trade-csv-cleaner.ts src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts
git commit -m "feat: preview deterministic foreign trade cleaning"
```

## Task 4: Safe Versioned Output Publisher

**Files:**
- Create: `src/lib/server/foreign-trade-cleaning-output.ts`
- Create: `src/__tests__/lib/server/foreign-trade-cleaning-output.test.ts`

- [ ] **Step 1: Write failing output tests**

Test against a temporary project root and fixed clock. Assert:

```ts
const sourceBefore = await readFile(sourceFilePath);
const result = await executeForeignTradeCleaningOutput({
  sourceFilePath,
  sourceValidationRecordId: "validation-1",
  expectedSourceFingerprint: sourceFingerprint,
  rules,
  projectRoot: tmpDir,
  allowedRoots: [tmpDir],
  now: () => new Date("2026-07-11T09:08:07.000Z"),
});

expect(result.outputDirectory).toBe(
  path.join(tmpDir, "artifacts", "cleaned-leads", "20260711-090807"),
);
await expect(readFile(result.csvFilePath, "utf8")).resolves.toContain("normalized_company_name");
await expect(readFile(result.reportFilePath, "utf8")).resolves.toContain("源文件未修改");
await expect(readFile(result.manifestFilePath, "utf8")).resolves.toContain('"sourceModified": false');
expect(await readFile(sourceFilePath)).toEqual(sourceBefore);
expect(result.validation.status).toMatch(/valid|warning/);
```

Add tests for:

- an existing timestamp directory producing `-2`;
- changed source bytes producing `INPUT_CHANGED` and no output directory;
- output-root symlink producing `UNSAFE_PATH`;
- parser/write failure removing only the request-owned `.tmp-cleaning-*` directory;
- report and manifest containing no complete row values;
- output validation failure preventing formal publication;
- output SHA-256 matching the generated CSV.
- source bytes remaining unchanged after every simulated write, validation, and publication failure.

- [ ] **Step 2: Run output tests to verify RED**

```bash
npm test -- src/__tests__/lib/server/foreign-trade-cleaning-output.test.ts
```

Expected: FAIL because the output publisher does not exist.

- [ ] **Step 3: Implement report and manifest builders**

Export:

```ts
export function buildForeignTradeCleaningReport(input: {
  sourceFilePath: string;
  sourceFingerprint: string;
  preview: ForeignTradeCleaningPreview;
  validation: DataContractValidationResult;
}): string;

export function buildForeignTradeCleaningManifest(input: {
  createdAt: Date;
  sourceFilePath: string;
  sourceFingerprint: string;
  sourceSize: number;
  sourceValidationRecordId: string;
  preview: ForeignTradeCleaningPreview;
  outputs: Array<{ relativePath: string; sha256: string; size: number }>;
  validation: DataContractValidationResult;
}): CleaningManifestV1;
```

Define the manifest type in the same module before the builders:

```ts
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
```

The report must list only paths, field names, rules, counts, hashes, validation status, and the source-unchanged statement. The manifest must use `schemaVersion: 1`, a stable package-derived `engineVersion`, `sourceModified: false`, and relative output paths. Include hashes for `cleaned-leads.csv` and `report.md`; do not put a self-referential hash for `manifest.json` inside the manifest.

- [ ] **Step 4: Implement safe staging and publication**

Export:

```ts
export async function executeForeignTradeCleaningOutput(input: {
  sourceFilePath: string;
  sourceValidationRecordId: string;
  expectedSourceFingerprint: string;
  rules: ForeignTradeCleaningRuleSet;
  projectRoot?: string;
  allowedRoots?: string[];
  now?: () => Date;
}): Promise<ForeignTradeCleaningExecutionResult>;
```

Implementation order:

1. resolve a real project root;
2. resolve the nearest existing ancestor before creation, prove its real path remains inside the project, then walk/create `artifacts/cleaned-leads` one segment at a time and reject symlink ancestors/targets;
3. inspect the source and compare `expectedSourceFingerprint`;
4. create `.tmp-cleaning-` with `mkdtemp()` inside the safe output root;
5. call `writeForeignTradeCleanedCsv()` with the temporary CSV destination so execution reuses the Task 3 row processor;
6. compare its `processedSourceFingerprint` with the expected source fingerprint and use its returned preview/output hash/size for the report, manifest, and result;
7. validate the temporary CSV with contract `cleaned-lead` and `allowedRoots: [temporaryDirectory]`;
8. accept only `valid` or `warning`;
9. write `report.md` and `manifest.json` with `flag: "wx"`;
10. reserve the timestamp candidate through an exclusive sibling lock file;
11. verify the candidate does not exist and rename the temporary directory;
12. remove the reservation file in `finally`;
13. on failure, assert the temp path is inside the safe output root before recursively removing only that temp directory.

After rename, return validation with `filePath` replaced by the final CSV path. Never call `rm()` on the source, output root, an existing version directory, or a caller-provided arbitrary path.

- [ ] **Step 5: Run output and preview tests**

```bash
npm test -- \
  src/__tests__/lib/server/foreign-trade-csv-cleaner.test.ts \
  src/__tests__/lib/server/foreign-trade-cleaning-output.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 4**

```bash
git add src/lib/server/foreign-trade-cleaning-output.ts src/__tests__/lib/server/foreign-trade-cleaning-output.test.ts
git commit -m "feat: publish versioned cleaned lead artifacts"
```

## Task 5: Cleaning Service And Protected API Routes

**Files:**
- Create: `src/lib/server/foreign-trade-cleaning-service.ts`
- Create: `src/__tests__/lib/server/foreign-trade-cleaning-service.test.ts`
- Create: `src/app/api/runtime/foreign-trade/cleaning/preview/route.ts`
- Create: `src/app/api/runtime/foreign-trade/cleaning/execute/route.ts`
- Create: `src/__tests__/app/api/foreign-trade-cleaning-routes.test.ts`

- [ ] **Step 1: Write failing service tests**

Mock `listForeignTradeValidationRecordStoreSnapshot()` and the engine/output functions. Cover:

```ts
await expect(
  previewForeignTradeCleaningFromRecord({
    sourceValidationRecordId: "missing",
    sourceFilePath: "/tmp/leads.csv",
    targetContractId: "cleaned-lead",
    rules,
  }),
).rejects.toMatchObject({ code: "INVALID_RULES" });
```

Eligible records must:

- have `contractId` equal to `lead` or `cleaned-lead`;
- have a matching request `sourceFilePath`;
- have `missingRequiredFields.length > 0` or `extraHeaders.length > 0`;
- have a formal readable-file result, not `missing-file`, `blocked-path`, `unsupported-file-type`, or `unknown-contract`.

Execution must pass the record ID, authoritative record path, fingerprint, and normalized rules to the output publisher.

- [ ] **Step 2: Implement the service**

Import `ForeignTradeCleaningError` from `@/lib/server/foreign-trade-cleaning-error`; do not define another error class. Export these two public functions:

```ts
export async function previewForeignTradeCleaningFromRecord(input: {
  sourceValidationRecordId: string;
  sourceFilePath: string;
  targetContractId: "cleaned-lead";
  rules: ForeignTradeCleaningRuleSet;
}): Promise<ForeignTradeCleaningPreview>;

export async function executeForeignTradeCleaningFromRecord(input: {
  sourceValidationRecordId: string;
  sourceFilePath: string;
  targetContractId: "cleaned-lead";
  sourceFingerprint: string;
  rules: ForeignTradeCleaningRuleSet;
  confirmed: true;
}): Promise<ForeignTradeCleaningExecutionResult>;
```

The service, not the route, is responsible for loading the record and applying eligibility rules. A request path that differs from the record path is `INPUT_CHANGED`. Reject any target other than `FOREIGN_TRADE_CLEANING_TARGET_CONTRACT_ID` before previewing or writing.

- [ ] **Step 3: Write failing route tests**

Test both routes with local and remote requests. Expected status mapping:

```ts
const statusByCode: Record<ForeignTradeCleaningErrorCode, number> = {
  INPUT_CHANGED: 409,
  INVALID_RULES: 400,
  UNSUPPORTED_ENCODING: 415,
  FILE_TOO_LARGE: 413,
  ROW_LIMIT_EXCEEDED: 413,
  UNSAFE_PATH: 403,
  WRITE_FAILED: 500,
  OUTPUT_VALIDATION_FAILED: 422,
};
```

Assert preview calls only the preview service. Assert execute rejects a body without `confirmed: true`. Assert error JSON is exactly:

```ts
{
  ok: false,
  error: { code: "INPUT_CHANGED", message: expect.any(String) },
}
```

- [ ] **Step 4: Implement protected routes**

Both routes must:

- export `runtime = "nodejs"`;
- call `rejectUnauthorizedLocalApiRequest(req)` before reading JSON;
- validate strings, rules, `targetContractId === "cleaned-lead"`, fingerprint, and confirmation at runtime;
- call only their matching service function;
- return `Cache-Control: no-store`;
- never return row values or stack traces.

Preview success:

```ts
return NextResponse.json(
  { ok: true, preview },
  { headers: { "Cache-Control": "no-store" } },
);
```

Execution success:

```ts
return NextResponse.json(
  { ok: true, result },
  { headers: { "Cache-Control": "no-store" } },
);
```

- [ ] **Step 5: Run service and route tests**

```bash
npm test -- \
  src/__tests__/lib/server/foreign-trade-cleaning-service.test.ts \
  src/__tests__/app/api/foreign-trade-cleaning-routes.test.ts
```

Expected: PASS.

- [ ] **Step 6: Commit Task 5**

```bash
git add src/lib/server/foreign-trade-cleaning-service.ts src/__tests__/lib/server/foreign-trade-cleaning-service.test.ts src/app/api/runtime/foreign-trade/cleaning/preview/route.ts src/app/api/runtime/foreign-trade/cleaning/execute/route.ts src/__tests__/app/api/foreign-trade-cleaning-routes.test.ts
git commit -m "feat: expose safe foreign trade cleaning APIs"
```

## Task 6: Versioned Cleaning Artifact Discovery

**Files:**
- Modify: `src/lib/foreign-trade-workflows.ts:42-49,379-388`
- Modify: `src/lib/server/foreign-trade-artifact-health.ts:1-160`
- Modify: `src/__tests__/lib/server/foreign-trade-artifact-health.test.ts`

- [ ] **Step 1: Write failing versioned-discovery tests**

Create two version directories and one symlink directory under `artifacts/cleaned-leads`. Assert that only fixed real files are returned, newest first:

```ts
expect(cleanedLeadHealth.recentFiles.map((file) => file.relativePath)).toEqual([
  "artifacts/cleaned-leads/20260711-100000/cleaned-leads.csv",
  "artifacts/cleaned-leads/20260711-090000/cleaned-leads.csv",
]);
```

Also assert legacy flat patterns such as `artifacts/reports/*.md` still work.

- [ ] **Step 2: Add explicit discovery metadata**

Extend `ArtifactType`:

```ts
export type ArtifactDiscovery =
  | { kind: "flat-pattern" }
  | { kind: "versioned-file"; baseDirectory: string; fileName: string };

export type ArtifactType = {
  id: string;
  label: string;
  ownerModule: string;
  expectedPathPattern: string;
  reuseAction: string;
  dataContractIds?: string[];
  discovery?: ArtifactDiscovery;
};
```

Update and add artifact types:

```ts
{
  id: "cleaned-lead-table",
  label: "清洗后客户表",
  ownerModule: "客户清洗",
  expectedPathPattern: "artifacts/cleaned-leads/*/cleaned-leads.csv",
  reuseAction: "进入背调或开发信活动",
  dataContractIds: ["cleaned-lead"],
  discovery: {
    kind: "versioned-file",
    baseDirectory: "artifacts/cleaned-leads",
    fileName: "cleaned-leads.csv",
  },
},
{
  id: "cleaning-report",
  label: "客户表清洗报告",
  ownerModule: "客户清洗",
  expectedPathPattern: "artifacts/cleaned-leads/*/report.md",
  reuseAction: "复核清洗规则和数据质量",
  discovery: {
    kind: "versioned-file",
    baseDirectory: "artifacts/cleaned-leads",
    fileName: "report.md",
  },
},
{
  id: "cleaning-manifest",
  label: "客户表清洗 Manifest",
  ownerModule: "客户清洗",
  expectedPathPattern: "artifacts/cleaned-leads/*/manifest.json",
  reuseAction: "审计来源、规则和输出指纹",
  discovery: {
    kind: "versioned-file",
    baseDirectory: "artifacts/cleaned-leads",
    fileName: "manifest.json",
  },
},
```

- [ ] **Step 3: Implement safe one-level version discovery**

When `discovery.kind === "versioned-file"`:

1. read only direct children of `baseDirectory` with `withFileTypes: true`;
2. ignore entries that are not real directories;
3. inspect only `path.join(child, fileName)`;
4. require `lstat().isFile()` and reject symbolic links;
5. return relative paths and sort by file mtime;
6. keep the existing five-file limit.

Do not recursively walk arbitrary depth and do not follow symlinks.

- [ ] **Step 4: Run artifact tests**

```bash
npm test -- \
  src/__tests__/lib/server/foreign-trade-artifact-health.test.ts \
  src/__tests__/app/api/foreign-trade-artifact-health-route.test.ts \
  src/lib/foreign-trade-artifact-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit Task 6**

```bash
git add src/lib/foreign-trade-workflows.ts src/lib/server/foreign-trade-artifact-health.ts src/__tests__/lib/server/foreign-trade-artifact-health.test.ts
git commit -m "feat: discover versioned cleaning artifacts"
```

## Task 7: Extract Data Contracts And Validation History UI

**Files:**
- Create: `src/components/apps/foreign-trade/ForeignTradeStatusBadge.tsx`
- Create: `src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx:1-50,1439-1873`
- Modify: `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`

- [ ] **Step 1: Establish the behavior-preserving test baseline**

Run:

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: PASS before moving code.

- [ ] **Step 2: Add the shared status primitive and extracted component contract**

Create `src/components/apps/foreign-trade/ForeignTradeStatusBadge.tsx`:

```tsx
import type { ReactNode } from "react";

const toneClassNames = {
  neutral: "border-white/10 bg-white/[0.04] text-zinc-300",
  info: "border-cyan-400/25 bg-cyan-400/10 text-cyan-200",
  success: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
  warning: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  danger: "border-rose-400/25 bg-rose-400/10 text-rose-200",
} as const;

export function ForeignTradeStatusBadge({
  children,
  tone,
}: {
  children: ReactNode;
  tone: keyof typeof toneClassNames;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-md border px-2 py-1 text-xs font-medium ${toneClassNames[tone]}`}
    >
      {children}
    </span>
  );
}
```

Use it for validation-history status labels after the mechanical extraction. Preserve the existing Chinese label text and map current status meanings to the same semantic tone; color never replaces the text.

Create `src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`:

```ts
"use client";

import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
import type { ForeignTradeValidationRecord } from "@/lib/foreign-trade-validation-records";
import type { DataContract } from "@/lib/foreign-trade-workflows";

export type ForeignTradeDataContractsProps = {
  validationRecords: ForeignTradeValidationRecord[];
  onCopyText: (text: string, successMessage?: string) => void;
  onCreateDataContractTask: (contract: DataContract) => void;
  onRemoveValidationRecord: (recordId: string) => void;
  onClearValidationRecords: () => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
  onConfigureCleaning: (record: ForeignTradeValidationRecord) => void;
};
```

Move the current `DataContracts` function into the new file and rename it `ForeignTradeDataContracts`. Move `validationStatusMeta`, `validationStatuses`, and `ValidationHistory` with it. Extract the current contract-card state and mapping loop into a private `DataContractCards` component with this exact contract:

```ts
type DataContractCardsProps = Pick<
  ForeignTradeDataContractsProps,
  "onCopyText" | "onCreateDataContractTask"
>;
```

`DataContractCards` receives that type and owns the existing `csvPathByContractId`, `validationByContractId`, `validationErrorByContractId`, `validatingByContractId`, `validationRequestSequenceByContractId`, `validateCsvHeader`, and `dataContracts.map` article JSX. Copy those declarations and JSX directly from the current `DataContracts`; this is a mechanical move with no label, request, or state changes.

The resulting exported component composes the two private units explicitly:

```tsx
export function ForeignTradeDataContracts({
  validationRecords,
  onCopyText,
  onCreateDataContractTask,
  onRemoveValidationRecord,
  onClearValidationRecords,
  onCreateCleaningPlanTask,
  onConfigureCleaning,
}: ForeignTradeDataContractsProps) {
  return (
    <section aria-label="数据合同列表" className="grid gap-4">
      <ValidationHistory
        records={validationRecords}
        onRemove={onRemoveValidationRecord}
        onClear={onClearValidationRecords}
        onCreateCleaningPlanTask={onCreateCleaningPlanTask}
        onConfigureCleaning={onConfigureCleaning}
      />
      <DataContractCards
        onCopyText={onCopyText}
        onCreateDataContractTask={onCreateDataContractTask}
      />
    </section>
  );
}
```

Preserve all existing labels, filters, request-sequence handling, status metadata, and confirmation text. Preserve existing class names except for the status span replaced by `ForeignTradeStatusBadge`. `ValidationHistory` accepts the new callback but does not render the cleaning action until Task 8.

- [ ] **Step 3: Replace embedded functions with the extracted component**

In `ForeignTradeOpsConsoleAppWindow.tsx`:

- import `ForeignTradeDataContracts`;
- replace the current invocation with:

```tsx
<ForeignTradeDataContracts
  onCopyText={copyText}
  onCreateDataContractTask={createDataContractTask}
  validationRecords={validationRecords}
  onRemoveValidationRecord={removeForeignTradeValidationRecord}
  onClearValidationRecords={clearForeignTradeValidationRecords}
  onCreateCleaningPlanTask={createCleaningPlanTask}
  onConfigureCleaning={() => undefined}
/>
```

- remove the old `DataContracts`, validation metadata, and `ValidationHistory` declarations;
- remove now-unused imports.

- [ ] **Step 4: Run the component regression tests**

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: all existing component tests PASS with no new React warnings.

- [ ] **Step 5: Commit Task 7**

```bash
git add src/components/apps/foreign-trade/ForeignTradeStatusBadge.tsx src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
git commit -m "refactor: extract foreign trade data contracts UI"
```

## Task 8: Cleaning Workspace And Confirmation UI

**Files:**
- Create: `src/components/apps/foreign-trade/ForeignTradeCleaningWorkspace.tsx`
- Create: `src/components/apps/foreign-trade/ForeignTradeCleaningConfirmDialog.tsx`
- Create: `src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx`
- Modify: `src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`

- [ ] **Step 1: Write failing workspace tests**

Use a `lead` validation-record fixture with `company_name`, `email`, and an extra field. Mock `fetch` with settled `Response` objects. Cover:

- default exact mappings and null unmatched target fields;
- trim enabled, extra fields retained, dedupe disabled;
- enabling dedupe requires selecting a key;
- preview request body contains record ID, authoritative path, and rules;
- raw customer values from a malformed response are rejected by the client guard;
- changing any rule after preview hides/disables “生成新文件”;
- stale preview response cannot overwrite newer rules;
- canceling confirmation sends no execute request;
- confirming sends `confirmed: true` and the preview fingerprint;
- success shows three paths and calls `onCreated(result)` once;
- `INPUT_CHANGED` keeps rules and offers re-preview;
- unmount prevents state writes and all deferred requests settle.

Representative assertion:

```tsx
fireEvent.click(screen.getByRole("button", { name: "预览影响" }));

await waitFor(() =>
  expect(fetch).toHaveBeenCalledWith(
    "/api/runtime/foreign-trade/cleaning/preview",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        sourceValidationRecordId: record.id,
        sourceFilePath: record.filePath,
        targetContractId: "cleaned-lead",
        rules: expect.any(Object),
      }),
    }),
  ),
);

fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
fireEvent.click(
  within(screen.getByRole("dialog")).getByRole("button", {
    name: "生成新文件",
  }),
);

await waitFor(() =>
  expect(fetch).toHaveBeenCalledWith(
    "/api/runtime/foreign-trade/cleaning/execute",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        sourceValidationRecordId: record.id,
        sourceFilePath: record.filePath,
        targetContractId: "cleaned-lead",
        sourceFingerprint: preview.sourceFingerprint,
        rules: preview.normalizedRules,
        confirmed: true,
      }),
    }),
  ),
);
```

- [ ] **Step 2: Run workspace tests to verify RED**

```bash
npm test -- src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx
```

Expected: FAIL because the workspace does not exist.

- [ ] **Step 3: Implement the confirmation dialog**

Create `ForeignTradeCleaningConfirmDialog.tsx` with this public contract:

```ts
export type ForeignTradeCleaningConfirmDialogProps = {
  open: boolean;
  sourceFilePath: string;
  outputRootLabel: string;
  preview: ForeignTradeCleaningPreview;
  onCancel: () => void;
  onConfirm: () => void;
  submitting: boolean;
};
```

Render `role="dialog"`, `aria-modal="true"`, a named heading, the source path, `artifacts/cleaned-leads/<新版本>/`, row counts, removed columns, dedupe keys, and the exact statement “只生成新文件，不修改源文件”. The confirm button label is “生成新文件”; cancel is available unless `submitting` is true. Trap focus using the project’s existing dialog pattern if one exists; otherwise focus the heading on open and handle Escape when not submitting.

- [ ] **Step 4: Implement the workspace state machine**

Use this discriminated union:

```ts
type WorkspaceState =
  | { phase: "editing"; rules: ForeignTradeCleaningRuleSet }
  | { phase: "previewing"; rules: ForeignTradeCleaningRuleSet }
  | { phase: "ready"; rules: ForeignTradeCleaningRuleSet; preview: ForeignTradeCleaningPreview }
  | { phase: "writing"; rules: ForeignTradeCleaningRuleSet; preview: ForeignTradeCleaningPreview }
  | { phase: "success"; result: ForeignTradeCleaningExecutionResult }
  | { phase: "error"; rules: ForeignTradeCleaningRuleSet; preview?: ForeignTradeCleaningPreview; code: ForeignTradeCleaningErrorCode; message: string };
```

Export:

```ts
export type ForeignTradeCleaningWorkspaceProps = {
  record: ForeignTradeValidationRecord;
  onClose: () => void;
  onSavePlan: (validation: DataContractValidationResult) => void;
  onCreated: (result: ForeignTradeCleaningExecutionResult) => void;
  onWritingChange: (writing: boolean) => void;
  onViewArtifacts: () => void;
};

export function ForeignTradeCleaningWorkspace(
  props: ForeignTradeCleaningWorkspaceProps,
): JSX.Element;
```

Implementation requirements:

- initialize rules with `buildDefaultForeignTradeCleaningRules(record.headers)`;
- use a monotonically increasing request sequence and `AbortController`;
- runtime-check preview and execution payloads;
- retain rules on errors;
- invalidate preview immediately on any rule edit;
- disable record changes and duplicate requests while writing;
- render mapping selects with target required labels;
- render trim as a checkbox/toggle;
- render extra-field mode as a two-option segmented control;
- render dedupe as a checkbox plus target-field checkboxes;
- render preview counts without row samples;
- render output paths with `break-all` and copy buttons;
- render an inline error with the stable error code and a recovery action.
- use `ForeignTradeStatusBadge` for previewing, ready/warning, writing, success, and error labels so every state has both text and semantic color;
- include `targetContractId: "cleaned-lead"` in both preview and execute bodies;
- render a secondary “保存为清洗计划” command inside the workspace and call `onSavePlan(record)` without writing output;
- call `onWritingChange(true)` when execution starts and restore `false` on success, failure, or unmount so the parent can lock record mutation and switching;
- in success, show row-count change, source/output fingerprints, contract status, “复制输出目录”, “查看产物”, and “返回校验历史”; wire “查看产物” to `onViewArtifacts` and “返回校验历史” to `onClose`.

- [ ] **Step 5: Add eligible “配置清洗” history action**

In `ForeignTradeDataContracts.tsx`, show the action only when:

```ts
const canConfigureCleaning =
  (record.contractId === "lead" || record.contractId === "cleaned-lead") &&
  (record.status === "valid" || record.status === "warning" || record.status === "invalid") &&
  (record.missingRequiredFields.length > 0 || record.extraHeaders.length > 0);
```

Use a `SlidersHorizontal` Lucide icon and accessible name `配置清洗：${record.id}`. Keep “生成清洗计划” available inside the workspace rather than adding a third dense row action.

Remove the existing dense row-level “生成清洗计划” action for eligible records and replace it with “配置清洗”. The workspace is the single place that exposes the renamed “保存为清洗计划” command, while ineligible records keep their existing non-cleaning actions.

- [ ] **Step 6: Run workspace and data-contract tests**

```bash
npm test -- \
  src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx \
  src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: PASS.

- [ ] **Step 7: Commit Task 8**

```bash
git add src/components/apps/foreign-trade/ForeignTradeCleaningWorkspace.tsx src/components/apps/foreign-trade/ForeignTradeCleaningConfirmDialog.tsx src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx
git commit -m "feat: add foreign trade cleaning workspace"
```

## Task 9: App Integration, Artifact Refresh, And Output Validation History

**Files:**
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx:180-320,400-570`
- Modify: `src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`
- Modify: `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`

- [ ] **Step 1: Write failing integration tests**

Extend the app-window test mocks and assert:

1. clicking `配置清洗：<recordId>` renders the workspace for that record;
2. only one workspace is active;
3. closing returns focus to the originating action;
4. writing disables close, record delete/clear, and switching to another cleaning record;
5. successful output calls `recordForeignTradeValidationResult()` with:

```ts
{
  result: expect.objectContaining({
    contractId: "cleaned-lead",
    filePath: "/project/artifacts/cleaned-leads/20260711-090807/cleaned-leads.csv",
  }),
  source: "artifact",
  artifactId: "cleaned-lead-table",
}
```

6. successful output refreshes artifact health and then allows the user to switch to the “产物” tab;
7. saving a plan still creates the existing non-destructive task;
8. no success path sends, publishes, uploads, deletes, or overwrites anything.

- [ ] **Step 2: Extract a reusable artifact refresh callback**

Replace the effect-local loader with a `useCallback`:

```ts
const refreshArtifactHealth = useCallback(async (signal?: AbortSignal) => {
  const res = await fetch("/api/runtime/foreign-trade/artifacts/health", {
    cache: "no-store",
    signal,
  });
  if (!res.ok || signal?.aborted) return;
  const payload = (await res.json()) as {
    ok?: boolean;
    health?: ForeignTradeArtifactHealth[];
  };
  if (
    signal?.aborted ||
    !appWindowMountedRef.current ||
    !payload.ok ||
    !Array.isArray(payload.health)
  ) return;
  setArtifactHealthById(
    Object.fromEntries(payload.health.map((health) => [health.artifactId, health])),
  );
}, []);
```

Maintain `appWindowMountedRef` in a mount/unmount effect. The open-window effect creates an `AbortController`, calls `refreshArtifactHealth(controller.signal)`, ignores `AbortError`, and aborts in cleanup. Successful cleaning calls `refreshArtifactHealth()` again; the mounted ref prevents its settled callback from updating state after unmount.

- [ ] **Step 3: Integrate active workspace state**

In the app window:

```ts
const [cleaningRecordId, setCleaningRecordId] = useState<string | null>(null);
const [cleaningWriting, setCleaningWriting] = useState(false);
const cleaningRecord =
  validationRecords.find((record) => record.id === cleaningRecordId) ?? null;

const handleCleaningOutputCreated = (
  result: ForeignTradeCleaningExecutionResult,
) => {
  recordForeignTradeValidationResult({
    result: result.validation,
    source: "artifact",
    artifactId: "cleaned-lead-table",
  });
  void refreshArtifactHealth();
  showToast("已生成新的清洗产物", "ok");
};
```

Pass `cleaningRecord`, `cleaningWriting`, configure/close handlers, task creation, writing-state handler, and output-created handler to `ForeignTradeDataContracts`. While `cleaningWriting` is true, disable history delete/clear/configure actions and ignore close/switch callbacks. If the selected history record is deleted or cleared when unlocked, close the workspace without deleting generated artifacts.

Extend `ForeignTradeDataContractsProps` in this task with the integration contract:

```ts
cleaningRecord: ForeignTradeValidationRecord | null;
cleaningWriting: boolean;
onCloseCleaning: () => void;
onCleaningWritingChange: (writing: boolean) => void;
onCleaningOutputCreated: (result: ForeignTradeCleaningExecutionResult) => void;
onViewCleaningArtifacts: () => void;
```

Add `actionsDisabled: boolean` to the private `ValidationHistory` props. Apply native `disabled` state to remove, clear, and configure controls while writing; handlers must also guard against invocation so keyboard or stale callbacks cannot mutate the active record.

- [ ] **Step 4: Render workspace between history and contract cards**

`ForeignTradeDataContracts` renders:

```tsx
<ValidationHistory
  records={validationRecords}
  onRemove={onRemoveValidationRecord}
  onClear={onClearValidationRecords}
  onCreateCleaningPlanTask={onCreateCleaningPlanTask}
  onConfigureCleaning={onConfigureCleaning}
  actionsDisabled={cleaningWriting}
/>
{cleaningRecord ? (
  <ForeignTradeCleaningWorkspace
    record={cleaningRecord}
    onClose={onCloseCleaning}
    onSavePlan={onCreateCleaningPlanTask}
    onCreated={onCleaningOutputCreated}
    onWritingChange={onCleaningWritingChange}
    onViewArtifacts={onViewCleaningArtifacts}
  />
) : null}
<DataContractCards
  onCopyText={onCopyText}
  onCreateDataContractTask={onCreateDataContractTask}
/>
```

Do not place the workspace inside a history row or contract card.

- [ ] **Step 5: Run UI integration regression tests**

```bash
npm test -- \
  src/__tests__/components/ForeignTradeCleaningWorkspace.test.tsx \
  src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx \
  src/lib/foreign-trade-validation-records.test.ts
```

Expected: PASS with no unresolved `act()` warnings or pending promises.

- [ ] **Step 6: Commit Task 9**

```bash
git add src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
git commit -m "feat: integrate safe cleaning output workflow"
```

## Task 10: Documentation And Full Verification

**Files:**
- Modify: `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`

- [ ] **Step 1: Update the capability table and boundaries**

Add:

```md
| 安全清洗输出 | 已完成 | 读取本地 Lead CSV 数据行，经预览和明确确认后，只向新的 `artifacts/cleaned-leads/<版本>/` 目录写入 CSV、报告和 manifest；源文件保持不变。 |
```

Update the next-phase section so generic contracts, XLSX, large background jobs, fuzzy dedupe, and approval-gated external actions remain future work. Remove any sentence that still says actual cleaning output is unavailable.

- [ ] **Step 2: Run the full automated suite**

```bash
npm test
npm run lint
npm run build
```

Expected:

- all Vitest files and tests pass;
- lint exits 0, allowing only the existing unrelated `ShellUI.test.tsx` `<img>` warning;
- Next production build compiles, type-checks, lints, and generates all pages.

- [ ] **Step 3: Verify source immutability with a real synthetic CSV**

Create a synthetic UTF-8 CSV under an allowed temporary project directory containing no real customer information. Record its SHA-256 before preview and execute:

```bash
shasum -a 256 .tmp/phase4-cleaning-source.csv
```

Use the UI to preview and generate one version. Run the same command afterward. Expected: hashes are identical.

- [ ] **Step 4: Run the UI consistency pass and Playwright desktop verification**

At 1440x900 verify:

- workspace density, 6px-8px radii, borders, typography roles, and cyan/amber/emerald/rose semantic states match `DESIGN.md` and existing console tokens;
- buttons, selects, checkboxes, segmented controls, panels, and badges remain one coherent component family with no raw one-off colors where an existing semantic class applies;
- hover, focus-visible, selected, disabled, loading, empty, warning, error, ready, confirmation, and success states are visibly distinct and keyboard reachable;
- heading order, dialog naming, focus entry/return, contrast, and status text remain accessible without relying on color;
- eligible history action opens the full-width workspace;
- mapping controls, segmented extra-field mode, dedupe keys, preview counts, and actions do not overlap;
- preview creates no files;
- confirmation displays source, destination, rules, counts, and the non-overwrite statement;
- execution creates exactly one version directory;
- success paths and artifact navigation are reachable;
- output validation appears once in history.

- [ ] **Step 5: Run Playwright narrow verification**

At 390x844 verify:

- mapping rows stack without horizontal overflow;
- long source/output paths wrap;
- dedupe controls and confirm dialog remain reachable;
- buttons and segmented controls retain usable touch targets and visible focus states;
- loading, warning, error, ready, confirmation, and success states are legible;
- no sticky or floating control obscures content.

- [ ] **Step 6: Inspect generated files and clean test artifacts**

Verify:

```text
artifacts/cleaned-leads/<version>/cleaned-leads.csv
artifacts/cleaned-leads/<version>/report.md
artifacts/cleaned-leads/<version>/manifest.json
```

Confirm report/manifest contain no full source row. Remove only the synthetic input and the exact version directory created by this test. Do not remove other artifact directories or user data.

- [ ] **Step 7: Run final repository checks**

```bash
git diff --check
rg -n "T[B]D|T[O]DO|F[I]XME|phase4-cleaning-source" src docs /Volumes/MacSSD/项目开发/外贸全流程/artifacts --glob '!docs/superpowers/plans/2026-07-11-foreign-trade-ops-console-phase-4.md' 2>/dev/null
test ! -e .tmp/phase4-cleaning-source.csv
test -z "$(find /Volumes/MacSSD/项目开发/外贸全流程/artifacts/cleaned-leads \( -name '.tmp-cleaning-*' -o -name '*.lock' \) -print -quit 2>/dev/null)"
git status --short --branch
```

Expected: no whitespace errors; the scan reports no unexpected incomplete markers or synthetic-source references outside this plan; the explicit fixture and server-fixed artifact temp/lock checks exit 0; no generated test version remains; and only the intentional documentation changes are uncommitted.

- [ ] **Step 8: Commit Task 10**

```bash
git add docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md
git commit -m "docs: align safe foreign trade cleaning output"
```

## Acceptance Criteria

- Eligible Lead/Cleaned Lead validation records can open the cleaning workspace.
- Preview reads rows but writes nothing and returns no customer row values.
- Field mapping, trim, extra-field handling, and exact dedupe are explicit and deterministic.
- Rules changing after preview require a new preview.
- Execution requires `confirmed: true` and an unchanged source fingerprint.
- Source bytes are identical before and after success or failure.
- Output is written only to a new `artifacts/cleaned-leads/<version>/` directory.
- No existing output directory or file is overwritten.
- CSV, report, and manifest are complete before the version becomes discoverable.
- Output CSV is UTF-8 and passes the Cleaned Lead header contract as `valid` or `warning`.
- Empty required values are reported, not invented or silently dropped.
- Empty dedupe keys are never merged.
- Artifact health discovers the generated CSV, report, and manifest without following symlinks.
- The output validation result is appended once to independent validation history.
- Existing cleaning-plan tasks remain available and separate from history.
- No mail, batch send, reply, publish, upload, entitlement change, source overwrite, or customer-data deletion is introduced.
- Desktop and 390px UI checks pass without overlap or unreachable controls.
- Full tests, lint, build, source-hash comparison, and repository cleanup pass.
