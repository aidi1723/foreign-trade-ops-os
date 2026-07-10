# 外贸 CSV 安全清洗与新文件输出设计

日期：2026-07-11  
状态：已确认设计，待实施计划

## 目标

在现有“产物 -> 数据合同 -> 字段检查 -> 校验历史 -> 清洗计划”链路之后，增加首个可实际执行的本地清洗步骤：读取 Lead 或 Cleaned Lead CSV 数据行，按明确、确定性的规则生成新的 Cleaned Lead 产物。

本阶段必须同时满足：

- 源文件保持字节级不变。
- 预览不写文件。
- 最终写入必须经过明确确认。
- 输出只能进入新的 `artifacts/cleaned-leads/<版本>/` 目录。
- 不发送邮件，不群发，不发布，不上传，不删除客户数据。
- UI 保持 AgentCore OS 的 operational cockpit 风格，并改善当前超大控制台组件的职责边界。

## 已确认产品决策

- 允许在本机读取和处理 CSV 客户数据行。
- 首版只做确定性清洗，不做 AI 补全、客户评分或邮箱推断。
- 支持字段映射、字段重命名、trim、补齐缺失列和按明确键精确去重。
- 额外列默认保留；删除额外列必须由用户显式选择。
- 去重默认关闭；用户必须选择一个或多个键后才能开启。
- 输出采用时间戳版本目录；冲突时追加序号，永不覆盖。
- 输出包含清洗后 CSV、Markdown 报告和 JSON manifest。
- 首个切片只处理 Lead/Cleaned Lead 输入，目标固定为 Cleaned Lead 数据合同。
- 其他数据合同继续支持字段校验和清洗计划，不在本阶段泛化为实际清洗输出。
- 失败时不得留下可被识别为正式产物的半成品目录。

## 非目标

- 不修改、移动、重命名或删除源 CSV。
- 不处理 XLSX、JSON 或非 UTF-8 CSV。
- 不做模糊去重、相似公司合并、地址推断或数据补全。
- 不删除必填值为空的数据行；只保留并报告。
- 不建立通用 ETL 平台、后台队列、数据库或云同步。
- 不新增账号、权限或远端文件服务。
- 不执行邮件发送、批量群发、客户回复、网站/GEO/阿里发布或上传。
- 不重做整个外贸控制台的信息架构。

## 支持范围

### 输入

- 来源于一条已有的正式校验记录。
- 校验记录的合同必须是 `lead` 或 `cleaned-lead`。
- 文件必须存在、位于现有允许读取的本地项目边界内，并且扩展名为 `.csv`。
- 记录必须包含字段异常：`missingRequiredFields` 或 `extraHeaders` 至少一项非空。
- 文件必须是 UTF-8 或 UTF-8 BOM、逗号分隔 CSV。
- 文件大小不得超过 25 MB。
- 数据行不得超过 100,000 行。

### 输出

输出根目录固定为：

```text
artifacts/cleaned-leads/<YYYYMMDD-HHmmss>/
```

如果版本目录已存在，依次尝试：

```text
<YYYYMMDD-HHmmss>-2
<YYYYMMDD-HHmmss>-3
...
```

每个正式版本目录包含：

```text
cleaned-leads.csv
report.md
manifest.json
```

同时更新外贸产物元数据，使“产物”页能够识别最新的 Cleaned Lead CSV、清洗报告和 manifest。

## 架构

### 1. 服务端清洗领域模块

新增 server-only 清洗模块，负责：

- 输入路径和文件类型验证。
- UTF-8 解码与 CSV 解析。
- 规则规范化和验证。
- 流式预览统计。
- 临时目录写入。
- 输出合同复验。
- 原子发布正式目录。

CSV 行解析和写出使用成熟库，例如 `csv-parse` 与 `csv-stringify`。不得用字符串切分实现 CSV 行解析，因为必须正确处理引号、嵌入逗号、CRLF 和字段内换行。

### 2. 预览 API

预览 API 接收：

```ts
type CleaningPreviewRequest = {
  sourceFilePath: string;
  sourceValidationRecordId: string;
  targetContractId: "cleaned-lead";
  rules: CleaningRuleSet;
};
```

