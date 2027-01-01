import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MarkdownManager } from '@tiptap/markdown';
import { createMarkdownExtensions, WysiwygEditor } from '../components/WysiwygEditor';
import { buildPrintHTML, exportToPDF, renderMarkdownHTML } from '../utils/exportUtils';
import { normalizeMarkdownForNestedLists, splitFrontmatter } from '../utils/markdownUtils';

describe('Markdown consistency and safety', () => {
  it('escapes raw HTML and filters unsafe links in exports', () => {
    const html = renderMarkdownHTML(
      '<script>alert(1)</script>\n\n[click](javascript:alert%281%29)\n\n<img src="x" onerror="alert(2)">',
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('[onerror]')).toBeNull();
    expect(doc.querySelector('a')?.getAttribute('href')).toBe('');
    expect(buildPrintHTML('<title> & "quote"', html)).toContain(
      '&lt;title&gt; &amp; &quot;quote&quot;',
    );
  });

  it('preserves GFM tables, tasks, and ordered-list start values in exports', () => {
    const html = renderMarkdownHTML(
      '5. Start here\n6. Next\n\n- [x] Done\n\n| A | B |\n| - | - |\n| 1 | 2 |',
    );
    expect(html).toContain('<ol start="5">');
    expect(html).toContain('<table>');
    expect(html).toContain('type="checkbox"');
  });

  it.each(['~~~', '````'])('does not normalize list-looking text in %s fences', (fence) => {
    const markdown = `${fence}\n1. example\n- literal\n\`\`\`\n- still literal\n${fence}\n\n- outside`;
    expect(normalizeMarkdownForNestedLists(markdown)).toBe(markdown);
  });

  it('does not indent unrelated paragraphs after a nested bullet list', () => {
    expect(normalizeMarkdownForNestedLists('1. Parent\n\n- Child\n\nUnrelated paragraph')).toBe(
      '1. Parent\n\n    - Child\n\nUnrelated paragraph',
    );
  });

  it('keeps grandchildren nested under a bullet moved into an ordered list', () => {
    expect(normalizeMarkdownForNestedLists('1. Parent\n- Child\n  - Grandchild\n2. Next')).toBe(
      '1. Parent\n    - Child\n      - Grandchild\n2. Next',
    );
  });

  it('round-trips Markdown formatting and Chinese text through Tiptap MarkdownManager', () => {
    const manager = new MarkdownManager({ extensions: createMarkdownExtensions() });
    const source = '# 中文标题\n\n这是**加粗**和*斜体*。\n\n- [x] 已完成\n- [ ] 待办事项';
    const parsed = manager.parse(source);
    const serialized = manager.serialize(parsed);
    expect(serialized).toContain('# 中文标题');
    expect(serialized).toContain('**加粗**');
    expect(serialized).toContain('已完成');
    expect(serialized).toContain('待办事项');
  });

  it('preserves Markdown images across Tiptap MarkdownManager round-trips', () => {
    const manager = new MarkdownManager({ extensions: createMarkdownExtensions() });
    const source =
      'Intro\n\n![cover](https://example.com/cover.png)\n\nSee ![badge](https://example.com/b.svg) and ![](assets/local.png)';
    const serialized = manager.serialize(manager.parse(source));
    expect(serialized).toContain('![cover](https://example.com/cover.png)');
    expect(serialized).toContain('![badge](https://example.com/b.svg)');
    expect(serialized).toContain('![](assets/local.png)');
  });
});

