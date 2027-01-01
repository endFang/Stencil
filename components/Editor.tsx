import React, { useState, useRef, useMemo, useCallback, useEffect, useLayoutEffect } from 'react';
import { STYLE_RULES, StyleRule } from '../constants';
import { PastedRange } from '../types';
import { Eraser } from 'lucide-react';
import { getTextChange, getPastedSegments, updatePastedRanges } from '../utils/editorUtils';
import { createScrollSpring, ScrollSpringHandle } from '../utils/springPhysics';
import {
  EditorScrollSnapshot,
  findBestLineOffsetForAnchor,
  stripMarkdownForAnchor,
} from '../utils/scrollSync';

const EMPTY_RANGES: PastedRange[] = [];

interface EditorProps {
  content: string;
  onChange: (content: string) => void;
  onTyping: () => void;
  focusMode: boolean;
  typewriterMode: boolean;
  styleCheck: boolean;
  pastedRanges?: PastedRange[];
  onPastedRangesChange?: (ranges: PastedRange[]) => void;
  highlightPastedText: boolean;
  initialScrollSnapshot?: EditorScrollSnapshot | null;
  scrollCaptureRef?: React.MutableRefObject<(() => EditorScrollSnapshot | null) | null>;
}

function toGlobalRegex(regex: RegExp): RegExp {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  return new RegExp(regex.source, flags);
}

function renderStyleCheckedText(text: string, keyPrefix: string): React.ReactNode {
  if (!text) return text;

  // 1. Gather all matches
  const allMatches: { start: number; end: number; rule: StyleRule }[] = [];
  for (const rule of STYLE_RULES) {
    const re = toGlobalRegex(rule.regex);
    let match;
    while ((match = re.exec(text)) !== null) {
      allMatches.push({
        start: match.index,
        end: match.index + match[0].length,
        rule,
      });
    }
  }

  // 2. Sort by Priority DESC (Higher priority processes first)
  allMatches.sort((a, b) => b.rule.priority - a.rule.priority || a.start - b.start);

  // 3. Filter overlaps
  const matches: typeof allMatches = [];
  const occupied: { start: number; end: number }[] = [];

  for (const m of allMatches) {
    const isBlocked = occupied.some((r) => m.start < r.end && m.end > r.start);
    if (!isBlocked) {
      matches.push(m);
      occupied.push({ start: m.start, end: m.end });
    }
  }

  // 4. Sort by Start position for linear rendering
  matches.sort((a, b) => a.start - b.start);

  if (matches.length === 0) return text;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const m of matches) {
    if (m.start > lastIndex) {
      parts.push(text.substring(lastIndex, m.start));
    }
    parts.push(
      <span key={`${keyPrefix}-${m.start}`} className={m.rule.color}>
        {text.substring(m.start, m.end)}
      </span>,
    );
    lastIndex = m.end;
  }

  if (lastIndex < text.length) {
    parts.push(text.substring(lastIndex));
  }

  return parts;
}

function getLineHeightPx(el: HTMLElement): number {
  const computed = window.getComputedStyle(el);
  const lineHeightRaw = computed.lineHeight;

  if (lineHeightRaw.endsWith('px')) {
    const px = Number.parseFloat(lineHeightRaw);
    return Number.isFinite(px) ? px : 20;
  }

  const fontSizePx = Number.parseFloat(computed.fontSize);
  const unitless = Number.parseFloat(lineHeightRaw);
  if (Number.isFinite(fontSizePx) && Number.isFinite(unitless)) {
    return unitless * fontSizePx;
  }

  return Number.isFinite(fontSizePx) ? fontSizePx * 1.75 : 20;
}

type CaretMeasurer = {
  mirror: HTMLDivElement;
  textNode: Text;
  marker: HTMLSpanElement;
};

function createCaretMeasurer(): CaretMeasurer {
  const mirror = document.createElement('div');
  mirror.style.position = 'absolute';
  mirror.style.visibility = 'hidden';
  mirror.style.top = '0';
  mirror.style.left = '-9999px';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.overflowWrap = 'break-word';
  mirror.style.wordWrap = 'break-word';

  const textNode = document.createTextNode('');
  const marker = document.createElement('span');
  marker.textContent = '\u200b';

  mirror.appendChild(textNode);
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  return { mirror, textNode, marker };
}

