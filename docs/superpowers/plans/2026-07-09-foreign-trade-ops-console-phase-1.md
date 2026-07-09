# Foreign Trade Ops Console Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a static but useful `外贸工作流控制台` app window that explains the foreign trade workflow, source projects, playbooks, recipes, approval boundaries, and artifacts.

**Architecture:** Keep AgentCore OS as the shell. Add one typed workflow metadata module, one app window component, and registry/display wiring. Phase 1 is non-destructive: no external sends, no publishing, no database, no new server, and no cross-project writes.

**Tech Stack:** Next.js App Router, React 19, TypeScript, lucide-react, existing AgentCore OS app registry and `AppWindowShell`, Vitest for metadata tests.

---

## File Map

- Create `src/lib/foreign-trade-workflows.ts`
  - Owns static typed data for stages, projects, playbooks, recipes, approval rules, and artifact types.
  - Exports helper functions for lookup and count summaries.
- Create `src/lib/foreign-trade-workflows.test.ts`
  - Verifies metadata integrity, required approval boundaries, and stage/project coverage.
- Create `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
  - Renders the console using existing app-window patterns.
  - Includes tabs or segmented navigation for Overview, Projects, Playbooks, Recipes, Approvals, Artifacts.
- Modify `src/apps/types.ts`
  - Add `foreign_trade_ops` to `AppId`.
- Modify `src/apps/registry.ts`
  - Dynamically import and register the new app window.
- Modify `src/lib/app-display.ts`
  - Add localized app name and category mapping.
- Modify `src/lib/settings.ts`
  - Add `foreign_trade_ops` to `VALID_APP_IDS`.
- Optional modify `src/lib/workspace-presets.ts`
  - Add the new app to the default workflow/solution-facing preset only if the existing preset structure has an obvious workflow section.

## Task 1: Add Typed Workflow Metadata

**Files:**
- Create: `src/lib/foreign-trade-workflows.ts`
- Test: `src/lib/foreign-trade-workflows.test.ts`

- [ ] **Step 1: Write the metadata tests**

Create `src/lib/foreign-trade-workflows.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  approvalRules,
  artifactTypes,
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
});
```

- [ ] **Step 2: Run the new test to confirm it fails before implementation**

Run:

```bash
npm test -- src/lib/foreign-trade-workflows.test.ts
```

Expected: FAIL because `src/lib/foreign-trade-workflows.ts` does not exist.

- [ ] **Step 3: Create the metadata module**

Create `src/lib/foreign-trade-workflows.ts` with these exported types and records:

```ts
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

export type ArtifactType = {
  id: string;
  label: string;
  ownerModule: string;
  expectedPathPattern: string;
  reuseAction: string;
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
  { id: "raw-lead-export", label: "原始线索导出", ownerModule: "地图采集", expectedPathPattern: "exports/*.csv", reuseAction: "导入清洗流程" },
  { id: "cleaned-lead-table", label: "清洗后客户表", ownerModule: "客户清洗", expectedPathPattern: "artifacts/leads/*.csv", reuseAction: "进入背调或开发信活动" },
  { id: "duplicate-report", label: "去重报告", ownerModule: "客户清洗", expectedPathPattern: "artifacts/reports/*duplicate*.md", reuseAction: "复核名单质量" },
  { id: "intelligence-report", label: "客户背调报告", ownerModule: "情报官", expectedPathPattern: "reports/*.md", reuseAction: "支持客户分级和开发信个性化" },
  { id: "customer-score-table", label: "客户分级表", ownerModule: "AgentCore OS", expectedPathPattern: "artifacts/scoring/*.json", reuseAction: "选择开发优先级" },
  { id: "outreach-draft-pack", label: "开发信草稿包", ownerModule: "群发工具", expectedPathPattern: "artifacts/campaigns/*", reuseAction: "进入人工审批" },
  { id: "geo-content-plan", label: "GEO 内容计划", ownerModule: "GEO", expectedPathPattern: "artifacts/geo/*.md", reuseAction: "生成内容或发布任务" },
  { id: "alibaba-publishing-plan", label: "阿里发布计划", ownerModule: "阿里国际站运营", expectedPathPattern: "artifacts/alibaba/*.md", reuseAction: "生成上传表或人工复核" },
];
```

- [ ] **Step 4: Run metadata test**

Run:

```bash
npm test -- src/lib/foreign-trade-workflows.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit metadata**

Run:

