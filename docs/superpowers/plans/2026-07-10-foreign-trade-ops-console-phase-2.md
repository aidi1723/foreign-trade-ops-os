# Foreign Trade Ops Console Phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect foreign trade artifacts to data contracts, persist CSV validation results as local tasks, and generate safe cleaning plans without modifying source customer files.

**Architecture:** Keep the console local-first and non-destructive. Extend existing typed metadata and API routes instead of introducing a new database. Use the current task-store-backed UI pattern for traceable local records, and only add file-generation after explicit approval in a later phase.

**Tech Stack:** Next.js App Router, React 19, TypeScript, Vitest, existing AgentCore OS task store, existing foreign trade workflow metadata and local read-only server helpers.

---

## File Map

- Modify `src/lib/foreign-trade-workflows.ts`
  - Add optional `dataContractIds` to `ArtifactType`.
  - Link CSV artifacts to the proper data contracts.
- Modify `src/lib/foreign-trade-workflows.test.ts`
  - Verify CSV artifacts declare at least one matching data contract.
- Create `src/lib/foreign-trade-artifact-contracts.ts`
  - Resolve applicable data contracts for an artifact.
  - Build a cleaning-plan text from a validation result.
- Create `src/lib/foreign-trade-artifact-contracts.test.ts`
  - Cover contract resolution and cleaning-plan generation.
- Modify `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
  - In the `产物` tab, show applicable data contracts for CSV artifacts.
  - Add `检查此产物字段` action for recent CSV files.
  - Add `生成清洗计划` after a CSV validation result has missing or extra fields.
- Modify `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`
  - Assert the contract labels and cleaning-plan action render.
- Optional modify `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`
  - Update current capability table after implementation.

## Task 1: Link Artifacts To Data Contracts

**Files:**
- Modify: `src/lib/foreign-trade-workflows.ts`
- Modify: `src/lib/foreign-trade-workflows.test.ts`

- [ ] **Step 1: Write the failing metadata test**

Add this test to `src/lib/foreign-trade-workflows.test.ts`:

```ts
it("links CSV artifacts to applicable data contracts", () => {
  const csvArtifactIds = new Set([
    "raw-lead-export",
    "cleaned-lead-table",
  ]);

  for (const artifact of artifactTypes.filter((item) => csvArtifactIds.has(item.id))) {
    expect(artifact.dataContractIds?.length).toBeGreaterThan(0);
  }

  const rawLead = artifactTypes.find((artifact) => artifact.id === "raw-lead-export");
  const cleanedLead = artifactTypes.find((artifact) => artifact.id === "cleaned-lead-table");

  expect(rawLead?.dataContractIds).toContain("lead");
  expect(cleanedLead?.dataContractIds).toContain("cleaned-lead");
});
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run:

```bash
npm test -- src/lib/foreign-trade-workflows.test.ts
```

Expected: FAIL because `ArtifactType` does not expose `dataContractIds`.

- [ ] **Step 3: Add the metadata field and links**

Update the `ArtifactType` type in `src/lib/foreign-trade-workflows.ts`:

```ts
export type ArtifactType = {
  id: string;
  label: string;
  ownerModule: string;
  expectedPathPattern: string;
  reuseAction: string;
  dataContractIds?: string[];
};
```

Update these artifact records:

```ts
{ id: "raw-lead-export", label: "原始线索导出", ownerModule: "地图采集", expectedPathPattern: "exports/*.csv", reuseAction: "导入清洗流程", dataContractIds: ["lead"] },
{ id: "cleaned-lead-table", label: "清洗后客户表", ownerModule: "客户清洗", expectedPathPattern: "artifacts/leads/*.csv", reuseAction: "进入背调或开发信活动", dataContractIds: ["cleaned-lead"] },
```

- [ ] **Step 4: Run the focused test to verify it passes**

Run:

```bash
npm test -- src/lib/foreign-trade-workflows.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/foreign-trade-workflows.ts src/lib/foreign-trade-workflows.test.ts
git commit -m "feat: link foreign trade artifacts to data contracts"
```

