import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Placeholder } from '@tiptap/extensions';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { normalizeMarkdownForNestedLists, splitFrontmatter } from '../utils/markdownUtils';
import { createScrollSpring, ScrollSpringHandle } from '../utils/springPhysics';
import { isSupportedImageExtension, parseYouTubeUrl } from '../utils/assetUtils';
import {
  EditorScrollSnapshot,
  findBestBlockIndexForAnchor,
  normalizePlainTextForAnchor,
} from '../utils/scrollSync';
import { createWorkspaceImageExtension } from './editor/WorkspaceImageExtension';
import { YouTubeExtension } from './editor/YouTubeExtension';
import { BlockMath, InlineMath } from './editor/MathExtensions';
import { CodeBlockExtension } from './editor/CodeBlockExtension';

interface WysiwygEditorProps {
  content: string;
  onChange: (content: string) => void;
  onTyping: () => void;
  focusMode: boolean;
  typewriterMode: boolean;
  activeFilePath?: string | null;
  onInsertImageAsset?: (file: File) => Promise<string | null>;
  initialScrollSnapshot?: EditorScrollSnapshot | null;
  scrollCaptureRef?: React.MutableRefObject<(() => EditorScrollSnapshot | null) | null>;
}

const focusBlockPluginKey = new PluginKey('focusBlock');

const FocusBlockExtension = Extension.create({
  name: 'focusBlock',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: focusBlockPluginKey,
        props: {
          decorations(state) {
            const { $from } = state.selection;
            if ($from.depth < 1) return DecorationSet.empty;
            const from = $from.before(1);
            const to = $from.after(1);
            return DecorationSet.create(state.doc, [
              Decoration.node(from, to, { class: 'is-focused-block' }),
            ]);
          },
        },
      }),
    ];
  },
});

const FrontmatterDocument = Node.create({
  name: 'doc',
  topNode: true,
  content: 'frontmatter? block+',
  renderMarkdown: (node, h) => {
    if (!node.content) return '';
    return h.renderChildren(node.content, '\n\n');
  },
});

const Frontmatter = Node.create({
  name: 'frontmatter',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,
  isolating: true,
  parseHTML() {
    return [
      {
        tag: 'pre[data-type="frontmatter"]',
        preserveWhitespace: 'full',
        priority: 60,
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'pre',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'frontmatter',
        class: 'w0-frontmatter',
      }),
      0,
    ];
  },
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { empty, $anchor } = this.editor.state.selection;
        if (!empty || $anchor.parent.type.name !== this.name) return false;
        if ($anchor.parent.textContent.length === 0) {
          return this.editor.commands.deleteNode(this.name);
        }
        return false;
      },
    };
  },
  markdownTokenName: 'frontmatter',
  markdownTokenizer: {
    name: 'frontmatter',
    level: 'block',
    start: () => -1,
    tokenize(src, tokens) {
      if (tokens.length > 0 || !('links' in tokens)) return undefined;
      const parsed = splitFrontmatter(src);
      if (!parsed) return undefined;
      return {
        type: 'frontmatter',
        raw: parsed.raw,
        text: parsed.frontmatter,
      };
    },
  },
  parseMarkdown(token, helpers) {
    return helpers.createNode(
      'frontmatter',
      undefined,
      token.text ? [helpers.createTextNode(token.text)] : [],
    );
  },
  renderMarkdown(node, h) {
    const text = node.content ? h.renderChildren(node.content) : '';
    if (!text.trim()) return '';
    return `---\n${text}\n---`;
  },
});

export interface MarkdownExtensionOptions {
  getActiveFilePath?: () => string | null;
}

export function createMarkdownExtensions(options?: MarkdownExtensionOptions) {
  return [
    FrontmatterDocument,
    Frontmatter,
    StarterKit.configure({
      document: false,
      codeBlock: false,
      link: {
        openOnClick: false,
      },
    }),
    CodeBlockExtension,
    Markdown,
    createWorkspaceImageExtension(options?.getActiveFilePath ?? (() => null)),
    InlineMath,
    BlockMath,
    YouTubeExtension,
    Placeholder.configure({
      placeholder: 'Start writing...',
    }),
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    TableKit,
    FocusBlockExtension,
  ];
}

