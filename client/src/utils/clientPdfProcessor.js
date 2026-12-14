/**
 * 100% Client-Side PDF Studio Processor
 * Runs entirely in the browser using pdf-lib + pdfjs-dist.
 * Files never leave the user's device — zero server cold starts, zero upload latency.
 */
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { pdfjsLib } from './pdfWorker';
import { createZipBlob } from './clientZip';

async function toBytes(file) {
  if (file instanceof Uint8Array) return file;
  if (file instanceof ArrayBuffer) return new Uint8Array(file);
  return new Uint8Array(await file.arrayBuffer());
}

function toPdfBlob(pdfBytes) {
  return new Blob([pdfBytes], { type: 'application/pdf' });
}

function parsePageRange1Based(rangeStr, totalPages) {
  const selected = new Set();
  for (const part of String(rangeStr || '').split(',').map(s => s.trim()).filter(Boolean)) {
    if (part.includes('-')) {
      const [s, e] = part.split('-').map(n => parseInt(n.trim(), 10));
      if (!Number.isNaN(s) && !Number.isNaN(e)) {
        for (let p = Math.max(1, s); p <= Math.min(totalPages, e); p++) {
          selected.add(p);
        }
      }
    } else {
      const p = parseInt(part, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= totalPages) {
        selected.add(p);
      }
    }
  }
  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Reorder, rotate, and delete/extract pages in a single lossless pass
 */
export async function transformPages(file, pageSpecs, onProgress) {
  onProgress?.(15);
  const srcBytes = await toBytes(file);
  const srcPdf = await PDFDocument.load(srcBytes);
  const newPdf = await PDFDocument.create();
  const pageCount = srcPdf.getPageCount();

  const validSpecs = pageSpecs.filter(
    s => typeof s.index === 'number' && s.index >= 0 && s.index < pageCount
  );
  if (validSpecs.length === 0) {
    throw new Error('At least one page must remain in the document');
  }

  onProgress?.(45);
  const copiedPages = await newPdf.copyPages(srcPdf, validSpecs.map(s => s.index));
  copiedPages.forEach((page, idx) => {
    const delta = Number(validSpecs[idx].rotation) || 0;
    if (delta !== 0) {
      const current = page.getRotation().angle || 0;
      const next = ((current + delta) % 360 + 360) % 360;
      page.setRotation(degrees(next));
    }
    newPdf.addPage(page);
  });

  onProgress?.(85);
  const outBytes = await newPdf.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Combine multiple PDF files in order
 */
export async function combinePDFs(files, onProgress) {
  if (!files || files.length < 2) {
    throw new Error('Add at least 2 PDF files to merge');
  }

  const mergedPdf = await PDFDocument.create();
  for (let i = 0; i < files.length; i++) {
    const bytes = await toBytes(files[i]);
    const pdf = await PDFDocument.load(bytes);
    const copied = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
    copied.forEach(p => mergedPdf.addPage(p));
    onProgress?.(Math.round(((i + 1) / files.length) * 80));
  }

  const outBytes = await mergedPdf.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Split a PDF into an array of { name, bytes, blob, size }
 */
export async function splitPDFToFiles(file, options = {}, onProgress) {
  onProgress?.(10);
  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes);
  const totalPages = pdf.getPageCount();
  const splitMode = options.splitMode || 'single';
  const pagesPerFile = Math.max(1, parseInt(options.pagesPerFile, 10) || 1);
  const pageRange = options.pageRange || `1-${totalPages}`;
  const results = [];

  if (splitMode === 'single') {
    for (let i = 0; i < totalPages; i++) {
      const out = await PDFDocument.create();
      const [page] = await out.copyPages(pdf, [i]);
      out.addPage(page);
      const data = await out.save({ useObjectStreams: true });
      results.push({
        name: `page_${String(i + 1).padStart(3, '0')}.pdf`,
        data,
        blob: toPdfBlob(data),
        size: data.length
      });
      onProgress?.(10 + Math.round(((i + 1) / totalPages) * 85));
    }
  } else if (splitMode === 'multi') {
    const totalChunks = Math.ceil(totalPages / pagesPerFile);
    let fileIndex = 1;
    for (let i = 0; i < totalPages; i += pagesPerFile) {
      const out = await PDFDocument.create();
      const indices = [];
      for (let j = 0; j < pagesPerFile && i + j < totalPages; j++) {
        indices.push(i + j);
      }
      const pages = await out.copyPages(pdf, indices);
      pages.forEach(p => out.addPage(p));
      const data = await out.save({ useObjectStreams: true });
      results.push({
        name: `part_${String(fileIndex).padStart(2, '0')}_pages_${i + 1}-${i + indices.length}.pdf`,
        data,
        blob: toPdfBlob(data),
        size: data.length
      });
      onProgress?.(10 + Math.round((fileIndex / totalChunks) * 85));
      fileIndex++;
    }
  } else if (splitMode === 'range') {
    const selected = parsePageRange1Based(pageRange, totalPages);
    if (selected.length === 0) {
      throw new Error('No valid pages found in the specified range');
    }
    const out = await PDFDocument.create();
    const pages = await out.copyPages(pdf, selected.map(p => p - 1));
    pages.forEach(p => out.addPage(p));
    const data = await out.save({ useObjectStreams: true });
    results.push({
      name: `range_${selected[0]}_${selected[selected.length - 1]}.pdf`,
      data,
      blob: toPdfBlob(data),
      size: data.length
    });
    onProgress?.(95);
  }

  onProgress?.(100);
  return results;
}

/**
 * Split PDF and bundle all outputs into a single ZIP Blob
 */
export async function splitPDFToZip(file, options = {}, onProgress) {
  const entries = await splitPDFToFiles(file, options, (p) => onProgress?.(Math.round(p * 0.9)));
  const zipBlob = createZipBlob(entries.map(e => ({ name: e.name, data: e.data })));
  onProgress?.(100);
  return { zipBlob, count: entries.length };
}

/**
 * Add rotated, centered text watermark to every page
 */
export async function addWatermark(file, watermarkText, options = {}, onProgress) {
  onProgress?.(20);
  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontSize = Number.isFinite(options.fontSize) ? options.fontSize : 60;
  const opacity = Number.isFinite(options.opacity) ? options.opacity : 0.3;
  const angle = Number.isFinite(options.angle) ? options.angle : -45;
  const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
  const textHeight = font.heightAtSize(fontSize);
  const radians = (angle * Math.PI) / 180;
  const pageCount = pdf.getPageCount();

  for (let i = 0; i < pageCount; i++) {
    const page = pdf.getPage(i);
    const { width, height } = page.getSize();
    const cx = width / 2;
    const cy = height / 2;
    const x = cx - (textWidth / 2) * Math.cos(radians) + (textHeight / 2) * Math.sin(radians);
    const y = cy - (textWidth / 2) * Math.sin(radians) - (textHeight / 2) * Math.cos(radians);

    page.drawText(watermarkText, {
      x,
      y,
      font,
      size: fontSize,
      opacity,
      color: rgb(0.5, 0.5, 0.5),
      rotate: degrees(angle)
    });
  }

  onProgress?.(85);
  const outBytes = await pdf.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Add page numbers using accurate font metrics
 */
export async function addPageNumbers(file, options = {}, onProgress) {
  onProgress?.(20);
  const {
    position = 'bottom-right',
    format = 'number',
    startNumber = 1,
    pageRange = '',
    fontSize = 12,
    margin = 20
  } = options;

  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages();
  const totalPages = pages.length;

  const pagesToNumber = pageRange && pageRange.trim()
    ? parsePageRange1Based(pageRange, totalPages).map(p => p - 1)
    : Array.from({ length: totalPages }, (_, i) => i);

  for (let i = 0; i < pagesToNumber.length; i++) {
    const page = pages[pagesToNumber[i]];
    const { width, height } = page.getSize();
    const currentNum = startNumber + i;

    let text;
    if (format === 'page-of-total') text = `Page ${currentNum} of ${pagesToNumber.length}`;
    else if (format === 'page-number') text = `Page ${currentNum}`;
    else text = `${currentNum}`;

    const textWidth = font.widthOfTextAtSize(text, fontSize);
    let x;
    let y;

    if (position.startsWith('top')) y = height - margin;
    else y = margin;

    if (position.endsWith('left')) x = margin;
    else if (position.endsWith('center')) x = (width - textWidth) / 2;
    else x = width - textWidth - margin;

    page.drawText(text, {
      x,
      y,
      font,
      size: fontSize,
      color: rgb(0, 0, 0)
    });
  }

  onProgress?.(85);
  const outBytes = await pdf.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Optimize/compress PDF streams and optionally strip metadata
 */
export async function compressPDF(file, options = {}, onProgress) {
  onProgress?.(25);
  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const quality = options.quality || 'medium';

  if (quality === 'low' || options.stripMetadata) {
    pdf.setTitle('');
    pdf.setAuthor('');
    pdf.setSubject('');
    pdf.setKeywords([]);
    pdf.setCreator('');
    pdf.setProducer('');
  }

  onProgress?.(75);
  const outBytes = await pdf.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: 100
  });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Read PDF metadata and page dimensions
 */
export async function getMetadata(file) {
  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes);
  const pageCount = pdf.getPageCount();
  const pages = [];

  for (let i = 0; i < pageCount; i++) {
    const { width, height } = pdf.getPage(i).getSize();
    pages.push({ index: i, width, height });
  }

  return {
    pageCount,
    title: pdf.getTitle() || '',
    author: pdf.getAuthor() || '',
    subject: pdf.getSubject() || '',
    creator: pdf.getCreator() || '',
    producer: pdf.getProducer() || '',
    keywords: pdf.getKeywords() || '',
    pages
  };
}

/**
 * Update PDF metadata properties
 */
export async function updateMetadata(file, metadata = {}, onProgress) {
  onProgress?.(25);
  const bytes = await toBytes(file);
  const pdf = await PDFDocument.load(bytes);

  if (metadata.title !== undefined) pdf.setTitle(String(metadata.title));
  if (metadata.author !== undefined) pdf.setAuthor(String(metadata.author));
  if (metadata.subject !== undefined) pdf.setSubject(String(metadata.subject));
  if (metadata.creator !== undefined) pdf.setCreator(String(metadata.creator));
  if (metadata.producer !== undefined) pdf.setProducer(String(metadata.producer));
  if (metadata.keywords !== undefined) {
    const kwArray = Array.isArray(metadata.keywords)
      ? metadata.keywords
      : String(metadata.keywords).split(',').map(k => k.trim()).filter(Boolean);
    pdf.setKeywords(kwArray);
  }

  onProgress?.(80);
  const outBytes = await pdf.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Extract plain text from every page in the browser using pdfjs-dist
 */
export async function extractText(file, onProgress) {
  const bytes = await toBytes(file);
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  try {
    const pageCount = pdf.numPages;
    const meta = await pdf.getMetadata().catch(() => ({ info: {} }));
    const pageTexts = [];

    for (let i = 1; i <= pageCount; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      let lastY = null;
      let pageStr = '';

      for (const item of textContent.items) {
        if (!('str' in item)) continue;
        const y = item.transform ? Math.round(item.transform[5]) : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 4) {
          pageStr += '\n';
        } else if (pageStr.length > 0 && !pageStr.endsWith(' ') && !pageStr.endsWith('\n')) {
          pageStr += ' ';
        }
        pageStr += item.str;
        lastY = y;
      }

      pageTexts.push(pageStr.trim());
      onProgress?.(Math.round((i / pageCount) * 95));
    }

    onProgress?.(100);
    return {
      text: pageTexts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim(),
      pageCount,
      info: meta?.info || {}
    };
  } finally {
    pdf.destroy();
  }
}

/**
 * Convert PDF text to structured Markdown in the browser
 */
export async function convertToMarkdown(file, onProgress) {
  const { text, pageCount, info } = await extractText(file, onProgress);
  let markdown = '';

  if (info?.Title) {
    markdown += `# ${info.Title}\n\n`;
  }

  const metaLines = [];
  if (info?.Author) metaLines.push(`**Author:** ${info.Author}`);
  if (info?.Subject) metaLines.push(`**Subject:** ${info.Subject}`);
  if (metaLines.length > 0) {
    markdown += `${metaLines.join('  \n')}\n\n---\n\n`;
  }

  const lines = text.split('\n');
  const formatted = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      formatted.push('');
      continue;
    }

    if (/^(Chapter|Section|Part|Module|Unit)\s+\d+/i.test(line) && line.length < 90) {
      formatted.push(`## ${line}`);
    } else if (/^\d+(\.\d+)*\s+[A-Z]/.test(line) && line.length < 80 && !/[.,:;]$/.test(line)) {
      const depth = (line.match(/\./g) || []).length;
      formatted.push(`${'#'.repeat(Math.min(depth + 2, 6))} ${line}`);
    } else if (/^[-*•◦▪►→]\s+/.test(line)) {
      formatted.push(`- ${line.replace(/^[-*•◦▪►→]\s+/, '')}`);
    } else if (/^[-=_]{3,}$/.test(line)) {
      formatted.push('---');
    } else {
      formatted.push(line);
    }
  }

  markdown += formatted.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { markdown, pageCount, info };
}

