import React, { useState, useEffect, useRef } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { downloadBlob } from '../../utils/pdfApi';
import { pdfToImages, imagesToPdf } from '../../utils/clientPdfProcessor';
import { revokeObjectUrls } from '../../utils/pdfWorker';
import { formatFileSize } from '../../utils/fileValidation';
import ProgressIndicator from '../ProgressIndicator';
import ErrorAlert from '../ErrorAlert';

function ImagesStudio({ onTriggerOpenFile }) {
  const { activeFile, commitResultToWorkspace, setActiveMode, showToast } = useWorkspace();
  const [subMode, setSubMode] = useState(() => (activeFile ? 'pdf2img' : 'img2pdf'));

  // PDF -> Images state
  const [imgFormat, setImgFormat] = useState('image/jpeg');
  const [imgScale, setImgScale] = useState(2);
  const [pageRange, setPageRange] = useState('');
  const [exported, setExported] = useState(null); // { images, zipBlob }
  const exportedUrlsRef = useRef([]);

  // Images -> PDF state
  const [imageFiles, setImageFiles] = useState([]);
  const [pageSize, setPageSize] = useState('a4');
  const [orientation, setOrientation] = useState('portrait');
  const [margin, setMargin] = useState(24);
  const [dragIdx, setDragIdx] = useState(null);
  const imgInputRef = useRef(null);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  useEffect(() => {
    return () => {
      revokeObjectUrls(exportedUrlsRef.current);
      exportedUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    revokeObjectUrls(exportedUrlsRef.current);
    exportedUrlsRef.current = [];
    setExported(null);
  }, [activeFile]);

  const handleExportImages = async () => {
    if (!activeFile) return;
    setProcessing(true);
    setError(null);
    setProgress(0);

    try {
      revokeObjectUrls(exportedUrlsRef.current);
      const result = await pdfToImages(
        activeFile,
        { format: imgFormat, scale: imgScale, quality: 0.9, pageRange },
        setProgress
      );
      exportedUrlsRef.current = result.images.map(i => i.url);
      setExported(result);
      showToast(`Rendered ${result.images.length} image(s)`, 'success');
    } catch (err) {
      const msg = err?.message || 'Failed to render PDF to images';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setProcessing(false);
      setProgress(0);
    }
  };

  const handleAddImages = (e) => {
    const incoming = Array.from(e.target.files || []).filter(f => f.type.startsWith('image/'));
    if (incoming.length > 0) {
      setImageFiles(prev => [...prev, ...incoming]);
      setError(null);
    }
    e.target.value = '';
  };

  const moveImage = (from, to) => {
    if (to < 0 || to >= imageFiles.length || from === to) return;
    setImageFiles(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const handleBuildPdf = async (shouldDownload, openInPages) => {
    if (imageFiles.length === 0) {
      setError('Add at least one image');
      return;
    }

    setProcessing(true);
    setError(null);
    setProgress(0);

    try {
      const pdfBlob = await imagesToPdf(
        imageFiles,
        { pageSize, orientation, margin },
        setProgress
      );
      const base = imageFiles[0].name.replace(/\.[^.]+$/, '');
      const filename = `${base}-images.pdf`;

      if (shouldDownload) {
        downloadBlob(pdfBlob, filename);
      }
      await commitResultToWorkspace(pdfBlob, filename, `Created from ${imageFiles.length} image(s)`, 'images');
      showToast(`Created PDF from ${imageFiles.length} image(s)`, 'success');
      if (openInPages) {
        setActiveMode('pages');
      }
    } catch (err) {
      const msg = err?.message || 'Failed to create PDF from images';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setProcessing(false);
      setProgress(0);
    }
  };

  return (
    <div className="studio-split">
      <ProgressIndicator
        isLoading={processing}
        progress={progress}
        message={subMode === 'pdf2img' ? 'Rendering PDF pages to images...' : 'Building PDF from images...'}
      />

      <input
        ref={imgInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={handleAddImages}
        style={{ display: 'none' }}
      />

      <div className="studio-stage">
        <div className="stage-header">
          <div className="stage-title-group">
            <h2>{subMode === 'pdf2img' ? 'PDF to Images' : 'Images to PDF'}</h2>
            <p>
              {subMode === 'pdf2img'
                ? 'Export PDF pages as high-resolution JPG or PNG files, individually or in one ZIP.'
                : 'Combine JPG, PNG, or WebP images into a clean, multi-page PDF document.'}
            </p>
          </div>
          {subMode === 'img2pdf' && (
            <button type="button" className="studio-btn-secondary" onClick={() => imgInputRef.current?.click()}>
              Add Images
            </button>
          )}
        </div>

        <ErrorAlert error={error} onDismiss={() => setError(null)} />

        {subMode === 'pdf2img' ? (
          !activeFile ? (
            <div className="stage-empty-card">
              <h3>No PDF loaded yet</h3>
              <p>Open a PDF to render its pages into crisp JPG or PNG images locally in your browser.</p>
              <button type="button" className="studio-btn-primary" onClick={onTriggerOpenFile}>
                Open PDF
              </button>
            </div>
          ) : exported ? (
            <div className="image-export-grid">
              {exported.images.map((img) => (
                <div key={img.name} className="image-export-card">
                  <img src={img.url} alt={`Page ${img.pageNumber}`} className="image-export-thumb" />
                  <div className="image-export-footer">
                    <span>Page {img.pageNumber} ({formatFileSize(img.size)})</span>
                    <button
                      type="button"
                      className="page-mini-btn"
                      onClick={() => downloadBlob(img.blob, img.name)}
                      title={`Download ${img.name}`}
                    >
                      ↓
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="stage-empty-card">
              <h3>Ready to render {activeFile.name}</h3>
              <p>Pick your format and resolution in the inspector, then click Render Images.</p>
              <button type="button" className="studio-btn-primary" onClick={handleExportImages} disabled={processing}>
                Render Images
              </button>
            </div>
          )
        ) : imageFiles.length === 0 ? (
          <div className="stage-empty-card">
            <h3>Add images to build a PDF</h3>
            <p>Select JPG, PNG, or WebP files, drag them into order, and export as a single PDF.</p>
            <button type="button" className="studio-btn-primary" onClick={() => imgInputRef.current?.click()}>
              Select Images
            </button>
          </div>
        ) : (
          <div className="merge-file-list">
            {imageFiles.map((file, idx) => (
              <div
                key={`${file.name}-${file.size}-${idx}`}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null) moveImage(dragIdx, idx);
                  setDragIdx(null);
                }}
                onDragEnd={() => setDragIdx(null)}
                className="merge-file-row"
              >
                <span className="merge-drag-grip">⋮⋮</span>
                <span className="merge-file-index">{idx + 1}</span>
                <div className="merge-file-info">
                  <strong>{file.name}</strong>
                  <span>{formatFileSize(file.size)}</span>
                </div>
                <div className="stage-toolbar">
                  <button
                    type="button"
                    className="page-mini-btn"
                    disabled={idx === 0}
                    onClick={() => moveImage(idx, idx - 1)}
                    title="Move up"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="page-mini-btn"
                    disabled={idx === imageFiles.length - 1}
                    onClick={() => moveImage(idx, idx + 1)}
                    title="Move down"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="page-mini-btn danger"
                    onClick={() => setImageFiles(prev => prev.filter((_, i) => i !== idx))}
                    title="Remove"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <aside className="studio-inspector">
        <div className="inspector-section">
          <div className="segmented-control">
            <button
              type="button"
              className={`segmented-btn ${subMode === 'pdf2img' ? 'active' : ''}`}
              onClick={() => setSubMode('pdf2img')}
            >
              PDF → Images
            </button>
            <button
              type="button"
              className={`segmented-btn ${subMode === 'img2pdf' ? 'active' : ''}`}
              onClick={() => setSubMode('img2pdf')}
            >
              Images → PDF
            </button>
          </div>
        </div>

        {subMode === 'pdf2img' ? (
          <>
            <div className="inspector-section">
              <div className="inspector-field">
                <label>Image Format</label>
                <select
                  className="inspector-select"
                  value={imgFormat}
                  onChange={(e) => setImgFormat(e.target.value)}
                >
                  <option value="image/jpeg">JPG (Smaller file size)</option>
                  <option value="image/png">PNG (Lossless quality)</option>
                </select>
              </div>

              <div className="inspector-field">
                <label>Resolution</label>
                <select
                  className="inspector-select"
                  value={imgScale}
                  onChange={(e) => setImgScale(Number(e.target.value))}
                >
                  <option value={1}>Standard (72 DPI)</option>
                  <option value={2}>High (144 DPI)</option>
                  <option value={3}>Ultra (216 DPI)</option>
                </select>
              </div>

              <div className="inspector-field">
                <label>Page Range (optional)</label>
                <input
                  type="text"
                  className="inspector-input"
                  value={pageRange}
                  onChange={(e) => setPageRange(e.target.value)}
                  placeholder="All pages (e.g. 1-3, 5)"
                />
              </div>
            </div>

            <div className="inspector-footer">
              {exported && (
                <button
                  type="button"
                  className="studio-btn-primary studio-btn-full"
                  onClick={() => {
                    const base = activeFile.name.replace(/\.pdf$/i, '');
                    downloadBlob(exported.zipBlob, `${base}-images.zip`);
                  }}
                >
                  Download All as ZIP ({exported.images.length})
                </button>
              )}
              <button
                type="button"
                className={`${exported ? 'studio-btn-secondary' : 'studio-btn-primary'} studio-btn-full`}
                disabled={!activeFile || processing}
                onClick={handleExportImages}
              >
                {exported ? 'Re-render Images' : 'Render Images'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="inspector-section">
              <div className="inspector-field">
                <label>Page Size</label>
                <select
                  className="inspector-select"
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value)}
                >
                  <option value="a4">A4 (210 × 297 mm)</option>
                  <option value="letter">US Letter (8.5 × 11 in)</option>
                  <option value="fit">Fit to Image Size</option>
                </select>
              </div>

              {pageSize !== 'fit' && (
                <div className="inspector-field">
                  <label>Orientation</label>
                  <select
                    className="inspector-select"
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value)}
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>
              )}

              <div className="inspector-field">
                <label>Margin</label>
                <select
                  className="inspector-select"
                  value={margin}
                  onChange={(e) => setMargin(Number(e.target.value))}
                >
                  <option value={0}>No Margin (0 pt)</option>
                  <option value={24}>Small Margin (24 pt)</option>
                  <option value={48}>Large Margin (48 pt)</option>
                </select>
              </div>
            </div>

            <div className="inspector-footer">
              <button
                type="button"
                className="studio-btn-secondary studio-btn-full"
                disabled={imageFiles.length === 0 || processing}
                onClick={() => handleBuildPdf(false, true)}
              >
                Create & Open in Pages
              </button>
              <button
                type="button"
                className="studio-btn-primary studio-btn-full"
                disabled={imageFiles.length === 0 || processing}
                onClick={() => handleBuildPdf(true, false)}
              >
                Create & Download PDF
              </button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

export default ImagesStudio;
