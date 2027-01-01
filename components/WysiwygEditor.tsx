import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Extension, Node, mergeAttributes } from '@tiptap/core';
import { EditorContent, useEditor } from '@tiptap/react';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { TableKit } from '@tiptap/extension-table';
import { normalizeMarkdownForNestedLists, splitFrontmatter } from '../utils/markdownUtils';
import { createScrollSpring, ScrollSpringHandle } from '../utils/springPhysics';

interface WysiwygEditorProps {
  content: string;
  onChange: (content: string) => void;
  onTyping: () => void;
  focusMode: boolean;
  typewriterMode: boolean;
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

export function createMarkdownExtensions() {
  return [
    FrontmatterDocument,
    Frontmatter,
    StarterKit.configure({
      document: false,
      link: {
        openOnClick: false,
      },
    }),
    Markdown,
    Image.configure({
      inline: true,
    }),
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

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  content,
  onChange,
  onTyping,
  focusMode,
  typewriterMode,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const scrollSpringRef = useRef<ScrollSpringHandle | null>(null);
  const initialContentRef = useRef(normalizeMarkdownForNestedLists(content));
  const lastEmittedMarkdownRef = useRef(content);
  const hasUserEditedRef = useRef(false);
  const compositionBaselineRef = useRef<string | null>(null);

  const onChangeRef = useRef(onChange);
  const onTypingRef = useRef(onTyping);
  const typewriterModeRef = useRef(typewriterMode);

  useLayoutEffect(() => {
    onChangeRef.current = onChange;
    onTypingRef.current = onTyping;
    typewriterModeRef.current = typewriterMode;
  }, [onChange, onTyping, typewriterMode]);

  const extensions = useMemo(() => createMarkdownExtensions(), []);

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
    scrollSpringRef.current?.interrupt();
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

  // Center immediately when enabling typewriter mode or resizing the viewport.
  useLayoutEffect(() => {
    if (!typewriterMode || !editor) return;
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
