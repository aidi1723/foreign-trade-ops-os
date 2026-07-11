import type { ReactNode } from "react";

const toneClassNames = {
  neutral: "border-white/10 bg-white/[0.04] text-zinc-300",
  info: "border-cyan-400/25 bg-cyan-400/10 text-cyan-200",
  success: "border-emerald-400/25 bg-emerald-400/10 text-emerald-200",
  warning: "border-amber-400/25 bg-amber-400/10 text-amber-200",
  danger: "border-rose-400/25 bg-rose-400/10 text-rose-200",
} as const;

export function ForeignTradeStatusBadge({
  children,
  tone,
}: {
  children: ReactNode;
  tone: keyof typeof toneClassNames;
}) {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-md border px-2 py-1 text-xs font-medium ${toneClassNames[tone]}`}
    >
      {children}
    </span>
  );
}
