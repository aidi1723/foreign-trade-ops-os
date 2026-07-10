import { lstat, realpath } from "node:fs/promises";
import path from "node:path";

import { foreignTradeProjects } from "@/lib/foreign-trade-workflows";
import { ForeignTradeCleaningError } from "@/lib/server/foreign-trade-cleaning-error";

const UNSAFE_PATH_MESSAGE = "The requested local file is not safe to inspect";

export function defaultForeignTradeAllowedRoots() {
  return Array.from(new Set(foreignTradeProjects.map((project) => project.localPath)));
}

function isWithin(root: string, candidate: string) {
  const relative = path.relative(root, candidate);
  return relative === "" || (
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

async function hasOnlyNonSymlinkComponents(root: string, filePath: string) {
  const relative = path.relative(root, filePath);
  const components = relative === "" ? [] : relative.split(path.sep);
  let currentPath = root;

  const rootStat = await lstat(currentPath);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) return false;

  for (const component of components) {
    currentPath = path.join(currentPath, component);
    if ((await lstat(currentPath)).isSymbolicLink()) return false;
  }

  return true;
}

export async function resolveSafeForeignTradeLocalFile(
  filePath: string,
  allowedRoots = defaultForeignTradeAllowedRoots(),
): Promise<string> {
  const resolvedFilePath = path.resolve(filePath);

  for (const root of allowedRoots) {
    const resolvedRoot = path.resolve(root);
    if (!isWithin(resolvedRoot, resolvedFilePath)) continue;

    try {
      if (!(await hasOnlyNonSymlinkComponents(resolvedRoot, resolvedFilePath))) continue;

      const [canonicalRoot, canonicalFilePath] = await Promise.all([
        realpath(resolvedRoot),
        realpath(resolvedFilePath),
      ]);
      const fileStat = await lstat(canonicalFilePath);
      if (fileStat.isFile() && isWithin(canonicalRoot, canonicalFilePath)) {
        return canonicalFilePath;
      }
    } catch {
      // A missing or unreadable root/path cannot authorize local-file access.
    }
  }

  throw new ForeignTradeCleaningError("UNSAFE_PATH", UNSAFE_PATH_MESSAGE);
}
