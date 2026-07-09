import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { ForeignTradeLaunchPanel } from "@/components/ForeignTradeLaunchPanel";

describe("ForeignTradeLaunchPanel", () => {
  it("surfaces the foreign trade workflow console as a prominent launch entry", () => {
    const onOpenConsole = vi.fn();

    render(<ForeignTradeLaunchPanel onOpenConsole={onOpenConsole} />);

    expect(screen.getByRole("heading", { name: "外贸工作流控制台" })).toBeInTheDocument();
    expect(screen.getAllByText(/项目地图/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/流程编排/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/审批边界/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "打开外贸工作流控制台" }));

    expect(onOpenConsole).toHaveBeenCalledTimes(1);
  });
});
