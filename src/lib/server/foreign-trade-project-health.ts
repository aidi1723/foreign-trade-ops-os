import { access, stat } from "node:fs/promises";
import path from "node:path";

import {
  foreignTradeProjects,
  type ForeignTradeProject,
} from "@/lib/foreign-trade-workflows";

export type ForeignTradeProjectHealthStatus = "ready" | "degraded" | "missing";

export type ForeignTradeProjectHealth = {
  projectId: string;
  projectName: string;
  localPath: string;
  status: ForeignTradeProjectHealthStatus;
  pathExists: boolean;
  checkedIndicators: string[];
  missingIndicators: string[];
  message: string;
  checkedAt: number;
};

export type InspectForeignTradeProjectHealthOptions = {
  projects?: ForeignTradeProject[];
  indicatorsByProjectId?: Record<string, string[]>;
};

const defaultIndicatorsByProjectId: Record<string, string[]> = {
  "agentcore-os": ["package.json", "src/app/page.tsx"],
  "lead-plugin": [],
  "email-tool": [],
  "osint-officer": ["agent-manifest.json"],
  geo: [],
  "alibaba-ops": [],
  "agently-mail": ["SKILL.md"],
};

async function pathExists(targetPath: string) {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(targetPath: string) {
  try {
    const result = await stat(targetPath);
    return result.isDirectory();
  } catch {
    return false;
  }
}

function buildMessage(status: ForeignTradeProjectHealthStatus, missingIndicators: string[]) {
  if (status === "ready") return "项目可用";
  if (status === "missing") return "项目路径不可用，需要确认本机目录";
  return `项目路径存在，但缺少 ${missingIndicators.length} 个识别文件`;
}

export async function inspectForeignTradeProjectHealth(
  options: InspectForeignTradeProjectHealthOptions = {},
): Promise<ForeignTradeProjectHealth[]> {
  const projects = options.projects ?? foreignTradeProjects;
  const indicatorsByProjectId = {
    ...defaultIndicatorsByProjectId,
    ...(options.indicatorsByProjectId ?? {}),
  };

  return Promise.all(
    projects.map(async (project) => {
      const checkedIndicators = indicatorsByProjectId[project.id] ?? [];
      const hasPath = await isDirectory(project.localPath);
      const missingIndicators = hasPath
        ? (
            await Promise.all(
              checkedIndicators.map(async (indicator) => ({
                indicator,
                exists: await pathExists(path.join(project.localPath, indicator)),
              })),
            )
          )
            .filter((item) => !item.exists)
            .map((item) => item.indicator)
        : checkedIndicators;
      const status: ForeignTradeProjectHealthStatus = !hasPath
        ? "missing"
        : missingIndicators.length > 0
          ? "degraded"
          : "ready";

      return {
        projectId: project.id,
        projectName: project.name,
        localPath: project.localPath,
        status,
        pathExists: hasPath,
        checkedIndicators,
        missingIndicators,
        message: buildMessage(status, missingIndicators),
        checkedAt: Date.now(),
      };
    }),
  );
}

