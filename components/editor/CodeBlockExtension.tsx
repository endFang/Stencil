import React, { useEffect, useRef, useState } from 'react';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {
  NodeViewContent,
  NodeViewProps,
  NodeViewWrapper,
  ReactNodeViewRenderer,
} from '@tiptap/react';
import { common, createLowlight } from 'lowlight';
import { Check, Copy } from 'lucide-react';

export const codeLowlight = createLowlight(common);

const LANGUAGE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '', label: 'Plain text' },
  { value: 'bash', label: 'Bash' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'css', label: 'CSS' },
  { value: 'diff', label: 'Diff' },
  { value: 'go', label: 'Go' },
  { value: 'xml', label: 'HTML / XML' },
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'php', label: 'PHP' },
  { value: 'python', label: 'Python' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'scss', label: 'SCSS' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'yaml', label: 'YAML' },
];

const CodeBlockView: React.FC<NodeViewProps> = ({ node, updateAttributes }) => {
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const hasCurrentInOptions =
    !language || LANGUAGE_OPTIONS.some((option) => option.value === language);

  const handleCopy = async () => {
    const code = node.textContent;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const helper = document.createElement('textarea');
        helper.value = code;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        document.execCommand('copy');
        document.body.removeChild(helper);
      }
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1500);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  };

  return (
    <NodeViewWrapper className="w0-code-block">
      <div className="w0-code-header" contentEditable={false}>
        <select
          className="w0-code-lang"
          aria-label="Code language"
          value={language}
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
        >
          {!hasCurrentInOptions && <option value={language}>{language}</option>}
          {LANGUAGE_OPTIONS.map((option) => (
            <option key={option.value || 'plain'} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          className={`w0-code-copy ${copied ? 'is-copied' : ''}`}
          onClick={() => void handleCopy()}
          aria-label={copied ? 'Copied' : 'Copy code'}
          title={copied ? 'Copied' : 'Copy code'}
        >
          {copied ? (
            <>
              <Check size={13} strokeWidth={2.2} />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy size={13} strokeWidth={1.8} />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="w0-code-pre">
        <NodeViewContent as={'code' as 'div'} />
      </pre>
    </NodeViewWrapper>
  );
};

export const CodeBlockExtension = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView);
  },
}).configure({
  lowlight: codeLowlight,
});
