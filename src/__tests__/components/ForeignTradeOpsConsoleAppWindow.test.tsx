import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ForeignTradeOpsConsoleAppWindow } from "@/components/apps/ForeignTradeOpsConsoleAppWindow";
import { buildForeignTradeCleaningPlan } from "@/lib/foreign-trade-artifact-contracts";
import type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";
import type { ForeignTradeValidationRecord } from "@/lib/foreign-trade-validation-records";
import type { TaskRecord } from "@/lib/tasks";

const workflowRunMocks = vi.hoisted(() => ({
  startWorkflowRun: vi.fn(),
  createTask: vi.fn(),
  getTasks: vi.fn<() => TaskRecord[]>(() => []),
}));

const validationRecordMocks = vi.hoisted(() => ({
  records: [] as ForeignTradeValidationRecord[],
  getForeignTradeValidationRecords: vi.fn(),
  hydrateForeignTradeValidationRecords: vi.fn(),
  subscribeForeignTradeValidationRecords: vi.fn(),
  unsubscribeForeignTradeValidationRecords: vi.fn(),
  recordForeignTradeValidationResult: vi.fn(),
  removeForeignTradeValidationRecord: vi.fn(),
  clearForeignTradeValidationRecords: vi.fn(),
}));

vi.mock("@/components/windows/AppWindowShell", () => ({
  AppWindowShell: ({ children, title }: { children: React.ReactNode; title: string }) => (
    <section aria-label={title}>{children}</section>
  ),
}));

vi.mock("@/lib/workflow-runs", () => ({
  advanceWorkflowRun: vi.fn(),
  completeWorkflowRun: vi.fn(),
  getWorkflowRuns: () => [],
  hydrateWorkflowRunsFromServer: vi.fn(() => ({
    then: (resolve: () => void) => {
      resolve();
      return Promise.resolve();
    },
  })),
  startWorkflowRun: workflowRunMocks.startWorkflowRun,
  subscribeWorkflowRuns: () => () => undefined,
}));

vi.mock("@/lib/tasks", () => ({
  createTask: workflowRunMocks.createTask,
  getTasks: workflowRunMocks.getTasks,
  hydrateTasksFromServer: vi.fn(() => ({
    then: (resolve: () => void) => {
      resolve();
      return Promise.resolve();
    },
  })),
  subscribeTasks: () => () => undefined,
}));

vi.mock("@/lib/foreign-trade-validation-records", () => ({
  getForeignTradeValidationRecords:
    validationRecordMocks.getForeignTradeValidationRecords,
  hydrateForeignTradeValidationRecords:
    validationRecordMocks.hydrateForeignTradeValidationRecords,
  subscribeForeignTradeValidationRecords:
    validationRecordMocks.subscribeForeignTradeValidationRecords,
  recordForeignTradeValidationResult:
    validationRecordMocks.recordForeignTradeValidationResult,
  removeForeignTradeValidationRecord:
    validationRecordMocks.removeForeignTradeValidationRecord,
  clearForeignTradeValidationRecords:
    validationRecordMocks.clearForeignTradeValidationRecords,
}));

function buildValidationResult(
  overrides: Partial<DataContractValidationResult> = {},
): DataContractValidationResult {
  return {
    ok: true,
    status: "valid",
    contractId: "lead",
    contractTitle: "Lead 客户线索",
    filePath: "/tmp/leads.csv",
    headers: ["lead_id", "source", "company_name", "country"],
    expectedFields: ["lead_id", "source", "company_name", "country"],
    requiredFields: ["lead_id", "source", "company_name", "country"],
    missingFields: [],
    missingRequiredFields: [],
    extraHeaders: [],
    rowContentInspected: false,
    message: "字段合同通过",
    checkedAt: 1,
    ...overrides,
  };
}