预览读取完整输入并返回聚合结果，但不写文件，也不返回任何原始客户字段值：

```ts
type CleaningPreview = {
  sourceFingerprint: string;
  sourceSize: number;
  inputRowCount: number;
  outputRowCount: number;
  duplicateRowCount: number;
  skippedDedupeRowCount: number;
  addedFields: string[];
  mappedFields: Array<{ target: string; source: string | null }>;
  retainedExtraFields: string[];
  removedExtraFields: string[];
  requiredEmptyCounts: Record<string, number>;
  normalizedRules: CleaningRuleSet;
  warnings: CleaningWarning[];
};
```

`sourceFingerprint` 使用源文件字节的 SHA-256。

### 3. 执行 API

执行 API 接收预览使用的完整规则和 `sourceFingerprint`。执行前必须重新校验：

- 校验记录仍存在并指向同一源文件。
- 源文件仍在允许边界内。
- 文件大小和 SHA-256 未变化。
- 规则仍然有效。
- 输出根目录仍然安全。

任何一项变化都拒绝写入，并要求重新预览。

### 4. 临时写入与原子发布

执行 API 在 `artifacts/cleaned-leads/` 内创建本次专用临时目录。写入流程：

1. 排他创建临时目录。
2. 生成 `cleaned-leads.csv`。
3. 生成 `report.md`。
4. 生成 `manifest.json`。
5. 对临时 CSV 运行 Cleaned Lead 表头合同检查。
6. 计算输出文件 SHA-256。
7. 排他选择正式版本目录。
8. 将临时目录原子重命名为正式目录。

失败时只允许清理本次请求创建的临时目录。不得清理既有目录或使用广泛路径删除。

## 路径安全

- 输入路径复用现有数据合同校验器的本地路径安全规则。
- 对输入文件使用规范化路径和 `realpath` 检查，阻止路径越界。
- 输出根目录必须位于当前项目的 `artifacts/cleaned-leads/` 下。
- 创建目录前检查最近存在祖先的真实路径仍位于项目内。
- 创建过程中拒绝符号链接祖先和符号链接目标。
- 文件和目录采用排他创建，不跟随已有目标。
- API 不接受客户端提供的输出根目录或绝对输出路径。

## 清洗规则

```ts
type CleaningRuleSet = {
  fieldMappings: Record<string, string | null>;
  trimValues: boolean;
  extraFieldMode: "retain" | "remove";
  dedupeEnabled: boolean;
  dedupeKeys: string[];
};
```

### 字段映射

- 目标字段来自 Cleaned Lead 数据合同。
- 自动建议只允许完全匹配和大小写无关匹配。
- 不做语义推断或 AI 猜测。
- 每个目标字段可选择一个来源字段，或选择 `null` 以补空字符串。
- UI 必须明确标记必填字段和补空字段。

### trim

- 默认开启。
- 在字段映射后执行。
- 只去除字符串首尾空白，不修改字符串内部内容。

### 额外列

- 默认 `retain`。
- `retain` 时，额外列按输入顺序追加在目标合同字段之后。
- `remove` 必须由用户显式选择，并在最终确认中列出将删除的列名。

### 精确去重

- 默认关闭。
- 开启时至少选择一个输出字段作为去重键。
- 在字段映射和 trim 后生成键元组。
- 完全相同的键元组视为重复，保留首次出现的行。
- 任一去重键为空时，该行不参与去重，避免合并未知客户。
- 保留输入行顺序。

### 必填值为空

- 不删除该行，不自动补值。
- 在预览、报告和 manifest 中按字段统计。
- UI 用 warning 显示，但仍允许用户确认生成。

## 输出文件

### cleaned-leads.csv

- 使用 UTF-8 编码。
- 使用逗号分隔和标准 CSV quoting。
- 列顺序为 Cleaned Lead 合同字段，之后是选择保留的额外字段。
- 不写入临时调试列、内部 ID 或 UI 状态。

### report.md

报告包含：

- 源文件路径和 SHA-256。
- 目标合同。
- 输入/输出行数。
- 字段映射。
- 补充字段。
- 保留或删除的额外字段。
- 去重键和重复数量。
- 未参与去重的空键行数量。
- 必填值为空的字段计数。
- 输出合同检查结果。
- “源文件未修改”的明确声明。

