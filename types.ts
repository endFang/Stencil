import type { SupportedExtension } from './utils/workspace/types';

export interface PastedRange {
  start: number;
  end: number;
}

export type EditorMode = 'wysiwyg' | 'source';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

export interface ActiveWorkspaceFile {
  path: string;
  name: string;
  title: string;
  extension: SupportedExtension;
  content: string;
  updatedAt: number;
  reloadVersion: number;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  focusMode: boolean;
  typewriterMode: boolean; // Keeps cursor centered vertically while typing
  styleCheck: boolean;
  editorMode: EditorMode;
  showSidebar: boolean;
  highlightPastedText: boolean;
}
