import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Editor } from '../components/Editor';
import { PastedRange } from '../types';
import { getPastedSegments, getTextChange, updatePastedRanges } from '../utils/editorUtils';

function Harness({
  initial = '',
  typewriterMode = false,
}: {
  initial?: string;
  typewriterMode?: boolean;
}) {
  const [content, setContent] = useState(initial);
  const [ranges, setRanges] = useState<PastedRange[]>([]);
  return (
    <>
      <Editor
        content={content}
        onChange={setContent}
        onTyping={() => {}}
        focusMode={false}
        typewriterMode={typewriterMode}
        styleCheck={false}
        pastedRanges={ranges}
        onPastedRangesChange={setRanges}
        highlightPastedText={true}
      />
      <output data-testid="ranges">{JSON.stringify(ranges)}</output>
    </>
  );
}

describe('editor history', () => {
  it('preserves the initial state through the first typing burst and supports redo', () => {
    render(<Harness />);
    const textarea = screen.getByRole('textbox', { name: 'Editor' });
    fireEvent.change(textarea, { target: { value: 'a', selectionStart: 1 } });
    fireEvent.change(textarea, { target: { value: 'ab', selectionStart: 2 } });
    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect((textarea as HTMLTextAreaElement).value).toBe('');
    fireEvent.keyDown(textarea, { key: 'z', metaKey: true, shiftKey: true });
    expect((textarea as HTMLTextAreaElement).value).toBe('ab');
  });

  it('drops the redo branch after editing an undone document', () => {
    render(<Harness initial="original" />);
    const textarea = screen.getByRole('textbox', { name: 'Editor' });
    fireEvent.change(textarea, { target: { value: 'replacement', selectionStart: 11 } });
    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    fireEvent.change(textarea, { target: { value: 'new branch', selectionStart: 10 } });
    fireEvent.keyDown(textarea, { key: 'y', ctrlKey: true });
    expect((textarea as HTMLTextAreaElement).value).toBe('new branch');
  });

  it('lets Shift+Tab move focus out of the editor', () => {
    render(<Harness />);
    expect(fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Tab', shiftKey: true })).toBe(
      true,
    );
  });
});

describe('paste tracking', () => {
  it('keeps a one-character paste separate from subsequent typing in undo history', () => {
    render(<Harness />);
    const textarea = screen.getByRole('textbox');
    fireEvent.paste(textarea, { clipboardData: { getData: () => 'a' } });
    fireEvent.change(textarea, { target: { value: 'a', selectionStart: 1 } });
    fireEvent.change(textarea, { target: { value: 'ab', selectionStart: 2 } });
    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect((textarea as HTMLTextAreaElement).value).toBe('a');
    expect(screen.getByTestId('ranges').textContent).toBe('[{"start":0,"end":1}]');
  });

  it('does not mark later typing as pasted after a no-op paste', () => {
    vi.useFakeTimers();
    render(<Harness initial="abc" />);
    const textarea = screen.getByRole('textbox') as HTMLTextAreaElement;
    textarea.setSelectionRange(0, 3);
    fireEvent.paste(textarea, { clipboardData: { getData: () => 'abc' } });
    vi.advanceTimersByTime(0);
    fireEvent.change(textarea, { target: { value: 'abcd', selectionStart: 4 } });
    expect(screen.getByTestId('ranges').textContent).toBe('[]');
  });

  it('uses native newline normalization and restores paste metadata on undo/redo', () => {
    render(<Harness />);
    const textarea = screen.getByRole('textbox');
    fireEvent.paste(textarea, { clipboardData: { getData: () => 'a\r\nb' } });
    fireEvent.change(textarea, { target: { value: 'a\nb', selectionStart: 3 } });
    expect(screen.getByTestId('ranges').textContent).toBe('[{"start":0,"end":3}]');
    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect(screen.getByTestId('ranges').textContent).toBe('[]');
    fireEvent.keyDown(textarea, { key: 'y', ctrlKey: true });
    expect(screen.getByTestId('ranges').textContent).toBe('[{"start":0,"end":3}]');
  });

  it('maps insertions, replacements and word deletions through pasted ranges', () => {
    expect(updatePastedRanges([{ start: 2, end: 8 }], 4, 0, 2)).toEqual([
      { start: 2, end: 4 },
      { start: 6, end: 10 },
    ]);
    expect(updatePastedRanges([{ start: 2, end: 8 }], 1, 4, 1)).toEqual([{ start: 2, end: 5 }]);
    expect(updatePastedRanges([{ start: 2, end: 8 }], 0, 10, 0)).toEqual([]);
    expect(getTextChange('one two three', 'one three', 4)).toEqual({
      start: 4,
      deletedLength: 4,
      insertedLength: 0,
    });
    expect(getTextChange('aaaa', 'aaaaa', 1)).toEqual({
      start: 0,
      deletedLength: 0,
      insertedLength: 1,
    });
  });

  it('renders clipped and overlapping ranges without duplicating text', () => {
    expect(
      getPastedSegments('abcdef', 10, [
        { start: 9, end: 12 },
        { start: 11, end: 14 },
      ]),
    ).toEqual([
      { text: 'ab', isPasted: true },
      { text: 'cd', isPasted: true },
      { text: 'ef', isPasted: false },
    ]);
  });

  it('keeps the backdrop text identical to the textarea across blank lines', () => {
    const { container } = render(<Harness initial={'a\n\nb\n'} />);
    expect(container.querySelector('[aria-hidden="true"].editor-layer')?.textContent).toBe(
      'a\n\nb\n\u200b',
    );
  });
});

