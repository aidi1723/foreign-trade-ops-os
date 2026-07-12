# 外贸全流程项目收尾与接手说明

日期：2026-07-12

项目状态：暂时收尾，可随时恢复开发

项目目录：`/Volumes/MacSSD/项目开发/外贸全流程`

代码基线：`e02635568e43770dc77ad5aff1a11c3cdf0c728b`（`main`）

公开仓库：<https://github.com/aidi1723/foreign-trade-ops-os>

发布许可：`GPL-3.0-only`（上游 Apache-2.0 许可与归属声明保留）

## 一句话结论

外贸工作流控制台 Phase 1-4 已形成一条可运行、可测试、受审批边界保护的本地工作链路：项目与流程编排、产物和数据合同、CSV 校验历史，以及经预览和确认后生成新版本文件的安全清洗输出均已落地。项目当前没有未提交的业务代码，适合作为稳定检查点暂停。

## 当前完成范围

| 阶段 | 状态 | 已交付能力 |
| --- | --- | --- |
| Phase 1 | 已完成 | 外贸工作流控制台入口、流程总览、项目地图、Playbooks、Recipes、审批边界与产物说明。 |
| Phase 2 | 已完成 | 产物与数据合同关联、CSV 表头校验、校验任务和不改源文件的清洗计划。 |
| Phase 3 | 已完成 | 独立的本地校验历史、筛选、删除、清空、状态同步与服务端持久化。 |
| Phase 4 | 已完成 | 确定性 CSV 清洗预览、明确确认、源文件指纹复核、版本化新目录输出、产物发现和输出合同回写。 |

当前产品链路是：

```text
找客户 -> 数据清洗 -> 客户背调 -> 客户分级 -> 开发信草稿
       -> 人工审批发送 -> GEO/阿里内容增长 -> 复盘资产化
```

控制台是编排层，不替代地图采集、群发工具、情报官、GEO 或阿里国际站工具。

## 关键代码与文档

- 产品口径：`docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md`
- MVP 规格：`docs/superpowers/specs/2026-07-09-foreign-trade-ops-console-mvp.md`
- Phase 1-4 计划：`docs/superpowers/plans/2026-07-09-foreign-trade-ops-console-phase-1.md` 至 `2026-07-11-foreign-trade-ops-console-phase-4.md`
- 控制台主界面：`src/components/apps/ForeignTradeOpsConsoleAppWindow.tsx`
- 数据合同与历史 UI：`src/components/apps/foreign-trade/ForeignTradeDataContracts.tsx`
- 安全清洗 UI：`src/components/apps/foreign-trade/ForeignTradeCleaningWorkspace.tsx`
- 工作流与项目元数据：`src/lib/foreign-trade-workflows.ts`
- 校验历史状态：`src/lib/foreign-trade-validation-records.ts`
- 通用服务端列表同步：`src/lib/server-backed-list-state.ts`
- 清洗服务：`src/lib/server/foreign-trade-cleaning-service.ts`
- 清洗 API：`src/app/api/runtime/foreign-trade/cleaning/`

## 数据与安全边界

以下约束是当前实现的核心，不应在后续开发中弱化：

- 默认本地优先，客户数据不因清洗或校验自动外发。
- CSV 表头校验只读取第一行；清洗预览才读取数据行。
- 清洗执行必须经过预览和明确确认，并在写入前复核源文件指纹。
- 清洗结果只写入新的 `artifacts/cleaned-leads/<版本>/` 目录。
- 不覆盖、不移动、不删除源文件，也不覆盖已有产物目录。
- 邮件发送、群发、真实客户回复、网站或平台发布、上传、授权变更、客户数据删除仍必须人工审批。
- API 错误、报告和 manifest 不应包含完整客户数据行。

## 本次停项验收

2026-07-12 在代码基线 `e026355` 上重新执行：

| 命令 | 结果 |
| --- | --- |
| `npm test` | 通过：40 个测试文件、501 个测试。 |
| `npm run lint` | 通过：退出码 0；保留 1 条既有的测试文件 `<img>` 性能警告。 |
| `npm run build` | 通过：Next.js 15.1.6 生产构建、类型检查和 61 个静态页面生成成功。 |

非阻塞警告位于 `src/__tests__/components/ShellUI.test.tsx`，规则为 `@next/next/no-img-element`。它不影响构建，但后续清理测试基建时可处理。

本次停项没有重新执行真实浏览器的桌面/窄屏视觉巡检，也没有重新创建合成 CSV 做源文件 SHA-256 前后对比。自动化测试已覆盖对应的核心状态、安全边界与文件行为；若下一步准备交付真实用户，仍应补跑这两项手工验收。

## 已知限制

- 安全清洗输入当前只支持 UTF-8 或 UTF-8 BOM 的逗号分隔 CSV，不支持 XLSX。
- 清洗只提供确定性字段映射、trim、额外列保留/删除和精确去重，不提供模糊或 AI 去重。
- 单文件上限为 25 MB、100,000 条数据行；没有后台大任务、进度恢复或跨进程队列。
- 当前只将 Lead/Cleaned Lead 接入安全清洗，没有通用化到 Intelligence Result 或 Outreach Draft。
- 审批边界已建立，但审批后的真实邮件、群发、发布和上传执行不属于当前交付范围。
- README 仍保留较多上游 AgentCore OS 历史说明；恢复开发时应继续以本文和外贸工作流资料对齐文档为当前项目口径。

## 恢复开发

```bash
cd /Volumes/MacSSD/项目开发/外贸全流程
git status --short --branch
npm install
npm test
npm run lint
npm run build
npm run dev
```

开发服务默认地址：`http://localhost:3000/`。

恢复时建议按以下顺序进行：

1. 先阅读本文、`docs/FOREIGN_TRADE_WORKFLOW_OS.zh-CN.md` 和 Phase 4 规格/计划。
2. 确认工作树基于本收尾提交之后的 `main`，再运行完整自动化基线。
3. 用不含真实客户数据的合成 CSV 补跑桌面和 390px 窄屏流程，并比较执行前后源文件 SHA-256。
4. 为下一阶段单独写规格，不直接在 Phase 4 上继续堆功能。
5. 下一阶段优先考虑通用数据合同、XLSX、后台任务与进度恢复；真实外部动作继续保持人工审批。

## 暂停期间不要做的事

- 不删除 `.git`、`docs/superpowers/` 或现有测试，它们是恢复上下文和验证行为的主要依据。
- 不把真实客户 CSV 放入仓库、测试夹具或提交历史。
- 不把本机绝对路径直接推广成跨机器默认值；跨机器运行前先配置项目路径。
- 不以修改版本号或 Changelog 代替真实发布验收；本次只是项目暂停，不是正式产品发布。

## 接手判定

满足以下条件即可认为项目已正确恢复：

- `git status` 没有来源不明的改动。
- Node.js 版本在 20 至 24 范围内。
- 501 个现有测试通过，lint 和 production build 退出码为 0。
- 外贸工作流控制台能够打开，校验历史与清洗工作区可达。
- 合成 CSV 的预览不写文件；确认执行只生成一个新版本目录；源文件哈希不变。
- 任一真实发送、群发、发布、上传或删除动作仍会停在人工审批边界。
