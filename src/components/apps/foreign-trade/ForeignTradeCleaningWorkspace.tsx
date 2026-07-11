"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clipboard, FolderOpen, Save, X } from "lucide-react";

import { ForeignTradeCleaningConfirmDialog } from "@/components/apps/foreign-trade/ForeignTradeCleaningConfirmDialog";
import { ForeignTradeStatusBadge } from "@/components/apps/foreign-trade/ForeignTradeStatusBadge";
import type { DataContractValidationResult } from "@/lib/foreign-trade-data-contract-validation";
import {
  buildDefaultForeignTradeCleaningRules,
  isForeignTradeCleaningExecutionResult,
  isForeignTradeCleaningPreview,
  validateForeignTradeCleaningRules,
  type ForeignTradeCleaningErrorCode,
  type ForeignTradeCleaningExecutionResult,
  type ForeignTradeCleaningPreview,
  type ForeignTradeCleaningRuleSet,
} from "@/lib/foreign-trade-cleaning";
import type { ForeignTradeValidationRecord } from "@/lib/foreign-trade-validation-records";
import { dataContracts } from "@/lib/foreign-trade-workflows";

export type ForeignTradeCleaningWorkspaceProps = {
  record: ForeignTradeValidationRecord;
  onClose: () => void;
  onSavePlan: (validation: DataContractValidationResult) => void;
  onCreated: (result: ForeignTradeCleaningExecutionResult) => void | Promise<void>;
  onWritingChange: (writing: boolean) => void;
  onViewArtifacts: () => void;
};

export type WorkspaceState =
  | { phase: "editing"; rules: ForeignTradeCleaningRuleSet }
  | { phase: "previewing"; rules: ForeignTradeCleaningRuleSet }
  | { phase: "ready"; rules: ForeignTradeCleaningRuleSet; preview: ForeignTradeCleaningPreview }
  | { phase: "writing"; rules: ForeignTradeCleaningRuleSet; preview: ForeignTradeCleaningPreview }
  | { phase: "success"; result: ForeignTradeCleaningExecutionResult }
  | { phase: "error"; rules: ForeignTradeCleaningRuleSet; preview?: ForeignTradeCleaningPreview; code: ForeignTradeCleaningErrorCode; message: string };

const targetContract = (() => {
  const contract = dataContracts.find((item) => item.id === "cleaned-lead");
  if (!contract) throw new Error("Missing cleaned-lead contract");
  return contract;
})();

const CLIENT_ERROR_MESSAGES: Record<ForeignTradeCleaningErrorCode, string> = {
  INPUT_CHANGED: "源文件已变化，请重新预览",
  INVALID_RULES: "清洗规则无效，请检查字段映射和去重设置",
  UNSUPPORTED_ENCODING: "文件编码不受支持，请转换为 UTF-8 后重试",
  FILE_TOO_LARGE: "源文件过大，无法执行清洗",
  ROW_LIMIT_EXCEEDED: "源文件行数超过清洗上限",
  UNSAFE_PATH: "文件路径不在允许范围内",
  WRITE_FAILED: "生成新文件失败，请重试",
  OUTPUT_VALIDATION_FAILED: "生成结果未通过字段校验，请检查规则后重试",
};

function clientError(code: ForeignTradeCleaningErrorCode) {
  return { code, message: CLIENT_ERROR_MESSAGES[code] };
}

function safeApiError(payload: unknown): { code: ForeignTradeCleaningErrorCode; message: string } {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const error = (payload as { error?: unknown }).error;
    if (error && typeof error === "object" && !Array.isArray(error)) {
      const code = (error as { code?: unknown }).code;
      if (typeof code === "string" && Object.hasOwn(CLIENT_ERROR_MESSAGES, code)) {
        return clientError(code as ForeignTradeCleaningErrorCode);
      }
    }
  }
  return clientError("WRITE_FAILED");
}

const buttonClass = "inline-flex h-9 items-center justify-center gap-2 rounded-md border px-3 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-zinc-500";

