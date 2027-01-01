import { getParentPath, normalizeRelativePath } from './workspace/pathUtils';

export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.avif',
  '.bmp',
  '.ico',
] as const;

export function isSupportedImageExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return SUPPORTED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext) && lower.length > ext.length);
}

/**
 * Resolves a Markdown relative asset reference against the active document path,
 * returning a workspace-root-relative POSIX path, or null if it escapes the workspace root.
 */
export function resolveWorkspaceRelativePath(
  activeFilePath: string,
  assetRef: string,
): string | null {
  const trimmed = assetRef.trim();
  if (!trimmed) return null;

  const cleanRef = trimmed.split(/[?#]/, 1)[0];
  if (!cleanRef) return null;

  let decoded = cleanRef;
  try {
    decoded = decodeURIComponent(cleanRef);
  } catch {
    decoded = cleanRef;
  }

  const normalized = decoded.replace(/\\/g, '/');
  const isRootAnchored = normalized.startsWith('/');
  const baseSegments = isRootAnchored
    ? []
    : normalizeRelativePath(getParentPath(activeFilePath)).split('/').filter(Boolean);

  const stack = [...baseSegments];
  for (const segment of normalized.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length === 0) return null;
      stack.pop();
      continue;
    }
    stack.push(segment);
  }

  if (stack.length === 0) return null;
  return stack.join('/');
}

const EXTERNAL_OR_INLINE_SCHEME = /^(https?:|data:|blob:|stencil-asset:)/i;
const UNSAFE_SCHEME = /^(javascript:|vbscript:)/i;

/**
 * Resolves an image Markdown `src` into a renderable URL without mutating the stored Markdown path.
 */
export function resolveImageRenderSrc(
  src: string,
  activeFilePath?: string | null,
  isDesktop = false,
): string {
  const trimmed = src.trim();
  if (!trimmed || UNSAFE_SCHEME.test(trimmed)) return '';
  if (EXTERNAL_OR_INLINE_SCHEME.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return trimmed;
  if (!isDesktop || !activeFilePath) return trimmed;

  const workspaceRelPath = resolveWorkspaceRelativePath(activeFilePath, trimmed);
  if (!workspaceRelPath) return trimmed;

  const encodedPath = workspaceRelPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `stencil-asset://workspace/${encodedPath}`;
}

export interface ParsedYouTubeUrl {
  videoId: string;
  startSeconds?: number;
  embedUrl: string;
  canonicalUrl: string;
}

const YOUTUBE_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;

function parseYouTubeTimestamp(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return seconds > 0 ? seconds : undefined;
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(trimmed);
  if (!match) return undefined;
  const hours = match[1] ? Number.parseInt(match[1], 10) : 0;
  const minutes = match[2] ? Number.parseInt(match[2], 10) : 0;
  const seconds = match[3] ? Number.parseInt(match[3], 10) : 0;
  const total = hours * 3600 + minutes * 60 + seconds;
  return total > 0 ? total : undefined;
}

export function parseYouTubeUrl(rawUrl: string): ParsedYouTubeUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  const segments = url.pathname.split('/').filter(Boolean);
  let videoId: string | null = null;

  if (host === 'youtu.be') {
    videoId = segments[0] ?? null;
  } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (segments[0] === 'watch') {
      videoId = url.searchParams.get('v');
    } else if (
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live') &&
      segments[1]
    ) {
      videoId = segments[1];
    }
  } else {
    return null;
  }

  if (!videoId || !YOUTUBE_ID_PATTERN.test(videoId)) return null;

  const startSeconds = parseYouTubeTimestamp(
    url.searchParams.get('t') ?? url.searchParams.get('start'),
  );
  const embedUrl = startSeconds
    ? `https://www.youtube-nocookie.com/embed/${videoId}?start=${startSeconds}`
    : `https://www.youtube-nocookie.com/embed/${videoId}`;

  return {
    videoId,
    startSeconds,
    embedUrl,
    canonicalUrl: trimmed,
  };
}
