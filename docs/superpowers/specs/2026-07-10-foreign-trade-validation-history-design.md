# 外贸数据合同校验历史设计

日期：2026-07-10  
状态：已确认设计，待实施计划

## 目标

把每次 CSV 数据合同检查沉淀为独立、可回看的本地审计记录，使操作者能够查看通过、警告和失败历史，并从异常记录继续生成清洗计划。

本阶段继续保持本地优先和非破坏性：只读取 CSV 第一行表头，不读取客户数据行，不修改、移动、删除或覆盖源文件，也不执行邮件发送、批量群发、发布或上传。

## 已确认产品决策

- 校验历史使用独立记录，不复用任务中心。
- 任务中心只保留清洗计划等需要后续行动的事项。
- 最多保留最近 200 条校验记录，超过上限时淘汰最旧记录。
- 支持删除单条记录和清空全部记录。
- 清空全部必须二次确认。
- 验证器返回的全部正式状态都写入历史。
- 网络中断、API `500` 或损坏响应不写入历史。
- 重复检查同一文件时每次追加新记录，不覆盖旧记录。

## 非目标

- 不生成清洗后的 CSV 文件。
- 不修改现有数据合同字段。
- 不读取或保存 CSV 数据行。
- 不把校验历史镜像为任务。
- 不新增数据库、云同步、账号体系或外部服务。
- 不执行真实发送、发布、上传、删除客户数据或覆盖源文件。

## 权威数据来源

校验事实以 `src/lib/server/foreign-trade-data-contract-validator.ts` 返回的 `DataContractValidationResult` 为唯一权威来源。历史记录不得根据 UI 文案反推状态或字段问题。

实施时把 `DataContractValidationStatus` 和 `DataContractValidationResult` 类型提取到客户端安全的 `src/lib/foreign-trade-data-contract-validation.ts`。服务端验证器、历史记录模块和 UI 必须共同引用这一份类型合同，避免客户端从包含 `node:fs` 的服务端模块导入运行时代码或维护重复枚举。验证算法仍由服务端验证器负责。

正式状态范围：

- `valid`
- `warning`
- `invalid`
- `missing-file`
- `blocked-path`
- `unsupported-file-type`
- `unknown-contract`

## 数据模型

新增客户端安全的共享记录类型：

```ts
export type ForeignTradeValidationRecordSource = "artifact" | "data-contract";

export type ForeignTradeValidationRecord = {
  id: string;
  source: ForeignTradeValidationRecordSource;
  artifactId?: string;
  ok: boolean;
  status: DataContractValidationStatus;
  contractId: string;
  contractTitle: string;
  filePath: string;
  headers: string[];
  expectedFields: string[];
  requiredFields: string[];
  missingFields: string[];
  missingRequiredFields: string[];
  extraHeaders: string[];
  rowContentInspected: false;
  message: string;
  checkedAt: number;
  createdAt: number;
  updatedAt: number;
};
```

记录 ID 在每次正式结果返回后生成，必须保证同一毫秒内连续检查仍产生不同 ID。`createdAt` 和初始 `updatedAt` 使用记录创建时间；`checkedAt` 保留验证器原始检查时间。

完整保存验证器返回的表头和字段数组，但绝不保存 CSV 数据行。`artifactId` 只在产物入口检查时写入。

## 本地持久化

沿用现有 `createServerBackedListState` 模式：

- 浏览器存储键：`openclaw.foreign-trade-validation-records.v1`
- 浏览器事件：`openclaw:foreign-trade-validation-records`
- 同步状态 ID：`foreign-trade-validation-records`
- 服务端文件：`.openclaw-data/foreign-trade-validation-records.json`
- 客户端最多保留 200 条活动记录。
- 服务端保留活动记录和删除 tombstone，避免旧客户端把已删除记录重新写回。

服务端规范化必须：

- 校验记录 ID、来源和状态枚举。
- 把所有字段数组规范化为字符串数组。
- 只接受 `rowContentInspected: false`。
- 规范化有限数值时间戳。
- 拒绝缺少合同 ID、文件路径或正式状态的畸形记录。
- 按 `checkedAt`、`createdAt` 倒序排列活动记录。
- 对活动记录执行 200 条上限。

## API 合同

新增状态路由：

- `GET /api/runtime/state/foreign-trade-validation-records`
  - 返回活动记录和 tombstones。
- `POST /api/runtime/state/foreign-trade-validation-records`
  - 追加或同步一条记录。
- `PUT /api/runtime/state/foreign-trade-validation-records`
  - 用于现有 server-backed 列表的完整同步合同。
- `DELETE /api/runtime/state/foreign-trade-validation-records/[recordId]`
  - 删除单条记录并创建 tombstone。

所有路由继续使用现有本地 API 安全检查和 `state-route-factory`。不新增网络出口。

