export interface EditorScrollSnapshot {
  /** Normalized scroll ratio in [0, 1] used as fallback when no text anchor matches. */
  scrollRatio: number;
  /** Plain readable text snippet of a block/line near the top of the viewport. */
  anchorText?: string;
  /** Approximate document position ratio in [0, 1] to disambiguate repeated headings/lines. */
  anchorRatio?: number;
  /** Pixel offset from viewport top to the anchor block/line top. */
  anchorViewportOffset?: number;
}

const MAX_ANCHOR_LENGTH = 80;

/**
 * Strips common Markdown syntax so a raw source line and its rendered WYSIWYG block
 * normalize to comparable plain text.
 */
export function stripMarkdownForAnchor(raw: string): string {
  return raw
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~`]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, MAX_ANCHOR_LENGTH);
}

export function normalizePlainTextForAnchor(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, MAX_ANCHOR_LENGTH);
}

function scoreTextMatch(candidate: string, needle: string): number {
  if (!candidate || !needle) return 0;
  if (candidate === needle) return 3;
  if (candidate.startsWith(needle) || needle.startsWith(candidate)) return 2;
  if (candidate.includes(needle) || needle.includes(candidate)) return 1;
  return 0;
}

/**
 * Finds the character offset of the Markdown line that best matches the captured anchor text
 * near the expected document ratio.
 */
export function findBestLineOffsetForAnchor(
  markdown: string,
  anchorText: string,
  anchorRatio: number,
): number | null {
  const needle = normalizePlainTextForAnchor(anchorText);
  if (needle.length < 2 || !markdown) return null;

  const lines = markdown.split('\n');
  const totalLen = Math.max(1, markdown.length);
  let bestOffset: number | null = null;
  let bestScore = -1;
  let offset = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const normalized = stripMarkdownForAnchor(line);
    const matchRank = scoreTextMatch(normalized, needle);
    if (matchRank > 0) {
      const lineRatio = offset / totalLen;
      const distance = Math.abs(lineRatio - anchorRatio);
      const score = matchRank * 10 - distance * 5;
      if (score > bestScore) {
        bestScore = score;
        bestOffset = offset;
      }
    }
    offset += line.length + 1;
  }

  return bestOffset;
}

/**
 * Finds the top-level WYSIWYG block index that best matches the captured anchor text
 * near the expected document ratio.
 */
export function findBestBlockIndexForAnchor(
  blockTexts: string[],
  anchorText: string,
  anchorRatio: number,
): number | null {
  const needle = normalizePlainTextForAnchor(anchorText);
  if (needle.length < 2 || blockTexts.length === 0) return null;

  const denominator = Math.max(1, blockTexts.length - 1);
  let bestIndex: number | null = null;
  let bestScore = -1;

  for (let i = 0; i < blockTexts.length; i += 1) {
    const normalized = normalizePlainTextForAnchor(blockTexts[i]);
    const matchRank = scoreTextMatch(normalized, needle);
    if (matchRank > 0) {
      const blockRatio = i / denominator;
      const distance = Math.abs(blockRatio - anchorRatio);
      const score = matchRank * 10 - distance * 5;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }
  }

  return bestIndex;
}