## Task 2: Add Artifact Contract Helpers

**Files:**
- Create: `src/lib/foreign-trade-artifact-contracts.ts`
- Create: `src/lib/foreign-trade-artifact-contracts.test.ts`

- [ ] **Step 1: Write the failing helper tests**

Create `src/lib/foreign-trade-artifact-contracts.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  buildForeignTradeCleaningPlan,
  getArtifactDataContracts,
} from "@/lib/foreign-trade-artifact-contracts";

describe("foreign trade artifact contracts", () => {
  it("resolves contracts declared by an artifact", () => {
    const contracts = getArtifactDataContracts("raw-lead-export");

    expect(contracts.map((contract) => contract.id)).toEqual(["lead"]);
  });

  it("builds a non-destructive cleaning plan from validation problems", () => {
    const plan = buildForeignTradeCleaningPlan({
      contractTitle: "Lead 客户线索",
      filePath: "/Volumes/MacSSD/项目开发/地图采集/exports/leads.csv",
      missingRequiredFields: ["lead_id", "country"],
      extraHeaders: ["Google rating"],
      headers: ["company_name", "Google rating"],
    });

    expect(plan).toContain("# 外贸客户表清洗计划");
    expect(plan).toContain("源文件：/Volumes/MacSSD/项目开发/地图采集/exports/leads.csv");
    expect(plan).toContain("缺少必填字段：lead_id, country");
    expect(plan).toContain("额外字段：Google rating");
    expect(plan).toContain("不得覆盖源文件");
  });
});
```

- [ ] **Step 2: Run the helper tests to verify they fail**

Run:

```bash
npm test -- src/lib/foreign-trade-artifact-contracts.test.ts
```

Expected: FAIL because `src/lib/foreign-trade-artifact-contracts.ts` does not exist.

- [ ] **Step 3: Create the helper module**

Create `src/lib/foreign-trade-artifact-contracts.ts`:

```ts
import {
  artifactTypes,
  dataContracts,
  type DataContract,
} from "@/lib/foreign-trade-workflows";

export type CleaningPlanInput = {
  contractTitle: string;
  filePath: string;
  headers: string[];
  missingRequiredFields: string[];
  extraHeaders: string[];
};

export function getArtifactDataContracts(artifactId: string): DataContract[] {
  const artifact = artifactTypes.find((item) => item.id === artifactId);
  if (!artifact?.dataContractIds?.length) return [];
  return artifact.dataContractIds
    .map((contractId) => dataContracts.find((contract) => contract.id === contractId))
    .filter((contract): contract is DataContract => Boolean(contract));
}

export function buildForeignTradeCleaningPlan(input: CleaningPlanInput) {
  const missing = input.missingRequiredFields.length
    ? input.missingRequiredFields.join(", ")
    : "无";
  const extra = input.extraHeaders.length ? input.extraHeaders.join(", ") : "无";
  const currentHeaders = input.headers.length ? input.headers.join(", ") : "未读取到表头";

  return [
    "# 外贸客户表清洗计划",
    "",
    `数据合同：${input.contractTitle}`,
    `源文件：${input.filePath}`,
    "",
    "字段检查结果：",
    `- 当前表头：${currentHeaders}`,
    `- 缺少必填字段：${missing}`,
    `- 额外字段：${extra}`,
    "",
    "建议处理：",
    "1. 为缺少的必填字段补充稳定来源或生成待人工确认列。",
    "2. 对额外字段先保留到 notes 或 source 字段映射计划，不直接丢弃。",
    "3. 输出新文件到 AgentCore OS 的 artifacts 目录。",
    "4. 不得覆盖源文件，不得发送邮件，不得上传平台，不得删除客户数据。",
  ].join("\n");
}
```

- [ ] **Step 4: Run the helper tests to verify they pass**

Run:

```bash
npm test -- src/lib/foreign-trade-artifact-contracts.test.ts
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/foreign-trade-artifact-contracts.ts src/lib/foreign-trade-artifact-contracts.test.ts
git commit -m "feat: add foreign trade artifact contract helpers"
```