“清空全部”是验证历史模块的专用客户端操作：先一次性清空本地活动列表，再对清空前的每条记录复用单条删除同步。这样用户只执行一次命令，同时保留现有 tombstone、离线重试和冲突处理能力，不引入另一套同步协议。

## 写入流程

产物入口和数据合同入口共用一个 `recordForeignTradeValidationResult` 函数：

1. 用户明确点击字段检查。
2. 页面调用现有验证 API。
3. API 返回正式 `DataContractValidationResult`。
4. 页面立即展示本次结果。
5. 页面用原始结果、入口来源和可选 `artifactId` 创建独立历史记录。
6. 记录先写入浏览器本地列表，再由现有同步机制写入服务端 JSON。
7. 异常结果继续允许生成清洗计划任务。

每次用户点击且收到正式结果时只追加一条记录。React 重渲染、状态恢复或服务端 hydration 不得重复创建记录。

## 错误处理

- 正式失败状态属于验证结果，必须记录。
- 网络异常、非成功 HTTP 响应和损坏响应只显示“检查失败，请重试”，不得生成伪造记录。
- 本地记录已创建但服务端同步失败时，保留本地记录并使用现有指数退避重试。
- 删除历史记录不得触碰源 CSV 或已经创建的清洗计划任务。
- 清空全部前使用明确的二次确认文案，说明只删除校验历史。

## 界面设计

在“数据合同”页顶部增加全宽“校验历史”工作区，现有数据合同卡片保持在其下方。不得新增顶层导航或改变其他控制台信息架构。

历史区包含：

- 标题和当前记录总数。
- 合同筛选。
- 状态筛选。
- 空状态。
- 清空全部按钮。
- 按时间倒序的记录列表。

每条记录显示：

- 语义状态标签。
- 合同标题。
- 来源入口：产物或数据合同。
- CSV 本地路径。
- 检查时间。
- 缺失必填字段和额外字段摘要。
- 异常记录的“生成清洗计划”按钮。
- 使用 `Trash2` 图标、带 tooltip 和可访问名称的单条删除按钮。

视觉规则继续遵循根目录 `DESIGN.md`：

- 使用现有深色工作台表面、6px 到 8px 圆角和可见边界。
- `valid` 使用 calm green，`warning` 使用 signal amber，`invalid` 和其他失败状态使用清晰的 amber/rose 语义，不只依赖颜色表达。
- 桌面端使用高密度扫描布局。
- 窄屏将记录字段和操作自然堆叠，路径允许换行，按钮不得溢出或遮挡内容。
- 不嵌套装饰性卡片，不引入渐变、光效或新的组件框架。

## 清洗计划衔接

满足以下任一条件的记录显示“生成清洗计划”：

- `missingRequiredFields.length > 0`
- `extraHeaders.length > 0`

清洗计划继续复用 `buildForeignTradeCleaningPlan`，任务名称和非破坏性边界保持不变。历史记录本身不是任务，也不会因为生成计划而被删除或改写。

## 测试策略

所有生产行为按 TDD 实施。

### 客户端记录模块

- 追加正式结果。
- 同一文件重复检查产生独立记录。
- 按检查时间倒序。
- 最多保留 200 条。
- 单条删除和清空全部。
- hydration 后不重复创建记录。

### 服务端 store

- 正确规范化完整记录。
- 拒绝未知状态、错误来源和 `rowContentInspected: true`。
- 规范化数组字段和时间。
- 保持 200 条活动记录上限。
- 单条删除产生 tombstone。

### API route

- 列表、追加、完整同步和单条删除。
- 畸形请求返回明确错误。

### 组件

- 产物入口检查后自动新增一条来源为 `artifact` 的记录。
- 数据合同入口检查后自动新增一条来源为 `data-contract` 的记录。
- 所有正式状态均可进入历史。
- 网络和服务器错误不进入历史。
- 历史区展示、筛选、删除和清空。
- 异常历史记录可以生成非破坏性清洗计划任务。

### 完成验证

- `npm test`
- `npm run lint`
- `npm run build`
- Playwright 桌面和窄屏检查。
- 使用合成 CSV 表头走一次真实本地验证流程，随后移除合成文件。

## 验收标准

- 两个 CSV 检查入口都会在收到正式结果后自动追加独立记录。
- 通过、警告、字段缺失和路径/文件类正式失败均可回看。
- 网络或服务器错误不会污染历史。
- 同一文件重复检查不会覆盖旧记录。
- 历史最多保留最近 200 条。
- 用户可以删除单条记录和确认后清空全部。
- 异常历史记录可以生成清洗计划任务。
- 历史记录不出现在任务中心。
- 不读取客户数据行，不修改或覆盖源文件，不执行任何外部动作。

## 后续阶段

本阶段完成后，下一优先级仍是安全的新文件输出策略。任何未来清洗结果都只能写入新的 `artifacts/` 路径，并继续要求明确审批；本规格不授权该能力。