function extractImageFiles(fileList: FileList | null | undefined): File[] {
  if (!fileList || fileList.length === 0) return [];
  return Array.from(fileList).filter(
    (file) => file.type.startsWith('image/') || isSupportedImageExtension(file.name),
  );
}

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  content,
  onChange,
  onTyping,
  focusMode,
  typewriterMode,
  activeFilePath = null,
  onInsertImageAsset,
  initialScrollSnapshot = null,
  scrollCaptureRef,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollSpringRef = useRef<ScrollSpringHandle | null>(null);
  const initialContentRef = useRef(normalizeMarkdownForNestedLists(content));
  const lastEmittedMarkdownRef = useRef(content);
  const hasUserEditedRef = useRef(false);
  const compositionBaselineRef = useRef<string | null>(null);
  const initialScrollSnapshotRef = useRef<EditorScrollSnapshot | null>(initialScrollSnapshot);
  const userInteractedScrollRef = useRef(false);
  const prevTypewriterModeRef = useRef(typewriterMode);

  const onChangeRef = useRef(onChange);
  const onTypingRef = useRef(onTyping);
  const typewriterModeRef = useRef(typewriterMode);
  const activeFilePathRef = useRef<string | null>(activeFilePath);
  const onInsertImageAssetRef = useRef(onInsertImageAsset);
  const editorRef = useRef<ReturnType<typeof useEditor>>(null);

  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    onTypingRef.current = onTyping;
    typewriterModeRef.current = typewriterMode;
    activeFilePathRef.current = activeFilePath;
    onInsertImageAssetRef.current = onInsertImageAsset;
  }, [onChange, onTyping, typewriterMode, activeFilePath, onInsertImageAsset]);

  const extensions = useMemo(
    () => createMarkdownExtensions({ getActiveFilePath: () => activeFilePathRef.current }),
    [],
  );

  useEffect(() => {
    const spring = createScrollSpring(() => scrollContainerRef.current, {
      dampingRatio: 0.88,
      response: 0.34,
    });
    scrollSpringRef.current = spring;
    return () => {
      spring.destroy();
      scrollSpringRef.current = null;
    };
  }, []);

  const centerCaretForEditor = useCallback(
    (targetEditor: ReturnType<typeof useEditor>, immediate = false) => {
      if (!targetEditor || targetEditor.isDestroyed || !scrollContainerRef.current) return;
      const { selection } = targetEditor.state;
      // Never fight the user while dragging a range selection.
      if (!selection.empty) return;

      const container = scrollContainerRef.current;
      if (container.clientHeight === 0) return;

      try {
        const coords = targetEditor.view.coordsAtPos(selection.from);
        const containerRect = container.getBoundingClientRect();
        const caretCenter = coords.top - containerRect.top + (coords.bottom - coords.top) / 2;
        const targetCenter = container.clientHeight / 2;
        const delta = caretCenter - targetCenter;

        if (Math.abs(delta) > 1) {
          const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
          const targetScrollTop = Math.max(0, Math.min(container.scrollTop + delta, maxScroll));
          if (scrollSpringRef.current) {
            scrollSpringRef.current.scrollTo(targetScrollTop, { immediate });
          } else {
            container.scrollTop = targetScrollTop;
          }
        }
      } catch {
        // Non-layout environments (such as jsdom) do not provide DOM geometry for coordsAtPos.
      }
    },
    [],
  );

  // Immediately yield typewriter spring when the user manually scrolls with wheel or touch
  const handleManualScrollInterrupt = useCallback(() => {
    userInteractedScrollRef.current = true;
    scrollSpringRef.current?.interrupt();
  }, []);

  const insertImageFiles = useCallback(async (files: File[], dropPos?: number) => {
    const handler = onInsertImageAssetRef.current;
    if (!handler || files.length === 0) return;

    let positioned = false;
    for (const file of files) {
      try {
        const relativePath = await handler(file);
        const currentEditor = editorRef.current;
        if (!relativePath || !currentEditor || currentEditor.isDestroyed) continue;

        const alt = file.name ? file.name.replace(/\.[^.]+$/, '') : '';
        const chain = currentEditor.chain().focus();
        if (!positioned && typeof dropPos === 'number') {
          chain.setTextSelection(dropPos);
          positioned = true;
        }
        chain.setImage({ src: relativePath, alt }).run();
        onTypingRef.current();
      } catch (error) {
        console.error('Failed to insert image asset:', error);
      }
    }
  }, []);

  const editor = useEditor({
    extensions,
    content: initialContentRef.current,
    contentType: 'markdown',
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Editor',
        spellcheck: 'false',
        class:
          'w0-prose prose prose-lg dark:prose-invert prose-headings:font-display prose-p:font-sans prose-a:text-[#0071e3] dark:prose-a:text-[#409cff] max-w-none prose-code:before:content-none prose-code:after:content-none [&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none',
      },
      handlePaste(view, event) {
        const imageFiles = extractImageFiles(event.clipboardData?.files);
        if (imageFiles.length > 0 && onInsertImageAssetRef.current) {
          event.preventDefault();
          void insertImageFiles(imageFiles);
          return true;
        }

        const plainText = event.clipboardData?.getData('text/plain')?.trim() ?? '';
        if (plainText && !/[\r\n]/.test(plainText)) {
          const imageYtMatch = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(plainText);
          const candidateUrl = imageYtMatch ? imageYtMatch[2] : plainText;
          const parsed = parseYouTubeUrl(candidateUrl);
          if (parsed) {
            const { $from, $to } = view.state.selection;
            const inEmptyParagraph =
              $from.sameParent($to) &&
              $from.parent.type.name === 'paragraph' &&
              $from.parent.textContent.trim() === '';
            const currentEditor = editorRef.current;
            if (inEmptyParagraph && currentEditor && !currentEditor.isDestroyed) {
              event.preventDefault();
              currentEditor
                .chain()
                .focus()
                .insertContent({
                  type: 'youtube',
                  attrs: {
                    src: parsed.canonicalUrl,
                    title: imageYtMatch ? imageYtMatch[1] : '',
                    syntax: imageYtMatch ? 'image' : 'url',
                    videoId: parsed.videoId,
                    startSeconds: parsed.startSeconds ?? null,
                  },
                })
                .run();
              return true;
            }
          }
        }
        return false;
      },
      handleDrop(view, event, _slice, moved) {
        if (moved || !onInsertImageAssetRef.current) return false;
        const imageFiles = extractImageFiles(event.dataTransfer?.files);
        if (imageFiles.length === 0) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void insertImageFiles(imageFiles, coords?.pos);
        return true;
      },
    },
    onUpdate({ editor: currentEditor }) {
      hasUserEditedRef.current = true;
      onTypingRef.current();

      // Let IME finish composing before serializing back to Markdown.
      if (currentEditor.view.composing) return;

      const nextMarkdown = currentEditor.getMarkdown();
      if (nextMarkdown !== lastEmittedMarkdownRef.current) {
        lastEmittedMarkdownRef.current = nextMarkdown;
        onChangeRef.current(nextMarkdown);
      }

      if (typewriterModeRef.current) {
        requestAnimationFrame(() => centerCaretForEditor(currentEditor));
      }
    },
    onSelectionUpdate({ editor: currentEditor }) {
      if (typewriterModeRef.current && !currentEditor.view.composing) {
        requestAnimationFrame(() => centerCaretForEditor(currentEditor));
      }
    },
  });

  useLayoutEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  // Expose synchronous scroll snapshot capture before switching to Source mode.
  useLayoutEffect(() => {
    if (!scrollCaptureRef) return;
    scrollCaptureRef.current = () => {
      const container = scrollContainerRef.current;
      if (!container) return null;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      const scrollRatio =
        maxScroll > 0 ? Math.max(0, Math.min(1, container.scrollTop / maxScroll)) : 0;

      if (container.scrollTop <= 2) {
        return { scrollRatio: 0 };
      }

      const dom = editor && !editor.isDestroyed ? editor.view.dom : null;
      if (!dom) {
        return { scrollRatio };
      }

      const containerRect = container.getBoundingClientRect();
      const blocks = Array.from(dom.children) as HTMLElement[];
      if (blocks.length === 0) {
        return { scrollRatio };
      }

      let anchorText: string | undefined;
      let anchorRatio: number | undefined;
      let anchorViewportOffset: number | undefined;
      const denominator = Math.max(1, blocks.length - 1);

      for (let i = 0; i < blocks.length; i += 1) {
        const block = blocks[i];
        const rect = block.getBoundingClientRect();
        if (rect.height === 0 && rect.width === 0) continue;
        if (rect.bottom < containerRect.top + 8) continue;

        const text = normalizePlainTextForAnchor(block.textContent ?? '');
        if (text.length >= 2) {
          anchorText = text;
          anchorRatio = i / denominator;
          anchorViewportOffset = rect.top - containerRect.top;
          break;
        }
      }

      return { scrollRatio, anchorText, anchorRatio, anchorViewportOffset };
    };
    return () => {
      scrollCaptureRef.current = null;
    };
  }, [editor, scrollCaptureRef]);

  // Restore scroll position seamlessly when switching from Markdown Source mode.
  useLayoutEffect(() => {
    const snapshot = initialScrollSnapshotRef.current;
    const container = scrollContainerRef.current;
    if (!snapshot || !container) return;

    const applySnapshot = () => {
      if (userInteractedScrollRef.current || hasUserEditedRef.current) return;
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (snapshot.scrollRatio <= 0 && !snapshot.anchorText) {
        container.scrollTop = 0;
        return;
      }

      const dom = editor && !editor.isDestroyed ? editor.view.dom : null;
      if (dom && snapshot.anchorText) {
        const blocks = Array.from(dom.children) as HTMLElement[];
        const blockTexts = blocks.map((el) => el.textContent ?? '');
        const matchIndex = findBestBlockIndexForAnchor(
          blockTexts,
          snapshot.anchorText,
          snapshot.anchorRatio ?? snapshot.scrollRatio,
        );
        if (matchIndex !== null) {
          const targetEl = blocks[matchIndex];
          const containerRect = container.getBoundingClientRect();
          const targetRect = targetEl.getBoundingClientRect();
          if (targetRect.height > 0 || targetRect.width > 0) {
            const desiredOffset = snapshot.anchorViewportOffset ?? 24;
            const nextScrollTop =
              container.scrollTop + (targetRect.top - containerRect.top) - desiredOffset;
            container.scrollTop = Math.max(0, Math.min(nextScrollTop, maxScroll));
            return;
          }
        }
      }

      container.scrollTop = Math.max(0, Math.min(snapshot.scrollRatio * maxScroll, maxScroll));
    };

    applySnapshot();
    const frameId = requestAnimationFrame(applySnapshot);
    return () => cancelAnimationFrame(frameId);
  }, [editor]);

  // Handle IME composition events cleanly so Chinese typing collapses UI and syncs on commit.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;

    const handleCompositionStart = () => {
      compositionBaselineRef.current = editor.getMarkdown();
      onTypingRef.current();
    };

    const handleCompositionEnd = () => {
      if (editor.isDestroyed) return;
      const baseline = compositionBaselineRef.current;
      compositionBaselineRef.current = null;
      const nextMarkdown = editor.getMarkdown();
      if (baseline !== null && nextMarkdown === baseline) {
        return;
      }
      hasUserEditedRef.current = true;
      if (nextMarkdown !== lastEmittedMarkdownRef.current) {
        lastEmittedMarkdownRef.current = nextMarkdown;
        onChangeRef.current(nextMarkdown);
      }
      if (typewriterModeRef.current) {
        requestAnimationFrame(() => centerCaretForEditor(editor));
      }
    };

    dom.addEventListener('compositionstart', handleCompositionStart);
    dom.addEventListener('compositionend', handleCompositionEnd);
    return () => {
      dom.removeEventListener('compositionstart', handleCompositionStart);
      dom.removeEventListener('compositionend', handleCompositionEnd);
    };
  }, [editor, centerCaretForEditor]);

  // Center immediately when enabling typewriter mode (skip initial mount if restoring scroll position).
  useLayoutEffect(() => {
    const justEnabled = !prevTypewriterModeRef.current && typewriterMode;
    prevTypewriterModeRef.current = typewriterMode;
    if (!typewriterMode || !editor) return;
    if (initialScrollSnapshotRef.current && !justEnabled && !hasUserEditedRef.current) {
      return;
    }
    centerCaretForEditor(editor);
  }, [typewriterMode, editor, centerCaretForEditor]);

  useEffect(() => {
    if (!typewriterMode || !editor) return;
    const handleResize = () => centerCaretForEditor(editor, true);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [typewriterMode, editor, centerCaretForEditor]);

  // Flush any edited Markdown on unmount (e.g. switching to Source mode right after IME commit).
  useEffect(() => {
    return () => {
      if (!editor || editor.isDestroyed || !hasUserEditedRef.current) return;
      const nextMarkdown = editor.getMarkdown();
      if (nextMarkdown !== lastEmittedMarkdownRef.current) {
        lastEmittedMarkdownRef.current = nextMarkdown;
        onChangeRef.current(nextMarkdown);
      }
    };
  }, [editor]);

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === scrollContainerRef.current && editor && !editor.isDestroyed) {
      editor.commands.focus('end');
    }
  };

  return (
    <div
      ref={scrollContainerRef}
      onClick={handleContainerClick}
      onWheel={handleManualScrollInterrupt}
      onTouchStart={handleManualScrollInterrupt}
      className={`wysiwyg-scroll apple-scroll bg-[var(--w0-canvas)] transition-colors ${typewriterMode ? 'wysiwyg-typewriter' : ''}`}
    >
      <div className={`wysiwyg-editor ${focusMode ? 'wysiwyg-focus-mode' : ''}`}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
};
