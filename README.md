# Stencil

<p align="center">
  <img src="public/web-app-manifest-192x192.png" alt="Stencil" width="96" />
</p>

<p align="center">
  <a href="LICENSE">
    <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg" />
  </a>
</p>

<p align="center">
  <strong>Stencil</strong> is a minimalist, local-first Markdown desktop writing app built with Electron, React, and Tiptap — directly editing <code>.md</code> / <code>.txt</code> files in any folder on your machine.
</p>

---

## Features

- **Local Folder Workspace**: Open any local folder, browse nested directories, autosave edits, detect external disk changes, and move deleted items safely to the system Trash.
- **WYSIWYG & Markdown Dual Mode**: Write with rendered formatting by default (headings, lists, task checklists, quotes, code blocks, tables), or toggle raw Markdown source anytime with `Ctrl / Cmd + /`.
- **Distraction-Free & Focus Mode**: The toolbar fades away while you type; Focus Mode dims inactive paragraphs; Typewriter Mode keeps your active line centered with smooth spring scrolling.
- **Source Mode Writing Aids**: Smart paste highlighting and style check (adverbs / weak verbs) when editing in Markdown source mode.
- **Export**: Export documents to Markdown (`.md`), HTML, or PDF (print).

---

## Getting Started

Use Node.js 22.13+ (22.x) or 24.x.

```bash
npm install
npm run dev           # Launch Electron desktop app with Vite HMR
npm run start:desktop # Build and launch production desktop app
npm run pack:win      # Package Windows installer & portable .exe (release/)
```

### Quality Checks

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

---

## Credits & License

Maintained by **endFang**.

Originally derived from [omarbdri/write0](https://github.com/omarbdri/write0) (MIT License) and inspired by minimalist writing tools like [iA Writer](https://ia.net/writer).

Distributed under the MIT License. See [LICENSE](LICENSE) for details.
