import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import {
  artifactTypes,
  foreignTradeProjects,
  type ArtifactType,
} from "@/lib/foreign-trade-workflows";

export type ForeignTradeArtifactHealthStatus =
  | "ready"
  | "empty"
  | "missing-directory"
  | "missing-project";

export type ForeignTradeArtifactFile = {
  name: string;
  relativePath: string;
  modifiedAt: number;
  size: number;
};

export type ForeignTradeArtifactHealth = {
  artifactId: string;
  label: string;
  ownerModule: string;
  projectPath: string;
  expectedPathPattern: string;
  expectedDirectory: string;
  status: ForeignTradeArtifactHealthStatus;
  recentFiles: ForeignTradeArtifactFile[];
  message: string;
  checkedAt: number;
};

export type InspectForeignTradeArtifactHealthOptions = {
  artifacts?: ArtifactType[];
  projectPathByOwnerModule?: Record<string, string>;
  now?: () => number;
};

const defaultProjectPathByOwnerModule = {
  "地图采集": projectPath("lead-plugin"),
  "客户清洗": projectPath("agentcore-os"),
  "情报官": projectPath("osint-officer"),
  "AgentCore OS": projectPath("agentcore-os"),
  "群发工具": projectPath("email-tool"),
  GEO: projectPath("geo"),
  "阿里国际站运营": projectPath("alibaba-ops"),
};

function projectPath(projectId: string) {
  return foreignTradeProjects.find((project) => project.id === projectId)?.localPath ?? "";
}

async function isDirectory(targetPath: string) {
  try {
    const result = await stat(targetPath);
    return result.isDirectory();
  } catch {
    return false;
  }
}

function expectedDirectoryFromPattern(pattern: string) {
  const normalized = pattern.replace(/\\/g, "/");
  const wildcardIndex = normalized.search(/[*?\[]/);
  if (wildcardIndex === -1) {
    const directory = path.posix.dirname(normalized);
    return directory === "." ? "" : directory;
  }
  const slashBeforeWildcard = normalized.lastIndexOf("/", wildcardIndex);
  return slashBeforeWildcard === -1 ? "" : normalized.slice(0, slashBeforeWildcard);
}

function extensionFromPattern(pattern: string) {
  const match = pattern.match(/\*\.([a-z0-9]+)$/i);
  return match ? `.${match[1].toLowerCase()}` : "";
}

function resolveProjectPath(ownerModule: string, projectPathByOwnerModule: Record<string, string>) {
  if (projectPathByOwnerModule[ownerModule]) return projectPathByOwnerModule[ownerModule];
  const match = Object.entries(projectPathByOwnerModule).find(([ownerKey]) =>
    ownerModule.includes(ownerKey),
  );
  return match?.[1] ?? "";
}

function buildMessage(
  status: ForeignTradeArtifactHealthStatus,
  fileCount: number,
) {
  if (status === "ready") return `发现 ${fileCount} 个产物`;
  if (status === "empty") return "产物目录存在但暂无匹配文件";
  if (status === "missing-directory") return "产物目录不存在";
  return "负责项目路径不可用";
}

async function listRecentFiles(projectPath: string, expectedDirectory: string, pattern: string) {
  const directoryPath = path.join(projectPath, expectedDirectory);
  const requiredExtension = extensionFromPattern(pattern);
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(directoryPath, entry.name);
      const fileStat = await stat(fullPath);
      if (requiredExtension && (!entry.isFile() || !entry.name.toLowerCase().endsWith(requiredExtension))) {
        return null;
      }
      return {
        name: entry.name,
        relativePath: path.relative(projectPath, fullPath).split(path.sep).join("/"),
        modifiedAt: fileStat.mtimeMs,
        size: fileStat.size,
      };
    }),
  );

  return files
    .filter((file): file is ForeignTradeArtifactFile => Boolean(file))
    .sort((left, right) => right.modifiedAt - left.modifiedAt)
    .slice(0, 5);
}

export async function inspectForeignTradeArtifactHealth(
  options: InspectForeignTradeArtifactHealthOptions = {},
): Promise<ForeignTradeArtifactHealth[]> {
  const artifacts = options.artifacts ?? artifactTypes;
  const projectPathByOwnerModule = {
    ...defaultProjectPathByOwnerModule,
    ...(options.projectPathByOwnerModule ?? {}),
  };
  const now = options.now ?? Date.now;

  return Promise.all(
    artifacts.map(async (artifact) => {
      const projectPath = resolveProjectPath(artifact.ownerModule, projectPathByOwnerModule);
      const expectedDirectory = expectedDirectoryFromPattern(artifact.expectedPathPattern);
      const checkedAt = now();
      const base: Omit<ForeignTradeArtifactHealth, "status" | "recentFiles" | "message"> = {
        artifactId: artifact.id,
        label: artifact.label,
        ownerModule: artifact.ownerModule,
        projectPath,
        expectedPathPattern: artifact.expectedPathPattern,
        expectedDirectory,
        checkedAt,
      };

      if (!projectPath || !(await isDirectory(projectPath))) {
        return {
          ...base,
          status: "missing-project",
          recentFiles: [],
          message: buildMessage("missing-project", 0),
        };
      }

      const directoryPath = path.join(projectPath, expectedDirectory);
      if (!(await isDirectory(directoryPath))) {
        return {
          ...base,
          status: "missing-directory",
          recentFiles: [],
          message: buildMessage("missing-directory", 0),
        };
      }

      const recentFiles = await listRecentFiles(projectPath, expectedDirectory, artifact.expectedPathPattern);
      const status = recentFiles.length > 0 ? "ready" : "empty";
      return {
        ...base,
        status,
        recentFiles,
        message: buildMessage(status, recentFiles.length),
      };
    }),
  );
}