function syncMirrorStyles(textarea: HTMLTextAreaElement, mirror: HTMLDivElement) {
  const computed = window.getComputedStyle(textarea);
  mirror.style.boxSizing = computed.boxSizing;
  mirror.style.width = `${textarea.clientWidth}px`;
  mirror.style.fontFamily = computed.fontFamily;
  mirror.style.fontSize = computed.fontSize;
  mirror.style.fontWeight = computed.fontWeight;
  mirror.style.fontStyle = computed.fontStyle;
  mirror.style.letterSpacing = computed.letterSpacing;
  mirror.style.textTransform = computed.textTransform;
  mirror.style.textAlign = computed.textAlign;
  mirror.style.lineHeight = computed.lineHeight;
  mirror.style.whiteSpace = computed.whiteSpace;
  mirror.style.overflowWrap = computed.overflowWrap;
  mirror.style.wordBreak = computed.wordBreak;
  mirror.style.tabSize = computed.tabSize;
  mirror.style.paddingTop = computed.paddingTop;
  mirror.style.paddingRight = computed.paddingRight;
  mirror.style.paddingBottom = computed.paddingBottom;
  mirror.style.paddingLeft = computed.paddingLeft;
  mirror.style.borderTopWidth = computed.borderTopWidth;
  mirror.style.borderRightWidth = computed.borderRightWidth;
  mirror.style.borderBottomWidth = computed.borderBottomWidth;
  mirror.style.borderLeftWidth = computed.borderLeftWidth;
  mirror.style.borderStyle = computed.borderStyle;
}

function measureCharOffsetTop(
  textarea: HTMLTextAreaElement,
  measurer: CaretMeasurer,
  charIndex: number,
  alreadySynced = false,
): number {
  const clampedIndex = Math.max(0, Math.min(charIndex, textarea.value.length));
  if (!alreadySynced) {
    syncMirrorStyles(textarea, measurer.mirror);
  }
  measurer.textNode.data = textarea.value.slice(0, clampedIndex);
  return measurer.marker.offsetTop;
}

function computeCenteredScrollTop(
  textarea: HTMLTextAreaElement,
  measurer: CaretMeasurer,
  caretIndex: number,
): number | null {
  if (textarea.clientWidth === 0 || textarea.clientHeight === 0) return null;

  const caretTop = measureCharOffsetTop(textarea, measurer, caretIndex);
  const lineHeight = getLineHeightPx(textarea);
  const desiredScrollTop = caretTop - textarea.clientHeight / 2 + lineHeight / 2;

  const maxScrollTop = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
  return Math.max(0, Math.min(desiredScrollTop, maxScrollTop));
}

