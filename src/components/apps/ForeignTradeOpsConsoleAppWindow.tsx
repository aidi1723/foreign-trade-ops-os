"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Archive, FolderKanban, MapPinned, PlaySquare } from "lucide-react";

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
