"use client";

import { ArrowRight, CheckCircle2, MapPinned, Send, ShieldCheck, ShipWheel } from "lucide-react";

export function ForeignTradeLaunchPanel({ onOpenConsole }: { onOpenConsole: () => void }) {
  return (
    <section className="mb-4 overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-950 shadow-sm">
      <div className="grid gap-0 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-cyan-200 bg-cyan-50 text-cyan-700">
                <ShipWheel className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold uppercase text-cyan-700">
                  Foreign Trade Ops OS
                </div>
                <h2 className="mt-1 text-xl font-semibold tracking-normal text-slate-950">
                  外贸工作流控制台
                </h2>
                <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
                  统一查看项目地图、流程编排、任务入口和审批边界。这里是外贸工作流的第一入口。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenConsole}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-md bg-slate-950 px-4 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              打开外贸工作流控制台
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <SignalItem icon={MapPinned} title="项目地图" detail="地图采集、群发工具、情报官、GEO、阿里、邮件" />
            <SignalItem icon={ShipWheel} title="流程编排" detail="找客户到内容增长的一条外贸链路" />
            <SignalItem icon={Send} title="任务入口" detail="说明、项目路径、命令复制、下一步计划" />
            <SignalItem icon={ShieldCheck} title="审批边界" detail="发送、群发、发布和删除覆盖必须确认" />
          </div>
        </div>

        <div className="border-t border-slate-200 bg-slate-950 p-4 text-white lg:border-l lg:border-t-0">
          <div className="text-xs font-semibold uppercase text-cyan-200">Current chain</div>
          <div className="mt-3 grid gap-2 text-sm">
            {["找客户", "清洗", "背调", "分级", "开发信", "群发/人工发送", "GEO/阿里内容增长"].map((item) => (
              <div key={item} className="flex items-center gap-2 text-slate-200">
                <CheckCircle2 className="h-4 w-4 text-cyan-200" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function SignalItem({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof MapPinned;
  title: string;
  detail: string;
}) {
  return (
    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
        <Icon className="h-4 w-4 text-cyan-700" />
        {title}
      </div>
      <div className="mt-1 text-xs leading-5 text-slate-600">{detail}</div>
    </div>
  );
}
