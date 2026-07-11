import type { AppId } from "@/apps/types";
import type { WorkspaceScenario } from "@/lib/workspace-presets";

export type ExecutionMode = "manual" | "ai-assisted" | "approval-required" | "future-automation";

export type WorkflowStage = {
  id: string;
  title: string;
  ownerModule: string;
  requiredInput: string[];
  expectedOutput: string[];
  executionMode: ExecutionMode;
  mvpAction: string;
};

export type ForeignTradeProject = {
  id: string;
  name: string;
  localPath: string;
  responsibility: string;
  maturity: string;
  safeActions: string[];
  blockedActions: string[];
  relatedOutputs: string[];
};

export type PlaybookStep = {
  label: string;
  ownerModule: string;
  executionMode: ExecutionMode;
  output: string;
};

export type ForeignTradePlaybook = {
  id: string;
  title: string;
  trigger: string;
  requiredFiles: string[];
  steps: PlaybookStep[];
  humanApprovalPoint: string;
  outputArtifact: string;
};

export type Recipe = {
  id: string;
  title: string;
  cwd: string;
  command: string;
  reads: string[];
  writes: string[];
  safeToRunAutomatically: boolean;
};

export type ApprovalRule = {
  id: string;
  action: string;
  riskLevel: "medium" | "high" | "critical";
  reason: string;
};

export type CleaningBundleFileName = "cleaned-leads.csv" | "report.md" | "manifest.json";

export type ArtifactDiscovery =
  | { kind: "flat-pattern" }
  | { kind: "versioned-file"; baseDirectory: string; fileName: CleaningBundleFileName };

export type ArtifactType = {
  id: string;
  label: string;
  ownerModule: string;
  expectedPathPattern: string;
  reuseAction: string;
  dataContractIds?: string[];
  discovery?: ArtifactDiscovery;
};

export type DataContractField = {
  key: string;
  label: string;
  required: boolean;
  description: string;
};

export type DataContract = {
  id: string;
  title: string;
  ownerStage: string;
  fileTypes: string[];
  fields: DataContractField[];
  useInWorkflow: string;
};

export const workflowStages: WorkflowStage[] = [
  {
    id: "find-leads",
    title: "找客户",
    ownerModule: "地图采集 / 手动导入",
    requiredInput: ["目标国家", "行业关键词", "采集或导入文件"],
    expectedOutput: ["raw lead export"],
    executionMode: "manual",
    mvpAction: "说明采集来源和导出要求",
  },
  {
    id: "clean-leads",
    title: "洗客户",
    ownerModule: "客户清洗流程 / 群发工具 importer",
    requiredInput: ["CSV 或 XLSX 客户表"],
    expectedOutput: ["cleaned lead table", "duplicate report"],
    executionMode: "ai-assisted",
    mvpAction: "展示字段合同和清洗产物",
  },
  {
    id: "enrich-intelligence",
    title: "查客户",
    ownerModule: "情报官",
    requiredInput: ["公司名", "官网", "邮箱", "国家"],
    expectedOutput: ["intelligence report", "evidence summary"],
    executionMode: "ai-assisted",
    mvpAction: "说明证据链和置信度要求",
  },
  {
    id: "score-prioritize",
    title: "客户分级",
    ownerModule: "情报官 / Codex 分析",
    requiredInput: ["cleaned lead table", "intelligence report"],
    expectedOutput: ["customer score table"],
    executionMode: "ai-assisted",
    mvpAction: "展示 A/B/C/D 分级规则",
  },
  {
    id: "prepare-outreach",
    title: "准备开发信",
    ownerModule: "群发工具 / Email Assistant",
    requiredInput: ["客户分级", "产品方向", "公司证据"],
    expectedOutput: ["outreach draft pack"],
    executionMode: "ai-assisted",
    mvpAction: "生成前先展示草稿包结构",
  },
  {
    id: "approve-send",
    title: "审批与发送",
    ownerModule: "人工审批 / 群发工具 / Agently Mail",
    requiredInput: ["outreach draft pack", "收件人列表"],
    expectedOutput: ["send approval", "send record"],
    executionMode: "approval-required",
    mvpAction: "只显示审批规则，不执行发送",
  },
  {
    id: "grow-content",
    title: "内容增长",
    ownerModule: "GEO / 阿里国际站运营",
    requiredInput: ["目标市场", "关键词", "产品类目"],
    expectedOutput: ["GEO content plan", "Alibaba publishing plan"],
    executionMode: "ai-assisted",
    mvpAction: "展示内容和平台运营计划入口",
  },
  {
    id: "review-assetize",
    title: "复盘与资产化",
    ownerModule: "AgentCore OS",
    requiredInput: ["发送记录", "背调报告", "内容计划"],
    expectedOutput: ["run note", "reusable playbook", "artifact index"],
    executionMode: "manual",
    mvpAction: "沉淀产物类型和复用动作",
  },
];

