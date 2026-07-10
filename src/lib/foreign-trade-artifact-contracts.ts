import {
  artifactTypes,
  dataContracts,
  type DataContract,
} from "@/lib/foreign-trade-workflows";

export type CleaningPlanInput = {
  contractTitle: string;
  filePath: string;
  headers: string[];
  missingRequiredFields: string[];
  extraHeaders: string[];
};

export function getArtifactDataContracts(artifactId: string): DataContract[] {
  const artifact = artifactTypes.find((item) => item.id === artifactId);
  if (!artifact?.dataContractIds?.length) return [];

  return artifact.dataContractIds
    .map((contractId) => dataContracts.find((contract) => contract.id === contractId))
    .filter((contract): contract is DataContract => Boolean(contract));
}

export function buildForeignTradeCleaningPlan(input: CleaningPlanInput) {
  const missing = input.missingRequiredFields.length
    ? input.missingRequiredFields.join(", ")
    : "无";
  const extra = input.extraHeaders.length ? input.extraHeaders.join(", ") : "无";
  const currentHeaders = input.headers.length ? input.headers.join(", ") : "未读取到表头";

  return [
    "# 外贸客户表清洗计划",
    "",
    `数据合同：${input.contractTitle}`,
    `源文件：${input.filePath}`,
    "",
    "字段检查结果：",
    `- 当前表头：${currentHeaders}`,
    `- 缺少必填字段：${missing}`,
    `- 额外字段：${extra}`,
    "",
    "建议处理：",
    "1. 为缺少的必填字段补充稳定来源或生成待人工确认列。",
    "2. 对额外字段先保留到 notes 或 source 字段映射计划，不直接丢弃。",
    "3. 输出新文件到 AgentCore OS 的 artifacts 目录。",
    "4. 不得覆盖源文件，不得发送邮件，不得上传平台，不得删除客户数据。",
  ].join("\n");
}
