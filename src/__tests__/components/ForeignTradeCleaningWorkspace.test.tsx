import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ForeignTradeCleaningWorkspace } from "@/components/apps/foreign-trade/ForeignTradeCleaningWorkspace";
import { ForeignTradeCleaningConfirmDialog } from "@/components/apps/foreign-trade/ForeignTradeCleaningConfirmDialog";
import { ForeignTradeDataContracts } from "@/components/apps/foreign-trade/ForeignTradeDataContracts";
import { buildDefaultForeignTradeCleaningRules } from "@/lib/foreign-trade-cleaning";
import type {
  ForeignTradeCleaningExecutionResult,
  ForeignTradeCleaningPreview,
} from "@/lib/foreign-trade-cleaning";
import {
  getForeignTradeValidationRecords,
  type ForeignTradeValidationRecord,
} from "@/lib/foreign-trade-validation-records";

function record(overrides: Partial<ForeignTradeValidationRecord> = {}): ForeignTradeValidationRecord {
  return {
    ok: true,
    status: "invalid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath: "/very/long/source/path/leads.csv",
    headers: ["lead_id", "company_name", "email", "legacy_owner"],
    expectedFields: ["lead_id", "company_name", "email"],
    requiredFields: ["lead_id", "company_name"],
    missingFields: ["country"],
    missingRequiredFields: ["country"],
    extraHeaders: ["legacy_owner"],
    rowContentInspected: false,
    message: "缺少必填字段：country",
    checkedAt: 1,
    id: "validation-1",
    source: "artifact",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function preview(overrides: Partial<ForeignTradeCleaningPreview> = {}): ForeignTradeCleaningPreview {
  return {
    sourceFingerprint: "a".repeat(64),
    sourceSize: 100,
    inputRowCount: 4,
    outputRowCount: 3,
    duplicateRowCount: 1,
    skippedDedupeRowCount: 0,
    addedFields: ["duplicate_key"],
    mappedFields: [
      { target: "lead_id", source: "lead_id" },
      { target: "normalized_company_name", source: "company_name" },
      { target: "normalized_email", source: "email" },
      { target: "duplicate_key", source: null },
      { target: "duplicate_status", source: null },
      { target: "field_quality_score", source: null },
      { target: "email_validity_status", source: null },
      { target: "cleaning_notes", source: null },
    ],
    retainedExtraFields: ["legacy_owner"],
    removedExtraFields: [],
    requiredEmptyCounts: { duplicate_key: 3 },
    normalizedRules: {
      fieldMappings: {
        lead_id: "lead_id",
        normalized_company_name: "company_name",
        normalized_email: "email",
        duplicate_key: null,
        duplicate_status: null,
        field_quality_score: null,
        email_validity_status: null,
        cleaning_notes: null,
      },
      trimValues: true,
      extraFieldMode: "retain",
      dedupeEnabled: false,
      dedupeKeys: [],
    },
    warnings: [{ code: "REQUIRED_VALUES_EMPTY", message: "必填值为空" }],
    ...overrides,
  };
}

function result(overrides: Partial<ForeignTradeCleaningExecutionResult> = {}): ForeignTradeCleaningExecutionResult {
  return {
    outputDirectory: "/artifacts/cleaned-leads/20260711-120000",
    csvFilePath: "/artifacts/cleaned-leads/20260711-120000/cleaned-leads.csv",
    reportFilePath: "/artifacts/cleaned-leads/20260711-120000/report.md",
    manifestFilePath: "/artifacts/cleaned-leads/20260711-120000/manifest.json",
    sourceFingerprint: "a".repeat(64),
    outputFingerprint: "b".repeat(64),
    inputRowCount: 4,
    outputRowCount: 3,
    duplicateRowCount: 1,
    validation: { ...record(), id: undefined, source: undefined, createdAt: undefined, updatedAt: undefined } as never,
    ...overrides,
  };
}

function response(payload: unknown, ok = true) {
  return Promise.resolve({ ok, json: async () => payload });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const props = () => ({
  record: record(),
  onClose: vi.fn(),
  onSavePlan: vi.fn(),
  onCreated: vi.fn(),
  onWritingChange: vi.fn(),
  onViewArtifacts: vi.fn(),
});

describe("ForeignTradeCleaningWorkspace", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn() }, configurable: true });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("starts with contract-order mappings, null fill, trim and retain defaults", () => {
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    const selects = screen.getAllByRole("combobox", { name: /来源字段/ });
    expect(selects).toHaveLength(8);
    expect(selects[0]).toHaveValue("lead_id");
    expect(selects[1]).toHaveValue("");
    expect(selects[3]).toHaveValue("");
    expect(within(selects[3]).getByRole("option", { name: "补空" })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "去除字段首尾空白" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "保留额外字段" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "按目标字段去重" })).not.toBeChecked();
    expect(screen.getAllByText("必填", { selector: "span" })).toHaveLength(5);
    expect(screen.getByTestId("cleaning-workspace-grid")).toHaveClass("md:grid-cols-2");
  });

  it("requires a dedupe key and saves the validation record without fetch", () => {
    const p = props();
    render(<ForeignTradeCleaningWorkspace {...p} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "按目标字段去重" }));
    expect(screen.getByText("启用去重时至少选择一个目标字段")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "预览清洗结果" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "去重键：lead_id" }));
    expect(screen.getByRole("button", { name: "预览清洗结果" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "保存为清洗计划" }));
    expect(p.onSavePlan).toHaveBeenCalledWith(p.record);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("posts the exact preview body, prevents duplicates, and invalidates ready on edits", async () => {
    const pending = deferred<Awaited<ReturnType<typeof response>>>();
    vi.mocked(fetch).mockReturnValue(pending.promise as never);
    const p = props();
    render(<ForeignTradeCleaningWorkspace {...p} />);
    const previewButton = screen.getByRole("button", { name: "预览清洗结果" });
    fireEvent.click(previewButton);
    expect(previewButton).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("预览中");
    expect(screen.getByText("预览中")).toHaveClass("border-cyan-400/25");
    fireEvent.click(previewButton);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith("/api/runtime/foreign-trade/cleaning/preview", expect.objectContaining({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceValidationRecordId: p.record.id,
        sourceFilePath: p.record.filePath,
        targetContractId: "cleaned-lead",
        rules: buildDefaultForeignTradeCleaningRules(p.record.headers),
      }),
    }));
    await act(async () => pending.resolve(await response({ ok: true, preview: preview() })));
    expect(await screen.findByText("输入 4 行，输出 3 行")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("预览就绪（有警告）");
    expect(screen.getByText("预览就绪（有警告）")).toHaveClass("border-amber-400/25");
    expect(screen.getByRole("button", { name: "生成新文件" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "移除额外字段" }));
    expect(screen.queryByText("输入 4 行，输出 3 行")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成新文件" })).not.toBeInTheDocument();
  });

  it("retains the last ready preview during a failed refresh without allowing execution", async () => {
    const refresh = deferred<Awaited<ReturnType<typeof response>>>();
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockReturnValueOnce(refresh.promise as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);

    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");

    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    expect(screen.getByRole("status")).toHaveTextContent("预览中");
    expect(screen.getByText("输入 4 行，输出 3 行")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成新文件" })).not.toBeInTheDocument();

    await act(async () => refresh.resolve(await response({
      ok: false,
      error: { code: "WRITE_FAILED", message: "private server detail" },
    }, false)));

    expect(await screen.findByText("WRITE_FAILED")).toBeInTheDocument();
    expect(screen.getByText("输入 4 行，输出 3 行")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成新文件" })).not.toBeInTheDocument();
  });

  it("rejects raw rows from the current preview response without rendering sensitive values", async () => {
    vi.mocked(fetch).mockImplementationOnce(() => response({
      ok: true,
      preview: { ...preview(), rawRows: ["SECRET-CELL"] },
    }) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    expect(await screen.findByText("WRITE_FAILED")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("处理失败");
    expect(screen.getByText("处理失败")).toHaveClass("border-rose-400/25");
    expect(screen.queryByText("输入 4 行，输出 3 行")).not.toBeInTheDocument();
    expect(screen.queryByText("SECRET-CELL")).not.toBeInTheDocument();
  });

  it("uses fixed client copy for typed preview errors and redacts the server message", async () => {
    const sensitive = "SECRET-CELL customer@example.com /private/path";
    vi.mocked(fetch).mockImplementationOnce(() => response({
      ok: false,
      error: { code: "INVALID_RULES", message: sensitive },
    }, false) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    expect(await screen.findByText("INVALID_RULES")).toBeInTheDocument();
    expect(screen.getByText("清洗规则无效，请检查字段映射和去重设置")).toBeInTheDocument();
    expect(screen.queryByText(sensitive)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("customer@example.com");
    expect(document.body).not.toHaveTextContent("/private/path");
  });

  it("ignores a stale preview after rules change and a newer preview succeeds", async () => {
    const first = deferred<any>();
    const second = deferred<any>();
    vi.mocked(fetch).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    fireEvent.click(screen.getByRole("radio", { name: "移除额外字段" }));
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await act(async () => second.resolve(await response({ ok: true, preview: preview({ inputRowCount: 8 }) })));
    expect(await screen.findByText("输入 8 行，输出 3 行")).toBeInTheDocument();
    await act(async () => first.resolve(await response({ ok: true, preview: preview({ inputRowCount: 99 }) })));
    expect(screen.getByText("输入 8 行，输出 3 行")).toBeInTheDocument();
    expect(screen.queryByText("输入 99 行，输出 3 行")).not.toBeInTheDocument();
  });

  it("shows a success ready status when the preview has no warnings", async () => {
    vi.mocked(fetch).mockImplementationOnce(() => response({
      ok: true,
      preview: preview({ warnings: [] }),
    }) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    expect(await screen.findByText("预览就绪")).toHaveClass("border-emerald-400/25");
  });

  it("confirms exact execute body, locks writes, and shows success actions once", async () => {
    const p = props();
    const write = deferred<any>();
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockReturnValueOnce(write.promise);
    render(<ForeignTradeCleaningWorkspace {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    const generateTrigger = screen.getByRole("button", { name: "生成新文件" });
    generateTrigger.focus();
    fireEvent.click(generateTrigger);
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(generateTrigger).toHaveFocus();
    expect(fetch).toHaveBeenCalledTimes(1);
    generateTrigger.focus();
    fireEvent.click(generateTrigger);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(generateTrigger).toHaveFocus();
    generateTrigger.focus();
    fireEvent.click(generateTrigger);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));
    expect(fetch).toHaveBeenLastCalledWith("/api/runtime/foreign-trade/cleaning/execute", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        sourceValidationRecordId: p.record.id,
        sourceFilePath: p.record.filePath,
        targetContractId: "cleaned-lead",
        sourceFingerprint: preview().sourceFingerprint,
        rules: preview().normalizedRules,
        confirmed: true,
      }),
    }));
    expect(p.onWritingChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("status")).toHaveTextContent("正在生成文件");
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.getByText("正在生成文件")).toHaveClass("border-cyan-400/25");
    expect(screen.getByRole("button", { name: "关闭清洗工作区" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "保存为清洗计划" })).toBeDisabled();
    await act(async () => write.resolve(await response({ ok: true, result: result() })));
    expect(await screen.findByText(result().csvFilePath)).toHaveClass("break-all");
    expect(screen.getByRole("heading", { name: "清洗文件已生成" })).toHaveFocus();
    expect(screen.getByText(result().reportFilePath)).toHaveClass("break-all");
    expect(screen.getByText(result().manifestFilePath)).toHaveClass("break-all");
    expect(screen.getByText("4 → 3 行")).toBeInTheDocument();
    expect(p.onCreated).toHaveBeenCalledTimes(1);
    expect(p.onCreated).toHaveBeenCalledWith(result());
    expect(p.onWritingChange.mock.calls).toEqual([[true], [false]]);
    fireEvent.click(screen.getByRole("button", { name: "查看产物" }));
    fireEvent.click(screen.getByRole("button", { name: "返回校验历史" }));
    fireEvent.click(screen.getByRole("button", { name: "复制输出目录" }));
    expect(p.onViewArtifacts).toHaveBeenCalledTimes(1);
    expect(p.onClose).toHaveBeenCalledTimes(1);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(result().outputDirectory);
    expect(await screen.findByText("已复制输出目录")).toBeInTheDocument();
  });

  it("stays writing until an asynchronous output callback settles successfully", async () => {
    const persistence = deferred<void>();
    const p = props();
    p.onCreated.mockImplementation(() => persistence.promise);
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockImplementationOnce(() => response({ ok: true, result: result() }) as never);
    render(<ForeignTradeCleaningWorkspace {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));

    await waitFor(() => expect(p.onCreated).toHaveBeenCalledWith(result()));
    expect(screen.getByRole("status")).toHaveTextContent("正在生成文件");
    expect(screen.queryByRole("heading", { name: "清洗文件已生成" })).not.toBeInTheDocument();
    expect(screen.queryByText("WRITE_FAILED")).not.toBeInTheDocument();

    await act(async () => persistence.resolve());

    expect(await screen.findByRole("heading", { name: "清洗文件已生成" })).toBeInTheDocument();
    expect(screen.queryByText("WRITE_FAILED")).not.toBeInTheDocument();
    expect(p.onWritingChange.mock.calls).toEqual([[true], [false]]);
  });

  it("uses fixed client copy for typed execute errors and redacts the server message", async () => {
    const sensitive = "SECRET-CELL customer@example.com /private/path";
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockImplementationOnce(() => response({
        ok: false,
        error: { code: "WRITE_FAILED", message: sensitive },
      }, false) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));
    expect(await screen.findByText("WRITE_FAILED")).toBeInTheDocument();
    expect(screen.getByText("生成新文件失败，请重试")).toBeInTheDocument();
    expect(screen.queryByText(sensitive)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("customer@example.com");
    expect(document.body).not.toHaveTextContent("/private/path");
  });

  it("reports rejected and unavailable clipboard writes without unhandled failures", async () => {
    const rejectedWrite = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: rejectedWrite },
      configurable: true,
    });
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockImplementationOnce(() => response({ ok: true, result: result() }) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));
    await screen.findByText(result().csvFilePath);
    fireEvent.click(screen.getByRole("button", { name: "复制报告路径" }));
    expect(await screen.findByText("复制失败，请手动复制路径")).toHaveClass("text-rose-200");
    expect(rejectedWrite).toHaveBeenCalledWith(result().reportFilePath);

    const throwingWrite = vi.fn(() => { throw new Error("blocked"); });
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: throwingWrite },
      configurable: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "复制清单路径" }));
    expect(throwingWrite).toHaveBeenCalledWith(result().manifestFilePath);
    expect(screen.getByText("复制失败，请手动复制路径")).toBeInTheDocument();

    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "复制CSV 文件路径" }));
    expect(await screen.findByText("复制失败，请手动复制路径")).toBeInTheDocument();
  });

  it("retains rules for INPUT_CHANGED, supports re-preview, and hides private errors", async () => {
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockImplementationOnce(() => response({ ok: false, error: { code: "INPUT_CHANGED", message: "源文件已变化，请重新预览" }, secret: "PRIVATE-ROW" }, false) as never)
      .mockImplementationOnce(() => response({ ok: true, preview: preview({ inputRowCount: 9 }) }) as never);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("radio", { name: "移除额外字段" }));
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));
    expect(await screen.findByText("INPUT_CHANGED")).toBeInTheDocument();
    expect(screen.getByText("源文件已变化，请重新预览")).toBeInTheDocument();
    expect(screen.queryByText("PRIVATE-ROW")).not.toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "移除额外字段" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "重新预览" }));
    expect(await screen.findByText("输入 9 行，输出 3 行")).toBeInTheDocument();
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[2]?.[1]?.body))).toMatchObject({
      rules: { extraFieldMode: "remove" },
    });
  });

  it("aborts pending requests and balances writing callback on unmount", async () => {
    const p = props();
    const pending = deferred<any>();
    vi.mocked(fetch)
      .mockImplementationOnce(() => response({ ok: true, preview: preview() }) as never)
      .mockReturnValueOnce(pending.promise);
    const view = render(<ForeignTradeCleaningWorkspace {...p} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await screen.findByText("输入 4 行，输出 3 行");
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "生成新文件" }));
    const executeSignal = vi.mocked(fetch).mock.calls[1]?.[1]?.signal;
    view.unmount();
    expect(executeSignal?.aborted).toBe(true);
    expect(p.onWritingChange.mock.calls).toEqual([[true], [false]]);
    await act(async () => pending.resolve(await response({ ok: true, result: result() })));
    expect(p.onCreated).not.toHaveBeenCalled();
  });
});

