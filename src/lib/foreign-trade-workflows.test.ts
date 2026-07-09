import { describe, expect, it } from "vitest";
import {
  approvalRules,
  artifactTypes,
  buildForeignTradeWorkflowScenario,
  foreignTradePlaybooks,
  foreignTradeProjects,
  workflowStages,
} from "@/lib/foreign-trade-workflows";

describe("foreign trade workflow metadata", () => {
  it("covers every workflow stage with an owner, input, output, and execution mode", () => {
    expect(workflowStages.length).toBeGreaterThanOrEqual(8);
    for (const stage of workflowStages) {
      expect(stage.id).toMatch(/^[a-z0-9-]+$/);
      expect(stage.ownerModule).toBeTruthy();
      expect(stage.requiredInput.length).toBeGreaterThan(0);
      expect(stage.expectedOutput.length).toBeGreaterThan(0);
      expect(["manual", "ai-assisted", "approval-required", "future-automation"]).toContain(
        stage.executionMode,
      );
    }
  });

  it("maps required source projects into the project map", () => {
    const ids = new Set(foreignTradeProjects.map((project) => project.id));
    expect(ids).toEqual(
      new Set([
        "agentcore-os",
        "lead-plugin",
        "email-tool",
        "osint-officer",
        "geo",
        "alibaba-ops",
        "agently-mail",
      ]),
    );
  });

  it("keeps email and publishing actions approval gated", () => {
    const approvalText = approvalRules.map((rule) => `${rule.action} ${rule.reason}`).join("\n");
    expect(approvalText).toContain("sending any email");
    expect(approvalText).toContain("batch sending any campaign");
    expect(approvalText).toContain("publishing website, GEO, Alibaba, or social content");
  });

  it("defines core reusable artifact types", () => {
    const artifactIds = new Set(artifactTypes.map((artifact) => artifact.id));
    expect(artifactIds.has("cleaned-lead-table")).toBe(true);
    expect(artifactIds.has("intelligence-report")).toBe(true);
    expect(artifactIds.has("outreach-draft-pack")).toBe(true);
    expect(artifactIds.has("geo-content-plan")).toBe(true);
    expect(artifactIds.has("alibaba-publishing-plan")).toBe(true);
  });

  it("defines practical playbooks for the first operator", () => {
    expect(foreignTradePlaybooks.length).toBeGreaterThanOrEqual(6);
    for (const playbook of foreignTradePlaybooks) {
      expect(playbook.trigger).toBeTruthy();
      expect(playbook.steps.length).toBeGreaterThan(1);
      expect(playbook.humanApprovalPoint).toBeTruthy();
      expect(playbook.outputArtifact).toBeTruthy();
    }
  });

  it("converts a playbook into a standard AgentCore workflow scenario", () => {
    const playbook = foreignTradePlaybooks.find((item) => item.id === "clean-list-for-outreach");
    const scenario = buildForeignTradeWorkflowScenario("clean-list-for-outreach");

    expect(scenario?.id).toBe("foreign-trade:clean-list-for-outreach");
    expect(scenario?.title).toBe(`外贸工作流：${playbook?.title}`);
    expect(scenario?.triggers).toEqual([
      {
        id: "manual",
        title: "手动启动",
        type: "manual",
        desc: playbook?.trigger,
      },
    ]);
    expect(scenario?.workflowStages).toHaveLength(playbook?.steps.length ?? 0);
    expect(scenario?.workflowStages.every((stage) => stage.appIds.includes("foreign_trade_ops"))).toBe(true);
    expect(scenario?.resultAssets).toEqual([playbook?.outputArtifact]);
  });

  it("keeps approval-required playbook steps as human review workflow stages", () => {
    const scenario = buildForeignTradeWorkflowScenario("cold-email-campaign-pack");
    const reviewStages = scenario?.workflowStages.filter((stage) => stage.mode === "review") ?? [];

    expect(reviewStages.length).toBeGreaterThan(0);
    expect(reviewStages.map((stage) => stage.title)).toContain("进入审批队列");
  });
});