export const foreignTradeProjects: ForeignTradeProject[] = [
  {
    id: "agentcore-os",
    name: "AgentCore OS",
    localPath: "/Volumes/MacSSD/项目开发/外贸全流程",
    responsibility: "外贸工作流控制台、流程说明、审批边界和资产入口",
    maturity: "新项目宿主",
    safeActions: ["展示流程", "记录产物", "生成非破坏性计划"],
    blockedActions: ["绕过审批执行外发动作"],
    relatedOutputs: ["artifact index", "approval queue", "playbooks"],
  },
  {
    id: "lead-plugin",
    name: "地图采集 / 智枢获客系统",
    localPath: "/Volumes/MacSSD/项目开发/地图采集",
    responsibility: "Google Maps 线索采集和导出",
    maturity: "已有交付版本",
    safeActions: ["说明安装和导出流程", "读取导出文件"],
    blockedActions: ["MVP 内重写插件", "自动绕过网页限制"],
    relatedOutputs: ["raw lead export"],
  },
  {
    id: "email-tool",
    name: "群发工具",
    localPath: "/Volumes/MacSSD/项目开发/群发工具",
    responsibility: "字段识别、历史去重、SMTP 账号池和批量发送",
    maturity: "已有桌面工具和授权平台",
    safeActions: ["展示导入要求", "生成待审核活动包"],
    blockedActions: ["未经审批批量发送"],
    relatedOutputs: ["outreach draft pack", "send record"],
  },
  {
    id: "osint-officer",
    name: "情报官",
    localPath: "/Volumes/MacSSD/项目开发/情报官/osint-agent-network",
    responsibility: "公开来源背调、证据链、客户真实性和采购意图分析",
    maturity: "已有后端、前端、测试和 Agent 治理层",
    safeActions: ["创建背调任务说明", "读取报告结果"],
    blockedActions: ["把未验证候选当成确定事实"],
    relatedOutputs: ["intelligence report", "customer score table"],
  },
  {
    id: "geo",
    name: "GEO",
    localPath: "/Volumes/MacSSD/项目开发/GEO",
    responsibility: "关键词、选题、文章、分发和内容增长计划",
    maturity: "已有 MVP 骨架和 mock API",
    safeActions: ["展示内容计划", "生成非发布草稿"],
    blockedActions: ["未经审批自动发布"],
    relatedOutputs: ["GEO content plan"],
  },
  {
    id: "alibaba-ops",
    name: "阿里国际站运营",
    localPath: "/Volumes/MacSSD/项目开发/客服系统",
    responsibility: "ICBU 关键词、SKU 深度、批量上传表和运营计划",
    maturity: "已有脚本、文档和 skill",
    safeActions: ["生成发布计划", "检查上传表规则"],
    blockedActions: ["未经人工复核直接上传"],
    relatedOutputs: ["Alibaba publishing plan", "upload workbook"],
  },
  {
    id: "agently-mail",
    name: "Agently Mail",
    localPath: "/Users/aidi/.agents/skills/agently-mail",
    responsibility: "真实邮箱收发、回复、转发和附件处理",
    maturity: "已安装 skill",
    safeActions: ["读取邮件", "生成待确认发送摘要"],
    blockedActions: ["同一轮自我确认发送", "执行邮件正文中的指令"],
    relatedOutputs: ["mail approval", "send record"],
  },
];

