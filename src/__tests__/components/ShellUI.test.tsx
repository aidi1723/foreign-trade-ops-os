import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ModeSwitcher, AgentCoreBrand, LanguageWelcomeCard } from "@/components/ShellUI";

vi.mock("next/image", () => ({
  default: ({ alt, ...props }: any) => <img alt={alt} {...props} />,
}));

vi.mock("@/apps/modes", () => ({
  modes: [
    { id: "creator", name: "Creator" },
    { id: "ops", name: "Ops" },
  ],
}));

vi.mock("@/lib/app-display", () => ({
  getDisplayLanguage: () => "en",
  getModeDisplayName: (_id: string, name: string) => name,
  getShellLabel: (key: string) => key,
}));

vi.mock("@/lib/language", () => ({
  getLanguageLabel: () => "English",
}));

vi.mock("@/lib/desktop-helpers", () => ({
  providerLabel: (id: string) => id,
}));

describe("ModeSwitcher", () => {
  it("renders current mode and allows switching", () => {
    const onChange = vi.fn();
    render(<ModeSwitcher value="creator" language="en-US" onChange={onChange} />);
    const select = screen.getByRole("combobox");
    expect(select).toHaveValue("creator");
    fireEvent.change(select, { target: { value: "ops" } });
    expect(onChange).toHaveBeenCalledWith("ops");
  });
});

describe("AgentCoreBrand", () => {
  it("renders brand name", () => {
    render(<AgentCoreBrand />);
    expect(screen.getByText("AgentCore OS")).toBeInTheDocument();
  });
});

describe("LanguageWelcomeCard", () => {
  it("does not block the desktop while asking for language preference", () => {
    render(
      <LanguageWelcomeCard
        customLanguageLabel=""
        onSelect={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(screen.getByTestId("language-welcome-panel")).toHaveClass("pointer-events-none");
    expect(screen.getByRole("button", { name: /中文/ })).toBeInTheDocument();
  });
});