/**
 * Render PDF pages to PNG or JPEG images in the browser, with optional ZIP bundle
 */
export async function pdfToImages(file, options = {}, onProgress) {
  const {
    format = 'image/jpeg', // 'image/jpeg' | 'image/png'
    scale = 2,             // 1 = 72dpi, 2 = 144dpi, 3 = 216dpi
    quality = 0.9,
    pageRange = ''
  } = options;

  const bytes = await toBytes(file);
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const ext = format === 'image/png' ? 'png' : 'jpg';

  try {
    const totalPages = pdf.numPages;
    const pagesToRender = pageRange && pageRange.trim()
      ? parsePageRange1Based(pageRange, totalPages)
      : Array.from({ length: totalPages }, (_, i) => i + 1);

    if (pagesToRender.length === 0) {
      throw new Error('No valid pages found in the specified range');
    }

    const images = [];
    for (let idx = 0; idx < pagesToRender.length; idx++) {
      const pageNum = pagesToRender[idx];
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);

      // Paint white background for JPEG
      if (format === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      await page.render({ canvasContext: ctx, viewport }).promise;

      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode image'))),
          format,
          quality
        );
      });
      const data = new Uint8Array(await blob.arrayBuffer());
      canvas.width = 0;
      canvas.height = 0;

      images.push({
        name: `page_${String(pageNum).padStart(3, '0')}.${ext}`,
        pageNumber: pageNum,
        blob,
        data,
        size: data.length,
        url: URL.createObjectURL(blob)
      });

      onProgress?.(Math.round(((idx + 1) / pagesToRender.length) * 95));
    }

    const zipBlob = createZipBlob(images.map(img => ({ name: img.name, data: img.data })));
    onProgress?.(100);
    return { images, zipBlob };
  } finally {
    pdf.destroy();
  }
}