```bash
git add src/lib/foreign-trade-workflows.ts src/lib/foreign-trade-workflows.test.ts
git commit -m "feat: add foreign trade workflow metadata"
```

## Task 2: Register The New App ID

**Files:**
- Modify: `src/apps/types.ts`
- Modify: `src/apps/registry.ts`
- Modify: `src/lib/app-display.ts`
- Modify: `src/lib/settings.ts`

- [ ] **Step 1: Add `foreign_trade_ops` to `AppId`**

Modify `src/apps/types.ts` by adding:

```ts
  | "foreign_trade_ops"
```

Place it near other workflow apps, preferably before `solutions_hub`.

- [ ] **Step 2: Register display copy**

Modify `src/lib/app-display.ts`:

```ts
  foreign_trade_ops: { zh: "外贸工作流控制台", en: "Foreign Trade Ops", ja: "貿易ワークフロー" },
```

Add to `appCatalog`:

```ts
  { id: "foreign_trade_ops", category: "workflow" },
```

- [ ] **Step 3: Add to valid settings app ids**

Find `VALID_APP_IDS` in `src/lib/settings.ts` and add:

```ts
  "foreign_trade_ops",
```

- [ ] **Step 4: Add dynamic app registry entry**

Modify `src/apps/registry.ts` imports:

```ts
import { ShipWheel } from "lucide-react";
```

Add dynamic component:

```ts
const ForeignTradeOpsConsoleAppWindow = dynamic(() =>
  import("@/components/apps/ForeignTradeOpsConsoleAppWindow").then((m) => m.ForeignTradeOpsConsoleAppWindow),
  { loading: () => null },
);
```

Add app manifest before `solutions_hub`:

```ts
  {
    id: "foreign_trade_ops",
    name: "Foreign Trade Ops",
    icon: ShipWheel,
    window: ForeignTradeOpsConsoleAppWindow,
    desktop: true,
    dock: true,
  },
```

- [ ] **Step 5: Run type check through build**

Run:

```bash
npm run build
```

Expected: PASS. If it fails because the app component is not created yet, continue to Task 3 before re-running build.

- [ ] **Step 6: Commit registry wiring**

Run after Task 3 build passes:

```bash
git add src/apps/types.ts src/apps/registry.ts src/lib/app-display.ts src/lib/settings.ts
git commit -m "feat: register foreign trade ops app"
```

## Task 3: Build The Static Console Window

**Files:**
- Create: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`

- [ ] **Step 1: Create the app window component**

Create `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`:

```tsx
"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ClipboardCheck,
  Database,
  FileText,
  FolderKanban,
  GitBranch,
  MapPinned,
  PlaySquare,
  ShieldCheck,
} from "lucide-react";

import type { AppWindowProps } from "@/apps/types";
import { AppWindowShell } from "@/components/windows/AppWindowShell";
import {
  approvalRules,
  artifactTypes,
  foreignTradePlaybooks,
  foreignTradeProjects,
  recipes,
  workflowStages,
  type ExecutionMode,
} from "@/lib/foreign-trade-workflows";

type TabId = "overview" | "projects" | "playbooks" | "recipes" | "approvals" | "artifacts";

const tabs: Array<{ id: TabId; label: string }> = [
  { id: "overview", label: "流程总览" },
  { id: "projects", label: "项目地图" },
  { id: "playbooks", label: "Playbooks" },
  { id: "recipes", label: "Recipes" },
  { id: "approvals", label: "审批边界" },
  { id: "artifacts", label: "产物" },
];

function modeLabel(mode: ExecutionMode) {
  if (mode === "manual") return "Manual";
  if (mode === "ai-assisted") return "AI assisted";
  if (mode === "approval-required") return "Approval required";
  return "Future automation";
}

function modeClassName(mode: ExecutionMode) {
  if (mode === "approval-required") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (mode === "ai-assisted") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
  if (mode === "future-automation") return "border-slate-400/30 bg-slate-400/10 text-slate-200";
  return "border-emerald-400/30 bg-emerald-400/10 text-emerald-100";
}