不得包含任何完整客户数据行或原始字段值样本。

### manifest.json

manifest 使用版本化结构：

```ts
type CleaningManifestV1 = {
  schemaVersion: 1;
  engineVersion: string;
  createdAt: string;
  source: {
    filePath: string;
    sha256: string;
    size: number;
    validationRecordId: string;
  };
  targetContractId: "cleaned-lead";
  rules: CleaningRuleSet;
  counts: {
    inputRows: number;
    outputRows: number;
    duplicateRows: number;
    skippedDedupeRows: number;
    requiredEmptyCounts: Record<string, number>;
  };
  outputs: Array<{
    relativePath: string;
    sha256: string;
    size: number;
  }>;
  validation: {
    status: "valid" | "warning";
    missingRequiredFields: string[];
    extraHeaders: string[];
  };
  sourceModified: false;
};
```

manifest 不保存客户行内容。

## UI 设计

### 信息架构

“数据合同”页按以下顺序组织：

1. 命令栏。
2. 校验历史。
3. 当前清洗工作区。
4. 数据合同库。

不新增顶层导航，不改变其他控制台 tab。

### 入口

满足以下条件的校验记录显示“配置清洗”：

- 合同为 `lead` 或 `cleaned-lead`。
- 文件状态允许读取。
- `missingRequiredFields` 或 `extraHeaders` 非空。

其他记录继续保留原校验历史能力，但不显示实际输出入口。

### 清洗工作区

选择记录后，在历史下方展开全宽工作区：

- 输入摘要：合同、源文件、检查时间、文件问题。
- 字段映射表：目标字段、必填标记、来源字段选择。
- 规则控制：trim、额外列模式、去重开关和去重键。
- 影响预览：行数、重复、字段变化、必填空值和 warning。
- 操作栏：保存为清洗计划、预览影响、生成新文件。

“保存为清洗计划”继续复用现有任务中心能力。历史记录本身不变成任务。

### 最终确认

生成新文件前打开明确确认对话框，显示：

- 源文件路径。
- 正式输出根目录。
- 输入/输出行数。
- 字段映射摘要。
- 将删除的额外列。
- 去重键和重复数量。
- “只生成新文件，不修改源文件”。

确认按钮使用“生成新文件”，取消不产生任何写入。

### 成功状态

成功后显示三个输出路径、行数变化、源/输出指纹和合同状态，并提供：

- 复制输出目录。
- 查看产物。
- 返回校验历史。

生成文件的正式表头校验结果追加到现有校验历史，来源为 `artifact`，不保存数据行。

### 视觉规则

- 延续深色中性 operational cockpit。
- 使用现有 cyan、amber、emerald、rose 语义色。
- 6px 到 8px 圆角和可见边界。
- 清洗工作区是一个全宽工具区，不放在历史记录卡片内部。
- 桌面端配置与影响预览使用双列布局。
- 窄屏使用单列布局；字段映射、长路径和操作按钮允许换行。
- 不引入渐变、光效、玻璃拟态或新的组件框架。
- 状态始终同时使用文字和颜色。

## 组件边界

当前 `ForeignTradeOpsConsoleAppWindow.tsx` 已接近 1,900 行。本阶段在不改变现有 tab 行为的前提下拆分与当前工作直接相关的模块：

- 数据合同页和校验历史。
- 清洗工作区。
- 清洗预览/执行客户端状态。
- 确认对话框和结果区。
- 可复用的外贸状态徽标。

优先复用现有类型、任务创建函数和记录状态。不得顺手重构不相关的总控台、项目地图、Playbooks 或 Recipes。

## 客户端状态

客户端状态至少包含：

```ts
type CleaningWorkspaceState =
  | { phase: "idle" }
  | { phase: "editing"; recordId: string; rules: CleaningRuleSet }
  | { phase: "previewing"; recordId: string; rules: CleaningRuleSet }
  | { phase: "ready"; recordId: string; preview: CleaningPreview }
  | { phase: "writing"; recordId: string; preview: CleaningPreview }
  | { phase: "success"; result: CleaningExecutionResult }
  | { phase: "error"; recordId: string; code: CleaningErrorCode; message: string };
```