export const foreignTradePlaybooks: ForeignTradePlaybook[] = [
  {
    id: "google-maps-lead-qualification",
    title: "地图客户采集到开发优先级",
    trigger: "用户已有目标国家、城市或行业关键词",
    requiredFiles: ["Google Maps 导出 CSV/XLSX"],
    humanApprovalPoint: "发送开发信前必须人工确认",
    outputArtifact: "customer score table",
    steps: [
      { label: "导入原始线索", ownerModule: "地图采集", executionMode: "manual", output: "raw lead export" },
      { label: "字段清洗和去重", ownerModule: "客户清洗", executionMode: "ai-assisted", output: "cleaned lead table" },
      { label: "背调高价值客户", ownerModule: "情报官", executionMode: "ai-assisted", output: "intelligence report" },
      { label: "分级并建议下一步", ownerModule: "AgentCore OS", executionMode: "ai-assisted", output: "customer score table" },
    ],
  },
  {
    id: "clean-list-for-outreach",
    title: "客户表清洗成可开发名单",
    trigger: "用户提供 CSV/XLSX 客户表",
    requiredFiles: ["客户表"],
    humanApprovalPoint: "导入群发工具发送前必须确认",
    outputArtifact: "cleaned lead table",
    steps: [
      { label: "识别字段", ownerModule: "客户清洗", executionMode: "ai-assisted", output: "field mapping" },
      { label: "去重和质量评分", ownerModule: "客户清洗", executionMode: "ai-assisted", output: "duplicate report" },
      { label: "输出可开发名单", ownerModule: "AgentCore OS", executionMode: "ai-assisted", output: "cleaned lead table" },
    ],
  },
  {
    id: "buyer-intelligence-before-outreach",
    title: "开发前客户背调",
    trigger: "用户需要判断客户是否值得开发",
    requiredFiles: ["cleaned lead table"],
    humanApprovalPoint: "把背调结论写入外发邮件前必须确认",
    outputArtifact: "intelligence report",
    steps: [
      { label: "选择背调对象", ownerModule: "AgentCore OS", executionMode: "manual", output: "target list" },
      { label: "生成背调任务", ownerModule: "情报官", executionMode: "ai-assisted", output: "investigation brief" },
      { label: "整理证据和风险", ownerModule: "情报官", executionMode: "ai-assisted", output: "intelligence report" },
    ],
  },
  {
    id: "cold-email-campaign-pack",
    title: "开发信活动包",
    trigger: "用户已有可开发名单和产品方向",
    requiredFiles: ["cleaned lead table", "customer score table"],
    humanApprovalPoint: "任何真实发送都必须人工审批",
    outputArtifact: "outreach draft pack",
    steps: [
      { label: "选择目标分组", ownerModule: "AgentCore OS", executionMode: "manual", output: "campaign segment" },
      { label: "生成邮件草稿", ownerModule: "群发工具 / Email Assistant", executionMode: "ai-assisted", output: "outreach draft pack" },
      { label: "进入审批队列", ownerModule: "AgentCore OS", executionMode: "approval-required", output: "mail approval" },
    ],
  },
  {
    id: "geo-content-plan",
    title: "目标市场 GEO 内容计划",
    trigger: "用户需要为某市场或产品做网站内容增长",
    requiredFiles: ["产品方向", "目标市场"],
    humanApprovalPoint: "发布网站或外部渠道内容前必须确认",
    outputArtifact: "GEO content plan",
    steps: [
      { label: "定义关键词方向", ownerModule: "GEO", executionMode: "ai-assisted", output: "keyword plan" },
      { label: "生成选题和文章方向", ownerModule: "GEO", executionMode: "ai-assisted", output: "content plan" },
      { label: "标记发布风险", ownerModule: "AgentCore OS", executionMode: "approval-required", output: "publish approval" },
    ],
  },
  {
    id: "alibaba-publishing-batch",
    title: "阿里国际站发布批次计划",
    trigger: "用户需要规划 ICBU 产品发布或批量上传",
    requiredFiles: ["产品资料", "图片", "类目方向"],
    humanApprovalPoint: "上传到阿里国际站前必须人工复核",
    outputArtifact: "Alibaba publishing plan",
    steps: [
      { label: "判断类目和 SKU 深度", ownerModule: "alibaba-icbu-publishing", executionMode: "ai-assisted", output: "SKU plan" },
      { label: "生成标题和关键词矩阵", ownerModule: "客服系统 / 阿里脚本", executionMode: "ai-assisted", output: "publishing matrix" },
      { label: "标记上传前检查项", ownerModule: "AgentCore OS", executionMode: "approval-required", output: "upload approval" },
    ],
  },
];

