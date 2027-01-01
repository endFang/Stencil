import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ensureDocumentFilename,
  getBaseName,
  getParentPath,
  getSupportedExtension,
  isIgnoredEntry,
  joinRelativePath,
  normalizeRelativePath,
  sortWorkspaceNodes,
  stripDocumentExtension,
  validateEntryName,
} from '../utils/workspace/pathUtils';
import {
  WorkspaceFileNode,
  WorkspaceFolderNode,
  WorkspaceNode,
  WriteFileResult,
} from '../utils/workspace/types';

export type TrashItemFn = (fullPath: string) => Promise<void>;

export function resolveSafePath(rootDir: string, relativePath: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const clean = normalizeRelativePath(relativePath);
  if (!clean) {
    return resolvedRoot;
  }

  const segments = clean.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    throw new Error('路径无效，禁止访问工作区之外的目录');
  }

  const resolvedTarget = path.resolve(resolvedRoot, ...segments);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('路径越界，禁止访问工作区之外的目录');
  }

  return resolvedTarget;
}

async function scanDirectory(rootDir: string, relativeDir: string): Promise<WorkspaceNode[]> {
  const fullDir = resolveSafePath(rootDir, relativeDir);
  const entries = await fs.readdir(fullDir, { withFileTypes: true });
  const nodes: WorkspaceNode[] = [];

  for (const entry of entries) {
    if (isIgnoredEntry(entry.name)) continue;
    // Skip symbolic links to avoid infinite loops or escaping the workspace root.
    if (entry.isSymbolicLink()) continue;

    const entryRelativePath = joinRelativePath(relativeDir, entry.name);

    if (entry.isDirectory()) {
      const children = await scanDirectory(rootDir, entryRelativePath);
      const folderNode: WorkspaceFolderNode = {
        kind: 'directory',
        path: entryRelativePath,
        name: entry.name,
        parentPath: relativeDir,
        children,
      };
      nodes.push(folderNode);
    } else if (entry.isFile()) {
      const extension = getSupportedExtension(entry.name);
      if (!extension) continue;
      const fullFilePath = path.join(fullDir, entry.name);
      const stat = await fs.stat(fullFilePath);
      const fileNode: WorkspaceFileNode = {
        kind: 'file',
        path: entryRelativePath,
        name: entry.name,
        title: stripDocumentExtension(entry.name),
        extension,
        parentPath: relativeDir,
        updatedAt: stat.mtimeMs,
      };
      nodes.push(fileNode);
    }
  }

  return sortWorkspaceNodes(nodes);
}

export async function listWorkspaceTree(rootDir: string): Promise<WorkspaceNode[]> {
  return scanDirectory(rootDir, '');
}

export async function readWorkspaceFile(
  rootDir: string,
  relativePath: string,
): Promise<{ content: string; updatedAt: number }> {
  const fullPath = resolveSafePath(rootDir, relativePath);
  const [content, stat] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
  return { content, updatedAt: stat.mtimeMs };
}

