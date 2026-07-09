import {
  dataContracts,
  foreignTradePlaybooks,
  foreignTradeProjects,
  recipes,
  workflowStages,
  type DataContract,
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
  agentExecutionPrompt: string;
};

function byId<T extends { id: string }>(items: T[], id: string) {
  return items.find((item) => item.id === id) ?? null;
}

function getDataContract(contractId: string) {
  return byId(dataContracts, contractId);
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

function playbookApprovalPoint(playbook: ForeignTradePlaybook) {
  if (playbook.id === "cold-email-campaign-pack" || playbook.humanApprovalPoint.includes("发送")) {
    return "发送前人工确认名单、主题、正文和账号。";
  }
  if (playbook.humanApprovalPoint.includes("发布")) {
    return "发布前人工确认平台、标题、正文、关键词和发布时间。";
  }
  if (playbook.humanApprovalPoint.includes("上传")) {
    return "上传前人工确认类目、标题、关键词、图片、价格和批量表。";
  }
  return `${playbook.humanApprovalPoint}。`;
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

export function buildAgentExecutionPrompt(stageId: string) {
  const parts = resolveStageParts(stageId);
  if (!parts) return "";

  const { stage, project, recipe, playbook } = parts;
  const requiresHumanApproval = shouldRequireHumanApproval(stage);
  const approvalBoundary = requiresHumanApproval
    ? "必须人工确认"
    : recipe.safeToRunAutomatically
      ? "允许读取本地资料、生成分析、生成计划和复制命令"
      : "命令执行前需要人工复核";

  return [
    "# 外贸工作流 Agent 执行指令",
    "",
    "执行角色：Codex / 本地 Agent",
    `阶段：${stage.title}`,
    `负责项目：${project.name}`,
    `项目路径：${project.localPath}`,
    `推荐 playbook：${playbook.title}`,
    `推荐命令：${commandFor(recipe)}`,
    `审批边界：${approvalBoundary}`,
    "",
    "允许动作：",
    "- 读取本地项目文件、配置、文档和已有导出。",
    "- 生成分析、计划、草稿、检查清单、预演任务和产物登记任务。",
    "- 复制命令或给出人工可执行步骤。",
    "",
    "禁止动作：不得真实发送邮件、不得批量群发、不得发布网站/GEO/阿里/社媒内容、不得删除或覆盖客户数据、不得变更授权或客户权益。",
    "",
    "执行要求：",
    `1. 先确认输入是否满足：${stage.requiredInput.join(" / ")}。`,
    `2. 若要运行命令，只能在人工确认后使用：${commandFor(recipe)}。`,
    "3. 涉及发送、群发、发布、删除覆盖或授权变更时，停止并生成审批待办。",
    "4. 把结果写成可回看的摘要，并标明证据、风险、下一步。",
    "",
    "输出要求：",
    `- 预期输出：${stage.expectedOutput.join(", ")}`,
    "- 执行摘要：说明做了什么、没有做什么、还需要谁确认。",
    "- 下一步建议：给出可复制的下一步命令或人工审批项。",
  ].join("\n");
}

export function buildPlaybookAgentPrompt(playbookId: string) {
  const playbook = byId(foreignTradePlaybooks, playbookId);
  if (!playbook) return "";

  return [
    "# 外贸 Playbook Agent 执行指令",
    "",
    "执行角色：Codex / 本地 Agent",
    `Playbook：${playbook.title}`,
    `触发条件：${playbook.trigger}`,
    `必需文件：${playbook.requiredFiles.join(", ")}`,
    `输出产物：${playbook.outputArtifact}`,
    `人工审批点：${playbookApprovalPoint(playbook)}`,
    "",
    "允许动作：",
    "- 读取本地项目文件、配置、文档和已有导出。",
    "- 生成客户分析、清洗建议、背调摘要、邮件草稿、内容计划、审批待办和产物登记任务。",
    "- 复制命令或整理给人工执行的步骤。",
    "",
    "禁止动作：不得真实发送邮件、不得批量群发、不得发布网站/GEO/阿里/社媒内容、不得删除或覆盖客户数据、不得变更授权或客户权益。",
    "",
    "执行步骤：",
    ...playbook.steps.map((step, index) =>
      `${index + 1}. ${step.label}｜负责模块：${step.ownerModule}｜执行方式：${modeLabelForPrompt(step.executionMode)}｜输出：${step.output}`,
    ),
    "",
    "执行要求：",
    "1. 先确认必需文件是否存在，并说明缺口。",
    "2. 对 AI assisted 步骤只生成分析、草稿或计划，不直接写入外部系统。",
    "3. 遇到 approval-required 步骤时停止执行真实动作，生成审批待办。",
    "4. 输出执行摘要、证据、风险、下一步建议和待人工确认项。",
  ].join("\n");
}

function modeLabelForPrompt(mode: WorkflowStage["executionMode"]) {
  if (mode === "manual") return "人工处理";
  if (mode === "ai-assisted") return "AI 辅助";
  if (mode === "approval-required") return "必须审批";
  return "未来自动化";
}

export function buildDataContractCsvHeader(contractId: string) {
  const contract = getDataContract(contractId);
  if (!contract) return "";
  return contract.fields.map((field) => field.key).join(",");
}

export function buildDataContractJsonTemplate(contractId: string) {
  const contract = getDataContract(contractId);
  if (!contract) return "";

  const template = contract.fields.reduce<Record<string, string>>((result, field) => {
    result[field.key] = "";
    return result;
  }, {});
  return JSON.stringify(template, null, 2);
}

export function buildDataContractTaskDetail(contract: DataContract) {
  return [
    "# 外贸数据合同检查任务",
    "",
    `数据合同：${contract.title}`,
    `对应阶段：${contract.ownerStage}`,
    `文件类型：${contract.fileTypes.join(", ")}`,
    `用途：${contract.useInWorkflow}`,
    "",
    "必填字段：",
    ...contract.fields
      .filter((field) => field.required)
      .map((field) => `- ${field.key}：${field.description}`),
    "",
    "CSV 表头：",
    buildDataContractCsvHeader(contract.id),
    "",
    "JSON 模板：",
    buildDataContractJsonTemplate(contract.id),
    "",
    "边界：只检查字段合同和生成模板，不读取真实客户隐私内容，不删除、覆盖或外发任何数据。",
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
    agentExecutionPrompt: buildAgentExecutionPrompt(stage.id),
  };
}

export function listStageControlActions() {
  return workflowStages
    .map((stage) => getStageControlAction(stage.id))
    .filter((action): action is StageControlAction => Boolean(action));
}
