import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Node, mergeAttributes, nodeInputRule } from '@tiptap/core';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import katex from 'katex';

// Inline math: $...$ without crossing newlines, no leading/trailing space, avoids $$ and currency like $5+$10
const INLINE_MATH_TOKEN_REGEX = /^\$(?!\$)(?!\s)((?:[^$\\\r\n]|\\.)+?)(?<!\s)\$(?!\$|\d)/;
const INLINE_MATH_INPUT_REGEX = /(?:^|[^$\\])\$(?!\$)(?!\s)((?:[^$\\\r\n]|\\.)+?)(?<!\s)\$$/;

// Block math: multiline $$\n...\n$$ or single-line $$...$$ on its own line
const BLOCK_MATH_MULTILINE_REGEX = /^\$\$[ \t]*\r?\n([\s\S]*?)\r?\n\$\$[ \t]*(?:\r?\n|$)/;
const BLOCK_MATH_SINGLELINE_REGEX = /^\$\$([^\r\n]+?)\$\$[ \t]*(?:\r?\n|$)/;
const BLOCK_MATH_INPUT_REGEX = /^\$\$\s$/;

function renderKatexHtml(latex: string, displayMode: boolean): string {
  const trimmed = latex.trim();
  if (!trimmed) return '';
  return katex.renderToString(trimmed, {
    displayMode,
    throwOnError: false,
    strict: 'ignore',
    trust: false,
  });
}

const InlineMathView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
}) => {
  const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : '';
  const [isEditing, setIsEditing] = useState(!latex.trim());
  const [draft, setDraft] = useState(latex);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(latex);
    }
  }, [latex, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const renderedHtml = useMemo(() => renderKatexHtml(latex, false), [latex]);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      deleteNode();
      return;
    }
    updateAttributes({ latex: trimmed });
    setIsEditing(false);
    editor.commands.focus();
  };

  const cancel = () => {
    if (!latex.trim()) {
      deleteNode();
      return;
    }
    setDraft(latex);
    setIsEditing(false);
    editor.commands.focus();
  };

  return (
    <NodeViewWrapper as="span" className="w0-math-inline-wrap" contentEditable={false}>
      {isEditing ? (
        <span className="w0-math-inline-editor">
          <span className="w0-math-delim" aria-hidden="true">
            $
          </span>
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
            size={Math.max(draft.length + 1, 6)}
            aria-label="Inline LaTeX formula"
            className="w0-math-inline-input"
          />
          <span className="w0-math-delim" aria-hidden="true">
            $
          </span>
        </span>
      ) : (
        <button
          type="button"
          className={`w0-math-inline ${selected ? 'is-selected' : ''}`}
          onClick={() => setIsEditing(true)}
          aria-label={`Edit formula: ${latex}`}
          title="Click to edit LaTeX"
        >
          <span dangerouslySetInnerHTML={{ __html: renderedHtml }} />
        </button>
      )}
    </NodeViewWrapper>
  );
};

const BlockMathView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
}) => {
  const latex = typeof node.attrs.latex === 'string' ? node.attrs.latex : '';
  const [isEditing, setIsEditing] = useState(!latex.trim());
  const [draft, setDraft] = useState(latex);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(latex);
    }
  }, [latex, isEditing]);

  useEffect(() => {
    if (isEditing) {
      textareaRef.current?.focus();
    }
  }, [isEditing]);

  const previewHtml = useMemo(
    () => renderKatexHtml(isEditing ? draft : latex, true),
    [isEditing, draft, latex],
  );

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) {
      deleteNode();
      return;
    }
    updateAttributes({ latex: trimmed });
    setIsEditing(false);
    editor.commands.focus();
  };

  const cancel = () => {
    if (!latex.trim()) {
      deleteNode();
      return;
    }
    setDraft(latex);
    setIsEditing(false);
    editor.commands.focus();
  };

  return (
    <NodeViewWrapper
      className={`w0-math-block-wrap ${selected ? 'is-selected' : ''}`}
      data-type="blockMath"
      contentEditable={false}
    >
      {isEditing ? (
        <div className="w0-math-block-editor">
          <div className="w0-math-block-editor-header">
            <span>LaTeX</span>
            <span className="w0-math-block-hint">Ctrl+Enter to save · Esc to cancel</span>
          </div>
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                commit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                cancel();
              }
            }}
            rows={Math.max(2, Math.min(8, draft.split('\n').length + 1))}
            placeholder="E = mc^2"
            aria-label="Block LaTeX formula"
            className="w0-math-block-textarea"
          />
          {previewHtml && (
            <div
              className="w0-math-block-preview"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          )}
        </div>
      ) : (
        <button
          type="button"
          className="w0-math-block"
          onClick={() => setIsEditing(true)}
          aria-label="Edit block formula"
          title="Click to edit LaTeX"
        >
          {previewHtml ? (
            <span dangerouslySetInnerHTML={{ __html: previewHtml }} />
          ) : (
            <span className="w0-math-placeholder">Click to enter LaTeX formula</span>
          )}
        </button>
      )}
    </NodeViewWrapper>
  );
};

export const InlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-type="inlineMath"]',
        getAttrs: (element) => ({
          latex: (element as HTMLElement).getAttribute('data-latex') ?? '',
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'inlineMath',
        'data-latex': HTMLAttributes.latex ?? '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView);
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: INLINE_MATH_INPUT_REGEX,
        type: this.type,
        getAttributes: (match) => ({ latex: match[1].trim() }),
      }),
    ];
  },

  markdownTokenName: 'inlineMath',
  markdownTokenizer: {
    name: 'inlineMath',
    level: 'inline',
    start(src) {
      return src.indexOf('$');
    },
    tokenize(src) {
      const match = INLINE_MATH_TOKEN_REGEX.exec(src);
      if (!match) return undefined;
      return {
        type: 'inlineMath',
        raw: match[0],
        latex: match[1],
      };
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('inlineMath', {
      latex: typeof token.latex === 'string' ? token.latex : '',
    });
  },

  renderMarkdown(node) {
    const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex : '';
    return `$${latex}$`;
  },
});

export const BlockMath = Node.create({
  name: 'blockMath',
  group: 'block',
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      latex: { default: '' },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="blockMath"]',
        getAttrs: (element) => ({
          latex: (element as HTMLElement).getAttribute('data-latex') ?? '',
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'blockMath',
        'data-latex': HTMLAttributes.latex ?? '',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(BlockMathView);
  },

  addInputRules() {
    return [
      nodeInputRule({
        find: BLOCK_MATH_INPUT_REGEX,
        type: this.type,
        getAttributes: () => ({ latex: '' }),
      }),
    ];
  },

  markdownTokenName: 'blockMath',
  markdownTokenizer: {
    name: 'blockMath',
    level: 'block',
    start(src) {
      return src.indexOf('$$');
    },
    tokenize(src) {
      const multi = BLOCK_MATH_MULTILINE_REGEX.exec(src);
      if (multi) {
        return {
          type: 'blockMath',
          raw: multi[0],
          latex: multi[1].trim(),
        };
      }
      const single = BLOCK_MATH_SINGLELINE_REGEX.exec(src);
      if (single) {
        return {
          type: 'blockMath',
          raw: single[0],
          latex: single[1].trim(),
        };
      }
      return undefined;
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('blockMath', {
      latex: typeof token.latex === 'string' ? token.latex : '',
    });
  },

  renderMarkdown(node) {
    const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex.trim() : '';
    return `$$\n${latex}\n$$`;
  },
});
