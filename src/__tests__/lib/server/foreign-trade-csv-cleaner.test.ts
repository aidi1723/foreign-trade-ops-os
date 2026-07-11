import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  truncate,
  writeFile,
  type FileHandle,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "csv-parse/sync";

import {
  buildDefaultForeignTradeCleaningRules,
  FOREIGN_TRADE_CLEANING_MAX_BYTES,
  FOREIGN_TRADE_CLEANING_MAX_ROWS,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";
import {
  inspectForeignTradeCsvSource,
  previewForeignTradeCsvCleaning,
  writeForeignTradeCleanedCsv,
} from "@/lib/server/foreign-trade-csv-cleaner";

const contract = dataContracts.find(({ id }) => id === "cleaned-lead")!;
const targetFields = contract.fields.map(({ key }) => key);
const requiredFields = contract.fields.filter(({ required }) => required).map(({ key }) => key);

let tempDirectory: string;
let allowedRoot: string;

beforeEach(async () => {
  tempDirectory = await mkdtemp(path.join(os.tmpdir(), "foreign-trade-csv-cleaner-"));
  allowedRoot = path.join(tempDirectory, "allowed");
  await mkdir(allowedRoot);
});

afterEach(async () => {
  await rm(tempDirectory, { recursive: true, force: true });
});

function sha256(bytes: string | Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function rules(
  mappings: Partial<Record<(typeof targetFields)[number], string | null>> = {},
  overrides: Partial<Omit<ForeignTradeCleaningRuleSet, "fieldMappings">> = {},
): ForeignTradeCleaningRuleSet {
  return {
    fieldMappings: Object.fromEntries(targetFields.map((target) => [target, mappings[target] ?? null])),
    trimValues: true,
    extraFieldMode: "retain",
    dedupeEnabled: true,
    dedupeKeys: ["duplicate_key"],
    ...overrides,
  };
}

function fixtureRules(overrides: Partial<Omit<ForeignTradeCleaningRuleSet, "fieldMappings">> = {}) {
  return rules(
    {
      lead_id: "lead_id",
      normalized_company_name: "company_name",
      normalized_email: "email",
      duplicate_key: "email",
    },
    overrides,
  );
}

async function writeSource(name: string, content: string | Buffer) {
  const filePath = path.join(allowedRoot, name);
  await writeFile(filePath, content);
  return filePath;
}

async function getFileHandlePrototype(filePath: string) {
  const probeHandle = await open(filePath, "r");
  const prototype = Object.getPrototypeOf(probeHandle) as {
    createReadStream: FileHandle["createReadStream"];
  };
  await probeHandle.close();
  return prototype;
}

async function captureDirectory() {
  const entries = await readdir(allowedRoot);
  return Object.fromEntries(
    await Promise.all(entries.sort().map(async (entry) => [entry, await readFile(path.join(allowedRoot, entry), "hex")])),
  );
}

async function expectCleaningError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
    throw new Error("expected CSV cleaning to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(ForeignTradeCleaningError);
    expect(error).toMatchObject({ code });
    expect((error as Error).message).not.toMatch(/Acme|customer@example|outside-secret/);
    return error as ForeignTradeCleaningError;
  }
}

describe("inspectForeignTradeCsvSource", () => {
  it("returns the safe path, exact byte size, and SHA-256 of validated UTF-8 CSV bytes", async () => {
    const bytes = Buffer.from("\ufefflead_id,company_name\r\n1,Acme\r\n", "utf8");
    const sourceFilePath = await writeSource("leads.csv", bytes);

    await expect(inspectForeignTradeCsvSource({ sourceFilePath, allowedRoots: [allowedRoot] })).resolves.toEqual({
      safeFilePath: await realpath(sourceFilePath),
      size: bytes.length,
      sha256: sha256(bytes),
    });
  });

  it("rejects non-CSV paths, invalid UTF-8, oversized input, and unsafe paths with typed errors", async () => {
    const textFile = await writeSource("leads.txt", "lead_id\n1\n");
    const invalidUtf8 = await writeSource("invalid.csv", Buffer.from([0x68, 0x0a, 0xff]));
    const oversized = await writeSource("large.csv", "header\nvalue\n");
    const outsideRoot = path.join(tempDirectory, "outside");
    await mkdir(outsideRoot);
    const outside = path.join(outsideRoot, "outside.csv");
    await writeFile(outside, "outside-secret\n");
    const linked = path.join(allowedRoot, "linked.csv");
    await symlink(outside, linked);

    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath: textFile, allowedRoots: [allowedRoot] }),
      "INVALID_RULES",
    );
    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath: invalidUtf8, allowedRoots: [allowedRoot] }),
      "UNSUPPORTED_ENCODING",
    );
    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath: oversized, allowedRoots: [allowedRoot], maxBytes: 5 }),
      "FILE_TOO_LARGE",
    );
    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath: linked, allowedRoots: [allowedRoot] }),
      "UNSAFE_PATH",
    );
    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath: outside, allowedRoots: [allowedRoot] }),
      "UNSAFE_PATH",
    );
  });

  it("accepts the default byte limit and rejects one byte over it during preflight", async () => {
    const sourceFilePath = await writeSource("sparse.csv", "");
    await truncate(sourceFilePath, FOREIGN_TRADE_CLEANING_MAX_BYTES);

    await expect(inspectForeignTradeCsvSource({
      sourceFilePath,
      allowedRoots: [allowedRoot],
    })).resolves.toMatchObject({ size: FOREIGN_TRADE_CLEANING_MAX_BYTES });

    await truncate(sourceFilePath, FOREIGN_TRADE_CLEANING_MAX_BYTES + 1);
    const createReadStreamSpy = vi.spyOn(
      await getFileHandlePrototype(sourceFilePath),
      "createReadStream",
    );
    try {
      await expectCleaningError(
        inspectForeignTradeCsvSource({ sourceFilePath, allowedRoots: [allowedRoot] }),
        "FILE_TOO_LARGE",
      );
      expect(createReadStreamSpy).not.toHaveBeenCalled();
    } finally {
      createReadStreamSpy.mockRestore();
    }
  });

  it("accepts a multibyte UTF-8 code point split across one-byte stream chunks", async () => {
    const bytes = Buffer.from("lead_id\n\u4e2d\n", "utf8");
    const sourceFilePath = await writeSource("split-utf8.csv", bytes);
    const fileHandlePrototype = await getFileHandlePrototype(sourceFilePath);
    const originalCreateReadStream = fileHandlePrototype.createReadStream;
    const createReadStreamSpy = vi.spyOn(fileHandlePrototype, "createReadStream").mockImplementation(function (
      this: FileHandle,
      options,
    ) {
      return originalCreateReadStream.call(this, { ...options, highWaterMark: 1 });
    });

    try {
      await expect(inspectForeignTradeCsvSource({
        sourceFilePath,
        allowedRoots: [allowedRoot],
      })).resolves.toMatchObject({ size: bytes.length, sha256: sha256(bytes) });
      expect(createReadStreamSpy).toHaveBeenCalledTimes(1);
    } finally {
      createReadStreamSpy.mockRestore();
    }
  });

  it("rejects an incomplete final UTF-8 code point during decoder flush", async () => {
    const sourceFilePath = await writeSource(
      "incomplete-utf8.csv",
      Buffer.concat([Buffer.from("lead_id\n", "utf8"), Buffer.from([0xe4, 0xb8])]),
    );

    await expectCleaningError(
      inspectForeignTradeCsvSource({ sourceFilePath, allowedRoots: [allowedRoot] }),
      "UNSUPPORTED_ENCODING",
    );
  });
});

