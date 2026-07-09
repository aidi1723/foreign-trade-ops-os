import { describe, expect, it } from "vitest";

import {
  buildAgentExecutionPrompt,
  buildDataContractCsvHeader,
  buildDataContractJsonTemplate,
  buildNextStepPlanText,
  buildPlaybookAgentPrompt,
  getStageControlAction,
  listStageControlActions,
} from "@/lib/foreign-trade-control-actions";
import { workflowStages } from "@/lib/foreign-trade-workflows";

describe("foreign trade control actions", () => {
  it("builds one actionable control package for every workflow stage", () => {
    const actions = listStageControlActions();

    expect(actions).toHaveLength(workflowStages.length);
    for (const action of actions) {
      expect(action.stage.id).toMatch(/^[a-z0-9-]+$/);
      expect(action.project.localPath).toBeTruthy();
      expect(action.recipe.command).toBeTruthy();
      expect(action.playbook.id).toMatch(/^[a-z0-9-]+$/);
      expect(action.nextStepPlan).toContain(action.stage.title);
    }
  });

  it("routes risky outreach and publishing stages behind human approval", () => {
    const sendAction = getStageControlAction("approve-send");
    const contentAction = getStageControlAction("grow-content");

    expect(sendAction?.requiresHumanApproval).toBe(true);
    expect(sendAction?.blockedActions.join("\n")).toContain("未经审批批量发送");
    expect(contentAction?.requiresHumanApproval).toBe(true);
    expect(contentAction?.blockedActions.join("\n")).toContain("未经审批自动发布");
  });

  it("keeps safe local inspection actions eligible for automatic execution", () => {
    const findLeads = getStageControlAction("find-leads");

    expect(findLeads?.requiresHumanApproval).toBe(false);
    expect(findLeads?.recipe.safeToRunAutomatically).toBe(true);
    expect(findLeads?.copyableCommand).toContain("npm run dev");
  });

  it("renders a copyable next-step plan with project, command, outputs, and approval boundary", () => {
    const plan = buildNextStepPlanText("approve-send");

    expect(plan).toContain("# 外贸工作流下一步计划");
    expect(plan).toContain("阶段：审批与发送");
    expect(plan).toContain("负责项目：群发工具");
    expect(plan).toContain("执行命令：");
    expect(plan).toContain("审批边界：必须人工确认");
    expect(plan).toContain("预期输出：send approval, send record");
  });

  it("renders a Codex-safe agent execution prompt with approval boundaries", () => {
    const prompt = buildAgentExecutionPrompt("approve-send");

    expect(prompt).toContain("# 外贸工作流 Agent 执行指令");
    expect(prompt).toContain("执行角色：Codex / 本地 Agent");
    expect(prompt).toContain("阶段：审批与发送");
    expect(prompt).toContain("项目路径：/Volumes/MacSSD/项目开发/群发工具");
    expect(prompt).toContain("禁止动作：不得真实发送邮件、不得批量群发");
    expect(prompt).toContain("必须人工确认");
    expect(prompt).toContain("输出要求：");
  });

  it("renders a Codex-safe playbook prompt with all steps and human approval point", () => {
    const prompt = buildPlaybookAgentPrompt("cold-email-campaign-pack");

    expect(prompt).toContain("# 外贸 Playbook Agent 执行指令");
    expect(prompt).toContain("Playbook：开发信活动包");
    expect(prompt).toContain("执行角色：Codex / 本地 Agent");
    expect(prompt).toContain("进入审批队列");
    expect(prompt).toContain("人工审批点：发送前人工确认名单、主题、正文和账号。");
    expect(prompt).toContain("禁止动作：不得真实发送邮件、不得批量群发");
  });

  it("renders copyable data contract templates for local file checks", () => {
    expect(buildDataContractCsvHeader("lead")).toBe(
      "lead_id,source,company_name,contact_name,email,phone,website,country,city,product_interest,source_file,created_at",
    );
    expect(buildDataContractJsonTemplate("outreach-draft")).toContain('"approval_status": ""');
    expect(buildDataContractJsonTemplate("outreach-draft")).toContain('"send_status": ""');
  });

  it("returns null for unknown stages instead of inventing actions", () => {
    expect(getStageControlAction("unknown")).toBeNull();
    expect(buildNextStepPlanText("unknown")).toBe("");
    expect(buildAgentExecutionPrompt("unknown")).toBe("");
    expect(buildPlaybookAgentPrompt("unknown")).toBe("");
    expect(buildDataContractCsvHeader("unknown")).toBe("");
    expect(buildDataContractJsonTemplate("unknown")).toBe("");
  });
});
