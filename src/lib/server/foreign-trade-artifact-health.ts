import { lstat, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

import {
  artifactTypes,
  foreignTradeProjects,
  type ArtifactType,
  type CleaningBundleFileName,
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
  onVersionInventoryScan?: (basePath: string) => void;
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

const CLEANING_BUNDLE_FILES: readonly CleaningBundleFileName[] = [
  "cleaned-leads.csv",
  "report.md",
  "manifest.json",
];
const VERSION_DIRECTORY_PATTERN = /^\d{8}-\d{6}(?:-\d+)?$/;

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

function basenameMatcherFromPattern(pattern: string) {
  const basenamePattern = path.posix.basename(pattern.replace(/\\/g, "/"));
  let expression = "^";
  for (const character of basenamePattern) {
    if (character === "*") {
      expression += ".*";
    } else if (character === "?") {
      expression += ".";
    } else {
      expression += character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return new RegExp(`${expression}$`, "i");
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
  const basenameMatcher = basenameMatcherFromPattern(pattern);
  const entries = await readdir(directoryPath, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      if (!entry.isFile() || !basenameMatcher.test(entry.name)) return null;
      const fullPath = path.join(directoryPath, entry.name);
      let fileStat;
      try {
        fileStat = await lstat(fullPath);
      } catch {
        return null;
      }
      if (fileStat.isSymbolicLink() || !fileStat.isFile()) return null;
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
    .sort(compareRecentFiles)
    .slice(0, 5);
}

function compareRecentFiles(left: ForeignTradeArtifactFile, right: ForeignTradeArtifactFile) {
  if (right.modifiedAt !== left.modifiedAt) return right.modifiedAt - left.modifiedAt;
  if (left.relativePath < right.relativePath) return -1;
  if (left.relativePath > right.relativePath) return 1;
  return 0;
}

function isSafeRelativePath(value: string, allowNested: boolean) {
  if (!value || value.includes("\\") || path.posix.isAbsolute(value) || path.win32.isAbsolute(value)) {
    return false;
  }
  if (path.posix.normalize(value) !== value) return false;
  const segments = value.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return false;
  return allowNested || segments.length === 1;
}

function isContainedPath(parentPath: string, targetPath: string) {
  const relative = path.relative(parentPath, targetPath);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

async function resolveVersionBase(projectPath: string, baseDirectory: string) {
  if (!isSafeRelativePath(baseDirectory, true)) return null;

  const projectRoot = path.resolve(projectPath);
  const basePath = path.resolve(projectRoot, baseDirectory);
  if (!isContainedPath(projectRoot, basePath)) return null;

  try {
    const [projectCanonicalPath, baseCanonicalPath, baseStat] = await Promise.all([
      realpath(projectRoot),
      realpath(basePath),
      lstat(basePath),
    ]);
    if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) return null;
    if (!isContainedPath(projectCanonicalPath, baseCanonicalPath)) return null;
    return { basePath, baseCanonicalPath };
  } catch {
    return null;
  }
}

async function regularNonSymlinkFile(filePath: string) {
  try {
    const fileStat = await lstat(filePath);
    return !fileStat.isSymbolicLink() && fileStat.isFile() ? fileStat : null;
  } catch {
    return null;
  }
}

type VersionInventory = Record<CleaningBundleFileName, ForeignTradeArtifactFile[]>;

function emptyVersionInventory(): VersionInventory {
  return {
    "cleaned-leads.csv": [],
    "report.md": [],
    "manifest.json": [],
  };
}

async function scanVersionInventory(
  projectPath: string,
  baseDirectory: string,
  onScan?: (basePath: string) => void,
) {
  const inventory = emptyVersionInventory();
  const resolvedBase = await resolveVersionBase(projectPath, baseDirectory);
  if (!resolvedBase) return inventory;

  let entries;
  try {
    onScan?.(resolvedBase.basePath);
    entries = await readdir(resolvedBase.basePath, { withFileTypes: true });
  } catch {
    return inventory;
  }

  const versions = await Promise.all(
    entries.map(async (entry) => {
      if (!entry.isDirectory() || !VERSION_DIRECTORY_PATTERN.test(entry.name)) return null;

      const versionPath = path.join(resolvedBase.basePath, entry.name);
      try {
        const [versionStat, versionCanonicalPath] = await Promise.all([
          lstat(versionPath),
          realpath(versionPath),
        ]);
        if (versionStat.isSymbolicLink() || !versionStat.isDirectory()) return null;
        if (!isContainedPath(resolvedBase.baseCanonicalPath, versionCanonicalPath)) return null;
      } catch {
        return null;
      }

      const bundleStats = await Promise.all(
        CLEANING_BUNDLE_FILES.map((bundleFileName) =>
          regularNonSymlinkFile(path.join(versionPath, bundleFileName)),
        ),
      );
      if (bundleStats.some((fileStat) => fileStat === null)) return null;

      return CLEANING_BUNDLE_FILES.map((fileName, index) => {
        const fileStat = bundleStats[index];
        if (!fileStat) return null;
        const fullPath = path.join(versionPath, fileName);
        return {
          name: fileName,
          relativePath: path.relative(projectPath, fullPath).split(path.sep).join("/"),
          modifiedAt: fileStat.mtimeMs,
          size: fileStat.size,
        };
      }).filter((file): file is NonNullable<typeof file> => file !== null);
    }),
  );

  for (const version of versions) {
    if (!version) continue;
    for (const file of version) {
      inventory[file.name].push(file);
    }
  }
  return inventory;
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
  const directoryAvailability = new Map<string, Promise<boolean>>();
  const versionInventories = new Map<string, Promise<VersionInventory>>();

  function directoryIsAvailable(directoryPath: string) {
    const cacheKey = path.resolve(directoryPath);
    let availability = directoryAvailability.get(cacheKey);
    if (!availability) {
      availability = isDirectory(directoryPath);
      directoryAvailability.set(cacheKey, availability);
    }
    return availability;
  }

  function versionInventory(projectPath: string, baseDirectory: string) {
    const cacheKey = JSON.stringify([path.resolve(projectPath), baseDirectory]);
    let inventory = versionInventories.get(cacheKey);
    if (!inventory) {
      inventory = scanVersionInventory(
        projectPath,
        baseDirectory,
        options.onVersionInventoryScan,
      );
      versionInventories.set(cacheKey, inventory);
    }
    return inventory;
  }

  return Promise.all(
    artifacts.map(async (artifact) => {
      const projectPath = resolveProjectPath(artifact.ownerModule, projectPathByOwnerModule);
      const expectedDirectory = artifact.discovery?.kind === "versioned-file"
        ? artifact.discovery.baseDirectory
        : expectedDirectoryFromPattern(artifact.expectedPathPattern);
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

      if (!projectPath || !(await directoryIsAvailable(projectPath))) {
        return {
          ...base,
          status: "missing-project",
          recentFiles: [],
          message: buildMessage("missing-project", 0),
        };
      }

      if (
        artifact.discovery?.kind === "versioned-file" &&
        (!isSafeRelativePath(artifact.discovery.baseDirectory, true) ||
          !isSafeRelativePath(artifact.discovery.fileName, false))
      ) {
        return {
          ...base,
          status: "missing-directory",
          recentFiles: [],
          message: buildMessage("missing-directory", 0),
        };
      }

      const directoryPath = path.join(projectPath, expectedDirectory);
      if (!(await directoryIsAvailable(directoryPath))) {
        return {
          ...base,
          status: "missing-directory",
          recentFiles: [],
          message: buildMessage("missing-directory", 0),
        };
      }

      let recentFiles: ForeignTradeArtifactFile[];
      if (artifact.discovery?.kind === "versioned-file") {
        const inventory = await versionInventory(projectPath, artifact.discovery.baseDirectory);
        recentFiles = [...inventory[artifact.discovery.fileName]]
          .sort(compareRecentFiles)
          .slice(0, 5);
      } else {
        recentFiles = await listRecentFiles(
          projectPath,
          expectedDirectory,
          artifact.expectedPathPattern,
        );
      }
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