describe("previewForeignTradeCsvCleaning", () => {
  it("parses BOM, CRLF, quoted commas/newlines and returns aggregate-only deterministic preview data", async () => {
    const csv = [
      "\ufefflead_id,company_name,email,legacy_note",
      ' 1 ," Acme, Inc "," customer@example.com "," first\r\nline "',
      ' 2 ,"Acme duplicate","customer@example.com"," duplicate "',
      ' 3 ," Empty Key ","   "," keep "',
      ' 4 ," Internal   Spaces ","other@example.com"," final "',
    ].join("\r\n");
    const sourceFilePath = await writeSource("leads.csv", csv);
    const before = await captureDirectory();

    const preview = await previewForeignTradeCsvCleaning({
      sourceFilePath,
      allowedRoots: [allowedRoot],
      rules: fixtureRules(),
    });

    expect(preview).toEqual({
      sourceFingerprint: sha256(Buffer.from(csv)),
      sourceSize: Buffer.byteLength(csv),
      inputRowCount: 4,
      outputRowCount: 3,
      duplicateRowCount: 1,
      skippedDedupeRowCount: 1,
      addedFields: ["duplicate_status", "field_quality_score", "email_validity_status", "cleaning_notes"],
      mappedFields: targetFields.map((target) => ({
        target,
        source: fixtureRules().fieldMappings[target],
      })),
      retainedExtraFields: ["company_name", "email", "legacy_note"],
      removedExtraFields: [],
      requiredEmptyCounts: Object.fromEntries(requiredFields.map((field) => [
        field,
        field === "duplicate_key" ? 1 : ["duplicate_status", "field_quality_score"].includes(field) ? 3 : 0,
      ])),
      normalizedRules: fixtureRules(),
      warnings: [
        { code: "REQUIRED_VALUES_EMPTY", message: expect.any(String) },
        { code: "EMPTY_DEDUPE_KEYS", message: expect.any(String) },
        { code: "EXTRA_FIELDS_RETAINED", message: expect.any(String) },
      ],
    });
    expect(JSON.stringify(preview)).not.toMatch(/Acme, Inc|customer@example\.com|other@example\.com/);
    expect(await captureDirectory()).toEqual(before);
  });

  it("remove mode reports removed extras and dedupe-off preserves all input rows", async () => {
    const sourceFilePath = await writeSource(
      "leads.csv",
      "lead_id,company_name,email,legacy_note\n1,One,same@example.com,a\n2,Two,same@example.com,b\n",
    );
    const preview = await previewForeignTradeCsvCleaning({
      sourceFilePath,
      allowedRoots: [allowedRoot],
      rules: fixtureRules({ extraFieldMode: "remove", dedupeEnabled: false, dedupeKeys: [] }),
    });

    expect(preview).toMatchObject({
      inputRowCount: 2,
      outputRowCount: 2,
      duplicateRowCount: 0,
      skippedDedupeRowCount: 0,
      retainedExtraFields: [],
      removedExtraFields: ["company_name", "email", "legacy_note"],
    });
    expect(preview.warnings.map(({ code }) => code)).not.toContain("EXTRA_FIELDS_RETAINED");

    const destinationFilePath = path.join(allowedRoot, "removed-extras.csv");
    await writeForeignTradeCleanedCsv({
      sourceFilePath,
      destinationFilePath,
      allowedRoots: [allowedRoot],
      rules: fixtureRules({ extraFieldMode: "remove", dedupeEnabled: false, dedupeKeys: [] }),
    });
    const [writtenHeaders] = parse(await readFile(destinationFilePath), { columns: false });
    expect(writtenHeaders).toEqual(targetFields);
  });

  it("uses exact multi-key tuples without collisions, skips any empty key, and keeps the first input row", async () => {
    const separator = "\u001f";
    const sourceFilePath = await writeSource(
      "leads.csv",
      [
        "lead_id,company_name,email",
        `1,a${separator}b,c`,
        `2,a,b${separator}c`,
        `3,a${separator}b,c`,
        "4,,c",
        "5,a,",
      ].join("\n"),
    );
    const preview = await previewForeignTradeCsvCleaning({
      sourceFilePath,
      allowedRoots: [allowedRoot],
      rules: fixtureRules({ dedupeKeys: ["normalized_company_name", "normalized_email"] }),
    });

    expect(preview).toMatchObject({
      inputRowCount: 5,
      outputRowCount: 4,
      duplicateRowCount: 1,
      skippedDedupeRowCount: 2,
    });
  });

  it("maps null to empty strings, retains required-empty rows, and trims only string ends", async () => {
    const sourceFilePath = await writeSource(
      "leads.csv",
      "lead_id,company_name,email,legacy_note\n 1 , Internal   Space , x@example.com ,  keep   inside  \n",
    );
    const destinationFilePath = path.join(allowedRoot, "clean.csv");

    const result = await writeForeignTradeCleanedCsv({
      sourceFilePath,
      destinationFilePath,
      allowedRoots: [allowedRoot],
      rules: fixtureRules({ dedupeEnabled: false, dedupeKeys: [] }),
    });
    const rows = parse(await readFile(destinationFilePath), { bom: true, columns: true });

    expect(rows).toEqual([expect.objectContaining({
      lead_id: "1",
      normalized_company_name: "Internal   Space",
      duplicate_status: "",
      company_name: "Internal   Space",
      email: "x@example.com",
      legacy_note: "keep   inside",
    })]);
    expect(result.preview.requiredEmptyCounts).toMatchObject({ duplicate_status: 1, field_quality_score: 1 });
    expect(result.preview.outputRowCount).toBe(1);
  });

  it.each([
    ["malformed row width", "a,b\n1\n"],
    ["empty header", "a,,b\n1,2,3\n"],
    ["duplicate header", "a,a\n1,2\n"],
    ["missing header", ""],
  ])("rejects %s without exposing record values", async (_label, csv) => {
    const sourceFilePath = await writeSource("bad.csv", csv);
    const error = await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath,
        allowedRoots: [allowedRoot],
        rules: buildDefaultForeignTradeCleaningRules([]),
      }),
      "INVALID_RULES",
    );
    expect(error.message).toMatch(/CSV|header|column|structure/i);
    expect(error.message).not.toContain("1,2,3");
  });

  it("returns INVALID_RULES for malformed rules and source-header mismatches", async () => {
    const sourceFilePath = await writeSource("leads.csv", "lead_id\n1\n");
    await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath,
        allowedRoots: [allowedRoot],
        rules: undefined as unknown as ForeignTradeCleaningRuleSet,
      }),
      "INVALID_RULES",
    );
    await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath,
        allowedRoots: [allowedRoot],
        rules: rules({ lead_id: "missing_header" }),
      }),
      "INVALID_RULES",
    );
  });

  it("counts only data rows and enforces the injected row boundary before accepting limit plus one", async () => {
    const exactLimit = await writeSource("exact.csv", "lead_id\n1\n2\n");
    const overLimit = await writeSource("over.csv", "lead_id\n1\n2\n3\n");
    const validRules = rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] });

    await expect(previewForeignTradeCsvCleaning({
      sourceFilePath: exactLimit,
      allowedRoots: [allowedRoot],
      rules: validRules,
      maxRows: 2,
    })).resolves.toMatchObject({ inputRowCount: 2, outputRowCount: 2 });
    await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath: overLimit,
        allowedRoots: [allowedRoot],
        rules: validRules,
        maxRows: 2,
      }),
      "ROW_LIMIT_EXCEEDED",
    );
  });

  it("enforces the default data-row limit at exactly 100,000 rows", async () => {
    const exactLimit = await writeSource(
      "default-exact.csv",
      `lead_id\n${"1\n".repeat(FOREIGN_TRADE_CLEANING_MAX_ROWS)}`,
    );
    const overLimit = await writeSource(
      "default-over.csv",
      `lead_id\n${"1\n".repeat(FOREIGN_TRADE_CLEANING_MAX_ROWS + 1)}`,
    );
    const validRules = rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] });

    await expect(previewForeignTradeCsvCleaning({
      sourceFilePath: exactLimit,
      allowedRoots: [allowedRoot],
      rules: validRules,
    })).resolves.toMatchObject({
      inputRowCount: FOREIGN_TRADE_CLEANING_MAX_ROWS,
      outputRowCount: FOREIGN_TRADE_CLEANING_MAX_ROWS,
    });
    await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath: overLimit,
        allowedRoots: [allowedRoot],
        rules: validRules,
      }),
      "ROW_LIMIT_EXCEEDED",
    );
  }, 20_000);

  it("rejects invalid UTF-8 and preflight overflow with stable codes", async () => {
    const invalidUtf8 = await writeSource("invalid.csv", Buffer.from([0x68, 0x0a, 0xff]));
    const oversized = await writeSource("large.csv", "lead_id\n1\n");
    const validRules = rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] });

    await expectCleaningError(
      previewForeignTradeCsvCleaning({ sourceFilePath: invalidUtf8, allowedRoots: [allowedRoot], rules: validRules }),
      "UNSUPPORTED_ENCODING",
    );
    await expectCleaningError(
      previewForeignTradeCsvCleaning({
        sourceFilePath: oversized,
        allowedRoots: [allowedRoot],
        rules: validRules,
        maxBytes: 5,
      }),
      "FILE_TOO_LARGE",
    );
  });

  it("rejects growth after descriptor preflight through the during-pass byte limit", async () => {
    const growing = await writeSource("growing.csv", "lead_id\n1\n");
    const initialSize = (await readFile(growing)).length;
    const validRules = rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] });
    const fileHandlePrototype = await getFileHandlePrototype(growing);
    const originalCreateReadStream = fileHandlePrototype.createReadStream;
    const createReadStreamSpy = vi.spyOn(fileHandlePrototype, "createReadStream").mockImplementation(function (
      this: FileHandle,
      options,
    ) {
      appendFileSync(growing, "2\n");
      return originalCreateReadStream.call(this, options);
    });

    try {
      await expectCleaningError(
        previewForeignTradeCsvCleaning({
          sourceFilePath: growing,
          allowedRoots: [allowedRoot],
          rules: validRules,
          maxBytes: initialSize,
        }),
        "FILE_TOO_LARGE",
      );
      expect(createReadStreamSpy).toHaveBeenCalledTimes(1);
      expect((await readFile(growing)).length).toBeGreaterThan(initialSize);
    } finally {
      createReadStreamSpy.mockRestore();
    }
  });
});