export function ForeignTradeCleaningWorkspace({
  record: incomingRecord,
  onClose,
  onSavePlan,
  onCreated,
  onWritingChange,
  onViewArtifacts,
}: ForeignTradeCleaningWorkspaceProps) {
  const [activeRecord, setActiveRecord] = useState(incomingRecord);
  const [state, setState] = useState<WorkspaceState>(() => ({
    phase: "editing",
    rules: buildDefaultForeignTradeCleaningRules(incomingRecord.headers),
  }));
  const [dialogOpen, setDialogOpen] = useState(false);
  const mountedRef = useRef(true);
  const requestSequenceRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const lastSuccessfulPreviewRef = useRef<ForeignTradeCleaningPreview | null>(null);
  const writingNotifiedRef = useRef(false);
  const onWritingChangeRef = useRef(onWritingChange);
  const writingStatusRef = useRef<HTMLDivElement>(null);
  const successHeadingRef = useRef<HTMLHeadingElement>(null);
  const [clipboardFeedback, setClipboardFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);

  useEffect(() => {
    onWritingChangeRef.current = onWritingChange;
  }, [onWritingChange]);

  const stopWritingNotification = useCallback(() => {
    if (writingNotifiedRef.current) {
      writingNotifiedRef.current = false;
      onWritingChangeRef.current(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestSequenceRef.current += 1;
      controllerRef.current?.abort();
      stopWritingNotification();
    };
  }, [stopWritingNotification]);

  useEffect(() => {
    if (incomingRecord.id === activeRecord.id || state.phase === "writing") return;
    requestSequenceRef.current += 1;
    controllerRef.current?.abort();
    lastSuccessfulPreviewRef.current = null;
    setActiveRecord(incomingRecord);
    setState({
      phase: "editing",
      rules: buildDefaultForeignTradeCleaningRules(incomingRecord.headers),
    });
    setDialogOpen(false);
  }, [activeRecord.id, incomingRecord, state.phase]);

  const validation = useMemo(
    () => state.phase === "success"
      ? null
      : validateForeignTradeCleaningRules(state.rules, activeRecord.headers),
    [activeRecord.headers, state],
  );
  const writing = state.phase === "writing";

  useEffect(() => {
    if (state.phase === "writing") writingStatusRef.current?.focus();
    if (state.phase === "success") successHeadingRef.current?.focus();
  }, [state.phase]);

  const copyPath = useCallback(async (text: string, label: string) => {
    try {
      const clipboard = navigator.clipboard;
      if (!clipboard || typeof clipboard.writeText !== "function") throw new Error("clipboard unavailable");
      await clipboard.writeText(text);
      if (mountedRef.current) setClipboardFeedback({ tone: "success", message: `已复制${label}` });
    } catch {
      if (mountedRef.current) {
        setClipboardFeedback({ tone: "error", message: "复制失败，请手动复制路径" });
      }
    }
  }, []);

  const editRules = (update: (current: ForeignTradeCleaningRuleSet) => ForeignTradeCleaningRuleSet) => {
    if (writing) return;
    requestSequenceRef.current += 1;
    controllerRef.current?.abort();
    lastSuccessfulPreviewRef.current = null;
    setState((current) => current.phase === "success" || current.phase === "writing"
      ? current
      : { phase: "editing", rules: update(current.rules) });
    setDialogOpen(false);
  };

  const previewRules = async () => {
    if (state.phase === "previewing" || writing || !validation?.ok) return;
    const requestRules = validation.rules;
    const requestSequence = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestSequence;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ phase: "previewing", rules: requestRules });
    try {
      const response = await fetch("/api/runtime/foreign-trade/cleaning/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceValidationRecordId: activeRecord.id,
          sourceFilePath: activeRecord.filePath,
          targetContractId: "cleaned-lead",
          rules: requestRules,
        }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json();
      if (!mountedRef.current || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return;
      if (response.ok && payload && typeof payload === "object" && (payload as { ok?: unknown }).ok === true && isForeignTradeCleaningPreview((payload as { preview?: unknown }).preview)) {
        const preview = (payload as { preview: ForeignTradeCleaningPreview }).preview;
        lastSuccessfulPreviewRef.current = preview;
        setState({ phase: "ready", rules: requestRules, preview });
      } else {
        const error = safeApiError(payload);
        setState({ phase: "error", rules: requestRules, preview: lastSuccessfulPreviewRef.current ?? undefined, code: error.code, message: error.message });
      }
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return;
      setState({ phase: "error", rules: requestRules, preview: lastSuccessfulPreviewRef.current ?? undefined, ...clientError("WRITE_FAILED") });
    }
  };

  const execute = async () => {
    if (state.phase !== "ready") return;
    const executionPreview = state.preview;
    const executionRules = state.rules;
    const requestSequence = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestSequence;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setDialogOpen(false);
    setState({ phase: "writing", rules: executionRules, preview: executionPreview });
    writingNotifiedRef.current = true;
    onWritingChangeRef.current(true);
    try {
      const response = await fetch("/api/runtime/foreign-trade/cleaning/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceValidationRecordId: activeRecord.id,
          sourceFilePath: activeRecord.filePath,
          targetContractId: "cleaned-lead",
          sourceFingerprint: executionPreview.sourceFingerprint,
          rules: executionPreview.normalizedRules,
          confirmed: true,
        }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json();
      if (!mountedRef.current || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return;
      if (response.ok && payload && typeof payload === "object" && (payload as { ok?: unknown }).ok === true && isForeignTradeCleaningExecutionResult((payload as { result?: unknown }).result)) {
        const executionResult = (payload as { result: ForeignTradeCleaningExecutionResult }).result;
        await onCreated(executionResult);
        if (!mountedRef.current || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return;
        setState({ phase: "success", result: executionResult });
        stopWritingNotification();
      } else {
        const error = safeApiError(payload);
        setState({ phase: "error", rules: executionRules, preview: executionPreview, code: error.code, message: error.message });
        stopWritingNotification();
      }
    } catch {
      if (!mountedRef.current || controller.signal.aborted || requestSequence !== requestSequenceRef.current) return;
      setState({ phase: "error", rules: executionRules, preview: executionPreview, ...clientError("WRITE_FAILED") });
      stopWritingNotification();
    }
  };

  if (state.phase === "success") {
    const { result } = state;
    const paths = [
      ["CSV 文件", result.csvFilePath],
      ["报告", result.reportFilePath],
      ["清单", result.manifestFilePath],
    ] as const;
    const tone = result.validation.status === "valid" ? "success" : result.validation.status === "warning" ? "warning" : "danger";
    const statusLabel = result.validation.status === "valid" ? "通过" : result.validation.status === "warning" ? "警告" : "校验失败";
    return (
      <section aria-labelledby="cleaning-success-heading" className="w-full rounded-lg border border-emerald-400/20 bg-white/[0.04] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 ref={successHeadingRef} id="cleaning-success-heading" tabIndex={-1} className="text-lg font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60">清洗文件已生成</h2>
          <ForeignTradeStatusBadge tone={tone}>{statusLabel}</ForeignTradeStatusBadge>
        </div>
        <p className="mt-3 text-sm text-zinc-300">{result.inputRowCount} → {result.outputRowCount} 行</p>
        <div className="mt-3 space-y-2">
          {paths.map(([label, path]) => (
            <div key={label} className="grid min-w-0 grid-cols-[minmax(0,1fr)_36px] items-start gap-2 text-sm">
              <p className="min-w-0"><span className="text-zinc-500">{label}：</span><span className="break-all font-mono text-cyan-100">{path}</span></p>
              <button type="button" title={`复制${label}路径`} aria-label={`复制${label}路径`} onClick={() => void copyPath(path, `${label}路径`)} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60"><Clipboard className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
        <p className="mt-3 break-all text-xs text-zinc-400">源指纹：{result.sourceFingerprint}</p>
        <p className="mt-1 break-all text-xs text-zinc-400">输出指纹：{result.outputFingerprint}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" title="复制输出目录" aria-label="复制输出目录" onClick={() => void copyPath(result.outputDirectory, "输出目录")} className={`${buttonClass} border-white/15 bg-white/5 text-zinc-200`}><Clipboard className="h-4 w-4" />复制输出目录</button>
          <button type="button" onClick={onViewArtifacts} className={`${buttonClass} border-cyan-300/30 bg-cyan-300/10 text-cyan-100`}><FolderOpen className="h-4 w-4" />查看产物</button>
          <button type="button" onClick={onClose} className={`${buttonClass} border-white/15 bg-white/5 text-zinc-200`}>返回校验历史</button>
        </div>
        <div aria-live="polite" aria-atomic="true" className="mt-3 min-h-5 text-sm">
          {clipboardFeedback ? <p role="status" className={clipboardFeedback.tone === "success" ? "text-emerald-200" : "text-rose-200"}>{clipboardFeedback.message}</p> : null}
        </div>
      </section>
    );
  }

  const rules = state.rules;
  const currentPreview = state.phase === "ready" || state.phase === "writing"
    ? state.preview
    : state.phase === "error"
      ? state.preview
      : state.phase === "previewing"
        ? lastSuccessfulPreviewRef.current ?? undefined
        : undefined;
  const previewStatus = state.phase === "editing" ? null : state.phase === "previewing"
    ? { label: "预览中", tone: "info" as const }
    : state.phase === "ready"
      ? state.preview.warnings.length > 0
        ? { label: "预览就绪（有警告）", tone: "warning" as const }
        : { label: "预览就绪", tone: "success" as const }
      : state.phase === "writing"
        ? { label: "正在生成文件", tone: "info" as const }
        : { label: "处理失败", tone: "danger" as const };
  return (
    <section aria-labelledby="cleaning-workspace-heading" className="w-full rounded-lg border border-white/10 bg-white/[0.04] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="cleaning-workspace-heading" tabIndex={-1} className="text-lg font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60">配置清洗</h2>
          <p className="mt-1 break-all font-mono text-xs text-cyan-100">{activeRecord.filePath}</p>
        </div>
        <button type="button" title="关闭清洗工作区" aria-label="关闭清洗工作区" disabled={writing} onClick={onClose} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 disabled:text-zinc-600"><X className="h-4 w-4" /></button>
      </div>

      <div data-testid="cleaning-workspace-grid" className="mt-4 grid min-w-0 gap-4 md:grid-cols-2">
        <section aria-labelledby="cleaning-rules-heading" className="min-w-0 border-t border-white/10 pt-3">
          <h3 id="cleaning-rules-heading" className="text-sm font-semibold text-white">字段规则</h3>
          <div className="mt-3 space-y-2">
            {targetContract.fields.map((field) => (
              <label key={field.key} className="grid min-w-0 gap-1 text-xs text-zinc-400 sm:grid-cols-[minmax(0,1fr)_minmax(140px,0.9fr)] sm:items-center">
                <span className="break-all font-mono text-zinc-200">{field.key} {field.required ? <span className="text-amber-200">必填</span> : null}</span>
                <select aria-label={`${field.label} 来源字段`} disabled={writing} value={rules.fieldMappings[field.key] ?? ""} onChange={(event) => editRules((current) => ({ ...current, fieldMappings: { ...current.fieldMappings, [field.key]: event.target.value || null } }))} className="h-9 min-w-0 rounded-md border border-white/10 bg-zinc-950 px-2 text-sm text-zinc-100 focus:border-cyan-300 focus-visible:outline-none">
                  <option value="">补空</option>
                  {activeRecord.headers.map((header) => <option key={header} value={header}>{header}</option>)}
                </select>
              </label>
            ))}
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm text-zinc-200"><input type="checkbox" disabled={writing} checked={rules.trimValues} onChange={(event) => editRules((current) => ({ ...current, trimValues: event.target.checked }))} />去除字段首尾空白</label>
          <fieldset disabled={writing} className="mt-4">
            <legend className="text-xs text-zinc-400">额外字段处理</legend>
            <div className="mt-2 inline-flex rounded-md border border-white/10 p-1">
              <label className="rounded px-2 py-1 text-sm text-zinc-200"><input className="mr-2" type="radio" name="extra-field-mode" checked={rules.extraFieldMode === "retain"} onChange={() => editRules((current) => ({ ...current, extraFieldMode: "retain" }))} />保留额外字段</label>
              <label className="rounded px-2 py-1 text-sm text-zinc-200"><input className="mr-2" type="radio" name="extra-field-mode" checked={rules.extraFieldMode === "remove"} onChange={() => editRules((current) => ({ ...current, extraFieldMode: "remove" }))} />移除额外字段</label>
            </div>
          </fieldset>
          <label className="mt-4 flex items-center gap-2 text-sm text-zinc-200"><input type="checkbox" disabled={writing} checked={rules.dedupeEnabled} onChange={(event) => editRules((current) => ({ ...current, dedupeEnabled: event.target.checked }))} />按目标字段去重</label>
          {rules.dedupeEnabled ? <div className="mt-2 grid gap-2 sm:grid-cols-2">{targetContract.fields.map((field) => <label key={field.key} className="flex min-w-0 items-center gap-2 text-xs text-zinc-300"><input type="checkbox" disabled={writing} aria-label={`去重键：${field.key}`} checked={rules.dedupeKeys.includes(field.key)} onChange={(event) => editRules((current) => ({ ...current, dedupeKeys: event.target.checked ? [...current.dedupeKeys, field.key] : current.dedupeKeys.filter((key) => key !== field.key) }))} /><span className="break-all font-mono">{field.key}</span></label>)}</div> : null}
          {validation && !validation.ok ? <p role="alert" className="mt-2 text-sm text-amber-200">启用去重时至少选择一个目标字段</p> : null}
        </section>

        <section aria-labelledby="cleaning-preview-heading" className="min-w-0 border-t border-white/10 pt-3">
          <h3 id="cleaning-preview-heading" className="text-sm font-semibold text-white">预览与执行</h3>
          {previewStatus ? (
            <div ref={state.phase === "writing" ? writingStatusRef : undefined} role={state.phase === "error" ? "alert" : "status"} aria-live={state.phase === "writing" ? "polite" : undefined} tabIndex={state.phase === "writing" ? -1 : undefined} className="mt-3 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60">
              <ForeignTradeStatusBadge tone={previewStatus.tone}>{previewStatus.label}</ForeignTradeStatusBadge>
              {state.phase === "error" ? <div className="mt-3 rounded-md border border-rose-400/25 bg-rose-400/10 p-3 text-sm text-rose-100"><div className="font-mono">{state.code}</div><p className="mt-1">{state.message}</p><p className="mt-1 text-rose-200/80">请检查源文件和规则后重试。</p></div> : null}
            </div>
          ) : null}
          {currentPreview ? <div className="mt-3 space-y-2 text-sm text-zinc-300">
            <p>输入 {currentPreview.inputRowCount} 行，输出 {currentPreview.outputRowCount} 行</p>
            <p>重复记录：{currentPreview.duplicateRowCount} 行</p>
            <p>新增字段：{currentPreview.addedFields.join("、") || "无"}</p>
            <p>已映射字段：{currentPreview.mappedFields.filter((item) => item.source !== null).length}</p>
            <p>保留字段：{currentPreview.retainedExtraFields.join("、") || "无"}</p>
            <p>移除字段：{currentPreview.removedExtraFields.join("、") || "无"}</p>
            <p>必填空值：{Object.entries(currentPreview.requiredEmptyCounts).map(([key, count]) => `${key} ${count}`).join("、") || "无"}</p>
            <p>警告：{currentPreview.warnings.map((warning) => warning.message).join("；") || "无"}</p>
          </div> : <p className="mt-3 text-sm text-zinc-500">调整规则后先生成聚合预览。</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {state.phase === "error" && state.code === "INPUT_CHANGED" ? <button type="button" onClick={() => void previewRules()} className={`${buttonClass} border-cyan-300/30 bg-cyan-300/10 text-cyan-100`}>重新预览</button> : <button type="button" disabled={!validation?.ok || state.phase === "previewing" || writing} onClick={() => void previewRules()} className={`${buttonClass} border-cyan-300/30 bg-cyan-300/10 text-cyan-100`}>预览清洗结果</button>}
            {state.phase === "ready" ? <button type="button" onClick={() => setDialogOpen(true)} className={`${buttonClass} border-emerald-300/30 bg-emerald-300/10 text-emerald-100`}>生成新文件</button> : null}
            <button type="button" disabled={writing} onClick={() => onSavePlan(activeRecord)} className={`${buttonClass} border-white/15 bg-white/5 text-zinc-200`}><Save className="h-4 w-4" />保存为清洗计划</button>
          </div>
        </section>
      </div>
      {state.phase === "ready" ? <ForeignTradeCleaningConfirmDialog open={dialogOpen} sourceFilePath={activeRecord.filePath} outputRootLabel="artifacts/cleaned-leads/<新版本>/" preview={state.preview} onCancel={() => setDialogOpen(false)} onConfirm={() => void execute()} submitting={false} /> : null}
    </section>
  );
}