describe("ForeignTradeCleaningConfirmDialog", () => {
  it("names, focuses, traps and dismisses the non-destructive confirmation", () => {
    const onCancel = vi.fn();
    render(<ForeignTradeCleaningConfirmDialog open sourceFilePath="/tmp/leads.csv" outputRootLabel="artifacts/cleaned-leads/<新版本>/" preview={preview()} onCancel={onCancel} onConfirm={vi.fn()} submitting={false} />);
    const dialog = screen.getByRole("dialog", { name: "确认生成清洗文件" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("heading", { name: "确认生成清洗文件" })).toHaveFocus();
    expect(dialog).toHaveTextContent("/tmp/leads.csv");
    expect(dialog).toHaveTextContent("artifacts/cleaned-leads/<新版本>/");
    expect(dialog).toHaveTextContent("只生成新文件，不修改源文件");
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("button", { name: "生成新文件" })).toHaveFocus();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("does not cancel or escape while submitting", () => {
    const onCancel = vi.fn();
    render(<ForeignTradeCleaningConfirmDialog open sourceFilePath="/tmp/leads.csv" outputRootLabel="out" preview={preview()} onCancel={onCancel} onConfirm={vi.fn()} submitting />);
    expect(screen.queryByRole("button", { name: "取消" })).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe("ForeignTradeDataContracts cleaning action", () => {
  afterEach(() => vi.unstubAllGlobals());

  const historyProps = (validationRecords: ForeignTradeValidationRecord[]) => ({
    validationRecords,
    onCopyText: vi.fn(),
    onCreateDataContractTask: vi.fn(),
    onRemoveValidationRecord: vi.fn(),
    onClearValidationRecords: vi.fn(),
    onCreateCleaningPlanTask: vi.fn(),
    onConfigureCleaning: vi.fn(),
    cleaningRecord: null,
    cleaningWriting: false,
    onCloseCleaning: vi.fn(),
    onCleaningWritingChange: vi.fn(),
    onCleaningOutputCreated: vi.fn(),
    onViewCleaningArtifacts: vi.fn(),
  });

  it("shows configure only for valid, warning, and invalid lead contract anomalies", () => {
    const eligible = (["lead", "cleaned-lead"] as const).flatMap((contractId) =>
      (["valid", "warning", "invalid"] as const).map((status) =>
        record({ id: `${contractId}-${status}`, contractId, status }),
      ),
    );
    const p = historyProps(eligible);
    render(<ForeignTradeDataContracts {...p} />);
    eligible.forEach((item) => {
      const configure = screen.getByRole("button", { name: `配置清洗：${item.id}` });
      expect(configure).toHaveAttribute("title", "配置清洗");
      expect(configure.querySelector("svg")).not.toBeNull();
      expect(screen.queryByRole("button", { name: `为 ${item.id} 生成清洗计划` })).not.toBeInTheDocument();
      fireEvent.click(configure);
      expect(p.onConfigureCleaning).toHaveBeenCalledWith(item);
    });
    expect(p.onConfigureCleaning).toHaveBeenCalledTimes(6);
    expect(p.onCreateCleaningPlanTask).not.toHaveBeenCalled();
  });

  it("exposes configuration only after authoritative persistence and previews immediately", async () => {
    window.localStorage.clear();
    const upsert = deferred<Awaited<ReturnType<typeof response>>>();
    const {
      id: _id,
      source: _source,
      artifactId: _artifactId,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...validationResult
    } = record();
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/data-contracts/validate")) {
        return response({ ok: true, result: validationResult }) as never;
      }
      if (url.includes("/state/foreign-trade-validation-records") && init?.method === "POST") {
        return upsert.promise as never;
      }
      if (url.includes("/cleaning/preview")) {
        return response({ ok: true, preview: preview() }) as never;
      }
      return response({ ok: true, data: { validationRecords: [], tombstones: [] } }) as never;
    });
    vi.stubGlobal("fetch", fetchMock);
    const p = historyProps([]);
    const view = render(<ForeignTradeDataContracts {...p} />);
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const leadActions = within(leadContract as HTMLElement);
    fireEvent.change(leadActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: validationResult.filePath },
    });
    fireEvent.click(leadActions.getByRole("button", { name: "检查 CSV 表头" }));

    await waitFor(() => expect(leadActions.getByRole("button", { name: "检查中" })).toBeDisabled());
    expect(screen.queryByRole("button", { name: /配置清洗：/ })).not.toBeInTheDocument();
    expect(leadActions.queryByText(validationResult.message)).not.toBeInTheDocument();

    const upsertCall = fetchMock.mock.calls.find(
      ([input, init]) => String(input).includes("/state/foreign-trade-validation-records") && init?.method === "POST",
    );
    const body = JSON.parse(String(upsertCall?.[1]?.body)) as {
      validationRecord: ForeignTradeValidationRecord;
    };
    await act(async () => upsert.resolve(await response({
      ok: true,
      data: { validationRecord: body.validationRecord, tombstone: null },
    })));
    await leadActions.findByText(validationResult.message);

    const [persistedRecord] = getForeignTradeValidationRecords();
    expect(persistedRecord).toEqual(body.validationRecord);
    view.rerender(<ForeignTradeDataContracts {...p} validationRecords={[persistedRecord]} />);
    fireEvent.click(screen.getByRole("button", { name: `配置清洗：${persistedRecord.id}` }));
    expect(p.onConfigureCleaning).toHaveBeenCalledWith(persistedRecord);

    view.rerender(
      <ForeignTradeDataContracts
        {...p}
        validationRecords={[persistedRecord]}
        cleaningRecord={persistedRecord}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    expect(await screen.findByText("输入 4 行，输出 3 行")).toBeInTheDocument();
  });

  it("shows no cleaning action for anomaly-free formal cleaning contracts", () => {
    const records = (["lead", "cleaned-lead"] as const).map((contractId) => record({
      id: `clean-${contractId}`,
      contractId,
      status: "valid",
      missingRequiredFields: [],
      extraHeaders: [],
    }));
    render(<ForeignTradeDataContracts {...historyProps(records)} />);
    records.forEach((item) => {
      expect(screen.queryByRole("button", { name: `配置清洗：${item.id}` })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: `为 ${item.id} 生成清洗计划` })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: `删除校验记录：${item.id}` })).toBeInTheDocument();
    });
  });

  it("does not configure anomalous cleaning contracts with ineligible statuses", () => {
    const records = (["missing-file", "blocked-path", "unsupported-file-type", "unknown-contract"] as const)
      .map((status) => record({ id: `lead-${status}`, status }));
    render(<ForeignTradeDataContracts {...historyProps(records)} />);
    records.forEach((item) => {
      expect(screen.queryByRole("button", { name: `配置清洗：${item.id}` })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: `为 ${item.id} 生成清洗计划` })).toBeInTheDocument();
    });
  });

  it("keeps the existing plan action for other anomalous contracts", () => {
    const other = record({ id: "other-contract", contractId: "intelligence-result" });
    const p = historyProps([other]);
    render(<ForeignTradeDataContracts {...p} />);
    expect(screen.queryByRole("button", { name: "配置清洗：other-contract" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "为 other-contract 生成清洗计划" }));
    expect(p.onCreateCleaningPlanTask).toHaveBeenCalledTimes(1);
    expect(p.onCreateCleaningPlanTask).toHaveBeenCalledWith(other);
  });
});
