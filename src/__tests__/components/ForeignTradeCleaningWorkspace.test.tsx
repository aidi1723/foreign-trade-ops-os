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
import type { ForeignTradeValidationRecord } from "@/lib/foreign-trade-validation-records";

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
    expect(screen.getByRole("button", { name: "生成新文件" })).toBeEnabled();
    fireEvent.click(screen.getByRole("radio", { name: "移除额外字段" }));
    expect(screen.queryByText("输入 4 行，输出 3 行")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "生成新文件" })).not.toBeInTheDocument();
  });

  it("rejects malformed raw-row preview data and ignores stale responses", async () => {
    const first = deferred<any>();
    const second = deferred<any>();
    vi.mocked(fetch).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(<ForeignTradeCleaningWorkspace {...props()} />);
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    fireEvent.click(screen.getByRole("radio", { name: "移除额外字段" }));
    fireEvent.click(screen.getByRole("button", { name: "预览清洗结果" }));
    await act(async () => second.resolve(await response({ ok: true, preview: preview({ inputRowCount: 8 }) })));
    expect(await screen.findByText("输入 8 行，输出 3 行")).toBeInTheDocument();
    await act(async () => first.resolve(await response({ ok: true, preview: { ...preview(), rawRows: ["SECRET-CELL"] } })));
    expect(screen.getByText("输入 8 行，输出 3 行")).toBeInTheDocument();
    expect(screen.queryByText("SECRET-CELL")).not.toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(fetch).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "生成新文件" }));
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
    expect(screen.getByRole("button", { name: "关闭清洗工作区" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "保存为清洗计划" })).toBeDisabled();
    await act(async () => write.resolve(await response({ ok: true, result: result() })));
    expect(await screen.findByText(result().csvFilePath)).toHaveClass("break-all");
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
  const historyProps = (validationRecords: ForeignTradeValidationRecord[]) => ({
    validationRecords,
    onCopyText: vi.fn(),
    onCreateDataContractTask: vi.fn(),
    onRemoveValidationRecord: vi.fn(),
    onClearValidationRecords: vi.fn(),
    onCreateCleaningPlanTask: vi.fn(),
    onConfigureCleaning: vi.fn(),
  });

  it("shows only the configure icon for eligible lead anomalies", () => {
    const eligible = record({ id: "eligible-lead" });
    const p = historyProps([eligible]);
    render(<ForeignTradeDataContracts {...p} />);
    const configure = screen.getByRole("button", { name: "配置清洗：eligible-lead" });
    expect(configure).toHaveAttribute("title", "配置清洗");
    expect(configure.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "为 eligible-lead 生成清洗计划" })).not.toBeInTheDocument();
    fireEvent.click(configure);
    expect(p.onConfigureCleaning).toHaveBeenCalledWith(eligible);
    expect(p.onCreateCleaningPlanTask).not.toHaveBeenCalled();
  });

  it("keeps the existing plan action for other contracts and ineligible statuses", () => {
    const other = record({ id: "other-contract", contractId: "intelligence-result" });
    const blocked = record({ id: "blocked-lead", status: "blocked-path" });
    const p = historyProps([other, blocked]);
    render(<ForeignTradeDataContracts {...p} />);
    expect(screen.queryByRole("button", { name: "配置清洗：other-contract" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "配置清洗：blocked-lead" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "为 other-contract 生成清洗计划" }));
    fireEvent.click(screen.getByRole("button", { name: "为 blocked-lead 生成清洗计划" }));
    expect(p.onCreateCleaningPlanTask).toHaveBeenCalledTimes(2);
  });
});