export function ForeignTradeOpsConsoleAppWindow(props: AppWindowProps) {
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const summary = useMemo(
    () => ({
      stages: workflowStages.length,
      projects: foreignTradeProjects.length,
      playbooks: foreignTradePlaybooks.length,
      approvals: approvalRules.length,
    }),
    [],
  );

  return (
    <AppWindowShell
      title="外贸工作流控制台"
      icon={FolderKanban}
      defaultSize={{ width: 1180, height: 760 }}
      minSize={{ width: 860, height: 560 }}
      storageKey="foreign-trade-ops-console-window"
      {...props}
    >
      <div className="flex h-full min-h-0 flex-col bg-slate-950 text-slate-100">
        <header className="border-b border-white/10 px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-cyan-200">Foreign Trade Ops</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-normal text-white">把分散工具编排成一条外贸工作流</h2>
              <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
                第一阶段只固定流程、项目边界、审批点和输出产物。真实发送、发布和数据覆盖都保持人工确认。
              </p>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center">
              <SummaryMetric label="Stages" value={summary.stages} />
              <SummaryMetric label="Projects" value={summary.projects} />
              <SummaryMetric label="Playbooks" value={summary.playbooks} />
              <SummaryMetric label="Approvals" value={summary.approvals} />
            </div>
          </div>
          <nav className="mt-5 flex flex-wrap gap-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-md border px-3 py-2 text-sm transition ${
                  activeTab === tab.id
                    ? "border-cyan-300 bg-cyan-300/15 text-cyan-50"
                    : "border-white/10 bg-white/5 text-slate-300 hover:border-white/20 hover:bg-white/10"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </header>

        <main className="min-h-0 flex-1 overflow-auto px-6 py-5">
          {activeTab === "overview" ? <WorkflowOverview /> : null}
          {activeTab === "projects" ? <ProjectMap /> : null}
          {activeTab === "playbooks" ? <Playbooks /> : null}
          {activeTab === "recipes" ? <Recipes /> : null}
          {activeTab === "approvals" ? <Approvals /> : null}
          {activeTab === "artifacts" ? <Artifacts /> : null}
        </main>
      </div>
    </AppWindowShell>
  );
}

function SummaryMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-[76px] rounded-md border border-white/10 bg-white/5 px-3 py-2">
      <div className="text-lg font-semibold text-white">{value}</div>
      <div className="text-xs text-slate-400">{label}</div>
    </div>
  );
}