/**
 * Convert multiple JPG / PNG / WebP images into a single PDF document
 */
export async function imagesToPdf(imageFiles, options = {}, onProgress) {
  if (!imageFiles || imageFiles.length === 0) {
    throw new Error('Add at least one image');
  }

  const {
    pageSize = 'a4',          // 'fit' | 'a4' | 'letter'
    orientation = 'portrait', // 'portrait' | 'landscape'
    margin = 24               // pt
  } = options;

  const PAGE_SIZES = {
    a4: [595.28, 841.89],
    letter: [612, 792]
  };

  const pdfDoc = await PDFDocument.create();

  for (let i = 0; i < imageFiles.length; i++) {
    const file = imageFiles[i];
    const mime = (file.type || '').toLowerCase();
    let embedded;

    if (mime === 'image/jpeg' || mime === 'image/jpg' || /\.jpe?g$/i.test(file.name)) {
      embedded = await pdfDoc.embedJpg(await toBytes(file));
    } else if (mime === 'image/png' || /\.png$/i.test(file.name)) {
      embedded = await pdfDoc.embedPng(await toBytes(file));
    } else {
      // Convert WebP or other browser-supported formats via offscreen canvas to PNG
      const imgUrl = URL.createObjectURL(file);
      try {
        const imgEl = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error(`Unsupported image: ${file.name}`));
          el.src = imgUrl;
        });
        const canvas = document.createElement('canvas');
        canvas.width = imgEl.naturalWidth;
        canvas.height = imgEl.naturalHeight;
        canvas.getContext('2d').drawImage(imgEl, 0, 0);
        const pngBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        embedded = await pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
        canvas.width = 0;
        canvas.height = 0;
      } finally {
        URL.revokeObjectURL(imgUrl);
      }
    }

    const imgW = embedded.width;
    const imgH = embedded.height;

    let pageW;
    let pageH;
    if (pageSize === 'fit') {
      pageW = imgW + margin * 2;
      pageH = imgH + margin * 2;
    } else {
      const [baseW, baseH] = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
      pageW = orientation === 'landscape' ? baseH : baseW;
      pageH = orientation === 'landscape' ? baseW : baseH;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - margin * 2);
    const availH = Math.max(10, pageH - margin * 2);
    const ratio = Math.min(availW / imgW, availH / imgH, pageSize === 'fit' ? 1 : Infinity);
    const drawW = imgW * ratio;
    const drawH = imgH * ratio;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
    onProgress?.(Math.round(((i + 1) / imageFiles.length) * 85));
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Embed a PNG signature image onto one or all pages at normalized (0..1) coordinates
 */