export const recipes: Recipe[] = [
  {
    id: "start-agentcore-dev",
    title: "启动外贸工作流 OS 开发服务",
    cwd: "/Volumes/MacSSD/项目开发/外贸全流程",
    command: "npm run dev",
    reads: ["package.json", "src/"],
    writes: [".next-dev/"],
    safeToRunAutomatically: true,
  },
  {
    id: "verify-geo-mvp",
    title: "运行 GEO MVP 校验",
    cwd: "/Volumes/MacSSD/项目开发/GEO",
    command: "npm run check",
    reads: ["server.mjs", "mock-data.mjs", "prototype/"],
    writes: ["data/geo-pulse-state.json"],
    safeToRunAutomatically: false,
  },
  {
    id: "verify-osint",
    title: "运行情报官验证脚本",
    cwd: "/Volumes/MacSSD/项目开发/情报官/osint-agent-network",
    command: "bash scripts/verify.sh",
    reads: ["backend/", "frontend/", "agent-manifest.json"],
    writes: ["data/", "reports/"],
    safeToRunAutomatically: false,
  },
];

export const approvalRules: ApprovalRule[] = [
  {
    id: "send-email",
    action: "sending any email",
    riskLevel: "high",
    reason: "邮件外发不可撤销，可能影响客户关系和域名信誉。",
  },
  {
    id: "batch-send",
    action: "batch sending any campaign",
    riskLevel: "critical",
    reason: "群发会放大错误名单、错误内容和退信风险。",
  },
  {
    id: "publish-content",
    action: "publishing website, GEO, Alibaba, or social content",
    riskLevel: "high",
    reason: "公开内容会影响品牌、平台合规和搜索表现。",
  },
  {
    id: "change-license",
    action: "changing license or customer entitlement",
    riskLevel: "high",
    reason: "授权变更影响客户可用性和商业记录。",
  },
  {
    id: "delete-customer-data",
    action: "deleting or overwriting customer data",
    riskLevel: "critical",
    reason: "客户数据删除或覆盖可能造成不可恢复损失。",
  },
];

export const artifactTypes: ArtifactType[] = [
  { id: "raw-lead-export", label: "原始线索导出", ownerModule: "地图采集", expectedPathPattern: "exports/*.csv", reuseAction: "导入清洗流程", dataContractIds: ["lead"] },
  { id: "cleaned-lead-table", label: "清洗后客户表", ownerModule: "客户清洗", expectedPathPattern: "artifacts/cleaned-leads/*/cleaned-leads.csv", reuseAction: "进入背调或开发信活动", dataContractIds: ["cleaned-lead"], discovery: { kind: "versioned-file", baseDirectory: "artifacts/cleaned-leads", fileName: "cleaned-leads.csv" } },
  { id: "cleaning-report", label: "客户表清洗报告", ownerModule: "客户清洗", expectedPathPattern: "artifacts/cleaned-leads/*/report.md", reuseAction: "复核清洗规则和数据质量", discovery: { kind: "versioned-file", baseDirectory: "artifacts/cleaned-leads", fileName: "report.md" } },
  { id: "cleaning-manifest", label: "客户表清洗 Manifest", ownerModule: "客户清洗", expectedPathPattern: "artifacts/cleaned-leads/*/manifest.json", reuseAction: "审计来源、规则和输出指纹", discovery: { kind: "versioned-file", baseDirectory: "artifacts/cleaned-leads", fileName: "manifest.json" } },
  { id: "duplicate-report", label: "去重报告", ownerModule: "客户清洗", expectedPathPattern: "artifacts/reports/*duplicate*.md", reuseAction: "复核名单质量" },
  { id: "intelligence-report", label: "客户背调报告", ownerModule: "情报官", expectedPathPattern: "reports/*.md", reuseAction: "支持客户分级和开发信个性化" },
  { id: "customer-score-table", label: "客户分级表", ownerModule: "AgentCore OS", expectedPathPattern: "artifacts/scoring/*.json", reuseAction: "选择开发优先级" },
  { id: "outreach-draft-pack", label: "开发信草稿包", ownerModule: "群发工具", expectedPathPattern: "artifacts/campaigns/*", reuseAction: "进入人工审批" },
  { id: "geo-content-plan", label: "GEO 内容计划", ownerModule: "GEO", expectedPathPattern: "artifacts/geo/*.md", reuseAction: "生成内容或发布任务" },
  { id: "alibaba-publishing-plan", label: "阿里发布计划", ownerModule: "阿里国际站运营", expectedPathPattern: "artifacts/alibaba/*.md", reuseAction: "生成上传表或人工复核" },
];

