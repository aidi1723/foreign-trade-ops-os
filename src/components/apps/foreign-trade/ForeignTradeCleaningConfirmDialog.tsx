"use client";

import { useEffect, useRef } from "react";

import type { ForeignTradeCleaningPreview } from "@/lib/foreign-trade-cleaning";

export type ForeignTradeCleaningConfirmDialogProps = {
  open: boolean;
  sourceFilePath: string;
  outputRootLabel: string;
  preview: ForeignTradeCleaningPreview;
  onCancel: () => void;
  onConfirm: () => void;
  submitting: boolean;
};

export function ForeignTradeCleaningConfirmDialog({
  open,
  sourceFilePath,
  outputRootLabel,
  preview,
  onCancel,
  onConfirm,
  submitting,
}: ForeignTradeCleaningConfirmDialogProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    headingRef.current?.focus();
    return () => {
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (
        previous?.isConnected &&
        !previous.matches(":disabled") &&
        (previous.tabIndex >= 0 || previous.isContentEditable)
      ) {
        previous.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!submitting) onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    );
    if (!focusable.length) {
      event.preventDefault();
      headingRef.current?.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const mappingSummary = preview.mappedFields
    .map(({ target, source }) => `${target} ← ${source ?? "补空"}`)
    .join("；");

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/70 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="foreign-trade-cleaning-confirm-heading"
        onKeyDown={onKeyDown}
        className="max-h-[min(88vh,720px)] w-full max-w-2xl overflow-y-auto rounded-lg border border-white/15 bg-zinc-950 p-5 shadow-2xl"
      >
        <h2
          ref={headingRef}
          id="foreign-trade-cleaning-confirm-heading"
          tabIndex={-1}
          className="text-lg font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60"
        >
          确认生成清洗文件
        </h2>
        <div className="mt-4 space-y-3 text-sm text-zinc-300">
          <p><span className="text-zinc-500">源文件：</span><span className="break-all font-mono text-cyan-100">{sourceFilePath}</span></p>
          <p><span className="text-zinc-500">输出位置：</span><span className="break-all font-mono text-cyan-100">{outputRootLabel}</span></p>
          <p>输入 {preview.inputRowCount} 行，输出 {preview.outputRowCount} 行</p>
          <p className="break-words"><span className="text-zinc-500">字段映射：</span>{mappingSummary}</p>
          <p><span className="text-zinc-500">移除字段：</span>{preview.removedExtraFields.join("、") || "无"}</p>
          <p><span className="text-zinc-500">去重键：</span>{preview.normalizedRules.dedupeKeys.join("、") || "未启用"}；重复 {preview.duplicateRowCount} 行</p>
          <p className="rounded-md border border-emerald-400/25 bg-emerald-400/10 px-3 py-2 font-medium text-emerald-100">
            只生成新文件，不修改源文件
          </p>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          {!submitting ? (
            <button type="button" onClick={onCancel} className="h-9 rounded-md border border-white/15 bg-white/5 px-3 text-sm text-zinc-200 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60">
              取消
            </button>
          ) : null}
          <button type="button" onClick={onConfirm} disabled={submitting} className="h-9 rounded-md border border-cyan-300/30 bg-cyan-300/10 px-3 text-sm text-cyan-100 hover:bg-cyan-300/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 disabled:cursor-wait disabled:text-zinc-500">
            {submitting ? "正在生成" : "生成新文件"}
          </button>
        </div>
      </div>
    </div>
  );
}
