import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ForeignTradeOpsConsoleAppWindow } from "@/components/apps/ForeignTradeOpsConsoleAppWindow";

const workflowRunMocks = vi.hoisted(() => ({
  startWorkflowRun: vi.fn(),
  createTask: vi.fn(),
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
  });

  it("shows project health returned by the local inspection API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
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
      })),
    );

    render(<ForeignTradeOpsConsoleAppWindow {...props} />);

    await waitFor(() => {
      expect(screen.getAllByText("项目可用").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("项目路径不可用，需要确认本机目录").length).toBeGreaterThan(0);
  });
});
