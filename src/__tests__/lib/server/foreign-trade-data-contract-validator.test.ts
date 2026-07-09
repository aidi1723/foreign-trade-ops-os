import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { validateDataContractCsvFile } from "@/lib/server/foreign-trade-data-contract-validator";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-contract-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
});

describe("foreign trade data contract validator", () => {
  it("marks a CSV valid when required fields are present", async () => {
    const csvPath = path.join(tmpDir, "leads.csv");
    await writeFile(
      csvPath,
      "lead_id,source,company_name,country,source_file,created_at,email\n1,maps,Acme,US,leads.csv,2026-07-09,a@example.com\n",
    );

    const result = await validateDataContractCsvFile({
      contractId: "lead",
      filePath: csvPath,
      allowedRoots: [tmpDir],
      now: () => 1,
    });

    expect(result).toMatchObject({
      ok: true,
      status: "valid",
      contractId: "lead",
      filePath: csvPath,
      headers: ["lead_id", "source", "company_name", "country", "source_file", "created_at", "email"],
      missingRequiredFields: [],
      checkedAt: 1,
    });
  });

  it("reports missing required fields and extra headers without reading row content", async () => {
    const csvPath = path.join(tmpDir, "bad.csv");
    await writeFile(csvPath, "lead_id,source,company_name,unexpected_column\nlead-1,maps,Acme,secret\n");

    const result = await validateDataContractCsvFile({
      contractId: "lead",
      filePath: csvPath,
      allowedRoots: [tmpDir],
      now: () => 2,
    });

    expect(result).toMatchObject({
      ok: true,
      status: "invalid",
      missingRequiredFields: ["country", "source_file", "created_at"],
      extraHeaders: ["unexpected_column"],
      rowContentInspected: false,
      checkedAt: 2,
    });
  });

  it("rejects unsupported extensions and paths outside allowed roots", async () => {
    const csvPath = path.join(tmpDir, "nested", "leads.csv");
    await mkdir(path.dirname(csvPath), { recursive: true });
    await writeFile(csvPath, "lead_id\n");

    await expect(
      validateDataContractCsvFile({
        contractId: "lead",
        filePath: csvPath.replace(/\.csv$/, ".xlsx"),
        allowedRoots: [tmpDir],
      }),
    ).resolves.toMatchObject({
      ok: false,
      status: "unsupported-file-type",
    });

    await expect(
      validateDataContractCsvFile({
        contractId: "lead",
        filePath: csvPath,
        allowedRoots: [path.join(tmpDir, "other")],
      }),
    ).resolves.toMatchObject({
      ok: false,
      status: "blocked-path",
    });
  });
});
