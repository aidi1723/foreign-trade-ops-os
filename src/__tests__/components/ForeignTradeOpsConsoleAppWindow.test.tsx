import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { ForeignTradeOpsConsoleAppWindow } from "@/components/apps/ForeignTradeOpsConsoleAppWindow";

const workflowRunMocks = vi.hoisted(() => ({
  startWorkflowRun: vi.fn(),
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

describe("ForeignTradeOpsConsoleAppWindow", () => {
  const props = {
    state: "open" as const,
    zIndex: 1,
    active: true,
    onFocus: vi.fn(),
    onMinimize: vi.fn(),
    onClose: vi.fn(),
  };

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
});
