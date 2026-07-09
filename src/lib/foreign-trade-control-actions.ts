import {
  foreignTradePlaybooks,
  foreignTradeProjects,
  recipes,
  workflowStages,
  type ForeignTradePlaybook,
  type ForeignTradeProject,
  type Recipe,
  type WorkflowStage,
} from "@/lib/foreign-trade-workflows";

const stageProjectMap: Record<string, string> = {
  "find-leads": "lead-plugin",
  "clean-leads": "email-tool",
  "enrich-intelligence": "osint-officer",
  "score-prioritize": "osint-officer",
  "prepare-outreach": "email-tool",
  "approve-send": "email-tool",
  "grow-content": "geo",
  "review-assetize": "agentcore-os",
};

const stageRecipeMap: Record<string, string> = {
  "find-leads": "start-agentcore-dev",
  "clean-leads": "start-agentcore-dev",
  "enrich-intelligence": "verify-osint",
  "score-prioritize": "verify-osint",
  "prepare-outreach": "start-agentcore-dev",
  "approve-send": "start-agentcore-dev",
  "grow-content": "verify-geo-mvp",
  "review-assetize": "start-agentcore-dev",
};

const stagePlaybookMap: Record<string, string> = {
  "find-leads": "google-maps-lead-qualification",
  "clean-leads": "clean-list-for-outreach",
  "enrich-intelligence": "buyer-intelligence-before-outreach",
  "score-prioritize": "google-maps-lead-qualification",
  "prepare-outreach": "cold-email-campaign-pack",
  "approve-send": "cold-email-campaign-pack",
  "grow-content": "geo-content-plan",
  "review-assetize": "clean-list-for-outreach",
};

const approvalRequiredStageIds = new Set(["approve-send", "grow-content"]);

export type StageControlAction = {
  stage: WorkflowStage;
  project: ForeignTradeProject;
  recipe: Recipe;
  playbook: ForeignTradePlaybook;
  projectPath: string;
  copyableCommand: string;
  requiresHumanApproval: boolean;
  blockedActions: string[];
  nextStepPlan: string;
};

function byId<T extends { id: string }>(items: T[], id: string) {
  return items.find((item) => item.id === id) ?? null;
}

function resolveStageParts(stageId: string) {
  const stage = byId(workflowStages, stageId);
  if (!stage) return null;

  const project =
    byId(foreignTradeProjects, stageProjectMap[stage.id]) ??
    byId(foreignTradeProjects, "agentcore-os");
  const recipe =
    byId(recipes, stageRecipeMap[stage.id]) ??
    byId(recipes, "start-agentcore-dev");
  const playbook =
    byId(foreignTradePlaybooks, stagePlaybookMap[stage.id]) ??
    foreignTradePlaybooks[0] ??
    null;

  if (!project || !recipe || !playbook) return null;
  return { stage, project, recipe, playbook };
}

function shouldRequireHumanApproval(stage: WorkflowStage) {
  return stage.executionMode === "approval-required" || approvalRequiredStageIds.has(stage.id);
}

function commandFor(recipe: Recipe) {
  return `cd "${recipe.cwd}" && ${recipe.command}`;
}

export function buildNextStepPlanText(stageId: string) {
  const parts = resolveStageParts(stageId);
  if (!parts) return "";

  const { stage, project, recipe, playbook } = parts;
  const requiresHumanApproval = shouldRequireHumanApproval(stage);
  const approvalBoundary = requiresHumanApproval
    ? "必须人工确认"
    : recipe.safeToRunAutomatically
      ? "可自动生成计划，可复制命令执行"
      : "命令执行前需要人工复核";

  return [
    "# 外贸工作流下一步计划",
    "",
    `阶段：${stage.title}`,
    `负责项目：${project.name}`,
    `项目路径：${project.localPath}`,
    `推荐 playbook：${playbook.title}`,
    `触发条件：${playbook.trigger}`,
    `执行命令：${commandFor(recipe)}`,
    `审批边界：${approvalBoundary}`,
    `必需输入：${stage.requiredInput.join(", ")}`,
    `预期输出：${stage.expectedOutput.join(", ")}`,
    `暂不执行：${project.blockedActions.join("；")}`,
    "",
    "建议动作：",
    `1. 检查输入是否满足：${stage.requiredInput.join(" / ")}`,
    `2. 打开项目路径确认当前资料和脚本：${project.localPath}`,
    `3. 只复制或执行非破坏性命令：${recipe.command}`,
    `4. 如涉及发送、群发、发布或覆盖客户数据，先进入审批边界。`,
  ].join("\n");
}

export function getStageControlAction(stageId: string): StageControlAction | null {
  const parts = resolveStageParts(stageId);
  if (!parts) return null;

  const { stage, project, recipe, playbook } = parts;
  return {
    stage,
    project,
    recipe,
    playbook,
    projectPath: project.localPath,
    copyableCommand: commandFor(recipe),
    requiresHumanApproval: shouldRequireHumanApproval(stage),
    blockedActions: project.blockedActions,
    nextStepPlan: buildNextStepPlanText(stage.id),
  };
}

export function listStageControlActions() {
  return workflowStages
    .map((stage) => getStageControlAction(stage.id))
    .filter((action): action is StageControlAction => Boolean(action));
}