function WorkflowOverview() {
  return (
    <section className="grid gap-3">
      {workflowStages.map((stage, index) => (
        <article key={stage.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-cyan-300/30 bg-cyan-300/10 text-sm font-semibold text-cyan-100">
                {index + 1}
              </div>
              <div>
                <h3 className="text-base font-semibold text-white">{stage.title}</h3>
                <p className="mt-1 text-sm text-slate-300">{stage.ownerModule}</p>
              </div>
            </div>
            <span className={`rounded-md border px-2.5 py-1 text-xs ${modeClassName(stage.executionMode)}`}>
              {modeLabel(stage.executionMode)}
            </span>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-3">
            <InfoBlock title="输入" items={stage.requiredInput} />
            <InfoBlock title="输出" items={stage.expectedOutput} />
            <div className="rounded-md border border-white/10 bg-slate-950/50 p-3">
              <div className="text-xs text-slate-400">MVP 动作</div>
              <p className="mt-2 text-sm leading-6 text-slate-200">{stage.mvpAction}</p>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

function ProjectMap() {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      {foreignTradeProjects.map((project) => (
        <article key={project.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-start gap-3">
            <MapPinned className="mt-1 h-5 w-5 text-cyan-200" />
            <div>
              <h3 className="text-base font-semibold text-white">{project.name}</h3>
              <p className="mt-1 break-all font-mono text-xs text-slate-400">{project.localPath}</p>
            </div>
          </div>
          <p className="mt-3 text-sm leading-6 text-slate-300">{project.responsibility}</p>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <InfoBlock title="安全动作" items={project.safeActions} />
            <InfoBlock title="暂不执行" items={project.blockedActions} />
          </div>
        </article>
      ))}
    </section>
  );
}

function Playbooks() {
  return (
    <section className="grid gap-4">
      {foreignTradePlaybooks.map((playbook) => (
        <article key={playbook.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">{playbook.title}</h3>
              <p className="mt-1 text-sm text-slate-300">{playbook.trigger}</p>
            </div>
            <span className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-100">
              {playbook.humanApprovalPoint}
            </span>
          </div>
          <div className="mt-4 grid gap-3">
            {playbook.steps.map((step) => (
              <div key={`${playbook.id}-${step.label}`} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div>
                  <div className="text-sm font-medium text-white">{step.label}</div>
                  <div className="mt-1 text-xs text-slate-400">{step.ownerModule} -> {step.output}</div>
                </div>
                <span className={`rounded-md border px-2.5 py-1 text-xs ${modeClassName(step.executionMode)}`}>
                  {modeLabel(step.executionMode)}
                </span>
              </div>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
}

function Recipes() {
  return (
    <section className="grid gap-4">
      {recipes.map((recipe) => (
        <article key={recipe.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-start gap-3">
            <PlaySquare className="mt-1 h-5 w-5 text-cyan-200" />
            <div>
              <h3 className="text-base font-semibold text-white">{recipe.title}</h3>
              <p className="mt-1 break-all font-mono text-xs text-slate-400">{recipe.cwd}</p>
            </div>
          </div>
          <pre className="mt-3 overflow-auto rounded-md border border-white/10 bg-slate-950 p-3 text-sm text-cyan-100">{recipe.command}</pre>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <InfoBlock title="读取" items={recipe.reads} />
            <InfoBlock title="写入" items={recipe.writes} />
          </div>
        </article>
      ))}
    </section>
  );
}

function Approvals() {
  return (
    <section className="grid gap-3">
      {approvalRules.map((rule) => (
        <article key={rule.id} className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-1 h-5 w-5 text-amber-200" />
            <div>
              <h3 className="text-base font-semibold text-amber-50">{rule.action}</h3>
              <p className="mt-1 text-sm leading-6 text-amber-100/80">{rule.reason}</p>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

function Artifacts() {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      {artifactTypes.map((artifact) => (
        <article key={artifact.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-start gap-3">
            <Archive className="mt-1 h-5 w-5 text-cyan-200" />
            <div>
              <h3 className="text-base font-semibold text-white">{artifact.label}</h3>
              <p className="mt-1 text-sm text-slate-300">{artifact.ownerModule}</p>
            </div>
          </div>
          <p className="mt-3 break-all font-mono text-xs text-slate-400">{artifact.expectedPathPattern}</p>
          <p className="mt-3 text-sm leading-6 text-slate-300">{artifact.reuseAction}</p>
        </article>
      ))}
    </section>
  );
}

function InfoBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-md border border-white/10 bg-slate-950/50 p-3">
      <div className="text-xs text-slate-400">{title}</div>
      <ul className="mt-2 space-y-1 text-sm text-slate-200">
        {items.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Remove unused imports before building**

After creating the component, run:

```bash
npm run lint
```

If lint reports unused icons, remove unused imports from `ForeignTradeOpsConsoleAppWindow.tsx`.

- [ ] **Step 3: Build**

Run:

```bash
npm run build
```

Expected: PASS.

- [ ] **Step 4: Commit the console component**

Run:

```bash
git add src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx
git commit -m "feat: add foreign trade ops console window"
```

## Task 4: Verify Phase 1 Against The Spec

**Files:**
- Read: `docs/superpowers/specs/2026-07-09-foreign-trade-ops-console-mvp.md`

- [ ] **Step 1: Run metadata tests**

Run:

```bash
npm test -- src/lib/foreign-trade-workflows.test.ts
```

Expected: PASS.

- [ ] **Step 2: Run lint**

Run:

```bash
npm run lint
```

Expected: PASS.

- [ ] **Step 3: Run build**

Run:

```bash
npm run build
```

Expected: PASS.

- [ ] **Step 4: Check the anti-drift rules manually**

Open `docs/superpowers/specs/2026-07-09-foreign-trade-ops-console-mvp.md` and verify:

- The implementation does not modify projects outside `/Volumes/MacSSD/项目开发/外贸全流程`.
- The implementation does not send emails.
- The implementation does not publish content.
- The implementation does not delete or overwrite customer data.
- The first screen is a workflow console, not a landing page.
- Every stage has input, output, owner module, and execution mode.

- [ ] **Step 5: Commit final verification note if needed**

If implementation changes docs or adds a verification note, run:

```bash
git add docs/superpowers/specs/2026-07-09-foreign-trade-ops-console-mvp.md docs/superpowers/plans/2026-07-09-foreign-trade-ops-console-phase-1.md
git commit -m "docs: finalize foreign trade ops phase 1 plan"
```

If docs are unchanged, skip this commit.

## Self-Review

- Spec coverage: Phase 1 covers workflow overview, project map, playbooks, recipes, approval boundaries, artifacts, execution modes, UI direction, and implementation boundaries.
- Explicit exclusions: no email sending, no publishing, no database, no new server, no cross-project writes.
- Extension points: metadata can later be replaced by adapters without changing the console's conceptual structure.