describe('IME composition undo/redo and paste ranges', () => {
  it('ignores intermediate pinyin states and undoes/redoes committed Chinese text cleanly', () => {
    render(<Harness initial="前缀" />);
    const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;

    fireEvent.compositionStart(textarea);
    fireEvent.change(textarea, { target: { value: '前缀n', selectionStart: 3 } });
    fireEvent.change(textarea, { target: { value: '前缀ni', selectionStart: 4 } });
    fireEvent.change(textarea, { target: { value: '前缀你好', selectionStart: 4 } });
    textarea.setSelectionRange(4, 4);
    fireEvent.compositionEnd(textarea);

    expect(textarea.value).toBe('前缀你好');

    // Undo should jump directly back to "前缀", never to "前缀ni" or "前缀n"
    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('前缀');

    // Redo should restore the full committed Chinese phrase
    fireEvent.keyDown(textarea, { key: 'y', ctrlKey: true });
    expect(textarea.value).toBe('前缀你好');
  });

  it('does not pollute undo history when an IME composition is cancelled', () => {
    render(<Harness initial="第一句" />);
    const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;

    fireEvent.compositionStart(textarea);
    fireEvent.change(textarea, { target: { value: '第一句ni', selectionStart: 5 } });
    fireEvent.change(textarea, { target: { value: '第一句', selectionStart: 3 } });
    textarea.setSelectionRange(3, 3);
    fireEvent.compositionEnd(textarea);

    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('第一句');
  });

  it('updates pastedRanges atomically when composing Chinese inside pasted text', () => {
    render(<Harness />);
    const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;

    fireEvent.paste(textarea, { clipboardData: { getData: () => 'abcdef' } });
    fireEvent.change(textarea, { target: { value: 'abcdef', selectionStart: 6 } });
    expect(screen.getByTestId('ranges').textContent).toBe('[{"start":0,"end":6}]');

    // Replace "cd" (2..4) with Chinese "你好" via IME
    textarea.setSelectionRange(2, 4);
    fireEvent.compositionStart(textarea);
    fireEvent.change(textarea, { target: { value: 'abnief', selectionStart: 4 } });
    fireEvent.change(textarea, { target: { value: 'ab你好ef', selectionStart: 4 } });
    textarea.setSelectionRange(4, 4);
    fireEvent.compositionEnd(textarea);

    expect(textarea.value).toBe('ab你好ef');
    expect(screen.getByTestId('ranges').textContent).toBe(
      '[{"start":0,"end":2},{"start":4,"end":6}]',
    );

    fireEvent.keyDown(textarea, { key: 'z', ctrlKey: true });
    expect(textarea.value).toBe('abcdef');
    expect(screen.getByTestId('ranges').textContent).toBe('[{"start":0,"end":6}]');
  });
});

describe('typewriter mode', () => {
  it('re-centers smoothly via spring on normal edits and collapsed caret clicks, yields to wheel scroll, and never jumps on range selection', () => {
    vi.useFakeTimers();
    const offsetTopSpy = vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(600);
    try {
      render(<Harness initial="line one\nline two\nline three" typewriterMode={true} />);
      const textarea = screen.getByRole('textbox', { name: 'Editor' }) as HTMLTextAreaElement;

      Object.defineProperty(textarea, 'clientWidth', { configurable: true, value: 600 });
      Object.defineProperty(textarea, 'clientHeight', { configurable: true, value: 400 });
      Object.defineProperty(textarea, 'scrollHeight', { configurable: true, value: 1500 });

      // Simulate user scrolling away with mouse wheel
      textarea.scrollTop = 900;

      // Typing a non-newline character should glide the caret line smoothly toward center
      fireEvent.change(textarea, {
        target: { value: 'line one\nline two!\nline three', selectionStart: 18 },
      });
      vi.advanceTimersByTime(600);
      expect(textarea.scrollTop).toBeLessThan(900);
      expect(textarea.scrollTop).toBeGreaterThan(350);

      // Scroll away again, then click with a collapsed caret -> should glide back toward center
      textarea.scrollTop = 50;
      textarea.setSelectionRange(10, 10);
      fireEvent.click(textarea);
      vi.advanceTimersByTime(600);
      expect(textarea.scrollTop).toBeGreaterThan(350);

      // Wheel scroll mid-flight interrupts the typewriter spring immediately
      textarea.scrollTop = 50;
      textarea.setSelectionRange(10, 10);
      fireEvent.click(textarea);
      vi.advanceTimersByTime(32);
      fireEvent.wheel(textarea);
      const interruptedPos = textarea.scrollTop;
      vi.advanceTimersByTime(500);
      expect(textarea.scrollTop).toBe(interruptedPos);

      // Scroll away again, then select a range -> should NOT fight selection by jumping
      textarea.scrollTop = 50;
      textarea.setSelectionRange(0, 8);
      fireEvent.select(textarea);
      vi.advanceTimersByTime(500);
      expect(textarea.scrollTop).toBe(50);
    } finally {
      offsetTopSpy.mockRestore();
    }
  });
});
