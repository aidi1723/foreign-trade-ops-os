import { describe, expect, it } from "vitest";
import {
  buildForeignTradeCleaningPlan,
  getArtifactDataContracts,
} from "@/lib/foreign-trade-artifact-contracts";

describe("foreign trade artifact contracts", () => {
  it("resolves contracts declared by an artifact", () => {
    const contracts = getArtifactDataContracts("raw-lead-export");

    expect(contracts.map((contract) => contract.id)).toEqual(["lead"]);
  });

  it("builds a non-destructive cleaning plan from validation problems", () => {
    const plan = buildForeignTradeCleaningPlan({
      contractTitle: "Lead 客户线索",
      filePath: "/Volumes/MacSSD/项目开发/地图采集/exports/leads.csv",
      missingRequiredFields: ["lead_id", "country"],
      extraHeaders: ["Google rating"],
      headers: ["company_name", "Google rating"],
    });

    expect(plan).toContain("# 外贸客户表清洗计划");
    expect(plan).toContain("源文件：/Volumes/MacSSD/项目开发/地图采集/exports/leads.csv");
    expect(plan).toContain("缺少必填字段：lead_id, country");
    expect(plan).toContain("额外字段：Google rating");
    expect(plan).toContain("不得覆盖源文件");
  });
});