export async function signPdf(file, signaturePngDataUrl, placement, onProgress) {
  onProgress?.(20);
  const bytes = await toBytes(file);
  const pdfDoc = await PDFDocument.load(bytes);

  const res = await fetch(signaturePngDataUrl);
  const sigBytes = new Uint8Array(await res.arrayBuffer());
  const sigImage = await pdfDoc.embedPng(sigBytes);

  const {
    pageNumber = 1,       // 1-based
    applyToAll = false,
    xPct = 0.65,          // center X (0..1 from left)
    yPct = 0.85,          // center Y (0..1 from top)
    widthPct = 0.24       // signature width relative to page width (0.05..0.8)
  } = placement;

  const totalPages = pdfDoc.getPageCount();
  const targetIndices = applyToAll
    ? Array.from({ length: totalPages }, (_, i) => i)
    : [Math.max(0, Math.min(totalPages - 1, pageNumber - 1))];

  const aspect = sigImage.height / Math.max(1, sigImage.width);

  for (const idx of targetIndices) {
    const page = pdfDoc.getPage(idx);
    const { width, height } = page.getSize();
    const drawW = width * widthPct;
    const drawH = drawW * aspect;
    // Convert top-left screen coordinates to bottom-left PDF coordinates
    const x = width * xPct - drawW / 2;
    const y = height * (1 - yPct) - drawH / 2;

    page.drawImage(sigImage, { x, y, width: drawW, height: drawH });
  }

  onProgress?.(85);
  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}

/**
 * Crop PDF pages using normalized inset percentages (0..0.45 each side)
 */
export async function cropPdf(file, cropInsets, options = {}, onProgress) {
  onProgress?.(20);
  const bytes = await toBytes(file);
  const pdfDoc = await PDFDocument.load(bytes);

  const { top = 0, right = 0, bottom = 0, left = 0 } = cropInsets;
  const { pageNumber = 1, applyToAll = true } = options;

  const totalPages = pdfDoc.getPageCount();
  const targetIndices = applyToAll
    ? Array.from({ length: totalPages }, (_, i) => i)
    : [Math.max(0, Math.min(totalPages - 1, pageNumber - 1))];

  for (const idx of targetIndices) {
    const page = pdfDoc.getPage(idx);
    const mediaBox = page.getCropBox() || page.getMediaBox();
    const x = mediaBox.x + mediaBox.width * left;
    const y = mediaBox.y + mediaBox.height * bottom;
    const w = Math.max(20, mediaBox.width * (1 - left - right));
    const h = Math.max(20, mediaBox.height * (1 - top - bottom));
    page.setCropBox(x, y, w, h);
    page.setMediaBox(x, y, w, h);
  }

  onProgress?.(85);
  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  return toPdfBlob(outBytes);
}
