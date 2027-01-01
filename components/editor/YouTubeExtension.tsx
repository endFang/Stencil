import React, { useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { Check, ExternalLink, Link2, Pencil, Trash2, X } from 'lucide-react';
import { parseYouTubeUrl } from '../../utils/assetUtils';

const STANDALONE_IMAGE_YOUTUBE_LINE = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)[ \t]*(?:\r?\n|$)/;
const STANDALONE_URL_LINE = /^<?(https?:\/\/[^\s<>]+)>?[ \t]*(?:\r?\n|$)/;

const YouTubeEmbedView: React.FC<NodeViewProps> = ({
  node,
  selected,
  updateAttributes,
  deleteNode,
  editor,
  getPos,
}) => {
  const rawSrc = typeof node.attrs.src === 'string' ? node.attrs.src : '';
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : '';
  const parsed = parseYouTubeUrl(rawSrc);

  const [isEditing, setIsEditing] = useState(false);
  const [draftUrl, setDraftUrl] = useState(rawSrc);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startEdit = () => {
    setDraftUrl(rawSrc);
    setErrorMsg(null);
    setIsEditing(true);
  };

  const commitEdit = () => {
    const next = parseYouTubeUrl(draftUrl);
    if (!next) {
      setErrorMsg('Please enter a valid YouTube URL.');
      return;
    }
    updateAttributes({
      src: next.canonicalUrl,
      videoId: next.videoId,
      startSeconds: next.startSeconds ?? null,
    });
    setIsEditing(false);
    setErrorMsg(null);
  };

  const convertToPlainLink = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number' || !rawSrc) return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: pos, to: pos + node.nodeSize })
      .insertContentAt(pos, {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: rawSrc,
            marks: [{ type: 'link', attrs: { href: rawSrc } }],
          },
        ],
      })
      .run();
  };

  return (
    <NodeViewWrapper
      className={`w0-youtube-card ${selected ? 'is-selected' : ''}`}
      data-type="youtube"
      contentEditable={false}
    >
      <div className="w0-youtube-toolbar">
        <span className="w0-youtube-label" title={title || rawSrc}>
          {title ? `YouTube · ${title}` : 'YouTube'}
        </span>
        <div className="w0-youtube-actions">
          <button
            type="button"
            className="w0-youtube-btn"
            onClick={startEdit}
            aria-label="Edit YouTube URL"
            title="Edit URL"
          >
            <Pencil size={13} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="w0-youtube-btn"
            onClick={convertToPlainLink}
            aria-label="Convert to plain link"
            title="Convert to link"
          >
            <Link2 size={13} strokeWidth={1.8} />
          </button>
          {parsed && (
            <button
              type="button"
              className="w0-youtube-btn"
              onClick={() => window.open(parsed.canonicalUrl, '_blank', 'noopener,noreferrer')}
              aria-label="Open on YouTube"
              title="Open in browser"
            >
              <ExternalLink size={13} strokeWidth={1.8} />
            </button>
          )}
          <button
            type="button"
            className="w0-youtube-btn w0-youtube-btn-danger"
            onClick={deleteNode}
            aria-label="Remove video"
            title="Remove"
          >
            <Trash2 size={13} strokeWidth={1.8} />
          </button>
        </div>
      </div>

      {isEditing && (
        <div className="w0-youtube-editor">
          <input
            type="url"
            value={draftUrl}
            onChange={(e) => {
              setDraftUrl(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitEdit();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setIsEditing(false);
              }
            }}
            placeholder="https://www.youtube.com/watch?v=..."
            aria-label="YouTube URL"
            className="w0-youtube-input"
            autoFocus
          />
          <button
            type="button"
            className="w0-youtube-btn"
            onClick={commitEdit}
            aria-label="Save YouTube URL"
          >
            <Check size={14} strokeWidth={2} />
          </button>
          <button
            type="button"
            className="w0-youtube-btn"
            onClick={() => setIsEditing(false)}
            aria-label="Cancel editing YouTube URL"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>
      )}
      {errorMsg && <div className="w0-youtube-error">{errorMsg}</div>}

      {parsed ? (
        <div className="w0-youtube-frame-wrap">
          <iframe
            src={parsed.embedUrl}
            title={title || `YouTube video ${parsed.videoId}`}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            loading="lazy"
            referrerPolicy="origin"
            className="w0-youtube-frame"
          />
        </div>
      ) : (
        <div className="w0-youtube-fallback">{rawSrc || 'Invalid YouTube URL'}</div>
      )}
    </NodeViewWrapper>
  );
};

export const YouTubeExtension = Node.create({
  name: 'youtube',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      title: { default: '' },
      syntax: { default: 'url' },
      videoId: { default: '' },
      startSeconds: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-type="youtube"]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'youtube' })];
  },

  addNodeView() {
    return ReactNodeViewRenderer(YouTubeEmbedView);
  },

  markdownTokenName: 'youtube',
  markdownTokenizer: {
    name: 'youtube',
    level: 'block',
    start(src) {
      const idx = src.search(/^(?:!\[[^\]]*\]\(https?:\/\/|<?https?:\/\/)/m);
      return idx === -1 ? -1 : idx;
    },
    tokenize(src) {
      const imageMatch = STANDALONE_IMAGE_YOUTUBE_LINE.exec(src);
      if (imageMatch) {
        const parsed = parseYouTubeUrl(imageMatch[2]);
        if (parsed) {
          return {
            type: 'youtube',
            raw: imageMatch[0],
            src: parsed.canonicalUrl,
            title: imageMatch[1],
            syntax: 'image',
            videoId: parsed.videoId,
            startSeconds: parsed.startSeconds ?? null,
          };
        }
      }

      const urlMatch = STANDALONE_URL_LINE.exec(src);
      if (!urlMatch) return undefined;
      const parsed = parseYouTubeUrl(urlMatch[1]);
      if (!parsed) return undefined;
      return {
        type: 'youtube',
        raw: urlMatch[0],
        src: parsed.canonicalUrl,
        title: '',
        syntax: 'url',
        videoId: parsed.videoId,
        startSeconds: parsed.startSeconds ?? null,
      };
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('youtube', {
      src: typeof token.src === 'string' ? token.src : '',
      title: typeof token.title === 'string' ? token.title : '',
      syntax: token.syntax === 'image' ? 'image' : 'url',
      videoId: typeof token.videoId === 'string' ? token.videoId : '',
      startSeconds: typeof token.startSeconds === 'number' ? token.startSeconds : null,
    });
  },

  renderMarkdown(node) {
    const src = typeof node.attrs?.src === 'string' ? node.attrs.src.trim() : '';
    if (!src) return '';
    if (node.attrs?.syntax === 'image') {
      const title = typeof node.attrs?.title === 'string' ? node.attrs.title : '';
      return `![${title}](${src})`;
    }
    return src;
  },
});