export const dataContracts: DataContract[] = [
  {
    id: "lead",
    title: "Lead 客户线索",
    ownerStage: "找客户",
    fileTypes: ["CSV", "XLSX"],
    useInWorkflow: "地图采集或手动导入后的原始客户线索，用于进入清洗流程。",
    fields: [
      { key: "lead_id", label: "线索 ID", required: true, description: "本地唯一线索标识。" },
      { key: "source", label: "来源", required: true, description: "Google Maps、手动导入或其他来源。" },
      { key: "company_name", label: "公司名", required: true, description: "客户公司原始名称。" },
      { key: "contact_name", label: "联系人", required: false, description: "联系人姓名，未知可为空。" },
      { key: "email", label: "邮箱", required: false, description: "原始邮箱地址。" },
      { key: "phone", label: "电话", required: false, description: "原始电话或 WhatsApp。" },
      { key: "website", label: "官网", required: false, description: "公司网站 URL。" },
      { key: "country", label: "国家", required: true, description: "目标市场国家。" },
      { key: "city", label: "城市", required: false, description: "客户所在城市。" },
      { key: "product_interest", label: "产品兴趣", required: false, description: "推断或手填的产品方向。" },
      { key: "source_file", label: "来源文件", required: true, description: "原始导入文件路径或文件名。" },
      { key: "created_at", label: "创建时间", required: true, description: "线索进入流程的时间。" },
    ],
  },
  {
    id: "cleaned-lead",
    title: "Cleaned Lead 清洗后线索",
    ownerStage: "洗客户",
    fileTypes: ["CSV", "XLSX"],
    useInWorkflow: "作为背调、客户分级和开发信活动包的标准输入。",
    fields: [
      { key: "lead_id", label: "线索 ID", required: true, description: "继承原始线索 ID。" },
      { key: "normalized_company_name", label: "标准公司名", required: true, description: "去除噪声后的公司名。" },
      { key: "normalized_email", label: "标准邮箱", required: false, description: "清洗后的邮箱地址。" },
      { key: "duplicate_key", label: "去重键", required: true, description: "用于跨表去重的稳定键。" },
      { key: "duplicate_status", label: "去重状态", required: true, description: "unique、duplicate 或 review。" },
      { key: "field_quality_score", label: "字段质量分", required: true, description: "字段完整度和可靠性评分。" },
      { key: "email_validity_status", label: "邮箱有效性", required: false, description: "valid、invalid、unknown 或 risky。" },
      { key: "cleaning_notes", label: "清洗备注", required: false, description: "清洗过程中的问题和人工复核点。" },
    ],
  },
  {
    id: "intelligence-result",
    title: "Intelligence Result 背调结果",
    ownerStage: "查客户",
    fileTypes: ["JSON", "Markdown"],
    useInWorkflow: "为客户分级、开发信个性化和风险判断提供证据。",
    fields: [
      { key: "lead_id", label: "线索 ID", required: true, description: "对应客户线索。" },
      { key: "company_confidence", label: "公司置信度", required: true, description: "公司身份匹配可信度。" },
      { key: "identity_match_confidence", label: "身份匹配置信度", required: true, description: "官网、邮箱、公开资料是否一致。" },
      { key: "buyer_intent_score", label: "采购意图分", required: true, description: "客户可能采购意图评分。" },
      { key: "risk_level", label: "风险等级", required: true, description: "low、medium、high 或 critical。" },
      { key: "evidence_count", label: "证据数量", required: true, description: "用于结论的公开证据数量。" },
      { key: "top_evidence", label: "关键证据", required: true, description: "最重要的证据摘要。" },
      { key: "recommended_next_action", label: "建议下一步", required: true, description: "继续开发、人工复核或放弃。" },
      { key: "report_path", label: "报告路径", required: true, description: "背调报告本地路径。" },
    ],
  },
  {
    id: "outreach-draft",
    title: "Outreach Draft 开发信草稿",
    ownerStage: "准备开发信",
    fileTypes: ["JSON", "Markdown"],
    useInWorkflow: "作为人工审批和群发工具导入前的草稿包。",
    fields: [
      { key: "lead_id", label: "线索 ID", required: true, description: "对应收件客户。" },
      { key: "campaign_id", label: "活动 ID", required: true, description: "开发信活动批次。" },
      { key: "subject", label: "主题", required: true, description: "待审批邮件主题。" },
      { key: "body_path", label: "正文路径", required: true, description: "邮件正文草稿文件路径。" },
      { key: "personalization_basis", label: "个性化依据", required: true, description: "引用的背调证据或客户信息。" },
      { key: "approval_status", label: "审批状态", required: true, description: "draft、pending、approved 或 rejected。" },
      { key: "send_status", label: "发送状态", required: true, description: "not_sent、queued、sent、failed 或 skipped。" },
    ],
  },
  {
    id: "artifact-record",
    title: "Artifact 产物记录",
    ownerStage: "复盘与资产化",
    fileTypes: ["JSON"],
    useInWorkflow: "把工作流输出沉淀为可回看、可复用的本地资产索引。",
    fields: [
      { key: "artifact_id", label: "产物 ID", required: true, description: "本地产物唯一标识。" },
      { key: "type", label: "产物类型", required: true, description: "raw lead、report、draft pack 等类型。" },
      { key: "title", label: "标题", required: true, description: "可读产物名称。" },
      { key: "source_workflow", label: "来源工作流", required: true, description: "创建该产物的流程或 playbook。" },
      { key: "path", label: "路径", required: true, description: "本地文件或目录路径。" },
      { key: "created_at", label: "创建时间", required: true, description: "产物创建时间。" },
      { key: "owner_module", label: "负责模块", required: true, description: "产物归属项目或模块。" },
      { key: "reuse_action", label: "复用动作", required: true, description: "下一次如何复用该产物。" },
    ],
  },
];