describe('YAML frontmatter support', () => {
  const samplePost = [
    '---',
    'number: "164"',
    'title: "2026 圣诞节"',
    'category: MEMO',
    'format: essay',
    'date: "2026-12-24"',
    'excerpt:',
    'sites: [main]',
    '---',
    '# Intro',
    '',
    '1. First item',
    '- Nested bullet',
  ].join('\n');

  it('splits leading YAML frontmatter without misclassifying rules or headings', () => {
    const parsed = splitFrontmatter(samplePost);
    expect(parsed).not.toBeNull();
    expect(parsed?.frontmatter).toContain('title: "2026 圣诞节"');
    expect(parsed?.frontmatter).toContain('sites: [main]');
    expect(parsed?.body).toBe('# Intro\n\n1. First item\n- Nested bullet');

    const frontmatterOnly = '---\ntitle: Only Meta\nexcerpt:\n---';
    expect(splitFrontmatter(frontmatterOnly)).toEqual({
      frontmatter: 'title: Only Meta\nexcerpt:',
      body: '',
      raw: frontmatterOnly,
    });

    // Must not swallow content between two horizontal rules or a Setext heading
    expect(splitFrontmatter('---\n\n# Chapter 1\n\n---')).toBeNull();
    expect(splitFrontmatter('---\nPlain Setext Title\n---')).toBeNull();
    expect(splitFrontmatter('---\nhttps://example.com\n---')).toBeNull();
    expect(splitFrontmatter('Intro paragraph\n\n---\ntitle: Mid\n---')).toBeNull();
  });

  it('keeps frontmatter verbatim during nested-list normalization', () => {
    const doc = '---\ntitle: Test\ntags:\n1. kept\n- literal\n---\n1. Parent\n- Child';
    expect(normalizeMarkdownForNestedLists(doc)).toBe(
      '---\ntitle: Test\ntags:\n1. kept\n- literal\n---\n1. Parent\n    - Child',
    );
  });

  it('parses and round-trips frontmatter losslessly in Tiptap MarkdownManager', () => {
    const manager = new MarkdownManager({ extensions: createMarkdownExtensions() });
    const parsed = manager.parse(samplePost);

    expect(parsed.content?.[0]?.type).toBe('frontmatter');
    expect(parsed.content?.some((n) => n.type === 'horizontalRule')).toBe(false);
    expect(parsed.content?.filter((n) => n.type === 'heading')).toHaveLength(1);

    const serialized = manager.serialize(parsed);
    expect(serialized).toContain('---\nnumber: "164"');
    expect(serialized).toContain('title: "2026 圣诞节"');
    expect(serialized).toContain('sites: [main]');
    expect(serialized).not.toContain('\\[main\\]');
    expect(serialized).toContain('\n---\n\n# Intro');
  });

  it('handles frontmatter-only documents and ignores frontmatter-like text inside blockquotes', () => {
    const manager = new MarkdownManager({ extensions: createMarkdownExtensions() });

    const onlyParsed = manager.parse('---\ntitle: "2026 圣诞节"\nsites: [main]\n---');
    expect(onlyParsed.content?.[0]?.type).toBe('frontmatter');
    expect(manager.serialize(onlyParsed)).toBe('---\ntitle: "2026 圣诞节"\nsites: [main]\n---');

    const quoted = manager.parse('> ---\n> title: quoted\n> ---');
    expect(quoted.content?.[0]?.type).toBe('blockquote');
    expect(quoted.content?.[0]?.content?.some((n) => n.type === 'frontmatter')).toBe(false);
  });

  it('renders frontmatter as a compact pre.w0-frontmatter element in WysiwygEditor instead of h2', () => {
    const { container } = render(
      <WysiwygEditor
        content={samplePost}
        onChange={() => {}}
        onTyping={() => {}}
        focusMode={false}
        typewriterMode={false}
      />,
    );

    const fm = container.querySelector('pre[data-type="frontmatter"].w0-frontmatter');
    expect(fm).not.toBeNull();
    expect(fm?.textContent).toContain('number: "164"');
    expect(fm?.textContent).toContain('sites: [main]');
    expect(container.querySelector('h2')).toBeNull();
    expect(container.querySelector('h1')?.textContent).toBe('Intro');
  });

  it('renders escaped compact frontmatter in HTML/PDF exports without h2 headings', () => {
    const html = renderMarkdownHTML(
      '---\ntitle: "<script>alert(1)</script>"\ndate: "2026-12-24"\n---\n# Body',
    );
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const fm = doc.querySelector('pre.frontmatter');
    expect(fm).not.toBeNull();
    expect(fm?.textContent).toContain('title: "<script>alert(1)</script>"');
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('h2')).toBeNull();
    expect(doc.querySelector('h1')?.textContent).toBe('Body');

    const printHtml = buildPrintHTML('Post', html);
    expect(printHtml).toContain('pre.frontmatter');
  });
});

describe('printing', () => {
  it('prints once even if a load event follows an already-complete document', () => {
    const print = vi.fn();
    const events = new EventTarget();
    const printWindow = {
      closed: false,
      opener: window,
      document: { write: vi.fn(), close: vi.fn(), readyState: 'complete' },
      focus: vi.fn(),
      print,
      addEventListener: events.addEventListener.bind(events),
    };
    vi.spyOn(window, 'open').mockReturnValue(printWindow as unknown as Window);
    exportToPDF('Test', '# Hello');
    events.dispatchEvent(new Event('load'));
    expect(print).toHaveBeenCalledTimes(1);
    expect(printWindow.opener).toBeNull();
  });

  it('waits for document load instead of printing unloaded images', () => {
    const print = vi.fn();
    const events = new EventTarget();
    vi.spyOn(window, 'open').mockReturnValue({
      closed: false,
      document: { write: vi.fn(), close: vi.fn(), readyState: 'loading' },
      focus: vi.fn(),
      print,
      addEventListener: events.addEventListener.bind(events),
    } as unknown as Window);
    exportToPDF('Test', '![image](https://example.com/image.png)');
    expect(print).not.toHaveBeenCalled();
    events.dispatchEvent(new Event('load'));
    expect(print).toHaveBeenCalledOnce();
  });
});
