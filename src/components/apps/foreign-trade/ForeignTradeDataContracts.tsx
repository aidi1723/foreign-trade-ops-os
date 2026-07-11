"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Clipboard, FileText, SlidersHorizontal, Trash2 } from "lucide-react";

import { ForeignTradeCleaningWorkspace } from "@/components/apps/foreign-trade/ForeignTradeCleaningWorkspace";
import { ForeignTradeStatusBadge } from "@/components/apps/foreign-trade/ForeignTradeStatusBadge";
import {
  isDataContractValidationResult,
  type DataContractValidationResult,
  type DataContractValidationStatus,
} from "@/lib/foreign-trade-data-contract-validation";
import {
  recordForeignTradeValidationResultAuthoritatively,
  type ForeignTradeValidationRecord,
} from "@/lib/foreign-trade-validation-records";
import {
  dataContracts,
  type DataContract,
} from "@/lib/foreign-trade-workflows";
import {
  buildDataContractCsvHeader,
  buildDataContractJsonTemplate,
} from "@/lib/foreign-trade-control-actions";
import type { ForeignTradeCleaningExecutionResult } from "@/lib/foreign-trade-cleaning";

export type ForeignTradeDataContractsProps = {
  validationRecords: ForeignTradeValidationRecord[];
  onCopyText: (text: string, successMessage?: string) => void;
  onCreateDataContractTask: (contract: DataContract) => void;
  onRemoveValidationRecord: (recordId: string) => void;
  onClearValidationRecords: () => void;
  onCreateCleaningPlanTask: (validation: DataContractValidationResult) => void;
  onConfigureCleaning: (record: ForeignTradeValidationRecord) => void;
  cleaningRecord: ForeignTradeValidationRecord | null;
  cleaningWriting: boolean;
  onCloseCleaning: () => void;
  onCleaningWritingChange: (writing: boolean) => void;
  onCleaningOutputCreated: (result: ForeignTradeCleaningExecutionResult) => void;
  onViewCleaningArtifacts: () => void;
};

type DataContractCardsProps = Pick<
  ForeignTradeDataContractsProps,
  "onCopyText" | "onCreateDataContractTask"
>;

function DataContractCards({
  onCopyText,
  onCreateDataContractTask,
}: DataContractCardsProps) {
  const [csvPathByContractId, setCsvPathByContractId] = useState<Record<string, string>>({});
  const [validationByContractId, setValidationByContractId] = useState<
    Record<string, DataContractValidationResult>
  >({});
  const [validationErrorByContractId, setValidationErrorByContractId] = useState<
    Record<string, string>
  >({});
  const [validatingByContractId, setValidatingByContractId] = useState<
    Record<string, boolean>
  >({});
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
      await recordForeignTradeValidationResultAuthoritatively({
        result,
        source: "data-contract",
      });
      if (isLatestRequest()) {
        setValidationByContractId((current) => ({
          ...current,
          [contract.id]: result,
        }));
      }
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
    <>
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
    </>
  );
}

const validationStatusMeta: Record<
  DataContractValidationStatus,
  { label: string; tone: "success" | "warning" | "danger" }
> = {
  valid: { label: "通过", tone: "success" },
  warning: { label: "警告", tone: "warning" },
  invalid: { label: "缺少必填字段", tone: "danger" },
  "missing-file": { label: "文件不存在", tone: "danger" },
  "blocked-path": { label: "路径受限", tone: "danger" },
  "unsupported-file-type": { label: "格式不支持", tone: "danger" },
  "unknown-contract": { label: "未知合同", tone: "danger" },
};

const validationStatuses = Object.keys(
  validationStatusMeta,
) as DataContractValidationStatus[];

function ValidationHistory({
  validationRecords: records,
  onRemoveValidationRecord: onRemove,
  onClearValidationRecords: onClear,
  onCreateCleaningPlanTask,
  onConfigureCleaning,
  actionsDisabled,
}: Pick<
  ForeignTradeDataContractsProps,
  | "validationRecords"
  | "onRemoveValidationRecord"
  | "onClearValidationRecords"
  | "onCreateCleaningPlanTask"
  | "onConfigureCleaning"
> & { actionsDisabled: boolean }) {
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
    if (actionsDisabled) return;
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
            tabIndex={-1}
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
            disabled={records.length === 0 || actionsDisabled}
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
            const canConfigureCleaning =
              (record.contractId === "lead" || record.contractId === "cleaned-lead") &&
              ["valid", "warning", "invalid"].includes(record.status) &&
              hasCleaningProblems;
            return (
              <article
                key={record.id}
                className="grid gap-3 py-4 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-start"
              >
                <ForeignTradeStatusBadge tone={validationStatusMeta[record.status].tone}>
                  {validationStatusMeta[record.status].label}
                </ForeignTradeStatusBadge>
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
                  {canConfigureCleaning ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!actionsDisabled) onConfigureCleaning(record);
                      }}
                      disabled={actionsDisabled}
                      title="配置清洗"
                      aria-label={`配置清洗：${record.id}`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-amber-300/30 bg-amber-300/10 text-amber-100 transition hover:bg-amber-300/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
                    >
                      <SlidersHorizontal className="h-4 w-4" />
                    </button>
                  ) : hasCleaningProblems ? (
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
                    onClick={() => {
                      if (!actionsDisabled) onRemove(record.id);
                    }}
                    disabled={actionsDisabled}
                    title="删除校验记录"
                    aria-label={`删除校验记录：${record.id}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-rose-400/30 bg-rose-400/10 text-rose-100 transition hover:bg-rose-400/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/60 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500"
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

export function ForeignTradeDataContracts(props: ForeignTradeDataContractsProps) {
  return (
    <section aria-label="数据合同列表" className="grid gap-4">
      <ValidationHistory
        validationRecords={props.validationRecords}
        onRemoveValidationRecord={props.onRemoveValidationRecord}
        onClearValidationRecords={props.onClearValidationRecords}
        onCreateCleaningPlanTask={props.onCreateCleaningPlanTask}
        onConfigureCleaning={props.onConfigureCleaning}
        actionsDisabled={props.cleaningWriting}
      />
      {props.cleaningRecord ? (
        <ForeignTradeCleaningWorkspace
          record={props.cleaningRecord}
          onClose={props.onCloseCleaning}
          onSavePlan={props.onCreateCleaningPlanTask}
          onCreated={props.onCleaningOutputCreated}
          onWritingChange={props.onCleaningWritingChange}
          onViewArtifacts={props.onViewCleaningArtifacts}
        />
      ) : null}
      <DataContractCards
        onCopyText={props.onCopyText}
        onCreateDataContractTask={props.onCreateDataContractTask}
      />
    </section>
  );
}