export async function writeWorkspaceFile(
  rootDir: string,
  relativePath: string,
  content: string,
  options?: { expectedUpdatedAt?: number; force?: boolean },
): Promise<WriteFileResult> {
  try {
    const fullPath = resolveSafePath(rootDir, relativePath);
    if (options?.expectedUpdatedAt !== undefined && !options.force) {
      try {
        const currentStat = await fs.stat(fullPath);
        if (Math.abs(currentStat.mtimeMs - options.expectedUpdatedAt) > 0.5) {
          return {
            ok: false,
            reason: 'conflict',
            diskUpdatedAt: currentStat.mtimeMs,
          };
        }
      } catch (statError) {
        const code = (statError as NodeJS.ErrnoException)?.code;
        if (code === 'ENOENT') {
          return { ok: false, reason: 'not_found' };
        }
        throw statError;
      }
    }

    await fs.writeFile(fullPath, content, 'utf8');
    const nextStat = await fs.stat(fullPath);
    return { ok: true, updatedAt: nextStat.mtimeMs };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      return { ok: false, reason: 'not_found' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, reason: 'permission' };
    }
    return {
      ok: false,
      reason: 'unknown',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function createWorkspaceFile(
  rootDir: string,
  parentPath: string,
  rawFilename: string,
  initialContent = '',
): Promise<WorkspaceFileNode> {
  const error = validateEntryName(rawFilename);
  if (error) throw new Error(error);

  const filename = ensureDocumentFilename(rawFilename, '.md');
  const finalError = validateEntryName(filename);
  if (finalError) throw new Error(finalError);

  const cleanParent = normalizeRelativePath(parentPath);
  const relativePath = joinRelativePath(cleanParent, filename);
  const fullPath = resolveSafePath(rootDir, relativePath);

  try {
    await fs.writeFile(fullPath, initialContent, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
      throw new Error(`文件「${filename}」已存在`);
    }
    throw err;
  }

  const stat = await fs.stat(fullPath);
  const extension = getSupportedExtension(filename) ?? '.md';
  return {
    kind: 'file',
    path: relativePath,
    name: filename,
    title: stripDocumentExtension(filename),
    extension,
    parentPath: cleanParent,
    updatedAt: stat.mtimeMs,
  };
}

export async function createWorkspaceFolder(
  rootDir: string,
  parentPath: string,
  rawFolderName: string,
): Promise<WorkspaceFolderNode> {
  const folderName = rawFolderName.trim();
  const error = validateEntryName(folderName);
  if (error) throw new Error(error);

  const cleanParent = normalizeRelativePath(parentPath);
  const relativePath = joinRelativePath(cleanParent, folderName);
  const fullPath = resolveSafePath(rootDir, relativePath);

  try {
    await fs.mkdir(fullPath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'EEXIST') {
      throw new Error(`文件夹「${folderName}」已存在`);
    }
    throw err;
  }

  return {
    kind: 'directory',
    path: relativePath,
    name: folderName,
    parentPath: cleanParent,
    children: [],
  };
}

export async function renameWorkspaceEntry(
  rootDir: string,
  relativePath: string,
  kind: 'file' | 'directory',
  rawNewName: string,
): Promise<string> {
  const cleanOldPath = normalizeRelativePath(relativePath);
  if (!cleanOldPath) {
    throw new Error('不能重命名根目录');
  }

  const oldName = getBaseName(cleanOldPath);
  const parentPath = getParentPath(cleanOldPath);

  const baseError = validateEntryName(rawNewName);
  if (baseError) throw new Error(baseError);

  const finalName =
    kind === 'file'
      ? ensureDocumentFilename(rawNewName, getSupportedExtension(oldName) ?? '.md')
      : rawNewName.trim();

  const finalError = validateEntryName(finalName);
  if (finalError) throw new Error(finalError);

  if (finalName === oldName) {
    return cleanOldPath;
  }

  const nextRelativePath = joinRelativePath(parentPath, finalName);
  const oldFullPath = resolveSafePath(rootDir, cleanOldPath);
  const newFullPath = resolveSafePath(rootDir, nextRelativePath);

  const isCaseOnlyRename = finalName.toLowerCase() === oldName.toLowerCase();
  if (!isCaseOnlyRename) {
    let targetExists = false;
    try {
      await fs.access(newFullPath);
      targetExists = true;
    } catch {
      targetExists = false;
    }
    if (targetExists) {
      throw new Error(`「${finalName}」已存在，请换一个名称`);
    }
  }

  await fs.rename(oldFullPath, newFullPath);
  return nextRelativePath;
}

export async function trashWorkspaceEntry(
  rootDir: string,
  relativePath: string,
  trashItem: TrashItemFn,
): Promise<void> {
  const cleanPath = normalizeRelativePath(relativePath);
  if (!cleanPath) {
    throw new Error('不能删除工作区根目录');
  }
  const fullPath = resolveSafePath(rootDir, cleanPath);
  await trashItem(fullPath);
}
