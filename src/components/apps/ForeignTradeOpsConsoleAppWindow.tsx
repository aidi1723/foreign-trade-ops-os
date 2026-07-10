"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clipboard,
  Clock3,
  ExternalLink,
  FileText,
  FolderKanban,
  MapPinned,
  PlaySquare,
  Radio,
  Trash2,
} from "lucide-react";

import type { AppWindowProps } from "@/apps/types";
import { AppToast } from "@/components/AppToast";
import { AppWindowShell } from "@/components/windows/AppWindowShell";
import { useTimedToast } from "@/hooks/useTimedToast";
import {
  buildForeignTradeCleaningPlan,
  getArtifactDataContracts,
} from "@/lib/foreign-trade-artifact-contracts";
import type {
  DataContractValidationResult,
  DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";
import {
  clearForeignTradeValidationRecords,
  getForeignTradeValidationRecords,
  hydrateForeignTradeValidationRecords,
  recordForeignTradeValidationResult,
  removeForeignTradeValidationRecord,
  subscribeForeignTradeValidationRecords,
  type ForeignTradeValidationRecord,
} from "@/lib/foreign-trade-validation-records";
import type { ForeignTradeArtifactHealth } from "@/lib/server/foreign-trade-artifact-health";
import type { ForeignTradeProjectHealth } from "@/lib/server/foreign-trade-project-health";
import {
  approvalRules,
  artifactTypes,
  buildForeignTradeWorkflowScenario,
  dataContracts,
  foreignTradePlaybooks,
  foreignTradeProjects,
  recipes,
  workflowStages,
  type ApprovalRule,
  type ArtifactType,
  type DataContract,
  type ExecutionMode,
  type ForeignTradePlaybook,
  type Recipe,
} from "@/lib/foreign-trade-workflows";
import {
  buildDataContractCsvHeader,
  buildDataContractJsonTemplate,
  buildDataContractTaskDetail,
  buildPlaybookAgentPrompt,
  listStageControlActions,
} from "@/lib/foreign-trade-control-actions";
import {
  createTask,
  getTasks,
  hydrateTasksFromServer,
  subscribeTasks,
  type TaskRecord,
  type TaskStatus,
} from "@/lib/tasks";
import {
  advanceWorkflowRun,
  completeWorkflowRun,
  getWorkflowRuns,
  hydrateWorkflowRunsFromServer,
  startWorkflowRun,
  subscribeWorkflowRuns,
  type WorkflowRunRecord,
  type WorkflowRunState,
  type WorkflowStageRunState,
} from "@/lib/workflow-runs";

type TabId =
  | "console"
  | "runs"
  | "overview"
  | "projects"
  | "playbooks"
  | "recipes"
  | "approvals"
  | "artifacts"
  | "data-contracts";
type ProjectHealthById = Record<string, ForeignTradeProjectHealth>;
type ArtifactHealthById = Record<string, ForeignTradeArtifactHealth>;

const tabs: Array<{ id: TabId; label: string }> = [
  { id: "console", label: "总控台" },
  { id: "runs", label: "执行追踪" },
  { id: "overview", label: "流程总览" },
  { id: "projects", label: "项目地图" },
  { id: "playbooks", label: "Playbooks" },
  { id: "recipes", label: "Recipes" },
  { id: "approvals", label: "审批边界" },
  { id: "artifacts", label: "产物" },
  { id: "data-contracts", label: "数据合同" },
];

function modeLabel(mode: ExecutionMode) {
  if (mode === "manual") return "Manual";
  if (mode === "ai-assisted") return "AI assisted";
  if (mode === "approval-required") return "Approval required";
  return "Future automation";
}

function runStateLabel(state?: WorkflowRunState | null) {
  if (state === "running") return "执行中";
  if (state === "awaiting_human") return "等待人工确认";
  if (state === "completed") return "已完成";
  if (state === "error") return "异常";
  return "未启动";
}

function runStateClassName(state?: WorkflowRunState | null) {
  if (state === "awaiting_human") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (state === "completed") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-100";
  if (state === "error") return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  if (state === "running") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
  return "border-white/10 bg-white/5 text-slate-300";
}

function stageStateLabel(state: WorkflowStageRunState) {
  if (state === "running") return "执行中";
  if (state === "awaiting_human") return "待确认";
  if (state === "completed") return "已完成";
  if (state === "error") return "异常";
  return "待开始";
}

function stageStateClassName(state: WorkflowStageRunState) {
  if (state === "awaiting_human") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (state === "completed") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-100";
  if (state === "error") return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  if (state === "running") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
  return "border-white/10 bg-white/5 text-slate-300";
}

function modeClassName(mode: ExecutionMode) {
  if (mode === "approval-required") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (mode === "ai-assisted") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
  if (mode === "future-automation") return "border-slate-400/30 bg-slate-400/10 text-slate-200";
  return "border-emerald-400/30 bg-emerald-400/10 text-emerald-100";
}

function taskStatusLabel(status: TaskStatus) {
  if (status === "running") return "执行中";
  if (status === "queued") return "排队中";
  if (status === "done") return "已完成";
  if (status === "error") return "失败";
  return "已停止";
}

function taskStatusClassName(status: TaskStatus) {
  if (status === "running") return "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
  if (status === "queued") return "border-sky-400/40 bg-sky-400/10 text-sky-100";
  if (status === "done") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-100";
  if (status === "error") return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  return "border-white/10 bg-white/5 text-slate-300";
}

function validationRecordSnapshotsEqual(
  current: ForeignTradeValidationRecord[],
  next: ForeignTradeValidationRecord[],
) {
  return (
    current.length === next.length &&
    current.every(
      (record, index) =>
        record.id === next[index]?.id && record.updatedAt === next[index]?.updatedAt,
    )
  );
}

export function ForeignTradeOpsConsoleAppWindow(props: AppWindowProps) {
  const [activeTab, setActiveTab] = useState<TabId>("console");
  const [selectedPlaybookId, setSelectedPlaybookId] = useState(foreignTradePlaybooks[0]?.id ?? "");
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunRecord[]>([]);
  const [projectHealthById, setProjectHealthById] = useState<ProjectHealthById>({});
  const [artifactHealthById, setArtifactHealthById] = useState<ArtifactHealthById>({});
  const [tasks, setTasks] = useState<TaskRecord[]>(() => getTasks());
  const [validationRecords, setValidationRecords] = useState<
    ForeignTradeValidationRecord[]
  >(() => getForeignTradeValidationRecords());
  const { toast, showToast } = useTimedToast(2000);
  const summary = useMemo(
    () => ({
      stages: workflowStages.length,
      projects: foreignTradeProjects.length,
      playbooks: foreignTradePlaybooks.length,
      approvals: approvalRules.length,
    }),
    [],
  );
  const selectedScenario = useMemo(
    () => buildForeignTradeWorkflowScenario(selectedPlaybookId),
    [selectedPlaybookId],
  );
  const selectedRun = useMemo(
    () => workflowRuns.find((run) => run.scenarioId === selectedScenario?.id) ?? null,
    [selectedScenario, workflowRuns],
  );
  const recentForeignTradeTasks = useMemo(
    () => tasks.filter((task) => task.workflowSource === "foreign-trade-ops").slice(0, 5),
    [tasks],
  );

  useEffect(() => {
    if (props.state !== "open" && props.state !== "opening") return;
    const sync = () => setWorkflowRuns(getWorkflowRuns());
    sync();
    void hydrateWorkflowRunsFromServer().then(sync);
    const unsubscribe = subscribeWorkflowRuns(sync);
    window.addEventListener("storage", sync);
    return () => {
      unsubscribe();
      window.removeEventListener("storage", sync);
    };
  }, [props.state]);

  useEffect(() => {
    if (props.state !== "open" && props.state !== "opening") return;
    let cancelled = false;

    const loadProjectHealth = async () => {
      try {
        const res = await fetch("/api/runtime/foreign-trade/projects/health", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          ok?: boolean;
          health?: ForeignTradeProjectHealth[];
        };
        if (cancelled || !payload.ok || !Array.isArray(payload.health)) return;
        setProjectHealthById(
          Object.fromEntries(payload.health.map((health) => [health.projectId, health])),
        );
      } catch {
        if (!cancelled) setProjectHealthById({});
      }
    };

    void loadProjectHealth();
    return () => {
      cancelled = true;
    };
  }, [props.state]);

  useEffect(() => {
    if (props.state !== "open" && props.state !== "opening") return;
    let cancelled = false;

    const loadArtifactHealth = async () => {
      try {
        const res = await fetch("/api/runtime/foreign-trade/artifacts/health", {
          cache: "no-store",
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          ok?: boolean;
          health?: ForeignTradeArtifactHealth[];
        };
        if (cancelled || !payload.ok || !Array.isArray(payload.health)) return;
        setArtifactHealthById(
          Object.fromEntries(payload.health.map((health) => [health.artifactId, health])),
        );
      } catch {
        if (!cancelled) setArtifactHealthById({});
      }
    };

    void loadArtifactHealth();
    return () => {
      cancelled = true;
    };
  }, [props.state]);

  useEffect(() => {
    if (props.state !== "open" && props.state !== "opening") return;
    const sync = () => setTasks(getTasks());
    sync();
    void hydrateTasksFromServer().then(sync);
    return subscribeTasks(sync);
  }, [props.state]);

  useEffect(() => {
    if (props.state !== "open" && props.state !== "opening") return;
    let cancelled = false;
    const sync = () => {
      if (cancelled) return;
      const nextRecords = getForeignTradeValidationRecords();
      setValidationRecords((current) =>
        validationRecordSnapshotsEqual(current, nextRecords) ? current : nextRecords,
      );
    };
    sync();
    void hydrateForeignTradeValidationRecords().then(sync);
    const unsubscribe = subscribeForeignTradeValidationRecords(sync);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [props.state]);

  const startSelectedWorkflow = () => {
    if (!selectedScenario) return;
    startWorkflowRun(selectedScenario, "manual");
  };

  const advanceSelectedWorkflow = () => {
    if (!selectedRun) return;
    advanceWorkflowRun(selectedRun.id);
  };

  const completeSelectedWorkflow = () => {
    if (!selectedRun) return;
    completeWorkflowRun(selectedRun.id);
  };

  const createApprovalTask = (rule: ApprovalRule) => {
    createTask({
      name: `外贸审批：${rule.action}`,
      status: "queued",
      detail: [
        "# 外贸审批待办",
        `动作：${rule.action}`,
        `风险等级：${rule.riskLevel}`,
        `原因：${rule.reason}`,
        "边界：必须由人工确认后才能继续真实发送、批量群发、发布或写入关键客户数据。",
      ].join("\n"),
      workflowScenarioId: "foreign-trade:approval-boundary",
      workflowStageId: `approval:${rule.id}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `人工审批：${rule.action}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成审批待办", "ok");
  };

  const createRecipeTask = (recipe: Recipe) => {
    createTask({
      name: `外贸执行预演：${recipe.title}`,
      status: "queued",
      detail: [
        "# 外贸执行预演任务",
        `Recipe：${recipe.title}`,
        `工作目录：${recipe.cwd}`,
        `命令：cd "${recipe.cwd}" && ${recipe.command}`,
        `读取：${recipe.reads.join(", ")}`,
        `写入：${recipe.writes.join(", ")}`,
        recipe.safeToRunAutomatically
          ? "边界：可作为本地安全动作排队，但仍由人工决定何时运行。"
          : "边界：仅生成预演任务，命令执行前必须人工复核。",
      ].join("\n"),
      workflowScenarioId: "foreign-trade:recipe-readiness",
      workflowStageId: `recipe:${recipe.id}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `执行预演：${recipe.title}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成执行预演任务", "ok");
  };

  const createPlaybookTask = (playbook: ForeignTradePlaybook) => {
    createTask({
      name: `外贸 Playbook：${playbook.title}`,
      status: "queued",
      detail: buildPlaybookAgentPrompt(playbook.id),
      workflowScenarioId: `foreign-trade:${playbook.id}`,
      workflowStageId: `playbook:${playbook.id}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `执行 Playbook：${playbook.title}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成 Playbook 任务", "ok");
  };

  const createArtifactTask = (artifact: ArtifactType) => {
    createTask({
      name: `外贸产物登记：${artifact.label}`,
      status: "queued",
      detail: [
        "# 外贸产物登记任务",
        `产物：${artifact.label}`,
        `负责模块：${artifact.ownerModule}`,
        `路径规则：${artifact.expectedPathPattern}`,
        `复用动作：${artifact.reuseAction}`,
        "边界：这里只登记产物要求和回看入口，不移动、删除、覆盖任何真实文件。",
      ].join("\n"),
      workflowScenarioId: "foreign-trade:artifact-registry",
      workflowStageId: `artifact:${artifact.id}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `登记产物：${artifact.label}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成产物登记任务", "ok");
  };

  const createDataContractTask = (contract: DataContract) => {
    createTask({
      name: `外贸数据合同：${contract.title}`,
      status: "queued",
      detail: buildDataContractTaskDetail(contract),
      workflowScenarioId: "foreign-trade:data-contracts",
      workflowStageId: `data-contract:${contract.id}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `检查字段合同：${contract.title}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成字段检查任务", "ok");
  };

  const createCleaningPlanTask = (validation: DataContractValidationResult) => {
    createTask({
      name: `外贸清洗计划：${validation.contractTitle}`,
      status: "queued",
      detail: buildForeignTradeCleaningPlan({
        contractTitle: validation.contractTitle,
        filePath: validation.filePath,
        headers: validation.headers,
        missingRequiredFields: validation.missingRequiredFields,
        extraHeaders: validation.extraHeaders,
      }),
      workflowScenarioId: "foreign-trade:cleaning-plan",
      workflowStageId: `cleaning-plan:${validation.contractId}`,
      workflowSource: "foreign-trade-ops",
      workflowNextStep: `人工复核清洗计划：${validation.contractTitle}`,
      workflowTriggerType: "manual",
    });
    showToast("已生成清洗计划任务", "ok");
  };

  const copyText = (text: string, successMessage = "已复制到剪贴板") => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      showToast("复制失败（浏览器权限）", "error");
      return;
    }
    try {
      const result = navigator.clipboard.writeText(text);
      showToast(successMessage, "ok");
      void Promise.resolve(result).catch(() => showToast("复制失败（浏览器权限）", "error"));
    } catch {
      showToast("复制失败（浏览器权限）", "error");
    }
  };

  return (
    <AppWindowShell
      title="外贸工作流控制台"
      icon={FolderKanban}
      defaultSize={{ width: 1180, height: 760 }}
      minSize={{ width: 860, height: 560 }}
      storageKey="foreign-trade-ops-console-window"
      {...props}
    >
      <div className="relative flex h-full min-h-0 flex-col bg-slate-950 text-slate-100">
        <AppToast toast={toast} />
        <header className="border-b border-white/10 px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-cyan-200">Foreign Trade Ops</p>
              <h2 className="mt-1 text-2xl font-semibold tracking-normal text-white">
                把分散工具编排成一条外贸工作流
              </h2>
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
          {activeTab === "console" ? (
            <ConsoleHome
              projectHealthById={projectHealthById}
              onShowProjects={() => setActiveTab("projects")}
              onShowWorkflow={() => setActiveTab("overview")}
              onShowApprovals={() => setActiveTab("approvals")}
              recentTasks={recentForeignTradeTasks}
              onCopyText={copyText}
              onGeneratePlan={(plan) => {
                createTask({
                  name: `外贸下一步：${plan.stageTitle}`,
                  status: "queued",
                  detail: plan.planText,
                  workflowScenarioId: `foreign-trade:${plan.playbookId}`,
                  workflowStageId: plan.stageId,
                  workflowSource: "foreign-trade-ops",
                  workflowNextStep: plan.stageTitle,
                  workflowTriggerType: "manual",
                });
                showToast("已生成下一步计划，并写入任务中心", "ok");
                setSelectedPlaybookId(plan.playbookId);
                setActiveTab("runs");
              }}
            />
          ) : null}
          {activeTab === "runs" ? (
            <WorkflowRuns
              selectedPlaybookId={selectedPlaybookId}
              onSelectPlaybook={setSelectedPlaybookId}
              selectedRun={selectedRun}
              onStart={startSelectedWorkflow}
              onAdvance={advanceSelectedWorkflow}
              onComplete={completeSelectedWorkflow}
            />
          ) : null}
          {activeTab === "overview" ? <WorkflowOverview /> : null}
          {activeTab === "projects" ? <ProjectMap projectHealthById={projectHealthById} /> : null}
          {activeTab === "playbooks" ? (
            <Playbooks onCopyText={copyText} onCreatePlaybookTask={createPlaybookTask} />
          ) : null}
          {activeTab === "recipes" ? (
            <Recipes onCopyText={copyText} onCreateRecipeTask={createRecipeTask} />
          ) : null}
          {activeTab === "approvals" ? <Approvals onCreateApprovalTask={createApprovalTask} /> : null}
          {activeTab === "artifacts" ? (
            <Artifacts
              artifactHealthById={artifactHealthById}
              onCopyText={copyText}
              onCreateArtifactTask={createArtifactTask}
              onCreateCleaningPlanTask={createCleaningPlanTask}
            />
          ) : null}
          {activeTab === "data-contracts" ? (
            <DataContracts
              onCopyText={copyText}
              onCreateDataContractTask={createDataContractTask}
              validationRecords={validationRecords}
              onRemoveValidationRecord={removeForeignTradeValidationRecord}
              onClearValidationRecords={clearForeignTradeValidationRecords}
              onCreateCleaningPlanTask={createCleaningPlanTask}
            />
          ) : null}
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

const cockpitProjects = foreignTradeProjects.filter((project) => project.id !== "agentcore-os");

const cockpitStageActions = listStageControlActions();

function getCockpitProjectName(name: string) {
  if (name === "阿里国际站运营") return "客服系统 / 阿里国际站运营";
  return name;
}

function projectHealthClassName(status?: ForeignTradeProjectHealth["status"]) {
  if (status === "ready") return "border-emerald-400/30 bg-emerald-400/10 text-emerald-100";
  if (status === "degraded") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (status === "missing") return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  return "border-white/10 bg-white/5 text-slate-300";
}

function ProjectHealthBadge({ health }: { health?: ForeignTradeProjectHealth }) {
  return (
    <span className={`inline-flex rounded-md border px-2 py-1 text-[11px] ${projectHealthClassName(health?.status)}`}>
      {health?.message ?? "未检查"}
    </span>
  );
}

function ConsoleHome({
  projectHealthById,
  onShowProjects,
  onShowWorkflow,
  onShowApprovals,
  recentTasks,
  onCopyText,
  onGeneratePlan,
}: {
  projectHealthById: ProjectHealthById;
  onShowProjects: () => void;
  onShowWorkflow: () => void;
  onShowApprovals: () => void;
  recentTasks: TaskRecord[];
  onCopyText: (text: string, successMessage?: string) => void;
  onGeneratePlan: (plan: {
    playbookId: string;
    stageId: string;
    stageTitle: string;
    planText: string;
  }) => void;
}) {
  return (
    <section className="grid gap-4">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(360px,0.9fr)]">
        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">项目地图</h3>
              <p className="mt-1 text-sm leading-6 text-slate-300">
                当前外贸工作流先接管这些已有项目的职责边界，不在 MVP 内重写它们。
              </p>
            </div>
            <button
              type="button"
              onClick={onShowProjects}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
            >
              <FileText className="h-4 w-4" />
              查看说明
            </button>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {cockpitProjects.map((project) => (
              <article key={project.id} className="rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-white">{getCockpitProjectName(project.name)}</div>
                  <ProjectHealthBadge health={projectHealthById[project.id]} />
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-300">{project.responsibility}</p>
                <p className="mt-2 break-all font-mono text-xs text-slate-500">{project.localPath}</p>
                <button
                  type="button"
                  onClick={() => onCopyText(project.localPath, "已复制项目路径")}
                  className="mt-3 inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-slate-100 transition hover:bg-white/10"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  打开项目
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">流程编排</h3>
              <p className="mt-1 text-sm leading-6 text-slate-300">
                找客户 -&gt; 清洗 -&gt; 背调 -&gt; 分级 -&gt; 开发信 -&gt; 群发/人工发送 -&gt; GEO/阿里内容增长。
              </p>
            </div>
            <button
              type="button"
              onClick={onShowWorkflow}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
            >
              <FileText className="h-4 w-4" />
              查看说明
            </button>
          </div>
          <div className="mt-4 grid gap-2">
            {workflowStages.map((stage, index) => (
              <div key={stage.id} className="flex items-center gap-3 rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-cyan-300/30 bg-cyan-300/10 text-xs font-semibold text-cyan-100">
                  {index + 1}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-white">{stage.title}</div>
                  <div className="mt-1 text-xs text-slate-400">{stage.ownerModule}</div>
                </div>
                <span className={`shrink-0 rounded-md border px-2 py-1 text-[11px] ${modeClassName(stage.executionMode)}`}>
                  {modeLabel(stage.executionMode)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
        <div>
          <h3 className="text-base font-semibold text-white">任务入口</h3>
          <p className="mt-1 text-sm leading-6 text-slate-300">
            每个节点先提供可控入口：查看说明、打开项目路径、复制命令、生成下一步计划。真实外发和发布仍走审批。
          </p>
        </div>
        <div className="mt-4 grid gap-3">
          {cockpitStageActions.map((action) => {
            const stage = action.stage;
            return (
              <article key={stage.id} className="rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{stage.title}</div>
                    <p className="mt-1 text-sm leading-6 text-slate-300">{stage.mvpAction}</p>
                  </div>
                  <span className={`rounded-md border px-2.5 py-1 text-xs ${modeClassName(stage.executionMode)}`}>
                    {modeLabel(stage.executionMode)}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={onShowWorkflow}
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-slate-100 transition hover:bg-white/10"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    查看说明
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(action.projectPath, "已复制项目路径")}
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-slate-100 transition hover:bg-white/10"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    打开项目
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(action.copyableCommand, "已复制执行命令")}
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-slate-100 transition hover:bg-white/10"
                  >
                    <Clipboard className="h-3.5 w-3.5" />
                    复制执行命令
                  </button>
                  <button
                    type="button"
                    onClick={() => onCopyText(action.agentExecutionPrompt, "已复制 Agent 执行指令")}
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs text-slate-100 transition hover:bg-white/10"
                  >
                    <Clipboard className="h-3.5 w-3.5" />
                    复制 Agent 指令
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCopyText(action.nextStepPlan, "已复制下一步计划");
                      onGeneratePlan({
                        playbookId: action.playbook.id,
                        stageId: stage.id,
                        stageTitle: stage.title,
                        planText: action.nextStepPlan,
                      });
                    }}
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-2.5 text-xs text-cyan-100 transition hover:bg-cyan-300/15"
                  >
                    <PlaySquare className="h-3.5 w-3.5" />
                    生成下一步计划
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <RecentForeignTradeTasks tasks={recentTasks} />

      <section className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-amber-50">审批边界</h3>
            <p className="mt-1 text-sm leading-6 text-amber-100/80">
              可以自动跑：读取本地资料、生成分析、生成草稿、生成计划、复制命令。必须人工确认：邮件发送、批量群发、真实客户回复、网站/GEO/阿里内容发布、授权变更、删除或覆盖客户数据。
            </p>
          </div>
          <button
            type="button"
            onClick={onShowApprovals}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-amber-300/30 bg-amber-300/10 px-3 text-sm text-amber-50 transition hover:bg-amber-300/15"
          >
            <AlertTriangle className="h-4 w-4" />
            查看说明
          </button>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {approvalRules.map((rule) => (
            <div key={rule.id} className="rounded-md border border-amber-300/20 bg-slate-950/40 p-3">
              <div className="text-sm font-semibold text-amber-50">{rule.action}</div>
              <p className="mt-2 text-xs leading-5 text-amber-100/75">{rule.reason}</p>
            </div>
          ))}
        </div>
      </section>
    </section>
  );
}

function RecentForeignTradeTasks({ tasks }: { tasks: TaskRecord[] }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">外贸任务队列</h3>
          <p className="mt-1 text-sm leading-6 text-slate-300">
            下一步计划、审批待办、执行预演和产物登记都会汇总在这里，便于交给任务中心统一处理。
          </p>
        </div>
        <span className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
          {tasks.length} 项
        </span>
      </div>

      {tasks.length === 0 ? (
        <div className="mt-4 rounded-md border border-dashed border-white/10 bg-slate-950/50 p-4 text-sm text-slate-300">
          还没有外贸任务。先生成下一步计划、审批待办、执行预演或产物登记任务。
        </div>
      ) : (
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {tasks.map((task) => (
            <article key={task.id} className="rounded-md border border-white/10 bg-slate-950/50 p-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-white">{task.name}</div>
                  {task.workflowNextStep ? (
                    <div className="mt-1 text-xs text-slate-400">下一步：{task.workflowNextStep}</div>
                  ) : null}
                </div>
                <span className={`rounded-md border px-2 py-1 text-[11px] ${taskStatusClassName(task.status)}`}>
                  {taskStatusLabel(task.status)}
                </span>
              </div>
              {task.detail ? (
                <p className="mt-3 line-clamp-2 text-xs leading-5 text-slate-300">
                  {task.detail.split("\n").find((line) => line.trim().length > 0) ?? task.detail}
                </p>
              ) : null}
              <div className="mt-3 font-mono text-[11px] text-slate-500">
                {new Date(task.updatedAt).toLocaleString()}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function WorkflowRuns({
  selectedPlaybookId,
  onSelectPlaybook,
  selectedRun,
  onStart,
  onAdvance,
  onComplete,
}: {
  selectedPlaybookId: string;
  onSelectPlaybook: (playbookId: string) => void;
  selectedRun: WorkflowRunRecord | null;
  onStart: () => void;
  onAdvance: () => void;
  onComplete: () => void;
}) {
  const selectedPlaybook =
    foreignTradePlaybooks.find((playbook) => playbook.id === selectedPlaybookId) ??
    foreignTradePlaybooks[0] ??
    null;
  const selectedScenario = selectedPlaybook
    ? buildForeignTradeWorkflowScenario(selectedPlaybook.id)
    : null;
  const completedCount =
    selectedRun?.stageRuns.filter((stage) => stage.state === "completed").length ?? 0;
  const stageCount = selectedScenario?.workflowStages.length ?? 0;

  return (
    <section className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
      <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-start gap-3">
          <Radio className="mt-1 h-5 w-5 text-cyan-200" />
          <div>
            <h3 className="text-base font-semibold text-white">启动一次外贸工作流</h3>
            <p className="mt-1 text-sm leading-6 text-slate-300">
              这里只创建本地运行记录和审批挡点，不执行真实发送、发布或跨项目写入。
            </p>
          </div>
        </div>

        <label htmlFor="foreign-trade-playbook-select" className="mt-4 block text-xs text-slate-400">
          选择 playbook
        </label>
        <select
          id="foreign-trade-playbook-select"
          value={selectedPlaybookId}
          onChange={(event) => onSelectPlaybook(event.target.value)}
          className="mt-2 h-10 w-full rounded-md border border-white/10 bg-slate-950 px-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300"
        >
          {foreignTradePlaybooks.map((playbook) => (
            <option key={playbook.id} value={playbook.id}>
              {playbook.title}
            </option>
          ))}
        </select>

        {selectedPlaybook ? (
          <div className="mt-4 rounded-md border border-white/10 bg-slate-950/50 p-3">
            <div className="text-xs text-slate-400">触发条件</div>
            <p className="mt-2 text-sm leading-6 text-slate-200">{selectedPlaybook.trigger}</p>
            <div className="mt-3 text-xs text-amber-200">{selectedPlaybook.humanApprovalPoint}</div>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onStart}
          disabled={!selectedScenario}
          className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-cyan-300/40 bg-cyan-300/15 px-4 text-sm font-medium text-cyan-50 transition hover:bg-cyan-300/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
        >
          <PlaySquare className="h-4 w-4" />
          启动工作流
        </button>
      </div>

      <div className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-white">运行状态</h3>
            <p className="mt-1 text-sm text-slate-300">
              {selectedScenario?.workflowTitle ?? "请选择一个 playbook"}
            </p>
          </div>
          <span className={`rounded-md border px-2.5 py-1 text-xs ${runStateClassName(selectedRun?.state)}`}>
            {runStateLabel(selectedRun?.state)}
          </span>
        </div>

        {selectedRun ? (
          <>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="text-xs text-slate-400">当前阶段</div>
                <div className="mt-2 text-sm font-medium text-white">
                  {selectedRun.stageRuns.find((stage) => stage.id === selectedRun.currentStageId)?.title ??
                    "流程已收口"}
                </div>
              </div>
              <div className="rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="text-xs text-slate-400">进度</div>
                <div className="mt-2 text-sm font-medium text-white">
                  {completedCount}/{stageCount}
                </div>
              </div>
              <div className="rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="flex items-center gap-1 text-xs text-slate-400">
                  <Clock3 className="h-3.5 w-3.5" />
                  更新时间
                </div>
                <div className="mt-2 text-sm font-medium text-white">
                  {new Date(selectedRun.updatedAt).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onAdvance}
                disabled={selectedRun.state === "completed"}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:text-slate-500"
              >
                <Radio className="h-4 w-4" />
                推进一步
              </button>
              <button
                type="button"
                onClick={onComplete}
                disabled={selectedRun.state === "completed"}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-emerald-400/30 bg-emerald-400/10 px-3 text-sm text-emerald-100 transition hover:bg-emerald-400/15 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                标记完成
              </button>
            </div>

            <div className="mt-4 space-y-2">
              {selectedRun.stageRuns.map((stage, index) => (
                <div
                  key={stage.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-white/10 bg-slate-950/50 p-3"
                >
                  <div>
                    <div className="text-sm font-medium text-white">
                      {index + 1}. {stage.title}
                    </div>
                    <div className="mt-1 text-xs text-slate-400">{stage.mode}</div>
                  </div>
                  <span className={`rounded-md border px-2.5 py-1 text-xs ${stageStateClassName(stage.state)}`}>
                    {stageStateLabel(stage.state)}
                  </span>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="mt-4 rounded-md border border-dashed border-white/10 bg-slate-950/50 p-5 text-sm leading-6 text-slate-300">
            还没有运行记录。选择一个 playbook 后点击“启动工作流”，系统会创建本地 workflow run，并把需要人工确认的阶段标记出来。
          </div>
        )}
      </div>
    </section>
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

function ProjectMap({ projectHealthById }: { projectHealthById: ProjectHealthById }) {
  return (
    <section className="grid gap-4 md:grid-cols-2">
      {foreignTradeProjects.map((project) => (
        <article key={project.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 gap-3">
              <MapPinned className="mt-1 h-5 w-5 shrink-0 text-cyan-200" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">{project.name}</h3>
                <p className="mt-1 break-all font-mono text-xs text-slate-400">{project.localPath}</p>
              </div>
            </div>
            <ProjectHealthBadge health={projectHealthById[project.id]} />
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

function Playbooks({
  onCopyText,
  onCreatePlaybookTask,
}: {
  onCopyText: (text: string, successMessage?: string) => void;
  onCreatePlaybookTask: (playbook: ForeignTradePlaybook) => void;
}) {
  return (
    <section className="grid gap-4">
      {foreignTradePlaybooks.map((playbook) => (
        <article key={playbook.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-white">{playbook.title}</h3>
              <p className="mt-1 text-sm text-slate-300">{playbook.trigger}</p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <span className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-100">
                {playbook.humanApprovalPoint}
              </span>
              <button
                type="button"
                onClick={() => onCopyText(buildPlaybookAgentPrompt(playbook.id), "已复制 Playbook 指令")}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
              >
                <Clipboard className="h-4 w-4" />
                复制 Playbook 指令
              </button>
              <button
                type="button"
                onClick={() => onCreatePlaybookTask(playbook)}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 transition hover:bg-cyan-300/15"
              >
                <PlaySquare className="h-4 w-4" />
                生成 Playbook 任务
              </button>
            </div>
          </div>
          <div className="mt-4 grid gap-3">
            {playbook.steps.map((step) => (
              <div
                key={`${playbook.id}-${step.label}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-white/10 bg-slate-950/50 p-3"
              >
                <div>
                  <div className="text-sm font-medium text-white">{step.label}</div>
                  <div className="mt-1 text-xs text-slate-400">
                    {step.ownerModule} {"->"} {step.output}
                  </div>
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

function Recipes({
  onCopyText,
  onCreateRecipeTask,
}: {
  onCopyText: (text: string, successMessage?: string) => void;
  onCreateRecipeTask: (recipe: Recipe) => void;
}) {
  return (
    <section className="grid gap-4">
      {recipes.map((recipe) => (
        <article key={recipe.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 gap-3">
              <PlaySquare className="mt-1 h-5 w-5 shrink-0 text-cyan-200" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">{recipe.title}</h3>
                <p className="mt-1 break-all font-mono text-xs text-slate-400">{recipe.cwd}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onCopyText(`cd "${recipe.cwd}" && ${recipe.command}`, "已复制执行命令")}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
              >
                <Clipboard className="h-4 w-4" />
                复制执行命令
              </button>
              <button
                type="button"
                onClick={() => onCreateRecipeTask(recipe)}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 transition hover:bg-cyan-300/15"
              >
                <PlaySquare className="h-4 w-4" />
                生成执行预演任务
              </button>
            </div>
          </div>
          <pre className="mt-3 overflow-auto rounded-md border border-white/10 bg-slate-950 p-3 text-sm text-cyan-100">
            {recipe.command}
          </pre>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <InfoBlock title="读取" items={recipe.reads} />
            <InfoBlock title="写入" items={recipe.writes} />
          </div>
        </article>
      ))}
    </section>
  );
}

function Approvals({ onCreateApprovalTask }: { onCreateApprovalTask: (rule: ApprovalRule) => void }) {
  return (
    <section className="grid gap-3">
      {approvalRules.map((rule) => (
        <article key={rule.id} className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 gap-3">
              <AlertTriangle className="mt-1 h-5 w-5 shrink-0 text-amber-200" />
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-amber-50">{rule.action}</h3>
                <p className="mt-1 text-sm leading-6 text-amber-100/80">{rule.reason}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onCreateApprovalTask(rule)}
              className="inline-flex h-9 items-center gap-2 rounded-md border border-amber-300/30 bg-amber-300/10 px-3 text-sm text-amber-50 transition hover:bg-amber-300/15"
            >
              <Clipboard className="h-4 w-4" />
              生成审批待办
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}

function artifactHealthClassName(status?: ForeignTradeArtifactHealth["status"]) {
  if (status === "ready") return "border-emerald-400/40 bg-emerald-400/10 text-emerald-100";
  if (status === "empty") return "border-sky-400/40 bg-sky-400/10 text-sky-100";
  if (status === "missing-directory") return "border-amber-400/40 bg-amber-400/10 text-amber-100";
  if (status === "missing-project") return "border-rose-400/40 bg-rose-400/10 text-rose-100";
  return "border-white/10 bg-white/5 text-slate-300";
}

function ArtifactHealthBadge({ health }: { health?: ForeignTradeArtifactHealth }) {
  return (
    <span className={`inline-flex rounded-md border px-2 py-1 text-[11px] ${artifactHealthClassName(health?.status)}`}>
      {health?.message ?? "未检查"}
    </span>
  );
}

function artifactFilePath(projectPath: string, relativePath: string) {
  return `${projectPath.replace(/\/+$/, "")}/${relativePath.replace(/^\/+/, "")}`;
}

const dataContractValidationStatuses = new Set<DataContractValidationResult["status"]>([
  "valid",
  "warning",
  "invalid",
  "missing-file",
  "blocked-path",
  "unsupported-file-type",
  "unknown-contract",
]);

function isDataContractValidationResult(value: unknown): value is DataContractValidationResult {
  if (!value || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  const stringFields = ["contractId", "contractTitle", "filePath", "message"];
  const arrayFields = [
    "headers",
    "expectedFields",
    "requiredFields",
    "missingFields",
    "missingRequiredFields",
    "extraHeaders",
  ];
  return (
    typeof result.ok === "boolean" &&
    typeof result.status === "string" &&
    dataContractValidationStatuses.has(
      result.status as DataContractValidationResult["status"],
    ) &&
    stringFields.every((field) => typeof result[field] === "string") &&
    arrayFields.every(
      (field) =>
        Array.isArray(result[field]) &&
        (result[field] as unknown[]).every((item) => typeof item === "string"),
    ) &&
    result.rowContentInspected === false &&
    typeof result.checkedAt === "number" &&
    Number.isFinite(result.checkedAt)
  );
}

function Artifacts({
  artifactHealthById,
  onCopyText,
  onCreateArtifactTask,
  onCreateCleaningPlanTask,
}: {
  artifactHealthById: ArtifactHealthById;
  onCopyText: (text: string, successMessage?: string) => void;
  onCreateArtifactTask: (artifact: ArtifactType) => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
}) {
  const [validationByFilePath, setValidationByFilePath] = useState<Record<string, DataContractValidationResult>>({});
  const [validationErrorByFilePath, setValidationErrorByFilePath] = useState<Record<string, string>>({});
  const [validatingByFilePath, setValidatingByFilePath] = useState<Record<string, boolean>>({});
  const validationRequestSequenceByFilePath = useRef<Record<string, number>>({});

  const validateArtifactCsv = async (
    artifactId: string,
    contract: DataContract,
    projectPath: string,
    relativePath: string,
  ) => {
    const filePath = artifactFilePath(projectPath, relativePath);
    const requestSequence = (validationRequestSequenceByFilePath.current[filePath] ?? 0) + 1;
    validationRequestSequenceByFilePath.current[filePath] = requestSequence;
    const isLatestRequest = () =>
      validationRequestSequenceByFilePath.current[filePath] === requestSequence;
    setValidationErrorByFilePath((current) => ({ ...current, [filePath]: "" }));
    setValidatingByFilePath((current) => ({ ...current, [filePath]: true }));
    try {
      const res = await fetch("/api/runtime/foreign-trade/data-contracts/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contractId: contract.id, filePath }),
      });
      if (!res.ok) throw new Error("validation request failed");
      const payload = (await res.json()) as {
        ok?: boolean;
        result?: unknown;
      };
      if (!payload.ok || !isDataContractValidationResult(payload.result)) {
        throw new Error("invalid validation response");
      }
      const result = payload.result;
      if (isLatestRequest()) {
        setValidationByFilePath((current) => ({
          ...current,
          [filePath]: result,
        }));
      }
      recordForeignTradeValidationResult({
        result,
        source: "artifact",
        artifactId,
      });
    } catch {
      if (isLatestRequest()) {
        setValidationErrorByFilePath((current) => ({
          ...current,
          [filePath]: "检查失败，请重试",
        }));
      }
    } finally {
      if (isLatestRequest()) {
        setValidatingByFilePath((current) => ({ ...current, [filePath]: false }));
      }
    }
  };

  return (
    <section className="grid gap-4 md:grid-cols-2">
      {artifactTypes.map((artifact) => {
        const health = artifactHealthById[artifact.id];
        const contracts = getArtifactDataContracts(artifact.id);
        const contract = contracts[0];
        return (
          <article key={artifact.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <Archive className="mt-1 h-5 w-5 shrink-0 text-cyan-200" />
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white">{artifact.label}</h3>
                  <p className="mt-1 text-sm text-slate-300">{artifact.ownerModule}</p>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <ArtifactHealthBadge health={health} />
                <button
                  type="button"
                  onClick={() => onCopyText(artifact.expectedPathPattern, "已复制路径规则")}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
                >
                  <Clipboard className="h-4 w-4" />
                  复制路径规则
                </button>
                <button
                  type="button"
                  onClick={() => onCreateArtifactTask(artifact)}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 transition hover:bg-cyan-300/15"
                >
                  <Archive className="h-4 w-4" />
                  生成产物登记任务
                </button>
              </div>
            </div>
            <p className="mt-3 break-all font-mono text-xs text-slate-400">{artifact.expectedPathPattern}</p>
            <p className="mt-3 text-sm leading-6 text-slate-300">{artifact.reuseAction}</p>
            {contracts.length ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {contracts.map((contract) => (
                  <span
                    key={contract.id}
                    className="rounded-md border border-cyan-300/30 bg-cyan-300/10 px-2 py-1 text-[11px] text-cyan-100"
                  >
                    {contract.title}
                  </span>
                ))}
              </div>
            ) : null}
            {health?.recentFiles.length ? (
              <div className="mt-3 rounded-md border border-white/10 bg-slate-950/50 p-3">
                <div className="text-xs text-slate-400">最近产物</div>
                <ul className="mt-2 space-y-2 text-xs text-slate-300">
                  {health.recentFiles.map((file) => {
                    const filePath = artifactFilePath(health.projectPath, file.relativePath);
                    const validation = validationByFilePath[filePath];
                    const validationError = validationErrorByFilePath[filePath];
                    const hasCleaningProblems = Boolean(
                      validation?.missingRequiredFields.length || validation?.extraHeaders.length,
                    );
                    return (
                      <li key={file.relativePath} className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 break-all font-mono">{file.relativePath}</span>
                        {contract ? (
                          <button
                            type="button"
                            onClick={() => void validateArtifactCsv(artifact.id, contract, health.projectPath, file.relativePath)}
                            disabled={Boolean(validatingByFilePath[filePath])}
                            aria-label={`检查此产物字段：${file.relativePath}`}
                            className="inline-flex h-8 shrink-0 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-2 text-xs text-cyan-100 transition hover:bg-cyan-300/15 disabled:cursor-wait disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
                          >
                            <FileText className="h-4 w-4" />
                            {validatingByFilePath[filePath] ? "检查中" : "检查此产物字段"}
                          </button>
                        ) : null}
                        {validationError ? (
                          <div role="alert" className="w-full text-sm text-rose-200">
                            {validationError}
                          </div>
                        ) : null}
                        {validation ? (
                          <div className="w-full rounded-md border border-white/10 bg-white/[0.03] p-3 font-sans text-sm">
                            <div className={validation.status === "valid" ? "text-emerald-100" : "text-amber-100"}>
                              {validation.message}
                            </div>
                            {validation.extraHeaders.length ? (
                              <div className="mt-2 text-slate-300">
                                额外字段：{validation.extraHeaders.join(", ")}
                              </div>
                            ) : null}
                            <div className="mt-2 text-xs text-slate-500">
                              只检查 CSV 第一行表头，不读取数据行内容。
                            </div>
                            {hasCleaningProblems ? (
                              <button
                                type="button"
                                onClick={() => onCreateCleaningPlanTask(validation)}
                                className="mt-3 inline-flex h-8 items-center gap-2 rounded-md border border-amber-300/30 bg-amber-300/10 px-2 text-xs text-amber-100 transition hover:bg-amber-300/15"
                              >
                                <FileText className="h-4 w-4" />
                                生成清洗计划
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </article>
        );
      })}
    </section>
  );
}

function DataContracts({
  onCopyText,
  onCreateDataContractTask,
  validationRecords,
  onRemoveValidationRecord,
  onClearValidationRecords,
  onCreateCleaningPlanTask,
}: {
  onCopyText: (text: string, successMessage?: string) => void;
  onCreateDataContractTask: (contract: DataContract) => void;
  validationRecords: ForeignTradeValidationRecord[];
  onRemoveValidationRecord: (recordId: string) => void;
  onClearValidationRecords: () => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
}) {
  const [csvPathByContractId, setCsvPathByContractId] = useState<Record<string, string>>({});
  const [validationByContractId, setValidationByContractId] = useState<Record<string, DataContractValidationResult>>({});
  const [validationErrorByContractId, setValidationErrorByContractId] = useState<Record<string, string>>({});
  const [validatingByContractId, setValidatingByContractId] = useState<Record<string, boolean>>({});
  const validationRequestSequenceByContractId = useRef<Record<string, number>>({});

  const validateCsvHeader = async (contract: DataContract) => {
    const filePath = csvPathByContractId[contract.id]?.trim();
    if (!filePath) return;
    const requestSequence = (validationRequestSequenceByContractId.current[contract.id] ?? 0) + 1;
    validationRequestSequenceByContractId.current[contract.id] = requestSequence;
    const isLatestRequest = () =>
      validationRequestSequenceByContractId.current[contract.id] === requestSequence;
    setValidationErrorByContractId((current) => ({ ...current, [contract.id]: "" }));
    setValidatingByContractId((current) => ({ ...current, [contract.id]: true }));
    try {
      const res = await fetch("/api/runtime/foreign-trade/data-contracts/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contractId: contract.id, filePath }),
      });
      if (!res.ok) throw new Error("validation request failed");
      const payload = (await res.json()) as {
        ok?: boolean;
        result?: unknown;
      };
      if (!payload.ok || !isDataContractValidationResult(payload.result)) {
        throw new Error("invalid validation response");
      }
      const result = payload.result;
      if (isLatestRequest()) {
        setValidationByContractId((current) => ({
          ...current,
          [contract.id]: result,
        }));
      }
      recordForeignTradeValidationResult({ result, source: "data-contract" });
    } catch {
      if (isLatestRequest()) {
        setValidationErrorByContractId((current) => ({
          ...current,
          [contract.id]: "检查失败，请重试",
        }));
      }
    } finally {
      if (isLatestRequest()) {
        setValidatingByContractId((current) => ({ ...current, [contract.id]: false }));
      }
    }
  };

  return (
    <section aria-label="数据合同列表" className="grid gap-4">
      <ValidationHistory
        records={validationRecords}
        onRemove={onRemoveValidationRecord}
        onClear={onClearValidationRecords}
        onCreateCleaningPlanTask={onCreateCleaningPlanTask}
      />
      {dataContracts.map((contract) => {
        const validation = validationByContractId[contract.id];
        const validationError = validationErrorByContractId[contract.id];
        return (
          <article key={contract.id} className="rounded-lg border border-white/10 bg-white/[0.04] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">{contract.title}</h3>
                <p className="mt-1 text-sm leading-6 text-slate-300">{contract.useInWorkflow}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300">
                    阶段：{contract.ownerStage}
                  </span>
                  <span className="rounded-md border border-cyan-400/30 bg-cyan-400/10 px-2 py-1 text-[11px] text-cyan-100">
                    {contract.fileTypes.join(" / ")}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => onCopyText(buildDataContractCsvHeader(contract.id), "已复制 CSV 表头")}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
                >
                  <Clipboard className="h-4 w-4" />
                  复制 CSV 表头
                </button>
                <button
                  type="button"
                  onClick={() => onCopyText(buildDataContractJsonTemplate(contract.id), "已复制 JSON 模板")}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-white/10 bg-white/5 px-3 text-sm text-slate-100 transition hover:bg-white/10"
                >
                  <Clipboard className="h-4 w-4" />
                  复制 JSON 模板
                </button>
                <button
                  type="button"
                  onClick={() => onCreateDataContractTask(contract)}
                  className="inline-flex h-9 items-center gap-2 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 transition hover:bg-cyan-300/15"
                >
                  <FileText className="h-4 w-4" />
                  生成字段检查任务
                </button>
              </div>
            </div>

            <div className="mt-4 grid gap-3 rounded-md border border-white/10 bg-slate-950/50 p-3 md:grid-cols-[minmax(0,1fr)_auto]">
              <label className="min-w-0 text-xs text-slate-400">
                {contract.title} CSV 路径
                <input
                  value={csvPathByContractId[contract.id] ?? ""}
                  onChange={(event) =>
                    setCsvPathByContractId((current) => ({
                      ...current,
                      [contract.id]: event.target.value,
                    }))
                  }
                  placeholder="/Volumes/MacSSD/.../leads.csv"
                  className="mt-2 h-10 w-full rounded-md border border-white/10 bg-slate-950 px-3 font-mono text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300"
                />
              </label>
              <button
                type="button"
                onClick={() => void validateCsvHeader(contract)}
                disabled={!csvPathByContractId[contract.id]?.trim() || Boolean(validatingByContractId[contract.id])}
                className="inline-flex h-10 items-center justify-center gap-2 self-end rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 transition hover:bg-cyan-300/15 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
              >
                <FileText className="h-4 w-4" />
                {validatingByContractId[contract.id] ? "检查中" : "检查 CSV 表头"}
              </button>
            </div>

            {validationError ? (
              <div role="alert" className="mt-3 text-sm text-rose-200">
                {validationError}
              </div>
            ) : null}

            {validation ? (
              <div className="mt-3 rounded-md border border-white/10 bg-slate-950/50 p-3 text-sm">
                <div className={validation.status === "valid" ? "text-emerald-100" : "text-amber-100"}>
                  {validation.message}
                </div>
                {validation.extraHeaders.length ? (
                  <div className="mt-2 text-slate-300">
                    额外字段：{validation.extraHeaders.join(", ")}
                  </div>
                ) : null}
                <div className="mt-2 text-xs text-slate-500">
                  只检查 CSV 第一行表头，不读取数据行内容。
                </div>
              </div>
            ) : null}

            <div className="mt-4 overflow-hidden rounded-md border border-white/10 bg-slate-950/50">
              <div className="grid grid-cols-[minmax(130px,0.8fr)_80px_minmax(0,1.7fr)] border-b border-white/10 px-3 py-2 text-xs text-slate-400">
                <span>字段</span>
                <span>必填</span>
                <span>说明</span>
              </div>
              {contract.fields.map((field) => (
                <div
                  key={field.key}
                  className="grid grid-cols-[minmax(130px,0.8fr)_80px_minmax(0,1.7fr)] gap-3 border-b border-white/5 px-3 py-2 text-sm last:border-b-0"
                >
                  <span className="break-all font-mono text-cyan-100">{field.key}</span>
                  <span className={field.required ? "text-amber-100" : "text-slate-400"}>
                    {field.required ? "必填" : "可选"}
                  </span>
                  <span className="text-slate-300">{field.description}</span>
                </div>
              ))}
            </div>
          </article>
        );
      })}
    </section>
  );
}

const validationStatusMeta: Record<
  DataContractValidationStatus,
  { label: string; className: string }
> = {
  valid: {
    label: "通过",
    className: "border-emerald-400/40 bg-emerald-400/10 text-emerald-100",
  },
  warning: {
    label: "警告",
    className: "border-amber-400/40 bg-amber-400/10 text-amber-100",
  },
  invalid: {
    label: "缺少必填字段",
    className: "border-rose-400/40 bg-rose-400/10 text-rose-100",
  },
  "missing-file": {
    label: "文件不存在",
    className: "border-rose-400/40 bg-rose-400/10 text-rose-100",
  },
  "blocked-path": {
    label: "路径受限",
    className: "border-rose-400/40 bg-rose-400/10 text-rose-100",
  },
  "unsupported-file-type": {
    label: "格式不支持",
    className: "border-rose-400/40 bg-rose-400/10 text-rose-100",
  },
  "unknown-contract": {
    label: "未知合同",
    className: "border-rose-400/40 bg-rose-400/10 text-rose-100",
  },
};

const validationStatuses = Object.keys(
  validationStatusMeta,
) as DataContractValidationStatus[];

function ValidationHistory({
  records,
  onRemove,
  onClear,
  onCreateCleaningPlanTask,
}: {
  records: ForeignTradeValidationRecord[];
  onRemove: (recordId: string) => void;
  onClear: () => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
}) {
  const [contractFilter, setContractFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | ForeignTradeValidationRecord["status"]
  >("all");
  const contractOptions = useMemo(() => {
    const contracts = new Map<string, string>();
    records.forEach((record) => {
      if (!contracts.has(record.contractId)) {
        contracts.set(record.contractId, record.contractTitle || record.contractId);
      }
    });
    return Array.from(contracts, ([id, title]) => ({ id, title }));
  }, [records]);
  const effectiveContractFilter =
    contractFilter === "all" ||
    contractOptions.some((contract) => contract.id === contractFilter)
      ? contractFilter
      : "all";

  useEffect(() => {
    if (contractFilter !== effectiveContractFilter) {
      setContractFilter(effectiveContractFilter);
    }
  }, [contractFilter, effectiveContractFilter]);

  const filteredRecords = useMemo(
    () =>
      records.filter(
        (record) =>
          (effectiveContractFilter === "all" ||
            record.contractId === effectiveContractFilter) &&
          (statusFilter === "all" || record.status === statusFilter),
      ),
    [effectiveContractFilter, records, statusFilter],
  );

  const clearHistory = () => {
    if (
      window.confirm(
        "只清空校验历史，不会删除或修改任何 CSV 文件。确认继续？",
      )
    ) {
      onClear();
    }
  };

  return (
    <section
      aria-labelledby="foreign-trade-validation-history-heading"
      className="w-full rounded-lg border border-white/10 bg-white/[0.04] p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-3">
          <h3
            id="foreign-trade-validation-history-heading"
            className="text-base font-semibold text-white"
          >
            校验历史
          </h3>
          <span className="text-xs text-slate-400">{records.length} 条记录</span>
        </div>
        <div className="flex max-w-full flex-wrap items-end gap-2">
          <label className="min-w-[150px] text-xs text-slate-400">
            合同筛选
            <select
              value={effectiveContractFilter}
              onChange={(event) => setContractFilter(event.target.value)}
              className="mt-1 h-9 w-full rounded-md border border-white/10 bg-slate-950 px-2 text-sm text-slate-100 outline-none transition focus:border-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-300/40"
            >
              <option value="all">全部合同</option>
              {contractOptions.map((contract) => (
                <option key={contract.id} value={contract.id}>
                  {contract.title}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[150px] text-xs text-slate-400">
            状态筛选
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(
                  event.target.value as "all" | ForeignTradeValidationRecord["status"],
                )
              }
              className="mt-1 h-9 w-full rounded-md border border-white/10 bg-slate-950 px-2 text-sm text-slate-100 outline-none transition focus:border-cyan-300 focus-visible:ring-2 focus-visible:ring-cyan-300/40"
            >
              <option value="all">全部状态</option>
              {validationStatuses.map((status) => (
                <option key={status} value={status}>
                  {validationStatusMeta[status].label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={clearHistory}
            disabled={records.length === 0}
            aria-label="清空全部校验记录"
            className="inline-flex h-9 max-w-full items-center gap-2 rounded-md border border-rose-400/30 bg-rose-400/10 px-3 text-sm text-rose-100 transition hover:bg-rose-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/60 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>清空全部</span>
          </button>
        </div>
      </div>

      {records.length === 0 ? (
        <p className="mt-4 border-t border-white/10 py-6 text-center text-sm text-slate-400">
          还没有字段校验记录
        </p>
      ) : filteredRecords.length === 0 ? (
        <p className="mt-4 border-t border-white/10 py-6 text-center text-sm text-slate-400">
          当前筛选条件下没有记录
        </p>
      ) : (
        <div className="mt-4 divide-y divide-white/10 border-t border-white/10">
          {filteredRecords.map((record) => {
            const hasCleaningProblems =
              record.missingRequiredFields.length > 0 || record.extraHeaders.length > 0;
            return (
              <article
                key={record.id}
                className="grid gap-3 py-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-start"
              >
                <span
                  className={`inline-flex w-fit rounded-md border px-2 py-1 text-xs font-medium ${validationStatusMeta[record.status].className}`}
                >
                  {validationStatusMeta[record.status].label}
                </span>
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <h4 className="text-sm font-semibold text-white">
                      {record.contractTitle || record.contractId}
                    </h4>
                    <span className="text-xs text-slate-400">
                      {record.source === "artifact" ? "产物入口" : "数据合同入口"}
                    </span>
                    <time
                      dateTime={new Date(record.checkedAt).toISOString()}
                      className="text-xs text-slate-500"
                    >
                      {new Date(record.checkedAt).toLocaleString("zh-CN", { hour12: false })}
                    </time>
                  </div>
                  <div className="break-all font-mono text-xs text-cyan-100">
                    {record.filePath}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-300">
                    <span>
                      缺少必填字段：
                      {record.missingRequiredFields.length
                        ? record.missingRequiredFields.join(", ")
                        : "无"}
                    </span>
                    <span>
                      额外字段：{record.extraHeaders.length ? record.extraHeaders.join(", ") : "无"}
                    </span>
                  </div>
                </div>
                <div className="flex max-w-full flex-wrap items-center gap-2 md:justify-end">
                  {hasCleaningProblems ? (
                    <button
                      type="button"
                      onClick={() => onCreateCleaningPlanTask(record)}
                      aria-label={`为 ${record.id} 生成清洗计划`}
                      className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-md border border-amber-300/30 bg-amber-300/10 px-3 py-2 text-sm text-amber-100 transition hover:bg-amber-300/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60"
                    >
                      <FileText className="h-4 w-4 shrink-0" />
                      <span>生成清洗计划</span>
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onRemove(record.id)}
                    title="删除校验记录"
                    aria-label={`删除校验记录：${record.id}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-rose-400/30 bg-rose-400/10 text-rose-100 transition hover:bg-rose-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/60"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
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