## Task 3: Surface Contract Actions In The Artifacts Tab

**Files:**
- Modify: `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
- Modify: `src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx`

- [ ] **Step 1: Add a failing component test**

Add a test that renders the console and verifies artifact contract controls:

```tsx
it("shows artifact data contracts and field-check actions", async () => {
  render(<ForeignTradeOpsConsoleAppWindow {...appWindowProps} />);

  await userEvent.click(screen.getByRole("button", { name: "产物" }));

  expect(screen.getByText("Lead 客户线索")).toBeInTheDocument();
  expect(screen.getByText("Cleaned Lead 清洗后线索")).toBeInTheDocument();
  expect(screen.getAllByRole("button", { name: /检查此产物字段/ }).length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run the component test to verify it fails**

Run:

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: FAIL because artifact cards do not yet show contract labels or the new button.

- [ ] **Step 3: Import helpers and render contract labels**

In `src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`, import:

```ts
import {
  buildForeignTradeCleaningPlan,
  getArtifactDataContracts,
} from "@/lib/foreign-trade-artifact-contracts";
```

Inside each artifact card in the `产物` tab, resolve:

```ts
const contracts = getArtifactDataContracts(artifact.id);
```

Render labels:

```tsx
{contracts.length > 0 ? (
  <div className="mt-3 flex flex-wrap gap-2">
    {contracts.map((contract) => (
      <span key={contract.id} className="rounded border border-cyan-300/30 px-2 py-1 text-[11px] text-cyan-100">
        {contract.title}
      </span>
    ))}
  </div>
) : null}
```

- [ ] **Step 4: Add field-check and cleaning-plan task actions**

For recent CSV files under a contract-linked artifact, add a button that fills the data-contract tab path or calls the existing validation API. After validation returns `invalid` or `warning`, add a button that creates a local task with:

```ts
const detail = buildForeignTradeCleaningPlan({
  contractTitle: validationResult.contractTitle,
  filePath: validationResult.filePath,
  headers: validationResult.headers,
  missingRequiredFields: validationResult.missingRequiredFields,
  extraHeaders: validationResult.extraHeaders,
});
```

The task name should be:

```ts
`外贸清洗计划：${validationResult.contractTitle}`
```

- [ ] **Step 5: Run component tests**

Run:

```bash
npm test -- src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
```

Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx src/__tests__/components/ForeignTradeOpsConsoleAppWindow.test.tsx
git commit -m "feat: connect foreign trade artifacts to contract checks"
```

## Task 4: Verify The Full Worktree

**Files:**
- Optional modify: `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`

- [ ] **Step 1: Update the documentation capability table**

If Task 1-3 are complete, update `docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md` and mark:

```md
| 产物和数据合同打通 | 已完成 | CSV 产物可显示适用数据合同，并从产物入口发起字段检查。 |
| 清洗计划生成 | 已完成 | 字段缺失或多余时生成本地清洗计划任务，不覆盖源文件。 |
```

- [ ] **Step 2: Run all tests**

Run:

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 3: Run lint**

Run:

```bash
npm run lint
```

Expected: pass. Existing unrelated `<img>` warning in `src/__tests__/components/ShellUI.test.tsx` may remain.

- [ ] **Step 4: Run build**

Run:

```bash
npm run build
```

Expected: production build completes.

- [ ] **Step 5: Commit docs if changed**

```bash
git add docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md
git commit -m "docs: align foreign trade workflow phase 2 status"
```

## Acceptance Criteria

- CSV artifacts declare applicable data contracts.
- The `产物` tab shows the related contract labels.
- A recent CSV artifact can be checked against its contract from the artifact surface.
- Validation results can become local cleaning-plan tasks.
- Cleaning plans explicitly say source files must not be overwritten.
- No real email sending, batch sending, publishing, uploading, deleting, overwriting, or license change is introduced.
- Existing tests, lint, and build pass.
