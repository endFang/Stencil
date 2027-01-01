import { describe, expect, it } from 'vitest';
import {
  isSupportedImageExtension,
  parseYouTubeUrl,
  resolveImageRenderSrc,
  resolveWorkspaceRelativePath,
} from '../utils/assetUtils';

describe('assetUtils', () => {
  it('validates supported image extensions case-insensitively', () => {
    expect(isSupportedImageExtension('photo.PNG')).toBe(true);
    expect(isSupportedImageExtension('diagram.webp')).toBe(true);
    expect(isSupportedImageExtension('vector.svg')).toBe(true);
    expect(isSupportedImageExtension('.png')).toBe(false);
    expect(isSupportedImageExtension('notes.md')).toBe(false);
    expect(isSupportedImageExtension('script.js')).toBe(false);
  });

  it('resolves relative asset paths within the workspace and rejects escapes', () => {
    expect(resolveWorkspaceRelativePath('notes/daily/post.md', 'assets/pic.png')).toBe(
      'notes/daily/assets/pic.png',
    );
    expect(resolveWorkspaceRelativePath('notes/daily/post.md', './assets/my%20pic.png')).toBe(
      'notes/daily/assets/my pic.png',
    );
    expect(resolveWorkspaceRelativePath('notes/daily/post.md', '../shared/cover.jpg')).toBe(
      'notes/shared/cover.jpg',
    );
    expect(resolveWorkspaceRelativePath('notes/daily/post.md', '/root-assets/logo.png')).toBe(
      'root-assets/logo.png',
    );
    expect(resolveWorkspaceRelativePath('notes/post.md', '../../outside.png')).toBeNull();
  });

  it('maps local relative image paths to stencil-asset:// in desktop mode while leaving remote URLs untouched', () => {
    expect(resolveImageRenderSrc('assets/中文 图.png', 'notes/diary.md', true)).toBe(
      'stencil-asset://workspace/notes/assets/%E4%B8%AD%E6%96%87%20%E5%9B%BE.png',
    );
    expect(resolveImageRenderSrc('https://example.com/a.png', 'notes/diary.md', true)).toBe(
      'https://example.com/a.png',
    );
    expect(resolveImageRenderSrc('data:image/png;base64,AAA', 'notes/diary.md', true)).toBe(
      'data:image/png;base64,AAA',
    );
    expect(resolveImageRenderSrc('javascript:alert(1)', 'notes/diary.md', true)).toBe('');
    expect(resolveImageRenderSrc('assets/local.png', 'notes/diary.md', false)).toBe(
      'assets/local.png',
    );
  });

  it('parses standard YouTube URLs and rejects invalid or non-YouTube URLs', () => {
    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      startSeconds: undefined,
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    });

    expect(parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=1m30s')).toEqual({
      videoId: 'dQw4w9WgXcQ',
      startSeconds: 90,
      embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90',
      canonicalUrl: 'https://youtu.be/dQw4w9WgXcQ?t=1m30s',
    });

    expect(parseYouTubeUrl('https://youtube.com/shorts/abcdefghijk?start=12')).toEqual({
      videoId: 'abcdefghijk',
      startSeconds: 12,
      embedUrl: 'https://www.youtube-nocookie.com/embed/abcdefghijk?start=12',
      canonicalUrl: 'https://youtube.com/shorts/abcdefghijk?start=12',
    });

    expect(parseYouTubeUrl('https://www.youtube.com/watch?v=too-short')).toBeNull();
    expect(parseYouTubeUrl('https://example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseYouTubeUrl('javascript:alert(1)')).toBeNull();
  });
});