规则发生变化后，已有预览立即失效，必须重新预览才能生成。

并发要求：

- 同一工作区一次只允许一个预览或执行请求。
- 陈旧响应不得覆盖较新的规则或状态。
- 执行中禁用关闭记录、切换输入和再次执行。
- 组件卸载后不得写回 React 状态。

## 错误合同

稳定错误代码：

- `INPUT_CHANGED`
- `INVALID_RULES`
- `UNSUPPORTED_ENCODING`
- `FILE_TOO_LARGE`
- `ROW_LIMIT_EXCEEDED`
- `UNSAFE_PATH`
- `WRITE_FAILED`
- `OUTPUT_VALIDATION_FAILED`

错误响应不得包含客户行数据。UI 保留当前规则和最后一次成功预览，并给出明确恢复动作：重新预览、修正规则或检查路径。

## 审计与产物衔接

- manifest 是单次清洗执行的权威审计文件。
- 现有校验历史只记录输入和输出的正式表头合同结果，不保存数据行。
- 任务中心只保存用户主动选择的清洗计划，不镜像每次预览或执行。
- “产物”页通过更新后的路径规则发现正式输出。
- 临时目录、失败请求和预览不会进入产物索引。

## 测试策略

所有生产行为按 TDD 实施。

### 清洗规则与 CSV 引擎

- 引号、嵌入逗号、CRLF、字段内换行和 BOM。
- 完全匹配和大小写无关字段建议。
- 字段映射、trim、补空和列顺序。
- 保留/删除额外列。
- 单键和多键精确去重。
- 空去重键不合并。
- 输入顺序和首次记录保留。
- 必填空值计数。

### 安全和文件系统

- 输入路径越界。
- 输入和输出符号链接。
- 非 CSV、非 UTF-8、超 25 MB 和超 100,000 行。
- 预览不创建任何目录或文件。
- 预览后源文件变化时执行失败。
- 重名版本目录追加序号。
- 写入失败只清理本次临时目录。
- 执行前后源文件字节完全一致。

### API

- 预览成功和所有错误代码。
- 执行成功和明确确认合同。
- 损坏请求不写文件。
- 输出 CSV、报告和 manifest 一致。
- 输出合同二次检查。
- 响应不泄露客户原始行值。

### UI

- 入口条件。
- 自动字段映射和规则编辑。
- 规则变化使预览失效。
- 预览 loading、warning、error 和 ready。
- 最终确认的取消和确认。
- 成功路径和产物跳转。
- 陈旧响应、重复点击和卸载。
- 原有校验历史、清洗计划和数据合同回归。

### 完成验证

- 全量测试。
- lint。
- production build。
- Playwright 1440x900 和 390x844。
- 使用不包含真实客户信息的合成 CSV 走真实预览和执行。
- 比较源文件执行前后 SHA-256。
- 确认只生成新的版本目录。
- 清理合成输入和本次测试输出。

## 验收标准

- 用户可从符合条件的校验记录打开清洗工作区。
- 预览读取行数据但不写文件、不返回客户原始值。
- 用户可配置确定性字段映射、trim、额外列和精确去重。
- 规则变化后必须重新预览。
- 执行前重新校验源文件指纹。
- 源文件在成功和失败路径中均保持字节不变。
- 正式输出只出现在新的 `artifacts/cleaned-leads/<版本>/` 目录。
- 正式目录包含 CSV、报告和 manifest。
- 输出 CSV 通过 Cleaned Lead 表头合同检查，状态允许 `valid` 或 `warning`。
- “产物”页可发现新输出。
- 输出合同结果进入现有校验历史。
- 不执行任何发送、群发、回复、发布或上传。
- 桌面和窄屏 UI 无重叠，长路径和操作可达。
- 全量测试、lint 和 build 通过。

## 后续阶段

Phase 4 完成后再评估：

- 对 Intelligence Result 或 Outreach Draft 的通用化清洗。
- XLSX 输入。
- 大文件后台任务和进度恢复。
- 模糊去重或 AI 辅助建议。
- 审批后的外部动作。

这些能力均不属于本规格授权范围。