describe("writeForeignTradeCleanedCsv", () => {
  it("streams a standard quoted CSV in contract order, returns exact hashes, and creates only the destination", async () => {
    const source = "lead_id,company_name,email,legacy_note\n 1 ,\"Acme, Inc\",x@example.com,note\n";
    const sourceFilePath = await writeSource("leads.csv", source);
    const destinationFilePath = path.join(allowedRoot, "cleaned.csv");
    const cleaningRules = fixtureRules();
    const standalonePreview = await previewForeignTradeCsvCleaning({
      sourceFilePath,
      allowedRoots: [allowedRoot],
      rules: cleaningRules,
    });

    const result = await writeForeignTradeCleanedCsv({
      sourceFilePath,
      destinationFilePath,
      allowedRoots: [allowedRoot],
      rules: cleaningRules,
    });
    const output = await readFile(destinationFilePath);
    const records = parse(output, { bom: true, columns: false });

    expect(records[0]).toEqual([...targetFields, "company_name", "email", "legacy_note"]);
    expect(records[1]).toEqual([
      "1", "Acme, Inc", "x@example.com", "x@example.com", "", "", "", "",
      "Acme, Inc", "x@example.com", "note",
    ]);
    expect(output.toString("utf8")).toContain('"Acme, Inc"');
    expect(result).toEqual({
      preview: standalonePreview,
      processedSourceFingerprint: sha256(source),
      outputFingerprint: sha256(output),
      outputSize: output.length,
    });
    expect(await readdir(allowedRoot)).toEqual(["cleaned.csv", "leads.csv"]);
  });

  it("uses exclusive creation and does not overwrite an existing destination", async () => {
    const sourceFilePath = await writeSource("leads.csv", "lead_id\n1\n");
    const destinationFilePath = await writeSource("existing.csv", "do-not-overwrite");

    await expectCleaningError(
      writeForeignTradeCleanedCsv({
        sourceFilePath,
        destinationFilePath,
        allowedRoots: [allowedRoot],
        rules: rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] }),
      }),
      "WRITE_FAILED",
    );
    await expect(readFile(destinationFilePath, "utf8")).resolves.toBe("do-not-overwrite");
  });

  it.each([
    ["a synchronous invalid path", path.join("invalid\0destination.csv")],
    ["an asynchronous directory open failure", "destination.csv"],
  ])("classifies %s as WRITE_FAILED without exposing source values", async (failureKind, destinationName) => {
    const sourceValue = `private-${failureKind.replaceAll(" ", "-")}`;
    const sourceFilePath = await writeSource("write-failure-source.csv", `lead_id\n${sourceValue}\n`);
    const destinationFilePath = path.join(allowedRoot, destinationName);
    if (failureKind.startsWith("an asynchronous")) await mkdir(destinationFilePath);

    const error = await expectCleaningError(
      writeForeignTradeCleanedCsv({
        sourceFilePath,
        destinationFilePath,
        allowedRoots: [allowedRoot],
        rules: rules({ lead_id: "lead_id" }, { dedupeEnabled: false, dedupeKeys: [] }),
      }),
      "WRITE_FAILED",
    );
    expect(error.message).not.toContain(sourceValue);
  });

  it("preserves a late parse error and leaves any partial output only in caller-owned staging", async () => {
    const source = "lead_id,company_name\nsafe-id,Private Customer\nmalformed,row,extra\n";
    const sourceFilePath = await writeSource("late-malformed.csv", source);
    const stagingDirectory = path.join(allowedRoot, "request-stage");
    const destinationFilePath = path.join(stagingDirectory, "cleaned.csv");
    await mkdir(stagingDirectory);

    const error = await expectCleaningError(
      writeForeignTradeCleanedCsv({
        sourceFilePath,
        destinationFilePath,
        allowedRoots: [allowedRoot],
        rules: rules(
          { lead_id: "lead_id", normalized_company_name: "company_name" },
          { dedupeEnabled: false, dedupeKeys: [] },
        ),
      }),
      "INVALID_RULES",
    );

    expect(error.message).not.toMatch(/safe-id|Private Customer|malformed/);
    await expect(readFile(sourceFilePath, "utf8")).resolves.toBe(source);
    await expect(readFile(destinationFilePath)).resolves.toBeInstanceOf(Buffer);
    expect((await readdir(stagingDirectory)).sort()).toEqual(["cleaned.csv"]);
    expect((await readdir(allowedRoot)).sort()).toEqual(["late-malformed.csv", "request-stage"]);
  });
});