export const Editor: React.FC<EditorProps> = ({
  content,
  onChange,
  onTyping,
  focusMode,
  typewriterMode,
  styleCheck,
  pastedRanges = EMPTY_RANGES,
  onPastedRangesChange,
  highlightPastedText,
  initialScrollSnapshot = null,
  scrollCaptureRef,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [cursorOffset, setCursorOffset] = useState(0);

  const caretMeasurerRef = useRef<CaretMeasurer | null>(null);
  const scrollSpringRef = useRef<ScrollSpringHandle | null>(null);
  const pendingTypewriterCenterRef = useRef(false);
  const pendingTypewriterCaretIndexRef = useRef(0);
  const initialScrollSnapshotRef = useRef<EditorScrollSnapshot | null>(initialScrollSnapshot);
  const prevTypewriterModeRef = useRef(typewriterMode);

  // Track selection for calculating diffs correctly
  const selectionRef = useRef({ start: 0, end: 0 });

  // Track previous content to detect edits
  const prevContentRef = useRef(content);
  // Mark when a paste happens to avoid double-processing
  const pendingPasteRef = useRef<{ start: number; end: number } | null>(null);
  // Track IME composition so intermediate pinyin/preedit text never pollutes history or pastedRanges
  const isComposingRef = useRef(false);
  const compositionSnapshotRef = useRef<{ content: string; ranges: PastedRange[] } | null>(null);

  // State for the active suggestion card
  const [activeMatch, setActiveMatch] = useState<{
    rule: StyleRule;
    text: string;
    index: number;
  } | null>(null);

  // State for the clear-highlight toolbar
  const [toolbarState, setToolbarState] = useState<{
    visible: boolean;
    x: number;
    y: number;
    selectionStart: number;
    selectionEnd: number;
  }>({ visible: false, x: 0, y: 0, selectionStart: 0, selectionEnd: 0 });

  const hideToolbar = useCallback(() => {
    setToolbarState((prev) => (prev.visible ? { ...prev, visible: false } : prev));
  }, []);

  // Debounced check for style suggestions at cursor
  useEffect(() => {
    if (!styleCheck) {
      setActiveMatch(null);
      return;
    }

    const handler = setTimeout(() => {
      // Don't check during IME composition or while selecting a range (too noisy)
      if (isComposingRef.current || selectionRef.current.start !== selectionRef.current.end) {
        setActiveMatch(null);
        return;
      }

      const cursor = selectionRef.current.start;
      // We look at the paragraph around the cursor to avoid scanning whole doc
      // Simple approximation: scan 500 chars around cursor
      const checkStart = Math.max(0, cursor - 500);
      const checkEnd = Math.min(content.length, cursor + 500);
      const chunk = content.substring(checkStart, checkEnd);
      const relCursor = cursor - checkStart;

      const matchesAtCursor: { rule: StyleRule; text: string; index: number }[] = [];

      // Find all matches covering the cursor
      for (const rule of STYLE_RULES) {
        const re = toGlobalRegex(rule.regex);
        let match;
        while ((match = re.exec(chunk)) !== null) {
          const mStart = match.index;
          const mEnd = mStart + match[0].length;
          if (relCursor >= mStart && relCursor <= mEnd) {
            matchesAtCursor.push({ rule, text: match[0], index: checkStart + mStart });
          }
        }
      }

      // Pick best by priority
      matchesAtCursor.sort((a, b) => b.rule.priority - a.rule.priority);
      setActiveMatch(matchesAtCursor[0] || null);
    }, 300);

    return () => clearTimeout(handler);
  }, [content, cursorOffset, styleCheck]);

  // Sync content refs when content prop updates externally
  useEffect(() => {
    prevContentRef.current = content;
  }, [content]);

  const handleScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    }
    hideToolbar();
  };

  const syncBackdropScroll = useCallback((scrollTop?: number) => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = scrollTop ?? textareaRef.current.scrollTop;
    }
  }, []);

  useEffect(() => {
    const spring = createScrollSpring(
      () => textareaRef.current,
      { dampingRatio: 0.88, response: 0.34 },
      (nextTop) => {
        if (backdropRef.current) {
          backdropRef.current.scrollTop = nextTop;
        }
      },
    );
    scrollSpringRef.current = spring;
    return () => {
      spring.destroy();
      scrollSpringRef.current = null;
    };
  }, []);

  const centerCaretAt = useCallback(
    (caretIndex: number, immediate = false) => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      if (!caretMeasurerRef.current) {
        caretMeasurerRef.current = createCaretMeasurer();
      }
      const targetScrollTop = computeCenteredScrollTop(
        textarea,
        caretMeasurerRef.current,
        caretIndex,
      );
      if (targetScrollTop === null) return;
      if (scrollSpringRef.current) {
        scrollSpringRef.current.scrollTo(targetScrollTop, { immediate });
      } else {
        textarea.scrollTop = targetScrollTop;
        syncBackdropScroll(targetScrollTop);
      }
    },
    [syncBackdropScroll],
  );

  // Yield immediately whenever the user scrolls manually with wheel or touch
  const handleManualScrollInterrupt = useCallback(() => {
    scrollSpringRef.current?.interrupt();
  }, []);

  useEffect(() => {
    return () => {
      const measurer = caretMeasurerRef.current;
      if (measurer) {
        measurer.mirror.remove();
        caretMeasurerRef.current = null;
      }
    };
  }, []);

  // Expose synchronous scroll snapshot capture before switching to WYSIWYG mode.
  useLayoutEffect(() => {
    if (!scrollCaptureRef) return;
    scrollCaptureRef.current = () => {
      const textarea = textareaRef.current;
      if (!textarea) return null;
      const maxScroll = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
      const scrollRatio =
        maxScroll > 0 ? Math.max(0, Math.min(1, textarea.scrollTop / maxScroll)) : 0;

      if (textarea.scrollTop <= 2) {
        return { scrollRatio: 0 };
      }

      const text = textarea.value;
      if (!text || textarea.clientWidth === 0 || textarea.clientHeight === 0) {
        return { scrollRatio };
      }

      const lines = text.split('\n');
      const lineOffsets: number[] = [];
      let cursor = 0;
      for (const line of lines) {
        lineOffsets.push(cursor);
        cursor += line.length + 1;
      }

      if (!caretMeasurerRef.current) {
        caretMeasurerRef.current = createCaretMeasurer();
      }
      const measurer = caretMeasurerRef.current;
      syncMirrorStyles(textarea, measurer.mirror);

      // Binary search for the first line at or below the viewport top.
      let lo = 0;
      let hi = lineOffsets.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const top = measureCharOffsetTop(textarea, measurer, lineOffsets[mid], true);
        if (top < textarea.scrollTop) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }

      let anchorText: string | undefined;
      let anchorRatio: number | undefined;
      let anchorViewportOffset: number | undefined;
      const totalLen = Math.max(1, text.length);

      for (let i = lo; i < Math.min(lines.length, lo + 20); i += 1) {
        const stripped = stripMarkdownForAnchor(lines[i]);
        if (stripped.length >= 2) {
          const lineTop = measureCharOffsetTop(textarea, measurer, lineOffsets[i], true);
          anchorText = stripped;
          anchorRatio = lineOffsets[i] / totalLen;
          anchorViewportOffset = lineTop - textarea.scrollTop;
          break;
        }
      }

      return { scrollRatio, anchorText, anchorRatio, anchorViewportOffset };
    };
    return () => {
      scrollCaptureRef.current = null;
    };
  }, [scrollCaptureRef]);

  // Restore scroll position seamlessly when switching from WYSIWYG mode.
  useLayoutEffect(() => {
    const snapshot = initialScrollSnapshotRef.current;
    const textarea = textareaRef.current;
    if (!snapshot || !textarea) return;

    const maxScroll = Math.max(0, textarea.scrollHeight - textarea.clientHeight);
    let nextScrollTop: number | null = null;

    if (snapshot.scrollRatio <= 0 && !snapshot.anchorText) {
      nextScrollTop = 0;
    } else if (snapshot.anchorText && textarea.clientWidth > 0 && textarea.clientHeight > 0) {
      const charOffset = findBestLineOffsetForAnchor(
        textarea.value,
        snapshot.anchorText,
        snapshot.anchorRatio ?? snapshot.scrollRatio,
      );
      if (charOffset !== null) {
        if (!caretMeasurerRef.current) {
          caretMeasurerRef.current = createCaretMeasurer();
        }
        const lineTop = measureCharOffsetTop(textarea, caretMeasurerRef.current, charOffset);
        const desiredOffset = snapshot.anchorViewportOffset ?? 24;
        nextScrollTop = Math.max(0, Math.min(lineTop - desiredOffset, maxScroll));
      }
    }

    if (nextScrollTop === null) {
      nextScrollTop = Math.max(0, Math.min(snapshot.scrollRatio * maxScroll, maxScroll));
    }

    textarea.scrollTop = nextScrollTop;
    syncBackdropScroll(nextScrollTop);
  }, [syncBackdropScroll]);

  // Run typewriter centering after the new content has been laid out.
  useLayoutEffect(() => {
    if (!typewriterMode) return;
    if (!pendingTypewriterCenterRef.current) return;

    pendingTypewriterCenterRef.current = false;
    centerCaretAt(pendingTypewriterCaretIndexRef.current);
  }, [content, typewriterMode, centerCaretAt]);

  // Center immediately when enabling typewriter mode (skip initial mount if restoring scroll position).
  useLayoutEffect(() => {
    const justEnabled = !prevTypewriterModeRef.current && typewriterMode;
    prevTypewriterModeRef.current = typewriterMode;
    if (!typewriterMode) return;
    if (initialScrollSnapshotRef.current && !justEnabled) return;
    centerCaretAt(selectionRef.current.start);
  }, [typewriterMode, centerCaretAt]);

  // Keep the active line centered when the viewport resizes in typewriter mode.
  useEffect(() => {
    if (!typewriterMode) return;
    const handleResize = () => {
      centerCaretAt(selectionRef.current.start, true);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [typewriterMode, centerCaretAt]);

  // --- History Management ---
  const editKindRef = useRef<'typing' | 'change'>('change');
  const historyRef = useRef<{
    stack: Array<{
      content: string;
      ranges: PastedRange[];
      selection: { start: number; end: number };
      kind: 'typing' | 'change';
    }>;
    currentIndex: number;
    lastEditTime: number;
  }>({
    stack: [], // Will be initialized by effect
    currentIndex: -1,
    lastEditTime: 0,
  });

  const isUndoingRef = useRef(false);

  const commitHistory = useCallback(
    (
      nextContent: string,
      nextRanges: PastedRange[],
      nextSelection: { start: number; end: number },
      kind: 'typing' | 'change',
    ) => {
      const currentHistory = historyRef.current;
      const prevEntry = currentHistory.stack[currentHistory.currentIndex];
      if (prevEntry && prevEntry.content === nextContent && prevEntry.ranges === nextRanges) {
        return;
      }
      const now = Date.now();

      // Determine if we should merge with the previous history entry
      // We merge if:
      // 1. We have a previous entry
      // 2. It's recent (continuous typing)
      // 3. The change is small (single character)
      // 4. We are at the tip of the stack
      let shouldMerge = false;
      if (
        prevEntry &&
        currentHistory.currentIndex > 0 &&
        currentHistory.currentIndex === currentHistory.stack.length - 1
      ) {
        const timeSince = now - currentHistory.lastEditTime;
        const change = getTextChange(prevEntry.content, nextContent, nextSelection.start);
        const charDiff = Math.max(change.deletedLength, change.insertedLength);
        // Merge if rapid typing (< 1s) and small change (<= 1 char)
        if (
          timeSince < 1000 &&
          charDiff === 1 &&
          prevEntry.content !== nextContent &&
          prevEntry.kind === 'typing' &&
          kind === 'typing' &&
          prevEntry.selection.start === prevEntry.selection.end
        ) {
          shouldMerge = true;
        }
      }

      const newEntry = {
        content: nextContent,
        ranges: nextRanges,
        selection: nextSelection,
        kind,
      };

      if (shouldMerge) {
        currentHistory.stack[currentHistory.currentIndex] = newEntry;
      } else {
        // If we are not at the end of stack (undid then typed), discard future
        if (currentHistory.currentIndex < currentHistory.stack.length - 1) {
          currentHistory.stack = currentHistory.stack.slice(0, currentHistory.currentIndex + 1);
        }
        currentHistory.stack.push(newEntry);
        currentHistory.currentIndex++;
      }

      currentHistory.lastEditTime = now;
    },
    [],
  );

  // Initialize history and handle updates
  useEffect(() => {
    // If this update was triggered by our own Undo/Redo, handle cursor restoration and skip saving
    if (isUndoingRef.current) {
      const state = historyRef.current.stack[historyRef.current.currentIndex];
      if (state && textareaRef.current) {
        // Restore cursor/selection
        textareaRef.current.setSelectionRange(state.selection.start, state.selection.end);
        selectionRef.current = state.selection;
        setCursorOffset(state.selection.start);
        if (typewriterMode) {
          centerCaretAt(state.selection.start);
        }
      }
      isUndoingRef.current = false;
      return;
    }

    // Never record intermediate IME composition states into undo history.
    if (isComposingRef.current) return;

    const kind = editKindRef.current;
    editKindRef.current = 'change';
    commitHistory(content, pastedRanges, selectionRef.current, kind);
  }, [content, pastedRanges, commitHistory, typewriterMode, centerCaretAt]);

  const performUndo = useCallback(() => {
    const history = historyRef.current;
    if (history.currentIndex > 0) {
      history.lastEditTime = 0;
      isUndoingRef.current = true;
      history.currentIndex--;
      const prevState = history.stack[history.currentIndex];
      // We must call both to keep them in sync
      onChange(prevState.content);
      if (onPastedRangesChange) {
        onPastedRangesChange(prevState.ranges);
      }
    }
  }, [onChange, onPastedRangesChange]);

  const performRedo = useCallback(() => {
    const history = historyRef.current;
    if (history.currentIndex < history.stack.length - 1) {
      history.lastEditTime = 0;
      isUndoingRef.current = true;
      history.currentIndex++;
      const nextState = history.stack[history.currentIndex];
      onChange(nextState.content);
      if (onPastedRangesChange) {
        onPastedRangesChange(nextState.ranges);
      }
    }
  }, [onChange, onPastedRangesChange]);

  // Intercept native undo/redo via context menu or other means
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handleBeforeInput = (event: Event) => {
      const e = event as InputEvent;
      if (e.inputType === 'historyUndo') {
        event.preventDefault();
        performUndo();
      } else if (e.inputType === 'historyRedo') {
        event.preventDefault();
        performRedo();
      }
    };

    textarea.addEventListener('beforeinput', handleBeforeInput);
    return () => textarea.removeEventListener('beforeinput', handleBeforeInput);
  }, [performUndo, performRedo]);

  const handleCompositionStart = useCallback(() => {
    isComposingRef.current = true;
    compositionSnapshotRef.current = {
      content: prevContentRef.current,
      ranges: pastedRanges,
    };
    onTyping();
    hideToolbar();
  }, [pastedRanges, onTyping, hideToolbar]);

  const handleCompositionEnd = useCallback(
    (e: React.CompositionEvent<HTMLTextAreaElement>) => {
      isComposingRef.current = false;
      const snapshot = compositionSnapshotRef.current;
      compositionSnapshotRef.current = null;

      const finalContent = e.currentTarget.value;
      const selectionStart = e.currentTarget.selectionStart;
      const selectionEnd = e.currentTarget.selectionEnd;
      const finalSelection = { start: selectionStart, end: selectionEnd };

      if (!snapshot) return;

      prevContentRef.current = finalContent;
      selectionRef.current = finalSelection;
      setCursorOffset(selectionStart);

      if (finalContent !== snapshot.content) {
        let nextRanges = snapshot.ranges;
        if (onPastedRangesChange && snapshot.ranges.length > 0) {
          const change = getTextChange(snapshot.content, finalContent, selectionStart);
          nextRanges = updatePastedRanges(
            snapshot.ranges,
            change.start,
            change.deletedLength,
            change.insertedLength,
          );
          onPastedRangesChange(nextRanges);
        }

        if (finalContent !== content) {
          onChange(finalContent);
        }

        editKindRef.current = 'change';
        commitHistory(finalContent, nextRanges, finalSelection, 'change');
      }

      if (typewriterMode) {
        pendingTypewriterCenterRef.current = true;
        pendingTypewriterCaretIndexRef.current = selectionStart;
        centerCaretAt(selectionStart);
      }
    },
    [content, onChange, onPastedRangesChange, commitHistory, typewriterMode, centerCaretAt],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const newContent = e.target.value;
      const newCursor = e.target.selectionStart;
      const isNativeComposing = (e.nativeEvent as InputEvent | undefined)?.isComposing === true;

      // During IME composition, keep the controlled textarea in sync so composition works,
      // but defer pastedRanges updates and undo history recording until compositionend.
      if (isComposingRef.current || isNativeComposing) {
        prevContentRef.current = newContent;
        selectionRef.current = { start: newCursor, end: newCursor };
        onChange(newContent);
        onTyping();
        setCursorOffset(newCursor);
        hideToolbar();
        return;
      }

      // Skip duplicate change events already committed in compositionend.
      if (newContent === prevContentRef.current && !pendingPasteRef.current) {
        return;
      }

      const paste = pendingPasteRef.current;
      const change = paste
        ? {
            start: paste.start,
            deletedLength: paste.end - paste.start,
            insertedLength:
              newContent.length - prevContentRef.current.length + paste.end - paste.start,
          }
        : getTextChange(prevContentRef.current, newContent, newCursor);
      editKindRef.current =
        !paste &&
        Math.max(change.deletedLength, change.insertedLength) === 1 &&
        !(change.deletedLength > 0 && change.insertedLength > 0)
          ? 'typing'
          : 'change';
      if (onPastedRangesChange && (pastedRanges.length > 0 || pendingPasteRef.current)) {
        const nextRanges = updatePastedRanges(
          pastedRanges,
          change.start,
          change.deletedLength,
          change.insertedLength,
        );
        if (pendingPasteRef.current && change.insertedLength > 0) {
          nextRanges.push({ start: change.start, end: change.start + change.insertedLength });
          nextRanges.sort((a, b) => a.start - b.start);
        }
        onPastedRangesChange(nextRanges);
      }
      pendingPasteRef.current = null;
      prevContentRef.current = newContent;

      // Update selection ref to new cursor (collapsed)
      selectionRef.current = { start: newCursor, end: newCursor };

      onChange(newContent);
      onTyping();
      setCursorOffset(newCursor);
      hideToolbar();

      if (typewriterMode) {
        pendingTypewriterCenterRef.current = true;
        pendingTypewriterCaretIndexRef.current = newCursor;
      }
    },
    [onChange, onTyping, pastedRanges, onPastedRangesChange, hideToolbar, typewriterMode],
  );

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    // Wait for the native input event so ranges use the browser's normalized text.
    const paste = e.clipboardData.getData('text/plain')
      ? { start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd }
      : null;
    pendingPasteRef.current = paste;
    // Pasting identical text can leave the value unchanged, so React skips onChange.
    // Clear the marker after the native paste task in that case.
    if (paste)
      window.setTimeout(() => {
        if (pendingPasteRef.current === paste) pendingPasteRef.current = null;
      }, 0);
  };

  const updateSelection = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = e.currentTarget;
    setCursorOffset(selectionStart);
    selectionRef.current = { start: selectionStart, end: selectionEnd };

    // Hide toolbar if selection is collapsed, and keep caret centered in typewriter mode
    if (selectionStart === selectionEnd) {
      hideToolbar();
      if (typewriterMode && !isComposingRef.current) {
        centerCaretAt(selectionStart);
      }
    }
  };

  const clearPastedStyle = () => {
    if (!onPastedRangesChange) return;

    const { selectionStart, selectionEnd } = toolbarState;
    if (selectionStart === selectionEnd) return;

    // Remove the selected range from all pasted ranges
    const newRanges = pastedRanges.flatMap((range) => {
      // 1. No overlap
      if (range.end <= selectionStart || range.start >= selectionEnd) {
        return [range];
      }

      // 2. Overlap
      const chunks: PastedRange[] = [];

      // Left part?
      if (range.start < selectionStart) {
        chunks.push({ start: range.start, end: selectionStart });
      }

      // Right part?
      if (range.end > selectionEnd) {
        chunks.push({ start: selectionEnd, end: range.end });
      }

      return chunks;
    });

    onPastedRangesChange(newRanges);
    hideToolbar();

    // Refocus textarea (optional but good UX)
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    const { selectionStart, selectionEnd } = e.currentTarget;
    const hasSelection = selectionStart !== selectionEnd;

    if (hasSelection && highlightPastedText) {
      // Check if selection overlaps with any pasted range
      const overlaps = pastedRanges.some(
        (range) => Math.max(range.start, selectionStart) < Math.min(range.end, selectionEnd),
      );

      if (overlaps) {
        // Show toolbar above the click position (approximate)
        setToolbarState({
          visible: true,
          x: e.clientX,
          y: e.clientY,
          selectionStart,
          selectionEnd,
        });
        return;
      }
    }

    hideToolbar();
  };

  const handleSelect = updateSelection;
  const handleKeyUp = updateSelection;
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    hideToolbar();

    if (e.nativeEvent.isComposing || isComposingRef.current) return;

    if (e.key === 'Tab' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      onTyping();

      editKindRef.current = 'change';
      const textarea = e.currentTarget;
      const selectionStart = textarea.selectionStart;
      const selectionEnd = textarea.selectionEnd;
      const indentation = '    ';
      const nextCursor = selectionStart + indentation.length;
      const nextContent =
        content.substring(0, selectionStart) + indentation + content.substring(selectionEnd);

      if (onPastedRangesChange && pastedRanges.length > 0) {
        onPastedRangesChange(
          updatePastedRanges(
            pastedRanges,
            selectionStart,
            selectionEnd - selectionStart,
            indentation.length,
          ),
        );
      }

      prevContentRef.current = nextContent;
      selectionRef.current = { start: nextCursor, end: nextCursor };
      onChange(nextContent);
      setCursorOffset(nextCursor);

      if (typewriterMode) {
        pendingTypewriterCenterRef.current = true;
        pendingTypewriterCaretIndexRef.current = nextCursor;
      }

      requestAnimationFrame(() => {
        textareaRef.current?.setSelectionRange(nextCursor, nextCursor);
      });
      return;
    }

    selectionRef.current = {
      start: e.currentTarget.selectionStart,
      end: e.currentTarget.selectionEnd,
    };

    // Custom Undo/Redo
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          performRedo();
        } else {
          performUndo();
        }
      } else if (key === 'y') {
        e.preventDefault();
        performRedo();
      }
    }
  };
  const handleClick = (e: React.MouseEvent<HTMLTextAreaElement>) => {
    updateSelection(e);
  };

  const currentParagraphRange = useMemo(() => {
    if (!focusMode || !content) return null;
    const start = cursorOffset === 0 ? 0 : content.lastIndexOf('\n', cursorOffset - 1) + 1;
    const end = content.indexOf('\n', cursorOffset);
    return { start, end: end === -1 ? content.length : end };
  }, [content, cursorOffset, focusMode]);

  const renderStyledParagraph = useCallback(
    (text: string, paragraphStart: number) => {
      if (!text) return null;

      const segments = highlightPastedText
        ? getPastedSegments(text, paragraphStart, pastedRanges)
        : [{ text, isPasted: false }];

      return (
        <span className="whitespace-pre-wrap">
          {segments.map((seg, idx) =>
            highlightPastedText && seg.isPasted ? (
              <span key={idx} className="pasted-text">
                {seg.text}
              </span>
            ) : styleCheck ? (
              <React.Fragment key={idx}>
                {renderStyleCheckedText(seg.text, `${paragraphStart}-${idx}`)}
              </React.Fragment>
            ) : (
              <React.Fragment key={idx}>{seg.text}</React.Fragment>
            ),
          )}
        </span>
      );
    },
    [pastedRanges, styleCheck, highlightPastedText],
  );

  const backdrop = useMemo(() => {
    const paragraphs = content.split('\n');
    let idx = 0;

    return paragraphs.map((para, i) => {
      const paraStart = idx;
      idx += para.length + 1;
      const isFocused =
        !focusMode ||
        (currentParagraphRange &&
          paraStart >= currentParagraphRange.start &&
          paraStart <= currentParagraphRange.end);

      return (
        <span
          key={i}
          className={
            isFocused
              ? 'opacity-100 transition-opacity duration-300'
              : 'opacity-20 transition-opacity duration-300'
          }
        >
          {renderStyledParagraph(para, paraStart)}
          {i < paragraphs.length - 1 ? '\n' : '\u200b'}
        </span>
      );
    });
  }, [content, focusMode, currentParagraphRange, renderStyledParagraph]);

  const ruleDotColor = (ruleId: string): string => {
    switch (ruleId) {
      case 'adverb':
        return 'bg-[#0071e3] dark:bg-[#0a84ff]';
      case 'passive':
        return 'bg-[#34c759] dark:bg-[#30d158]';
      case 'weak-verb':
        return 'bg-[#af52de] dark:bg-[#bf5af2]';
      case 'nominalization':
        return 'bg-[#ff2d55] dark:bg-[#ff375f]';
      case 'complex':
        return 'bg-[#ff3b30] dark:bg-[#ff453a]';
      case 'cliche':
        return 'bg-[#ff9500] dark:bg-[#ff9f0a]';
      default:
        return 'bg-[#ffcc00] dark:bg-[#ffd60a]';
    }
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[var(--w0-canvas)] transition-colors">
      {/* Suggestion Card — Floating Translucent Glass (§12) */}
      {activeMatch && (
        <div className="apple-popover-glass apple-float-card absolute top-20 right-6 sm:right-8 z-40 w-72 p-4 rounded-[16px] pointer-events-none">
          <div className="flex items-center gap-2 mb-1.5">
            <span className={`w-2 h-2 rounded-full ${ruleDotColor(activeMatch.rule.id)}`} />
            <span className="text-[11px] font-semibold uppercase apple-micro-label text-[#86868b] dark:text-[#8e8e93]">
              {activeMatch.rule.label}
            </span>
          </div>
          <p className="apple-heading text-[16px] font-semibold text-[#1d1d1f] dark:text-[#f5f5f7] mb-1">
            "{activeMatch.text}"
          </p>
          <p className="text-[13px] leading-relaxed text-[#6e6e73] dark:text-[#a1a1a6]">
            {activeMatch.rule.description}
          </p>
        </div>
      )}

      {/* Inline Clear Toolbar — Anchored Frosted Pill */}
      {toolbarState.visible && (
        <div
          className="apple-popover-glass apple-materialize-popover fixed z-50 rounded-full p-1 origin-bottom"
          style={{
            left: Math.min(window.innerWidth - 190, Math.max(12, toolbarState.x - 85)) + 'px',
            top: Math.max(12, toolbarState.y - 52) + 'px',
          }}
          onMouseDown={(e) => e.preventDefault()} // Prevent stealing focus
        >
          <button
            onClick={clearPastedStyle}
            className="apple-press flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium text-[#1d1d1f] dark:text-[#f5f5f7] hover:bg-black/[0.06] dark:hover:bg-white/[0.1] rounded-full"
          >
            <Eraser size={13.5} strokeWidth={1.9} />
            <span>Clear Paste Highlight</span>
          </button>
        </div>
      )}

      <div
        ref={backdropRef}
        className={`editor-layer apple-scroll pointer-events-none text-[#1d1d1f] dark:text-[#f5f5f7] ${typewriterMode ? 'typewriter-mode' : ''}`}
        aria-hidden="true"
      >
        {backdrop}
      </div>
      <textarea
        ref={textareaRef}
        value={content}
        onChange={handleChange}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onPaste={handlePaste}
        onScroll={handleScroll}
        onWheel={handleManualScrollInterrupt}
        onTouchStart={handleManualScrollInterrupt}
        onSelect={handleSelect}
        onKeyUp={handleKeyUp}
        onKeyDown={handleKeyDown}
        onClick={handleClick}
        onMouseUp={handleMouseUp}
        className={`editor-layer apple-scroll absolute inset-0 bg-transparent text-transparent caret-[#0071e3] dark:caret-[#0a84ff] resize-none outline-none z-10 selection:bg-[#0071e3]/18 dark:selection:bg-[#0a84ff]/30 placeholder:text-[#86868b] dark:placeholder:text-[#8e8e93] ${typewriterMode ? 'typewriter-mode' : ''}`}
        spellCheck={false}
        placeholder="Start writing..."
        aria-label="Editor"
      />
    </div>
  );
};
