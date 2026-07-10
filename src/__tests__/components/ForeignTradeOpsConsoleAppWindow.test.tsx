import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ForeignTradeOpsConsoleAppWindow } from "@/components/apps/ForeignTradeOpsConsoleAppWindow";

const workflowRunMocks = vi.hoisted(() => ({
  startWorkflowRun: vi.fn(),
  createTask: vi.fn(),
  getTasks: vi.fn(() => []),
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
  hydrateWorkflowRunsFromServer: vi.fn(() => new Promise<void>(() => undefined)),
  startWorkflowRun: workflowRunMocks.startWorkflowRun,
  subscribeWorkflowRuns: () => () => undefined,
}));

vi.mock("@/lib/tasks", () => ({
  createTask: workflowRunMocks.createTask,
  getTasks: workflowRunMocks.getTasks,
  hydrateTasksFromServer: vi.fn(() => new Promise<void>(() => undefined)),
  subscribeTasks: () => () => undefined,
}));

describe("ForeignTradeOpsConsoleAppWindow", () => {
  const props = {
    state: "open" as const,
    zIndex: 1,
    active: true,
    onFocus: vi.fn(),
    onMinimize: vi.fn(),
    onClose: vi.fn(),
  };

  beforeEach(() => {
    workflowRunMocks.getTasks.mockReturnValue([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => undefined)),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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
            result: {
              ok: true,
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
              rowContentInspected: false,
              message: "缺少必填字段：duplicate_key",
              checkedAt: 1,
            },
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
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        if (url.includes("/data-contracts/validate")) {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              result: {
                ok: true,
                status: "invalid",
                contractId: "lead",
                contractTitle: "Lead 客户线索",
                filePath: "/tmp/leads.csv",
                headers: ["lead_id", "source", "company_name", "unexpected_column"],
                expectedFields: ["lead_id", "source", "company_name", "country"],
                requiredFields: ["lead_id", "source", "company_name", "country"],
                missingFields: ["country"],
                missingRequiredFields: ["country"],
                extraHeaders: ["unexpected_column"],
                rowContentInspected: false,
                message: "缺少必填字段：country",
                checkedAt: 1,
              },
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
  });
});