function buildValidationRecord(
  overrides: Partial<ForeignTradeValidationRecord> = {},
): ForeignTradeValidationRecord {
  return {
    ...buildValidationResult(),
    id: "validation-1",
    source: "artifact",
    artifactId: "cleaned-lead-table",
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

function malformedValidationResultCases(): Array<[string, () => unknown]> {
  const stringFields = ["contractId", "contractTitle", "filePath", "message"] as const;
  const arrayFields = [
    "headers",
    "expectedFields",
    "requiredFields",
    "missingFields",
    "missingRequiredFields",
    "extraHeaders",
  ] as const;
  return [
    ["empty object", () => ({})],
    ["non-boolean ok", () => ({ ...buildValidationResult(), ok: "true" })],
    ["unknown status", () => ({ ...buildValidationResult(), status: "server-error" })],
    ...stringFields.map<[string, () => unknown]>((field) => [
      `non-string ${field}`,
      () => ({ ...buildValidationResult(), [field]: null }),
    ]),
    ...arrayFields.map<[string, () => unknown]>((field) => [
      `missing ${field}`,
      () => ({ ...buildValidationResult(), [field]: undefined }),
    ]),
    ["non-string array member", () => ({ ...buildValidationResult(), headers: [42] })],
    ["row content inspected", () => ({ ...buildValidationResult(), rowContentInspected: true })],
    ["non-finite checkedAt", () => ({ ...buildValidationResult(), checkedAt: "not-a-number" })],
  ];
}

function emptyHealthResponse() {
  return {
    ok: true,
    json: async () => ({ ok: true, health: [] }),
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((promiseResolve) => {
    resolve = promiseResolve;
  });
  return { promise, resolve };
}

function artifactHealthResponse(
  recentFiles = [
    {
      name: "sample.csv",
      relativePath: "artifacts/leads/sample.csv",
      modifiedAt: 1,
      size: 128,
    },
  ],
) {
  return {
    ok: true,
    json: async () => ({
      ok: true,
      health: [
        {
          artifactId: "cleaned-lead-table",
          label: "清洗后客户表",
          ownerModule: "客户清洗",
          projectPath: "/Volumes/MacSSD/项目开发/外贸全流程",
          expectedPathPattern: "artifacts/leads/*.csv",
          expectedDirectory: "artifacts/leads",
          status: "ready",
          recentFiles,
          message: `发现 ${recentFiles.length} 个产物`,
          checkedAt: 1,
        },
      ],
    }),
  };
}

describe("ForeignTradeOpsConsoleAppWindow", () => {
  const props = {
    state: "open" as const,
    zIndex: 1,
    active: true,
    onFocus: vi.fn(),
    onMinimize: vi.fn(),
    onClose: vi.fn(),
  };

  function renderOverlappingLeadChecks() {
    const olderRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const newerRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const validationRequests = [olderRequest, newerRequest];
    let validationRequestIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.includes("/data-contracts/validate")) return emptyHealthResponse();
        const deferred = validationRequests[validationRequestIndex];
        validationRequestIndex += 1;
        return deferred.promise;
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    const checkButton = contractActions.getByRole("button", { name: "检查 CSV 表头" });
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    act(() => {
      checkButton.click();
      checkButton.click();
    });

    return { olderRequest, newerRequest, contractActions, checkButton };
  }

  beforeEach(() => {
    workflowRunMocks.getTasks.mockReturnValue([]);
    validationRecordMocks.records = [];
    validationRecordMocks.getForeignTradeValidationRecords.mockReset();
    validationRecordMocks.getForeignTradeValidationRecords.mockImplementation(
      () => validationRecordMocks.records,
    );
    validationRecordMocks.hydrateForeignTradeValidationRecords.mockReset();
    validationRecordMocks.hydrateForeignTradeValidationRecords.mockImplementation(() => ({
      then: (resolve: () => void) => {
        resolve();
        return Promise.resolve([]);
      },
    }));
    validationRecordMocks.unsubscribeForeignTradeValidationRecords.mockReset();
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockReset();
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockReturnValue(
      validationRecordMocks.unsubscribeForeignTradeValidationRecords,
    );
    validationRecordMocks.recordForeignTradeValidationResult.mockReset();
    validationRecordMocks.removeForeignTradeValidationRecord.mockReset();
    validationRecordMocks.clearForeignTradeValidationRecords.mockReset();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, json: async () => ({ ok: false }) })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("hydrates and subscribes to validation history while the window is open", async () => {
    const view = render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    await waitFor(() => {
      expect(validationRecordMocks.hydrateForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
      expect(validationRecordMocks.subscribeForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
    });

    view.unmount();
    expect(validationRecordMocks.unsubscribeForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
  });

  it("hydrates and subscribes while opening, but not while closed", () => {
    const openingView = render(
      <ForeignTradeOpsConsoleAppWindow {...props} state="opening" />,
    );

    expect(validationRecordMocks.hydrateForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
    expect(validationRecordMocks.subscribeForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
    openingView.unmount();
    expect(validationRecordMocks.unsubscribeForeignTradeValidationRecords).toHaveBeenCalledTimes(1);

    validationRecordMocks.hydrateForeignTradeValidationRecords.mockClear();
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockClear();
    render(<ForeignTradeOpsConsoleAppWindow {...props} state={"closed" as never} />);

    expect(validationRecordMocks.hydrateForeignTradeValidationRecords).not.toHaveBeenCalled();
    expect(validationRecordMocks.subscribeForeignTradeValidationRecords).not.toHaveBeenCalled();
  });

  it("syncs validation history again after hydration resolves", async () => {
    const hydration = createDeferred<ForeignTradeValidationRecord[]>();
    validationRecordMocks.hydrateForeignTradeValidationRecords.mockReturnValue(
      hydration.promise,
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(2);

    await act(async () => {
      hydration.resolve([]);
      await hydration.promise;
    });

    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(3);
  });

  it("does not sync validation history after unmount while hydration is pending", async () => {
    const hydration = createDeferred<ForeignTradeValidationRecord[]>();
    validationRecordMocks.hydrateForeignTradeValidationRecords.mockReturnValue(
      hydration.promise,
    );
    const view = render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(2);

    view.unmount();
    await act(async () => {
      hydration.resolve([]);
      await hydration.promise;
    });

    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(2);
  });

  it("does not sync validation history after an open window closes during hydration", async () => {
    const hydration = createDeferred<ForeignTradeValidationRecord[]>();
    validationRecordMocks.hydrateForeignTradeValidationRecords.mockReturnValue(
      hydration.promise,
    );
    const view = render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(2);

    view.rerender(
      <ForeignTradeOpsConsoleAppWindow {...props} state={"closed" as never} />,
    );
    await act(async () => {
      hydration.resolve([]);
      await hydration.promise;
    });

    expect(validationRecordMocks.getForeignTradeValidationRecords).toHaveBeenCalledTimes(2);
  });

  it("renders validation history count, source, status, and file path", () => {
    validationRecordMocks.records = [
      buildValidationRecord({ filePath: "/tmp/foreign trade/leads.csv" }),
    ];

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

    const history = screen.getByRole("region", { name: "校验历史" });
    const historyView = within(history);
    expect(historyView.getByText("1 条记录")).toBeInTheDocument();
    expect(historyView.getByText("产物入口")).toBeInTheDocument();
    const row = historyView
      .getByRole("button", { name: "删除校验记录：validation-1" })
      .closest("article");
    expect(row).not.toBeNull();
    expect(within(row as HTMLElement).getByText("通过")).toBeInTheDocument();
    expect(historyView.getByText("/tmp/foreign trade/leads.csv")).toHaveClass("break-all", "font-mono");
  });

  it("refreshes validation history from the record module subscription event", () => {
    let syncHistory: (() => void) | undefined;
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockImplementation(
      (listener: () => void) => {
        syncHistory = listener;
        return validationRecordMocks.unsubscribeForeignTradeValidationRecords;
      },
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    expect(screen.getByText("还没有字段校验记录")).toBeInTheDocument();

    validationRecordMocks.records = [
      buildValidationRecord({
        id: "event-record",
        source: "data-contract",
        filePath: "/tmp/event.csv",
      }),
    ];
    act(() => syncHistory?.());

    expect(screen.getByText("/tmp/event.csv")).toBeInTheDocument();
    expect(screen.getByText("数据合同入口")).toBeInTheDocument();
    expect(workflowRunMocks.createTask).not.toHaveBeenCalled();
  });

  it("does not rerender validation history for an equivalent record snapshot", () => {
    let syncHistory: (() => void) | undefined;
    let filePathReads = 0;
    const record = buildValidationRecord();
    Object.defineProperty(record, "filePath", {
      configurable: true,
      enumerable: true,
      get: () => {
        filePathReads += 1;
        return "/tmp/leads.csv";
      },
    });
    validationRecordMocks.records = [record];
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockImplementation(
      (listener: () => void) => {
        syncHistory = listener;
        return validationRecordMocks.unsubscribeForeignTradeValidationRecords;
      },
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    expect(screen.getByText("/tmp/leads.csv")).toBeInTheDocument();
    filePathReads = 0;

    validationRecordMocks.records = [record];
    act(() => syncHistory?.());

    expect(filePathReads).toBe(0);
  });

  it("filters validation history by contract and status together", () => {
    validationRecordMocks.records = [
      buildValidationRecord({ id: "lead-warning", status: "warning" }),
      buildValidationRecord({
        id: "cleaned-warning",
        status: "warning",
        contractId: "cleaned-lead",
        contractTitle: "Cleaned Lead 清洗后线索",
      }),
      buildValidationRecord({ id: "lead-valid", status: "valid" }),
    ];

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    fireEvent.change(screen.getByLabelText("合同筛选"), {
      target: { value: "lead" },
    });
    fireEvent.change(screen.getByLabelText("状态筛选"), {
      target: { value: "warning" },
    });

    expect(
      screen.getByRole("button", { name: "删除校验记录：lead-warning" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "删除校验记录：cleaned-warning" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "删除校验记录：lead-valid" }),
    ).not.toBeInTheDocument();
  });

  it("resets a removed contract filter without reviving it when the contract returns", () => {
    let syncHistory: (() => void) | undefined;
    validationRecordMocks.records = [
      buildValidationRecord({ id: "lead-record" }),
      buildValidationRecord({
        id: "cleaned-record",
        contractId: "cleaned-lead",
        contractTitle: "Cleaned Lead 清洗后线索",
        filePath: "/tmp/cleaned.csv",
      }),
    ];
    validationRecordMocks.subscribeForeignTradeValidationRecords.mockImplementation(
      (listener: () => void) => {
        syncHistory = listener;
        return validationRecordMocks.unsubscribeForeignTradeValidationRecords;
      },
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const contractFilter = screen.getByLabelText("合同筛选") as HTMLSelectElement;
    fireEvent.change(contractFilter, { target: { value: "lead" } });
    expect(contractFilter.value).toBe("lead");

    validationRecordMocks.records = [
      buildValidationRecord({
        id: "cleaned-record",
        contractId: "cleaned-lead",
        contractTitle: "Cleaned Lead 清洗后线索",
        filePath: "/tmp/cleaned.csv",
      }),
    ];
    act(() => syncHistory?.());

    expect(contractFilter.value).toBe("all");
    expect(screen.getByText("/tmp/cleaned.csv")).toBeInTheDocument();

    validationRecordMocks.records = [
      buildValidationRecord({ id: "lead-record-returned" }),
      ...validationRecordMocks.records,
    ];
    act(() => syncHistory?.());

    expect(contractFilter.value).toBe("all");
    expect(
      screen.getByRole("button", {
        name: "删除校验记录：lead-record-returned",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "删除校验记录：cleaned-record" }),
    ).toBeInTheDocument();
  });

  it("distinguishes an empty history from an empty filtered result", () => {
    const emptyView = render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    expect(screen.getByText("还没有字段校验记录")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "清空全部校验记录" })).toBeDisabled();
    emptyView.unmount();

    validationRecordMocks.records = [buildValidationRecord()];
    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    fireEvent.change(screen.getByLabelText("状态筛选"), {
      target: { value: "blocked-path" },
    });

    expect(screen.getByText("当前筛选条件下没有记录")).toBeInTheDocument();
    expect(screen.queryByText("还没有字段校验记录")).not.toBeInTheDocument();
  });

  it("shows all seven validation statuses with semantic labels and colors", () => {
    const statusCases: Array<
      [DataContractValidationStatus, string, string]
    > = [
      ["valid", "通过", "border-emerald-400/25"],
      ["warning", "警告", "border-amber-400/25"],
      ["invalid", "缺少必填字段", "border-rose-400/25"],
      ["missing-file", "文件不存在", "border-rose-400/25"],
      ["blocked-path", "路径受限", "border-rose-400/25"],
      ["unsupported-file-type", "格式不支持", "border-rose-400/25"],
      ["unknown-contract", "未知合同", "border-rose-400/25"],
    ];
    validationRecordMocks.records = statusCases.map(([status], index) =>
      buildValidationRecord({ id: `status-${status}`, status, checkedAt: index + 1 }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

    for (const [status, label, className] of statusCases) {
      const row = screen
        .getByRole("button", { name: `删除校验记录：status-${status}` })
        .closest("article");
      expect(row).not.toBeNull();
      expect(within(row as HTMLElement).getByText(label)).toHaveClass(className);
    }
  });

  it("deduplicates contract filters and shows fallback titles and field summaries", () => {
    validationRecordMocks.records = [
      buildValidationRecord({
        id: "fallback-one",
        contractId: "fallback-contract",
        contractTitle: "",
        missingRequiredFields: ["lead_id"],
        extraHeaders: ["legacy_id"],
        checkedAt: 1_000,
      }),
      buildValidationRecord({
        id: "fallback-two",
        contractId: "fallback-contract",
        contractTitle: "Duplicate title",
        checkedAt: 2_000,
      }),
    ];

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

    const contractFilter = screen.getByLabelText("合同筛选");
    expect(within(contractFilter).getAllByRole("option")).toHaveLength(2);
    expect(within(contractFilter).getByRole("option", { name: "fallback-contract" })).toBeInTheDocument();
    const row = screen
      .getByRole("button", { name: "删除校验记录：fallback-one" })
      .closest("article");
    expect(row).not.toBeNull();
    const rowView = within(row as HTMLElement);
    expect(rowView.getByRole("heading", { name: "fallback-contract" })).toBeInTheDocument();
    expect(rowView.getByText("缺少必填字段：lead_id")).toBeInTheDocument();
    expect(rowView.getByText("额外字段：legacy_id")).toBeInTheDocument();
    expect(row?.querySelector("time")).toHaveAttribute(
      "datetime",
      new Date(1_000).toISOString(),
    );
  });

  it("removes only the selected validation history record", () => {
    validationRecordMocks.records = [
      buildValidationRecord({ id: "remove-this" }),
      buildValidationRecord({ id: "keep-this", filePath: "/tmp/keep.csv" }),
    ];

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const removeButton = screen.getByRole("button", {
      name: "删除校验记录：remove-this",
    });
    expect(removeButton).toHaveAttribute("title", "删除校验记录");
    fireEvent.click(removeButton);

    expect(validationRecordMocks.removeForeignTradeValidationRecord).toHaveBeenCalledTimes(1);
    expect(validationRecordMocks.removeForeignTradeValidationRecord).toHaveBeenCalledWith(
      "remove-this",
    );
    expect(validationRecordMocks.clearForeignTradeValidationRecords).not.toHaveBeenCalled();
    expect(workflowRunMocks.createTask).not.toHaveBeenCalled();
  });

  it("requires exact confirmation before clearing validation history", () => {
    validationRecordMocks.records = [buildValidationRecord()];
    const confirm = vi
      .fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const clearButton = screen.getByRole("button", {
      name: "清空全部校验记录",
    });

    fireEvent.click(clearButton);
    expect(confirm).toHaveBeenLastCalledWith(
      "只清空校验历史，不会删除或修改任何 CSV 文件。确认继续？",
    );
    expect(validationRecordMocks.clearForeignTradeValidationRecords).not.toHaveBeenCalled();

    fireEvent.click(clearButton);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(validationRecordMocks.clearForeignTradeValidationRecords).toHaveBeenCalledTimes(1);
  });

  it("creates non-destructive cleaning plans only for records with field problems", () => {
    workflowRunMocks.createTask.mockClear();
    const missingRecord = buildValidationRecord({
      id: "missing-record",
      status: "invalid",
      filePath: "/tmp/missing.csv",
      missingRequiredFields: ["country"],
    });
    const extraRecord = buildValidationRecord({
      id: "extra-record",
      status: "warning",
      filePath: "/tmp/extra.csv",
      extraHeaders: ["legacy_owner"],
    });
    validationRecordMocks.records = [
      missingRecord,
      extraRecord,
      buildValidationRecord({ id: "clean-record", status: "valid" }),
    ];

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));

    expect(
      screen.queryByRole("button", { name: "为 clean-record 生成清洗计划" }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "为 missing-record 生成清洗计划" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "为 extra-record 生成清洗计划" }),
    );

    expect(workflowRunMocks.createTask).toHaveBeenCalledTimes(2);
    expect(workflowRunMocks.createTask).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        name: "外贸清洗计划：Lead 客户线索",
        detail: buildForeignTradeCleaningPlan({
          contractTitle: missingRecord.contractTitle,
          filePath: missingRecord.filePath,
          headers: missingRecord.headers,
          missingRequiredFields: missingRecord.missingRequiredFields,
          extraHeaders: missingRecord.extraHeaders,
        }),
        workflowScenarioId: "foreign-trade:cleaning-plan",
        workflowStageId: "cleaning-plan:lead",
        workflowSource: "foreign-trade-ops",
        workflowNextStep: "人工复核清洗计划：Lead 客户线索",
        workflowTriggerType: "manual",
      }),
    );
    expect(workflowRunMocks.createTask.mock.calls[0]?.[0]?.detail).toContain(
      "不得覆盖源文件，不得发送邮件，不得上传平台，不得删除客户数据。",
    );
    expect(validationRecordMocks.removeForeignTradeValidationRecord).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "删除校验记录：missing-record" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "删除校验记录：extra-record" }),
    ).toBeInTheDocument();
  });

  it("shows the required cockpit sections on the first screen", () => {
    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    expect(screen.getByRole("heading", { name: "项目地图" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "流程编排" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "任务入口" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "审批边界" })).toBeInTheDocument();
    expect(screen.getAllByText(/地图采集/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/群发工具/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/情报官/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/GEO/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/阿里国际站运营/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Agently Mail/).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "查看说明" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "打开项目" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "复制执行命令" }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("button", { name: "生成下一步计划" }).length).toBeGreaterThan(0);
  });

  it("starts the selected foreign trade playbook as a standard workflow run", () => {
    workflowRunMocks.startWorkflowRun.mockClear();
    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "执行追踪" }));
    fireEvent.change(screen.getByLabelText("选择 playbook"), {
      target: { value: "cold-email-campaign-pack" },
    });
    fireEvent.click(screen.getByRole("button", { name: "启动工作流" }));

    expect(workflowRunMocks.startWorkflowRun).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "foreign-trade:cold-email-campaign-pack",
        title: "外贸工作流：开发信活动包",
      }),
      "manual",
    );
  });

  it("copies structured commands and next-step plans from task entry actions", () => {
    workflowRunMocks.createTask.mockClear();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    const sendArticle =
      screen
        .getAllByText("审批与发送")
        .map((item) => item.closest("article"))
        .find((article) =>
          article
            ? within(article as HTMLElement).queryByRole("button", { name: "复制执行命令" })
            : false,
        ) ?? null;
    expect(sendArticle).not.toBeNull();
    const sendActions = within(sendArticle as HTMLElement);

    fireEvent.click(sendActions.getByRole("button", { name: "复制执行命令" }));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('cd "/Volumes/MacSSD/项目开发/外贸全流程" && npm run dev'));
    expect(screen.getByRole("status")).toHaveTextContent("已复制执行命令");

    fireEvent.click(sendActions.getByRole("button", { name: "生成下一步计划" }));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("# 外贸工作流下一步计划"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("阶段：审批与发送"));
    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸下一步：审批与发送",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:cold-email-campaign-pack",
        workflowStageId: "approve-send",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("heading", { name: "启动一次外贸工作流" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("已生成下一步计划，并写入任务中心");
  });

  it("copies a safe Codex agent execution prompt from task entry actions", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    const sendArticle =
      screen
        .getAllByText("审批与发送")
        .map((item) => item.closest("article"))
        .find((article) =>
          article
            ? within(article as HTMLElement).queryByRole("button", { name: "复制 Agent 指令" })
            : false,
        ) ?? null;

    expect(sendArticle).not.toBeNull();
    fireEvent.click(within(sendArticle as HTMLElement).getByRole("button", { name: "复制 Agent 指令" }));

    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("# 外贸工作流 Agent 执行指令"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("阶段：审批与发送"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("禁止动作：不得真实发送邮件、不得批量群发"));
    expect(screen.getByRole("status")).toHaveTextContent("已复制 Agent 执行指令");
  });

  it("surfaces recent generated foreign trade tasks on the cockpit queue", () => {
    workflowRunMocks.getTasks.mockReturnValue([
      {
        id: "task-1",
        name: "外贸审批：sending any email",
        status: "queued",
        detail: "# 外贸审批待办\n动作：sending any email",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:approval-boundary",
        workflowStageId: "approval:send-email",
        workflowNextStep: "人工审批：sending any email",
        workflowTriggerType: "manual",
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "task-2",
        name: "其他任务",
        status: "queued",
        workflowSource: "other",
        createdAt: 2,
        updatedAt: 2,
      },
    ]);

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    expect(screen.getByRole("heading", { name: "外贸任务队列" })).toBeInTheDocument();
    expect(screen.getByText("外贸审批：sending any email")).toBeInTheDocument();
    expect(screen.getByText("下一步：人工审批：sending any email")).toBeInTheDocument();
    expect(screen.queryByText("其他任务")).not.toBeInTheDocument();
  });

  it("creates local approval tasks from risky approval boundaries", () => {
    workflowRunMocks.createTask.mockClear();
    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "审批边界" }));
    const emailApproval =
      screen
        .getByText("sending any email")
        .closest("article") ?? null;

    expect(emailApproval).not.toBeNull();
    fireEvent.click(within(emailApproval as HTMLElement).getByRole("button", { name: "生成审批待办" }));

    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸审批：sending any email",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:approval-boundary",
        workflowStageId: "approval:send-email",
        workflowNextStep: "人工审批：sending any email",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成审批待办");
  });

  it("copies playbook agent prompts and creates local playbook tasks", () => {
    workflowRunMocks.createTask.mockClear();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Playbooks" }));
    const campaignPlaybook =
      screen
        .getByRole("heading", { name: "开发信活动包" })
        .closest("article") ?? null;

    expect(campaignPlaybook).not.toBeNull();
    const playbookActions = within(campaignPlaybook as HTMLElement);
    fireEvent.click(playbookActions.getByRole("button", { name: "复制 Playbook 指令" }));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("# 外贸 Playbook Agent 执行指令"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("Playbook：开发信活动包"));
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("禁止动作：不得真实发送邮件、不得批量群发"));

    fireEvent.click(playbookActions.getByRole("button", { name: "生成 Playbook 任务" }));
    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸 Playbook：开发信活动包",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:cold-email-campaign-pack",
        workflowStageId: "playbook:cold-email-campaign-pack",
        workflowNextStep: "执行 Playbook：开发信活动包",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成 Playbook 任务");
  });

  it("shows an error toast when clipboard permissions block copy actions", () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(() => Promise.reject(new Error("blocked"))) },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    const firstCommandButton = screen.getAllByRole("button", { name: "复制执行命令" })[0];
    fireEvent.click(firstCommandButton);

    return waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("复制失败（浏览器权限）");
    });
  });

  it("creates recipe rehearsal tasks without running cross-project commands", () => {
    workflowRunMocks.createTask.mockClear();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "Recipes" }));
    const osintRecipe =
      screen
        .getByRole("heading", { name: "运行情报官验证脚本" })
        .closest("article") ?? null;

    expect(osintRecipe).not.toBeNull();
    const recipeActions = within(osintRecipe as HTMLElement);
    fireEvent.click(recipeActions.getByRole("button", { name: "复制执行命令" }));
    expect(writeText).toHaveBeenLastCalledWith(
      'cd "/Volumes/MacSSD/项目开发/情报官/osint-agent-network" && bash scripts/verify.sh',
    );

    fireEvent.click(recipeActions.getByRole("button", { name: "生成执行预演任务" }));
    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸执行预演：运行情报官验证脚本",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:recipe-readiness",
        workflowStageId: "recipe:verify-osint",
        workflowNextStep: "执行预演：运行情报官验证脚本",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成执行预演任务");
  });

  it("creates artifact registration tasks without modifying files", () => {
    workflowRunMocks.createTask.mockClear();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "产物" }));
    const intelligenceArtifact =
      screen
        .getByRole("heading", { name: "客户背调报告" })
        .closest("article") ?? null;

    expect(intelligenceArtifact).not.toBeNull();
    const artifactActions = within(intelligenceArtifact as HTMLElement);
    fireEvent.click(artifactActions.getByRole("button", { name: "复制路径规则" }));
    expect(writeText).toHaveBeenLastCalledWith("reports/*.md");

    fireEvent.click(artifactActions.getByRole("button", { name: "生成产物登记任务" }));
    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸产物登记：客户背调报告",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:artifact-registry",
        workflowStageId: "artifact:intelligence-report",
        workflowNextStep: "登记产物：客户背调报告",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成产物登记任务");
  });

  it("shows project health returned by the local inspection API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/artifacts/health")) {
          return {
            ok: true,
            json: async () => ({ ok: true, health: [] }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            health: [
              {
                projectId: "lead-plugin",
                projectName: "地图采集 / 智枢获客系统",
                localPath: "/Volumes/MacSSD/项目开发/地图采集",
                status: "ready",
                pathExists: true,
                checkedIndicators: [],
                missingIndicators: [],
                message: "项目可用",
                checkedAt: 1,
              },
              {
                projectId: "email-tool",
                projectName: "群发工具",
                localPath: "/Volumes/MacSSD/项目开发/群发工具",
                status: "missing",
                pathExists: false,
                checkedIndicators: [],
                missingIndicators: [],
                message: "项目路径不可用，需要确认本机目录",
                checkedAt: 1,
              },
            ],
          }),
        };
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    await waitFor(() => {
      expect(screen.getAllByText("项目可用").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("项目路径不可用，需要确认本机目录").length).toBeGreaterThan(0);
  });

  it("shows artifact health and recent files returned by the local inspection API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/artifacts/health")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              health: [
                {
                  artifactId: "cleaned-lead-table",
                  label: "清洗后客户表",
                  ownerModule: "客户清洗",
                  projectPath: "/Volumes/MacSSD/项目开发/外贸全流程",
                  expectedPathPattern: "artifacts/leads/*.csv",
                  expectedDirectory: "artifacts/leads",
                  status: "ready",
                  recentFiles: [
                    {
                      name: "sample.csv",
                      relativePath: "artifacts/leads/sample.csv",
                      modifiedAt: 1,
                      size: 128,
                    },
                  ],
                  message: "发现 1 个产物",
                  checkedAt: 1,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ ok: true, health: [] }),
        };
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "产物" }));

    await waitFor(() => {
      expect(screen.getByText("发现 1 个产物")).toBeInTheDocument();
    });
    expect(screen.getByText("artifacts/leads/sample.csv")).toBeInTheDocument();
  });

  it("shows artifact data contracts and field-check actions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/artifacts/health")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              health: [
                {
                  artifactId: "cleaned-lead-table",
                  label: "清洗后客户表",
                  ownerModule: "客户清洗",
                  projectPath: "/Volumes/MacSSD/项目开发/外贸全流程",
                  expectedPathPattern: "artifacts/leads/*.csv",
                  expectedDirectory: "artifacts/leads",
                  status: "ready",
                  recentFiles: [
                    {
                      name: "sample.csv",
                      relativePath: "artifacts/leads/sample.csv",
                      modifiedAt: 1,
                      size: 128,
                    },
                  ],
                  message: "发现 1 个产物",
                  checkedAt: 1,
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ ok: true, health: [] }),
        };
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "产物" }));

    expect(screen.getByText("Lead 客户线索")).toBeInTheDocument();
    expect(screen.getByText("Cleaned Lead 清洗后线索")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /检查此产物字段/ }).length).toBeGreaterThan(0);
    });
  });

  it("validates a recent CSV artifact and creates a non-destructive cleaning plan task", async () => {
    workflowRunMocks.createTask.mockClear();
    const validationResult = buildValidationResult({
      status: "invalid",
      contractId: "cleaned-lead",
      contractTitle: "Cleaned Lead 清洗后线索",
      filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/sample.csv",
      headers: ["lead_id", "unexpected_column"],
      expectedFields: ["lead_id", "duplicate_key"],
      requiredFields: ["lead_id", "duplicate_key"],
      missingFields: ["duplicate_key"],
      missingRequiredFields: ["duplicate_key"],
      extraHeaders: ["unexpected_column"],
      message: "缺少必填字段：duplicate_key",
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.includes("/artifacts/health")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            health: [
              {
                artifactId: "cleaned-lead-table",
                label: "清洗后客户表",
                ownerModule: "客户清洗",
                projectPath: "/Volumes/MacSSD/项目开发/外贸全流程",
                expectedPathPattern: "artifacts/leads/*.csv",
                expectedDirectory: "artifacts/leads",
                status: "ready",
                recentFiles: [
                  {
                    name: "sample.csv",
                    relativePath: "artifacts/leads/sample.csv",
                    modifiedAt: 1,
                    size: 128,
                  },
                ],
                message: "发现 1 个产物",
                checkedAt: 1,
              },
            ],
          }),
        };
      }
      if (url.includes("/data-contracts/validate")) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            result: validationResult,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ ok: true, health: [] }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "产物" }));
    const inspectButton = await screen.findByRole("button", {
      name: "检查此产物字段：artifacts/leads/sample.csv",
    });

    fireEvent.click(inspectButton);

    await waitFor(() => {
      expect(screen.getByText("缺少必填字段：duplicate_key")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/runtime/foreign-trade/data-contracts/validate",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          contractId: "cleaned-lead",
          filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/sample.csv",
        }),
      }),
    );
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledWith({
      result: validationResult,
      source: "artifact",
      artifactId: "cleaned-lead-table",
    });

    fireEvent.click(inspectButton);
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenNthCalledWith(2, {
      result: validationResult,
      source: "artifact",
      artifactId: "cleaned-lead-table",
    });

    fireEvent.click(screen.getByRole("button", { name: "生成清洗计划" }));

    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸清洗计划：Cleaned Lead 清洗后线索",
        status: "queued",
        detail: expect.stringContaining("不得覆盖源文件"),
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:cleaning-plan",
        workflowStageId: "cleaning-plan:cleaned-lead",
        workflowNextStep: "人工复核清洗计划：Cleaned Lead 清洗后线索",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成清洗计划任务");
  });

  it("copies data contract templates and creates local field check tasks", () => {
    workflowRunMocks.createTask.mockClear();
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract =
      screen
        .getByRole("heading", { name: "Lead 客户线索" })
        .closest("article") ?? null;

    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    fireEvent.click(contractActions.getByRole("button", { name: "复制 CSV 表头" }));
    expect(writeText).toHaveBeenLastCalledWith(
      "lead_id,source,company_name,contact_name,email,phone,website,country,city,product_interest,source_file,created_at",
    );

    fireEvent.click(contractActions.getByRole("button", { name: "生成字段检查任务" }));
    expect(workflowRunMocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "外贸数据合同：Lead 客户线索",
        status: "queued",
        workflowSource: "foreign-trade-ops",
        workflowScenarioId: "foreign-trade:data-contracts",
        workflowStageId: "data-contract:lead",
        workflowNextStep: "检查字段合同：Lead 客户线索",
        workflowTriggerType: "manual",
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("已生成字段检查任务");
  });

  it("validates a local CSV header against a data contract without exposing row content", async () => {
    const validationResult = buildValidationResult({
      status: "invalid",
      headers: ["lead_id", "source", "company_name", "unexpected_column"],
      missingFields: ["country"],
      missingRequiredFields: ["country"],
      extraHeaders: ["unexpected_column"],
      message: "缺少必填字段：country",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/data-contracts/validate")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              result: validationResult,
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({ ok: true, health: [] }),
        };
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract =
      screen
        .getByRole("heading", { name: "Lead 客户线索" })
        .closest("article") ?? null;
    expect(leadContract).not.toBeNull();

    const contractActions = within(leadContract as HTMLElement);
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));

    await waitFor(() => {
      expect(contractActions.getByText("缺少必填字段：country")).toBeInTheDocument();
    });
    expect(contractActions.getByText("额外字段：unexpected_column")).toBeInTheDocument();
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledWith({
      result: validationResult,
      source: "data-contract",
    });
  });

  it("records each repeated data-contract check once without recording rerenders", async () => {
    const validationResult = buildValidationResult();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/data-contracts/validate")) {
          return {
            ok: true,
            json: async () => ({ ok: true, result: validationResult }),
          };
        }
        return emptyHealthResponse();
      }),
    );

    const view = render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "  /tmp/leads.csv  " },
    });

    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
    });
    expect(fetch).toHaveBeenCalledWith(
      "/api/runtime/foreign-trade/data-contracts/validate",
      expect.objectContaining({
        body: JSON.stringify({ contractId: "lead", filePath: "/tmp/leads.csv" }),
      }),
    );

    view.rerender(<ForeignTradeOpsConsoleAppWindow {...props} />);
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);

    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenNthCalledWith(2, {
      result: validationResult,
      source: "data-contract",
    });
  });

  it.each<[DataContractValidationStatus, string, boolean]>([
    ["warning", "发现额外字段：unexpected_column", true],
    ["missing-file", "CSV 文件不存在", false],
    ["blocked-path", "文件路径不在允许检查的项目目录内", false],
    ["unsupported-file-type", "当前只支持 CSV 表头检查", false],
    ["unknown-contract", "未知字段合同", false],
  ])("records the formal %s validation result", async (status, message, ok) => {
    const validationResult = buildValidationResult({ ok, status, message });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/data-contracts/validate")) {
          return {
            ok: true,
            json: async () => ({ ok: true, result: validationResult }),
          };
        }
        return emptyHealthResponse();
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));

    await waitFor(() => {
      expect(contractActions.getByText(message)).toBeInTheDocument();
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledWith({
      result: validationResult,
      source: "data-contract",
    });
  });

  it.each(["non-2xx", "malformed-json"] as const)(
    "shows an artifact-local error and skips history for %s responses",
    async (failure) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = input instanceof Request ? input.url : String(input);
          if (url.includes("/artifacts/health")) return artifactHealthResponse();
          if (url.includes("/data-contracts/validate")) {
            if (failure === "non-2xx") {
              return { ok: false, json: async () => ({ ok: false }) };
            }
            return {
              ok: true,
              json: async () => {
                throw new SyntaxError("Unexpected token");
              },
            };
          }
          return emptyHealthResponse();
        }),
      );

      render(<ForeignTradeOpsConsoleAppWindow {...props} />);
      fireEvent.click(screen.getByRole("button", { name: "产物" }));
      const inspectButton = await screen.findByRole("button", {
        name: "检查此产物字段：artifacts/leads/sample.csv",
      });
      fireEvent.click(inspectButton);

      expect(await screen.findByRole("alert")).toHaveTextContent("检查失败，请重试");
      expect(validationRecordMocks.recordForeignTradeValidationResult).not.toHaveBeenCalled();
    },
  );

  it.each(["payload-not-ok", "missing-result", "fetch-reject"] as const)(
    "shows a contract-local error and skips history for %s failures",
    async (failure) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = input instanceof Request ? input.url : String(input);
          if (!url.includes("/data-contracts/validate")) return emptyHealthResponse();
          if (failure === "fetch-reject") throw new TypeError("network unavailable");
          return {
            ok: true,
            json: async () =>
              failure === "payload-not-ok"
                ? { ok: false, result: buildValidationResult() }
                : { ok: true },
          };
        }),
      );

      render(<ForeignTradeOpsConsoleAppWindow {...props} />);
      fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
      const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
      expect(leadContract).not.toBeNull();
      const contractActions = within(leadContract as HTMLElement);
      fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
        target: { value: "/tmp/leads.csv" },
      });
      fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));

      expect(await contractActions.findByRole("alert")).toHaveTextContent("检查失败，请重试");
      expect(validationRecordMocks.recordForeignTradeValidationResult).not.toHaveBeenCalled();
    },
  );

  it.each(malformedValidationResultCases())(
    "rejects a malformed formal result with %s",
    async (_caseName, buildMalformedResult) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) => {
          const url = input instanceof Request ? input.url : String(input);
          if (!url.includes("/data-contracts/validate")) return emptyHealthResponse();
          return {
            ok: true,
            json: async () => ({ ok: true, result: buildMalformedResult() }),
          };
        }),
      );

      render(<ForeignTradeOpsConsoleAppWindow {...props} />);
      fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
      const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
      expect(leadContract).not.toBeNull();
      const contractActions = within(leadContract as HTMLElement);
      fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
        target: { value: "/tmp/leads.csv" },
      });
      fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));

      expect(await contractActions.findByRole("alert")).toHaveTextContent("检查失败，请重试");
      expect(validationRecordMocks.recordForeignTradeValidationResult).not.toHaveBeenCalled();
    },
  );

  it("clears a contract error when a new check succeeds", async () => {
    const validationResult = buildValidationResult();
    let validationAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.includes("/data-contracts/validate")) return emptyHealthResponse();
        validationAttempts += 1;
        if (validationAttempts === 1) return { ok: false, json: async () => ({ ok: false }) };
        return {
          ok: true,
          json: async () => ({ ok: true, result: validationResult }),
        };
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));
    expect(await contractActions.findByRole("alert")).toHaveTextContent("检查失败，请重试");

    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));
    await waitFor(() => {
      expect(contractActions.queryByRole("alert")).not.toBeInTheDocument();
      expect(contractActions.getByText("字段合同通过")).toBeInTheDocument();
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
  });

  it("keeps artifact loading states independent while different files validate concurrently", async () => {
    const firstRequest = createDeferred<{
      ok: boolean;
      json: () => Promise<unknown>;
    }>();
    const secondRequest = createDeferred<{
      ok: boolean;
      json: () => Promise<unknown>;
    }>();
    const validationRequests = [firstRequest, secondRequest];
    let validationRequestIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/artifacts/health")) {
          return artifactHealthResponse([
            {
              name: "sample.csv",
              relativePath: "artifacts/leads/sample.csv",
              modifiedAt: 2,
              size: 128,
            },
            {
              name: "second.csv",
              relativePath: "artifacts/leads/second.csv",
              modifiedAt: 1,
              size: 256,
            },
          ]);
        }
        if (url.includes("/data-contracts/validate")) {
          const deferred = validationRequests[validationRequestIndex];
          validationRequestIndex += 1;
          return deferred.promise;
        }
        return emptyHealthResponse();
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "产物" }));
    const firstButton = await screen.findByRole("button", {
      name: "检查此产物字段：artifacts/leads/sample.csv",
    });
    const secondButton = screen.getByRole("button", {
      name: "检查此产物字段：artifacts/leads/second.csv",
    });

    fireEvent.click(firstButton);
    fireEvent.click(secondButton);
    expect(firstButton).toBeDisabled();
    expect(secondButton).toBeDisabled();

    const firstResult = buildValidationResult({
      contractId: "cleaned-lead",
      filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/sample.csv",
    });
    firstRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: firstResult }),
    });
    await waitFor(() => {
      expect(firstButton).toBeEnabled();
      expect(secondButton).toBeDisabled();
    });

    const secondResult = buildValidationResult({
      contractId: "cleaned-lead",
      filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/second.csv",
    });
    secondRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: secondResult }),
    });
    await waitFor(() => {
      expect(secondButton).toBeEnabled();
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
  });

  it("records but does not render an older formal result that finishes after a newer result", async () => {
    const { olderRequest, newerRequest, contractActions, checkButton } =
      renderOverlappingLeadChecks();

    const newerResult = buildValidationResult({ message: "较新的字段合同通过", checkedAt: 2 });
    newerRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: newerResult }),
    });
    await waitFor(() => {
      expect(contractActions.getByText("较新的字段合同通过")).toBeInTheDocument();
    });

    const olderResult = buildValidationResult({
      status: "invalid",
      missingFields: ["country"],
      missingRequiredFields: ["country"],
      message: "较旧的缺少必填字段：country",
      checkedAt: 1,
    });
    olderRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: olderResult }),
    });
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenNthCalledWith(1, {
      result: newerResult,
      source: "data-contract",
    });
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenNthCalledWith(2, {
      result: olderResult,
      source: "data-contract",
    });
    expect(contractActions.getByText("较新的字段合同通过")).toBeInTheDocument();
    expect(contractActions.queryByText("较旧的缺少必填字段：country")).not.toBeInTheDocument();
    expect(contractActions.queryByRole("alert")).not.toBeInTheDocument();
    expect(checkButton).toBeEnabled();
  });

  it("does not restore an older request error after a newer check succeeds", async () => {
    const { olderRequest, newerRequest, contractActions, checkButton } =
      renderOverlappingLeadChecks();

    const newerResult = buildValidationResult({ message: "恢复检查通过", checkedAt: 2 });
    newerRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: newerResult }),
    });
    await waitFor(() => {
      expect(contractActions.getByText("恢复检查通过")).toBeInTheDocument();
    });

    olderRequest.resolve({ ok: false, json: async () => ({ ok: false }) });
    await waitFor(() => {
      expect(checkButton).toBeEnabled();
    });
    expect(contractActions.getByText("恢复检查通过")).toBeInTheDocument();
    expect(contractActions.queryByRole("alert")).not.toBeInTheDocument();
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(1);
  });

  it("keeps data-contract loading states independent while different contracts validate concurrently", async () => {
    const leadRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const cleanedLeadRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const validationRequests = [leadRequest, cleanedLeadRequest];
    let validationRequestIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.includes("/data-contracts/validate")) return emptyHealthResponse();
        const deferred = validationRequests[validationRequestIndex];
        validationRequestIndex += 1;
        return deferred.promise;
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    const cleanedLeadContract = screen
      .getByRole("heading", { name: "Cleaned Lead 清洗后线索" })
      .closest("article");
    expect(leadContract).not.toBeNull();
    expect(cleanedLeadContract).not.toBeNull();
    const leadActions = within(leadContract as HTMLElement);
    const cleanedLeadActions = within(cleanedLeadContract as HTMLElement);
    fireEvent.change(leadActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    fireEvent.change(cleanedLeadActions.getByLabelText("Cleaned Lead 清洗后线索 CSV 路径"), {
      target: { value: "/tmp/cleaned-leads.csv" },
    });
    const leadButton = leadActions.getByRole("button", { name: "检查 CSV 表头" });
    const cleanedLeadButton = cleanedLeadActions.getByRole("button", { name: "检查 CSV 表头" });
    fireEvent.click(leadButton);
    fireEvent.click(cleanedLeadButton);
    expect(leadButton).toBeDisabled();
    expect(cleanedLeadButton).toBeDisabled();

    const leadResult = buildValidationResult();
    leadRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: leadResult }),
    });
    await waitFor(() => {
      expect(leadButton).toBeEnabled();
      expect(cleanedLeadButton).toBeDisabled();
    });

    const cleanedLeadResult = buildValidationResult({
      contractId: "cleaned-lead",
      contractTitle: "Cleaned Lead 清洗后线索",
      filePath: "/tmp/cleaned-leads.csv",
    });
    cleanedLeadRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: cleanedLeadResult }),
    });
    await waitFor(() => {
      expect(cleanedLeadButton).toBeEnabled();
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
  });

  it("records but does not render an older artifact result that finishes after a newer result", async () => {
    const olderRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const newerRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    const validationRequests = [olderRequest, newerRequest];
    let validationRequestIndex = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/artifacts/health")) return artifactHealthResponse();
        if (url.includes("/data-contracts/validate")) {
          const deferred = validationRequests[validationRequestIndex];
          validationRequestIndex += 1;
          return deferred.promise;
        }
        return emptyHealthResponse();
      }),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "产物" }));
    const checkButton = await screen.findByRole("button", {
      name: "检查此产物字段：artifacts/leads/sample.csv",
    });
    act(() => {
      checkButton.click();
      checkButton.click();
    });

    const newerResult = buildValidationResult({
      contractId: "cleaned-lead",
      contractTitle: "Cleaned Lead 清洗后线索",
      filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/sample.csv",
      message: "较新的产物字段合同通过",
      checkedAt: 2,
    });
    newerRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: newerResult }),
    });
    await waitFor(() => {
      expect(screen.getByText("较新的产物字段合同通过")).toBeInTheDocument();
    });

    const olderResult = buildValidationResult({
      status: "invalid",
      contractId: "cleaned-lead",
      contractTitle: "Cleaned Lead 清洗后线索",
      filePath: "/Volumes/MacSSD/项目开发/外贸全流程/artifacts/leads/sample.csv",
      missingFields: ["duplicate_key"],
      missingRequiredFields: ["duplicate_key"],
      message: "较旧的产物缺少必填字段",
      checkedAt: 1,
    });
    olderRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: olderResult }),
    });
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByText("较新的产物字段合同通过")).toBeInTheDocument();
    expect(screen.queryByText("较旧的产物缺少必填字段")).not.toBeInTheDocument();
    expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenNthCalledWith(2, {
      result: olderResult,
      source: "artifact",
      artifactId: "cleaned-lead-table",
    });
  });

  it("records a formal result that settles after the validation view unmounts", async () => {
    const validationRequest = createDeferred<{ ok: boolean; json: () => Promise<unknown> }>();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/data-contracts/validate")) return validationRequest.promise;
        return emptyHealthResponse();
      }),
    );

    const view = render(<ForeignTradeOpsConsoleAppWindow {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "数据合同" }));
    const leadContract = screen.getByRole("heading", { name: "Lead 客户线索" }).closest("article");
    expect(leadContract).not.toBeNull();
    const contractActions = within(leadContract as HTMLElement);
    fireEvent.change(contractActions.getByLabelText("Lead 客户线索 CSV 路径"), {
      target: { value: "/tmp/leads.csv" },
    });
    fireEvent.click(contractActions.getByRole("button", { name: "检查 CSV 表头" }));
    view.unmount();

    const validationResult = buildValidationResult();
    validationRequest.resolve({
      ok: true,
      json: async () => ({ ok: true, result: validationResult }),
    });
    await waitFor(() => {
      expect(validationRecordMocks.recordForeignTradeValidationResult).toHaveBeenCalledWith({
        result: validationResult,
        source: "data-contract",
      });
    });
  });
});
