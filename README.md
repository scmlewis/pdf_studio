# PDF Studio

A fast, privacy-first **PDF Studio** web application that runs **100% locally in your browser** — files never leave your device, with zero server cold starts.

**Live App:** https://pdf-studio-local.vercel.app

## Features

### Unified 3-Pane Studio Workspace
- **Persistent Document & History Stack** — Drop a PDF once and switch between tools without re-uploading. Includes **Undo / Redo** (`Ctrl+Z` / `Ctrl+Y`), version history switcher, and **Apply & Continue Editing** chaining.
- **Command Palette** — Press `Ctrl+K` (`⌘K` on macOS) to jump to any tool or action.
- **Light & Dark Themes** — Instant theme toggle in the top bar.

### Studio Modes
- **Pages** (`1`) — Unified visual thumbnail stage to drag-reorder, rotate individual pages, delete/restore pages, `Shift+Click` range select, and extract selected pages in one pass.
- **Merge** (`2`) — Drag-to-reorder queue to combine multiple PDFs and open directly in Pages or download.
- **Split** (`3`) — Split by single page, fixed chunks, or custom ranges with one-click **Download All as ZIP** or individual file downloads.
- **Images** (`4`) — Export PDF pages to JPG or PNG (72 / 144 / 216 DPI, with ZIP download) or combine JPG/PNG/WebP images into a multi-page PDF.
- **Sign** (`5`) — Draw, type, or upload a signature and drag to place and resize it live on any page.
- **Crop** (`6`) — Trim page margins visually with a live shaded crop overlay across one or all pages.
- **Stamp** (`7`) — Add rotated, centered text watermarks and page numbers with a **real-time live overlay preview** over Page 1.
- **Optimize** (`8`) — Compress object streams with before/after size savings and view/edit/strip PDF metadata (title, author, subject, keywords, creator, producer).
- **Convert** (`9`) — Extract clean plain text or structured Markdown with a safe rendered HTML preview, copy-to-clipboard, and `.md`/`.txt` download.

## Tech Stack
- **React 18** (Create React App, lazy-loaded Studio modules)
- **pdf-lib** — In-browser PDF manipulation (merge, split, transform, watermark, page numbers, optimize, metadata)
- **pdfjs-dist** — In-browser PDF thumbnail rendering, live previews, and text extraction
- **Vercel** — Static edge hosting (zero cold starts, auto-deploy from `main`)

## Local Development

```bash
cd client
npm install
npm start
```

The app runs at `http://localhost:3000`.

### Production Build

```bash
cd client
npm run build
```

## Deployment (Vercel)
- **Root Directory:** `client`
- **Framework Preset:** Create React App
- **Build Command:** `npm run build`
- **Output Directory:** `build`
- **Live URL:** https://pdf-studio-local.vercel.app

## License

MIT License
