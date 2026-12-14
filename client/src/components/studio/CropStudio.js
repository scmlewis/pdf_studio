import React, { useState, useEffect, useRef } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { pdfjsLib, renderPageToObjectUrl, revokeObjectUrls } from '../../utils/pdfWorker';
import { downloadBlob } from '../../utils/pdfApi';
import { cropPdf } from '../../utils/clientPdfProcessor';
import ProgressIndicator from '../ProgressIndicator';
import ErrorAlert from '../ErrorAlert';

function CropStudio({ onTriggerOpenFile }) {
  const { activeFile, commitResultToWorkspace, showToast } = useWorkspace();
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [top, setTop] = useState(0);
  const [right, setRight] = useState(0);
  const [bottom, setBottom] = useState(0);
  const [left, setLeft] = useState(0);
  const [applyToAll, setApplyToAll] = useState(true);

  const [previewUrl, setPreviewUrl] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  const pdfRef = useRef(null);
  const previewUrlRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    const cleanup = () => {
      if (previewUrlRef.current) {
        revokeObjectUrls([previewUrlRef.current]);
        previewUrlRef.current = null;
      }
      if (pdfRef.current) {
        pdfRef.current.destroy();
        pdfRef.current = null;
      }
    };

    if (!activeFile) {
      cleanup();
      setPreviewUrl(null);
      setTotalPages(1);
      setPageNum(1);
      return cleanup;
    }

    const loadDoc = async () => {
      cleanup();
      try {
        const buffer = await activeFile.arrayBuffer();
        if (cancelled) return;
        const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
        if (cancelled) {
          pdf.destroy();
          return;
        }
        pdfRef.current = pdf;
        setTotalPages(pdf.numPages);
        setPageNum(1);
        const page = await pdf.getPage(1);
        const { url } = await renderPageToObjectUrl(page, 1.15, 0.86);
        if (cancelled) {
          revokeObjectUrls([url]);
          return;
        }
        previewUrlRef.current = url;
        setPreviewUrl(url);
      } catch {
        if (!cancelled) setError('Could not load PDF preview');
      }
    };

    loadDoc();
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [activeFile]);

  const changePage = async (nextPage) => {
    if (!pdfRef.current || nextPage < 1 || nextPage > totalPages) return;
    setPageNum(nextPage);
    try {
      const page = await pdfRef.current.getPage(nextPage);
      const { url } = await renderPageToObjectUrl(page, 1.15, 0.86);
      if (previewUrlRef.current) revokeObjectUrls([previewUrlRef.current]);
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch {
      setError('Failed to render page');
    }
  };

  const setUniformTrim = (pct) => {
    setTop(pct);
    setRight(pct);
    setBottom(pct);
    setLeft(pct);
  };

  const hasCrop = top > 0 || right > 0 || bottom > 0 || left > 0;

  const handleApplyCrop = async (shouldDownload) => {
    if (!activeFile || !hasCrop) return;
    setProcessing(true);
    setError(null);
    setProgress(0);

    try {
      const pdfBlob = await cropPdf(
        activeFile,
        { top: top / 100, right: right / 100, bottom: bottom / 100, left: left / 100 },
        { pageNumber: pageNum, applyToAll },
        setProgress
      );
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const filename = `${base}-cropped.pdf`;

      if (shouldDownload) downloadBlob(pdfBlob, filename);
      await commitResultToWorkspace(pdfBlob, filename, `Cropped (${applyToAll ? 'all pages' : `page ${pageNum}`})`, 'crop');
      setUniformTrim(0);
      showToast('PDF cropped successfully', 'success');
    } catch (err) {
      const msg = err?.message || 'Failed to crop PDF';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setProcessing(false);
      setProgress(0);
    }
  };

  if (!activeFile) {
    return (
      <div className="studio-split">
        <div className="studio-stage">
          <div className="stage-empty-card">
            <h3>No PDF loaded yet</h3>
            <p>Open a PDF to trim margins visually across one page or the entire document.</p>
            <button type="button" className="studio-btn-primary" onClick={onTriggerOpenFile}>
              Open PDF
            </button>
          </div>
        </div>
        <aside className="studio-inspector">
          <div className="inspector-section">
            <h3 className="inspector-heading">Crop PDF</h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Remove white margins or unwanted headers and footers with a live shaded crop mask.
            </p>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="studio-split">
      <ProgressIndicator isLoading={processing} progress={progress} message="Cropping PDF..." />

      <div className="studio-stage">
        <div className="stage-header">
          <div className="stage-title-group">
            <h2>Crop PDF</h2>
            <p>Adjust margins in the inspector to trim shaded outer areas.</p>
          </div>
          <div className="page-nav-bar">
            <button
              type="button"
              className="stage-chip"
              disabled={pageNum <= 1}
              onClick={() => changePage(pageNum - 1)}
            >
              Prev
            </button>
            <span className="page-nav-label">Page {pageNum} / {totalPages}</span>
            <button
              type="button"
              className="stage-chip"
              disabled={pageNum >= totalPages}
              onClick={() => changePage(pageNum + 1)}
            >
              Next
            </button>
          </div>
        </div>

        <ErrorAlert error={error} onDismiss={() => setError(null)} />

        <div className="stamp-canvas-shell">
          {previewUrl ? (
            <div className="stamp-page-frame">
              <img src={previewUrl} alt={`Page ${pageNum}`} className="stamp-page-img" />
              <div className="crop-mask-layer">
                <div className="crop-shade" style={{ top: 0, left: 0, right: 0, height: `${top}%` }} />
                <div className="crop-shade" style={{ bottom: 0, left: 0, right: 0, height: `${bottom}%` }} />
                <div className="crop-shade" style={{ top: `${top}%`, bottom: `${bottom}%`, left: 0, width: `${left}%` }} />
                <div className="crop-shade" style={{ top: `${top}%`, bottom: `${bottom}%`, right: 0, width: `${right}%` }} />
                <div
                  className="crop-window"
                  style={{
                    top: `${top}%`,
                    right: `${right}%`,
                    bottom: `${bottom}%`,
                    left: `${left}%`
                  }}
                />
              </div>
            </div>
          ) : (
            <p style={{ color: 'var(--text-muted)' }}>Loading page preview...</p>
          )}
        </div>
      </div>

      <aside className="studio-inspector">
        <div className="inspector-section">
          <h3 className="inspector-heading">Quick Presets</h3>
          <div className="stage-toolbar">
            <button type="button" className="stage-chip" onClick={() => setUniformTrim(5)}>Trim 5%</button>
            <button type="button" className="stage-chip" onClick={() => setUniformTrim(10)}>Trim 10%</button>
            <button type="button" className="stage-chip" onClick={() => setUniformTrim(15)}>Trim 15%</button>
            <button type="button" className="stage-chip" onClick={() => setUniformTrim(0)} disabled={!hasCrop}>Reset</button>
          </div>
        </div>

        <div className="inspector-section">
          <h3 className="inspector-heading">Margins</h3>
          {[
            ['Top', top, setTop],
            ['Right', right, setRight],
            ['Bottom', bottom, setBottom],
            ['Left', left, setLeft]
          ].map(([label, val, setter]) => (
            <div className="inspector-field" key={label}>
              <label>
                <span>{label}</span>
                <span>{val}%</span>
              </label>
              <input
                type="range"
                min="0"
                max="40"
                step="1"
                value={val}
                onChange={(e) => setter(parseInt(e.target.value, 10))}
                className="slider"
              />
            </div>
          ))}

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-secondary)', cursor: 'pointer', marginTop: '4px' }}>
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={(e) => setApplyToAll(e.target.checked)}
            />
            Apply crop to all {totalPages} pages
          </label>
        </div>

        <div className="inspector-footer">
          <button
            type="button"
            className="studio-btn-secondary studio-btn-full"
            disabled={!hasCrop || processing}
            onClick={() => handleApplyCrop(false)}
          >
            Apply & Continue Editing
          </button>
          <button
            type="button"
            className="studio-btn-primary studio-btn-full"
            disabled={!hasCrop || processing}
            onClick={() => handleApplyCrop(true)}
          >
            Crop & Download PDF
          </button>
        </div>
      </aside>
    </div>
  );
}

export default CropStudio;
