import React, { useEffect, useState } from 'react';
import Image from '@tiptap/extension-image';
import { NodeViewProps, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { ImageOff } from 'lucide-react';
import { resolveImageRenderSrc } from '../../utils/assetUtils';

interface WorkspaceImageOptions {
  getActiveFilePath: () => string | null;
}

const WorkspaceImageView: React.FC<NodeViewProps> = ({ node, selected, extension }) => {
  const rawSrc = typeof node.attrs.src === 'string' ? node.attrs.src : '';
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : '';
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : undefined;

  const isDesktop = typeof window !== 'undefined' && Boolean(window.write0Desktop);
  const activeFilePath = (extension.options as WorkspaceImageOptions).getActiveFilePath?.() ?? null;
  const resolvedSrc = resolveImageRenderSrc(rawSrc, activeFilePath, isDesktop);

  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [resolvedSrc]);

  if (!resolvedSrc || loadFailed) {
    return (
      <NodeViewWrapper
        as="span"
        className={`w0-image-wrapper w0-image-broken ${selected ? 'is-selected' : ''}`}
        contentEditable={false}
      >
        <ImageOff size={16} strokeWidth={1.7} aria-hidden="true" />
        <span className="w0-image-broken-text">{alt || rawSrc || 'Image unavailable'}</span>
        {alt && rawSrc && <span className="w0-image-broken-src">{rawSrc}</span>}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`w0-image-wrapper ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      <img
        src={resolvedSrc}
        alt={alt}
        title={title ?? (rawSrc || undefined)}
        draggable={false}
        onError={() => setLoadFailed(true)}
        className="w0-image-img"
      />
    </NodeViewWrapper>
  );
};

export function createWorkspaceImageExtension(getActiveFilePath: () => string | null) {
  return Image.extend<WorkspaceImageOptions>({
    addOptions() {
      return {
        ...this.parent?.(),
        inline: true,
        getActiveFilePath,
      };
    },
    addNodeView() {
      return ReactNodeViewRenderer(WorkspaceImageView);
    },
  });
}