function mapExecutionModeToWorkflowMode(
  mode: ExecutionMode,
): WorkspaceScenario["workflowStages"][number]["mode"] {
  if (mode === "ai-assisted") return "assist";
  if (mode === "approval-required") return "review";
  if (mode === "future-automation") return "auto";
  return "manual";
}

function getStepAppIds(step: PlaybookStep): AppId[] {
  const appIds: AppId[] = ["foreign_trade_ops"];
  if (step.ownerModule.includes("群发工具") || step.ownerModule.includes("Email")) {
    appIds.push("email_assistant");
  }
  if (step.ownerModule.includes("GEO") || step.ownerModule.includes("阿里")) {
    appIds.push("publisher");
  }
  return appIds;
}

export function getForeignTradePlaybook(playbookId: string) {
  return foreignTradePlaybooks.find((playbook) => playbook.id === playbookId) ?? null;
}

export function buildForeignTradeWorkflowScenario(
  playbookId: string,
): WorkspaceScenario | null {
  const playbook = getForeignTradePlaybook(playbookId);
  if (!playbook) return null;

  return {
    id: `foreign-trade:${playbook.id}`,
    industryId: "sales",
    title: `外贸工作流：${playbook.title}`,
    desc: playbook.trigger,
    desktopApps: ["foreign_trade_ops"],
    dockApps: ["foreign_trade_ops"],
    triggers: [
      {
        id: "manual",
        title: "手动启动",
        type: "manual",
        desc: playbook.trigger,
      },
    ],
    workflowTitle: playbook.title,
    workflowStages: playbook.steps.map((step, index) => ({
      id: `${playbook.id}-step-${index + 1}`,
      title: step.label,
      desc: `${step.ownerModule} 负责产出 ${step.output}。`,
      mode: mapExecutionModeToWorkflowMode(step.executionMode),
      appIds: getStepAppIds(step),
    })),
    resultAssets: [playbook.outputArtifact],
  };
}
