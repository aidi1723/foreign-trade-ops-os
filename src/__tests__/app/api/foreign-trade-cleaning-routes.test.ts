import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const serviceMocks = vi.hoisted(() => ({ preview: vi.fn(), execute: vi.fn() }));
vi.mock("@/lib/server/foreign-trade-cleaning-service", async () => ({
  ...await vi.importActual<typeof import("@/lib/server/foreign-trade-cleaning-service")>(
    "@/lib/server/foreign-trade-cleaning-service",
  ),
  previewForeignTradeCleaningFromRecord: serviceMocks.preview,
  executeForeignTradeCleaningFromRecord: serviceMocks.execute,
}));

import { POST as previewPost, runtime as previewRuntime } from "@/app/api/runtime/foreign-trade/cleaning/preview/route";
import { POST as executePost, runtime as executeRuntime } from "@/app/api/runtime/foreign-trade/cleaning/execute/route";
import {
  isForeignTradeCleaningExecutionResult,
  isForeignTradeCleaningPreview,
} from "@/lib/foreign-trade-cleaning";
import { dataContracts } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";

const targetFields = dataContracts.find(({ id }) => id === "cleaned-lead")!.fields.map(({ key }) => key);
const previousToken = process.env.AGENTCORE_API_AUTH_TOKEN;

function rules(patch: Record<string, unknown> = {}) {
  return {
    fieldMappings: Object.fromEntries(targetFields.map((field) => [field, null])),
    trimValues: true,
    extraFieldMode: "remove",
    dedupeEnabled: false,
    dedupeKeys: [],
    ...patch,
  };
}

function previewBody(patch: Record<string, unknown> = {}) {
  return {
    sourceValidationRecordId: "record-1",
    sourceFilePath: "/tmp/leads.csv",
    targetContractId: "cleaned-lead",
    rules: rules(),
    ...patch,
  };
}

function executeBody(patch: Record<string, unknown> = {}) {
  return {
    ...previewBody(),
    sourceFingerprint: "a".repeat(64),
    confirmed: true,
    ...patch,
  };
}

function previewFixture() {
  return {
    sourceFingerprint: "a".repeat(64),
    sourceSize: 100,
    inputRowCount: 2,
    outputRowCount: 2,
    duplicateRowCount: 0,
    skippedDedupeRowCount: 0,
    addedFields: [...targetFields],
    mappedFields: targetFields.map((target) => ({ target, source: null })),
    retainedExtraFields: [],
    removedExtraFields: ["legacy"],
    requiredEmptyCounts: { lead_id: 2 },
    normalizedRules: rules(),
    warnings: [],
  };
}

function executionFixture() {
  return {
    outputDirectory: "/tmp/output",
    csvFilePath: "/tmp/output/cleaned-leads.csv",
    reportFilePath: "/tmp/output/report.md",
    manifestFilePath: "/tmp/output/manifest.json",
    sourceFingerprint: "a".repeat(64),
    outputFingerprint: "b".repeat(64),
    inputRowCount: 2,
    outputRowCount: 2,
    duplicateRowCount: 0,
    validation: {
      ok: true,
      status: "valid",
      contractId: "cleaned-lead",
      contractTitle: "Cleaned Lead",
      filePath: "/tmp/output/cleaned-leads.csv",
      headers: [...targetFields],
      expectedFields: [...targetFields],
      requiredFields: ["lead_id"],
      missingFields: [],
      missingRequiredFields: [],
      extraHeaders: [],
      rowContentInspected: false,
      message: "valid",
      checkedAt: 1,
    },
  };
}

function request(body: unknown, url = "http://localhost/api/runtime/foreign-trade/cleaning") {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    ok: false,
    error: { code, message: expect.any(String) },
  });
}

async function expectExactError(
  response: Response,
  status: number,
  code: string,
  message: string,
) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ ok: false, error: { code, message } });
}

async function expectUnauthorized(response: Response) {
  expect(response.status).toBe(403);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    ok: false,
    error: {
      code: "UNSAFE_PATH",
      message: "The cleaning request is not permitted.",
    },
  });
}

