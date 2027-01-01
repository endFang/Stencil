import { AppSettings } from '../types';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  focusMode: false,
  typewriterMode: false,
  styleCheck: false,
  editorMode: 'wysiwyg',
  showSidebar: true,
  highlightPastedText: true,
};

export interface WorkspaceUiPrefs {
  lastFilePath?: string;
  expandedFolders: string[];
}

export function restoreSettings(saved: unknown): AppSettings {
  const settings = { ...DEFAULT_SETTINGS };
  if (!saved || typeof saved !== 'object') return settings;
  for (const key of Object.keys(settings) as Array<keyof AppSettings>) {
    const value = (saved as Record<string, unknown>)[key];
    if (key === 'theme') {
      if (value === 'light' || value === 'dark') settings.theme = value;
    } else if (key === 'editorMode') {
      if (value === 'wysiwyg' || value === 'source') settings.editorMode = value;
    } else if (typeof value === 'boolean') {
      settings[key] = value;
    }
  }
  return settings;
}

export function restoreWorkspacePrefsMap(saved: unknown): Record<string, WorkspaceUiPrefs> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const result: Record<string, WorkspaceUiPrefs> = {};
  for (const [rootId, entry] of Object.entries(saved as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const raw = entry as { lastFilePath?: unknown; expandedFolders?: unknown };
    const expandedFolders = Array.isArray(raw.expandedFolders)
      ? raw.expandedFolders.filter(
          (item): item is string => typeof item === 'string' && item.length > 0,
        )
      : [];
    const lastFilePath =
      typeof raw.lastFilePath === 'string' && raw.lastFilePath.length > 0
        ? raw.lastFilePath
        : undefined;
    result[rootId] = { lastFilePath, expandedFolders };
  }
  return result;
}
