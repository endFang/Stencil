import { describe, expect, it } from 'vitest';
import {
  findBestBlockIndexForAnchor,
  findBestLineOffsetForAnchor,
  stripMarkdownForAnchor,
} from '../utils/scrollSync';

describe('scrollSync anchor matching', () => {
  it('strips Markdown formatting to comparable plain text', () => {
    expect(stripMarkdownForAnchor('## **第二章** `回顾`')).toBe('第二章 回顾');
    expect(stripMarkdownForAnchor('- [x] 完成 [链接](https://example.com) 测试')).toBe(
      '完成 链接 测试',
    );
    expect(
      stripMarkdownForAnchor(
        "![Saint Mocianne's Arboretum (Hard) BGM](https://www.youtube.com/watch?v=JySW014TQKc)",
      ),
    ).toBe("saint mocianne's arboretum (hard) bgm");
  });

  it('finds the closest matching Markdown line when duplicate headings exist', () => {
    const doc = [
      '# 开头',
      '',
      '## 小结',
      '前半段内容',
      '',
      '中间很多段落',
      '中间很多段落',
      '中间很多段落',
      '',
      '## 小结',
      '后半段内容',
    ].join('\n');

    const firstHeadingOffset = doc.indexOf('## 小结');
    const secondHeadingOffset = doc.lastIndexOf('## 小结');

    expect(findBestLineOffsetForAnchor(doc, '小结', 0.15)).toBe(firstHeadingOffset);
    expect(findBestLineOffsetForAnchor(doc, '小结', 0.85)).toBe(secondHeadingOffset);
  });

  it('finds the closest matching WYSIWYG block index for repeated paragraphs', () => {
    const blocks = ['Intro', 'Repeated section', 'Middle A', 'Middle B', 'Repeated section', 'End'];
    expect(findBestBlockIndexForAnchor(blocks, 'Repeated section', 0.2)).toBe(1);
    expect(findBestBlockIndexForAnchor(blocks, 'Repeated section', 0.8)).toBe(4);
    expect(findBestBlockIndexForAnchor(blocks, 'Nonexistent', 0.5)).toBeNull();
  });
});
