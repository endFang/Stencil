import { SupportedExtension, WorkspaceFileNode, WorkspaceFolderNode, WorkspaceNode } from './types';

const SUPPORTED_EXTENSIONS: readonly SupportedExtension[] = ['.md', '.markdown', '.txt'];
const IGNORED_NAMES = new Set(['node_modules', 'thumbs.db', 'desktop.ini']);
const INVALID_NAME_CHARS = /[<>:"/\\|?*]/;
const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function normalizeRelativePath(input: string): string {
  const normalized = input.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!normalized || normalized === '.') return '';
  return normalized;
}

export function joinRelativePath(parentPath: string, childName: string): string {
  const cleanParent = normalizeRelativePath(parentPath);
  const cleanChild = normalizeRelativePath(childName);
  if (!cleanParent) return cleanChild;
  if (!cleanChild) return cleanParent;
  return `${cleanParent}/${cleanChild}`;
}

export function getParentPath(relativePath: string): string {
  const clean = normalizeRelativePath(relativePath);
  const lastSlash = clean.lastIndexOf('/');
  return lastSlash === -1 ? '' : clean.slice(0, lastSlash);
}

export function getBaseName(relativePath: string): string {
  const clean = normalizeRelativePath(relativePath);
  const lastSlash = clean.lastIndexOf('/');
  return lastSlash === -1 ? clean : clean.slice(lastSlash + 1);
}

export function isIgnoredEntry(name: string): boolean {
  if (!name || name.startsWith('.')) return true;
  return IGNORED_NAMES.has(name.toLowerCase());
}

export function getSupportedExtension(filename: string): SupportedExtension | null {
  const lower = filename.toLowerCase();
  for (const ext of SUPPORTED_EXTENSIONS) {
    if (lower.endsWith(ext) && filename.length > ext.length) {
      return ext;
    }
  }
  return null;
}

export function isSupportedDocumentFile(filename: string): boolean {
  return getSupportedExtension(filename) !== null;
}

export function stripDocumentExtension(filename: string): string {
  const ext = getSupportedExtension(filename);
  if (!ext) return filename;
  return filename.slice(0, filename.length - ext.length);
}

export function validateEntryName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return '名称不能为空';
  if (trimmed === '.' || trimmed === '..') return '名称不能为 . 或 ..';
  if (trimmed.startsWith('.')) return '名称不能以 . 开头';
  if (trimmed.endsWith('.') || trimmed.endsWith(' ')) return '名称末尾不能包含句点或空格';
  if (INVALID_NAME_CHARS.test(trimmed) || Array.from(trimmed).some((ch) => ch.charCodeAt(0) < 32)) {
    return '名称包含系统不允许的字符（<>:"/\\|?*）';
  }
  if (WINDOWS_RESERVED_NAMES.test(trimmed)) return '名称为系统保留字，请更换其他名称';
  return null;
}

export function ensureDocumentFilename(
  rawName: string,
  fallbackExtension: SupportedExtension = '.md',
): string {
  const trimmed = rawName.trim();
  if (isSupportedDocumentFile(trimmed)) {
    return trimmed;
  }
  return `${trimmed}${fallbackExtension}`;
}

export function getNextUniqueName(
  existingNames: Iterable<string>,
  baseName: string,
  extension = '',
): string {
  const lowered = new Set(Array.from(existingNames, (name) => name.toLowerCase()));
  const firstCandidate = `${baseName}${extension}`;
  if (!lowered.has(firstCandidate.toLowerCase())) {
    return firstCandidate;
  }
  let counter = 1;
  while (counter < 10000) {
    const candidate = `${baseName} ${counter}${extension}`;
    if (!lowered.has(candidate.toLowerCase())) {
      return candidate;
    }
    counter += 1;
  }
  return `${baseName} ${Date.now()}${extension}`;
}

export function sortWorkspaceNodes(nodes: WorkspaceNode[]): WorkspaceNode[] {
  return [...nodes].sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1;
    }
    return collator.compare(a.name, b.name);
  });
}

export function findNodeByPath(nodes: WorkspaceNode[], targetPath: string): WorkspaceNode | null {
  const clean = normalizeRelativePath(targetPath);
  for (const node of nodes) {
    if (node.path === clean) return node;
    if (node.kind === 'directory') {
      const found = findNodeByPath(node.children, clean);
      if (found) return found;
    }
  }
  return null;
}

export function findFirstFile(nodes: WorkspaceNode[]): WorkspaceFileNode | null {
  for (const node of nodes) {
    if (node.kind === 'file') return node;
  }
  for (const node of nodes) {
    if (node.kind === 'directory') {
      const nested = findFirstFile(node.children);
      if (nested) return nested;
    }
  }
  return null;
}

export function getChildNamesAtPath(nodes: WorkspaceNode[], parentPath: string): string[] {
  const clean = normalizeRelativePath(parentPath);
  if (!clean) {
    return nodes.map((node) => node.name);
  }
  const folder = findNodeByPath(nodes, clean);
  if (!folder || folder.kind !== 'directory') return [];
  return folder.children.map((node) => node.name);
}

export function getAncestorPaths(relativePath: string): string[] {
  const clean = normalizeRelativePath(relativePath);
  if (!clean) return [];
  const parts = clean.split('/');
  const ancestors: string[] = [];
  for (let i = 1; i < parts.length; i += 1) {
    ancestors.push(parts.slice(0, i).join('/'));
  }
  return ancestors;
}

export function filterTreeByQuery(nodes: WorkspaceNode[], query: string): WorkspaceNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return nodes;

  const result: WorkspaceNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'file') {
      if (
        node.title.toLowerCase().includes(q) ||
        node.name.toLowerCase().includes(q) ||
        node.path.toLowerCase().includes(q)
      ) {
        result.push(node);
      }
      continue;
    }

    const folderMatches = node.name.toLowerCase().includes(q);
    const filteredChildren = filterTreeByQuery(node.children, query);
    if (folderMatches || filteredChildren.length > 0) {
      const nextFolder: WorkspaceFolderNode = {
        ...node,
        children: folderMatches && filteredChildren.length === 0 ? node.children : filteredChildren,
      };
      result.push(nextFolder);
    }
  }
  return result;
}

export function collectFolderPaths(nodes: WorkspaceNode[]): string[] {
  const paths: string[] = [];
  for (const node of nodes) {
    if (node.kind === 'directory') {
      paths.push(node.path);
      paths.push(...collectFolderPaths(node.children));
    }
  }
  return paths;
}

export function remapPathPrefix(
  candidatePath: string,
  oldPrefix: string,
  newPrefix: string,
): string {
  const cleanCandidate = normalizeRelativePath(candidatePath);
  const cleanOld = normalizeRelativePath(oldPrefix);
  const cleanNew = normalizeRelativePath(newPrefix);
  if (!cleanOld) return cleanCandidate;
  if (cleanCandidate === cleanOld) return cleanNew;
  if (cleanCandidate.startsWith(`${cleanOld}/`)) {
    return `${cleanNew}${cleanCandidate.slice(cleanOld.length)}`;
  }
  return cleanCandidate;
}

export function isPathInsidePrefix(candidatePath: string, prefixPath: string): boolean {
  const cleanCandidate = normalizeRelativePath(candidatePath);
  const cleanPrefix = normalizeRelativePath(prefixPath);
  if (!cleanPrefix) return true;
  return cleanCandidate === cleanPrefix || cleanCandidate.startsWith(`${cleanPrefix}/`);
}