describe("foreign trade cleaning API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.AGENTCORE_API_AUTH_TOKEN;
    serviceMocks.preview.mockResolvedValue(previewFixture());
    serviceMocks.execute.mockResolvedValue(executionFixture());
  });

  afterEach(() => {
    if (previousToken === undefined) delete process.env.AGENTCORE_API_AUTH_TOKEN;
    else process.env.AGENTCORE_API_AUTH_TOKEN = previousToken;
  });

  it("uses the node runtime", () => {
    expect(previewRuntime).toBe("nodejs");
    expect(executeRuntime).toBe("nodejs");
  });

  it.each([[previewPost, "preview"], [executePost, "execute"]] as const)(
    "rejects remote and unauthorized %s requests before reading the body",
    async (handler, _label) => {
      process.env.AGENTCORE_API_AUTH_TOKEN = "secret";
      const remote = request({}, "http://evil.example/api/runtime/foreign-trade/cleaning");
      const remoteJson = vi.spyOn(remote, "json");
      const remoteResponse = await handler(remote);
      await expectUnauthorized(remoteResponse);
      expect(remoteJson).not.toHaveBeenCalled();

      const local = request({});
      const localJson = vi.spyOn(local, "json");
      const localResponse = await handler(local);
      await expectUnauthorized(localResponse);
      expect(localJson).not.toHaveBeenCalled();
    },
  );

  it.each([[previewPost, "preview"], [executePost, "execute"]] as const)(
    "rejects invalid JSON on %s with the stable error envelope",
    async (handler, _label) => {
      await expectError(await handler(request("{")), 400, "INVALID_RULES");
    },
  );

  it.each([
    ["null", null],
    ["array", []],
    ["blank record ID", previewBody({ sourceValidationRecordId: " " })],
    ["blank path", previewBody({ sourceFilePath: "" })],
    ["wrong target", previewBody({ targetContractId: "lead" })],
    ["extra output root", previewBody({ outputRoot: "/tmp/injected" })],
    ["extra project root", previewBody({ projectRoot: "/tmp/injected" })],
    ["wrong boolean", previewBody({ rules: rules({ trimValues: "true" }) })],
    ["wrong mode", previewBody({ rules: rules({ extraFieldMode: "archive" }) })],
    ["mapping array", previewBody({ rules: rules({ fieldMappings: [] }) })],
    ["bad mapping value", previewBody({ rules: rules({ fieldMappings: { lead_id: 7 } }) })],
    ["missing mapping target", previewBody({ rules: rules({
      fieldMappings: Object.fromEntries(targetFields.slice(1).map((field) => [field, null])),
    }) })],
    ["extra mapping target", previewBody({ rules: rules({
      fieldMappings: { ...rules().fieldMappings, private_destination: null },
    }) })],
    ["wrong dedupe enabled", previewBody({ rules: rules({ dedupeEnabled: 1 }) })],
    ["wrong dedupe keys", previewBody({ rules: rules({ dedupeKeys: [7] }) })],
    ["invalid dedupe target", previewBody({ rules: rules({ dedupeKeys: ["private_destination"] }) })],
    ["enabled empty dedupe keys", previewBody({ rules: rules({ dedupeEnabled: true, dedupeKeys: [] }) })],
    ["duplicate dedupe keys", previewBody({ rules: rules({ dedupeKeys: ["lead_id", "lead_id"] }) })],
    ["extra rule", previewBody({ rules: rules({ destination: "/tmp/injected" }) })],
  ])("rejects preview body with %s", async (_label, body) => {
    await expectError(await previewPost(request(body)), 400, "INVALID_RULES");
    expect(serviceMocks.preview).not.toHaveBeenCalled();
  });

  it.each([
    ["missing mapping target", rules({
      fieldMappings: Object.fromEntries(targetFields.slice(1).map((field) => [field, null])),
    })],
    ["extra mapping target", rules({
      fieldMappings: { ...rules().fieldMappings, private_destination: null },
    })],
    ["invalid dedupe target", rules({ dedupeKeys: ["private_destination"] })],
    ["enabled empty dedupe keys", rules({ dedupeEnabled: true, dedupeKeys: [] })],
    ["duplicate dedupe keys", rules({ dedupeKeys: ["lead_id", "lead_id"] })],
  ])("rejects execute rules with %s", async (_label, invalidRules) => {
    await expectError(
      await executePost(request(executeBody({ rules: invalidRules }))),
      400,
      "INVALID_RULES",
    );
    expect(serviceMocks.execute).not.toHaveBeenCalled();
  });

  it.each([
    ["missing confirmation", (() => { const body = executeBody(); delete (body as Partial<typeof body>).confirmed; return body; })()],
    ["false confirmation", executeBody({ confirmed: false })],
    ["missing fingerprint", (() => { const body = executeBody(); delete (body as Partial<typeof body>).sourceFingerprint; return body; })()],
    ["uppercase fingerprint", executeBody({ sourceFingerprint: "A".repeat(64) })],
    ["short fingerprint", executeBody({ sourceFingerprint: "a".repeat(63) })],
    ["non-hex fingerprint", executeBody({ sourceFingerprint: "g".repeat(64) })],
    ["extra destination", executeBody({ destination: "/tmp/injected" })],
  ])("rejects execute body with %s", async (_label, body) => {
    await expectError(await executePost(request(body)), 400, "INVALID_RULES");
    expect(serviceMocks.execute).not.toHaveBeenCalled();
  });

  it("calls only preview and returns a no-store success envelope", async () => {
    const body = previewBody();
    const response = await previewPost(request(body));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload).toEqual({ ok: true, preview: previewFixture() });
    expect(isForeignTradeCleaningPreview(payload.preview)).toBe(true);
    expect(serviceMocks.preview).toHaveBeenCalledWith(body);
    expect(serviceMocks.execute).not.toHaveBeenCalled();
  });

  it("calls only execute and returns a no-store success envelope", async () => {
    const body = executeBody();
    const response = await executePost(request(body));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload).toEqual({ ok: true, result: executionFixture() });
    expect(isForeignTradeCleaningExecutionResult(payload.result)).toBe(true);
    expect(serviceMocks.execute).toHaveBeenCalledWith(body);
    expect(serviceMocks.preview).not.toHaveBeenCalled();
  });

  it.each([
    ["preview", previewPost, serviceMocks.preview, previewBody],
    ["execute", executePost, serviceMocks.execute, executeBody],
  ] as const)("redacts sensitive typed errors from %s", async (_label, handler, service, body) => {
    service.mockRejectedValueOnce(new ForeignTradeCleaningError(
      "INVALID_RULES",
      "Private Customer customer-fixture@example.com /secret/path",
    ));
    const response = await handler(request(body()));
    const text = await response.clone().text();
    await expectExactError(
      response,
      400,
      "INVALID_RULES",
      "The cleaning request or rules are invalid.",
    );
    expect(text).not.toMatch(/Private Customer|customer-fixture|secret\/path/);
  });

  it.each([
    ["preview", previewPost, serviceMocks.preview, previewBody, "INPUT_CHANGED", 409, "The source file changed. Preview it again before cleaning."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "INVALID_RULES", 400, "The cleaning request or rules are invalid."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "UNSUPPORTED_ENCODING", 415, "The source CSV must use supported UTF-8 encoding."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "FILE_TOO_LARGE", 413, "The source CSV exceeds the permitted size."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "ROW_LIMIT_EXCEEDED", 413, "The source CSV exceeds the permitted row limit."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "UNSAFE_PATH", 403, "The cleaning request is not permitted."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "WRITE_FAILED", 500, "The cleaning output could not be written."],
    ["preview", previewPost, serviceMocks.preview, previewBody, "OUTPUT_VALIDATION_FAILED", 422, "The cleaned output did not pass validation."],
    ["execute", executePost, serviceMocks.execute, executeBody, "INPUT_CHANGED", 409, "The source file changed. Preview it again before cleaning."],
    ["execute", executePost, serviceMocks.execute, executeBody, "INVALID_RULES", 400, "The cleaning request or rules are invalid."],
    ["execute", executePost, serviceMocks.execute, executeBody, "UNSUPPORTED_ENCODING", 415, "The source CSV must use supported UTF-8 encoding."],
    ["execute", executePost, serviceMocks.execute, executeBody, "FILE_TOO_LARGE", 413, "The source CSV exceeds the permitted size."],
    ["execute", executePost, serviceMocks.execute, executeBody, "ROW_LIMIT_EXCEEDED", 413, "The source CSV exceeds the permitted row limit."],
    ["execute", executePost, serviceMocks.execute, executeBody, "UNSAFE_PATH", 403, "The cleaning request is not permitted."],
    ["execute", executePost, serviceMocks.execute, executeBody, "WRITE_FAILED", 500, "The cleaning output could not be written."],
    ["execute", executePost, serviceMocks.execute, executeBody, "OUTPUT_VALIDATION_FAILED", 422, "The cleaned output did not pass validation."],
  ] as const)(
    "maps and redacts %s %s",
    async (_label, handler, service, body, code, status, message) => {
      service.mockRejectedValueOnce(new ForeignTradeCleaningError(code, "customer-fixture /secret/path"));
      await expectExactError(await handler(request(body())), status, code, message);
    },
  );

  it.each([
    ["preview", previewPost, serviceMocks.preview, previewBody],
    ["execute", executePost, serviceMocks.execute, executeBody],
  ] as const)("redacts unknown errors from %s", async (_label, handler, service, body) => {
    service.mockRejectedValueOnce(new Error("customer-fixture@example.com secret row /secret/path"));
    const response = await handler(request(body()));
    const text = await response.clone().text();
    await expectExactError(response, 500, "WRITE_FAILED", "The cleaning output could not be written.");
    expect(text).not.toMatch(/customer-fixture|secret row|secret\/path|stack/i);
  });
});
