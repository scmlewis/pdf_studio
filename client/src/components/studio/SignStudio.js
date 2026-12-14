import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useWorkspace } from '../../context/WorkspaceContext';
import { pdfjsLib, renderPageToObjectUrl, revokeObjectUrls } from '../../utils/pdfWorker';
import { downloadBlob } from '../../utils/pdfApi';
import { signPdf } from '../../utils/clientPdfProcessor';
import ProgressIndicator from '../ProgressIndicator';
import ErrorAlert from '../ErrorAlert';

function SignStudio({ onTriggerOpenFile }) {
  const { activeFile, commitResultToWorkspace, showToast } = useWorkspace();
  const [sigTab, setSigTab] = useState('draw'); // 'draw' | 'type' | 'upload'
  const [inkColor, setInkColor] = useState('#111827');
  const [typedText, setTypedText] = useState('Alex Morgan');
  const [signatureDataUrl, setSignatureDataUrl] = useState(null);

  // Placement state (normalized 0..1)
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [xPct, setXPct] = useState(0.72);
  const [yPct, setYPct] = useState(0.84);
  const [widthPct, setWidthPct] = useState(0.24);
  const [applyToAll, setApplyToAll] = useState(false);

  const [previewUrl, setPreviewUrl] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  const pdfRef = useRef(null);
  const previewUrlRef = useRef(null);
  const padCanvasRef = useRef(null);
  const drawingRef = useRef(false);
  const pageFrameRef = useRef(null);
  const draggingSigRef = useRef(false);
  const uploadSigRef = useRef(null);

  // Load PDF document when activeFile changes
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

  // Generate PNG data URL from typed text
  const buildTypedSignature = useCallback((text, color) => {
    if (!text.trim()) {
      setSignatureDataUrl(null);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 150;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = color;
    ctx.font = 'italic 64px "Brush Script MT", "Segoe Script", "Apple Chancery", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    setSignatureDataUrl(canvas.toDataURL('image/png'));
  }, []);

  useEffect(() => {
    if (sigTab === 'type') {
      buildTypedSignature(typedText, inkColor);
    }
  }, [sigTab, typedText, inkColor, buildTypedSignature]);

  // Drawing pad handlers
  const getCanvasPoint = (e) => {
    const canvas = padCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height
    };
  };

  const handlePadDown = (e) => {
    const canvas = padCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const ctx = canvas.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handlePadMove = (e) => {
    if (!drawingRef.current || !padCanvasRef.current) return;
    const ctx = padCanvasRef.current.getContext('2d');
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handlePadUp = () => {
    if (!drawingRef.current || !padCanvasRef.current) return;
    drawingRef.current = false;
    setSignatureDataUrl(padCanvasRef.current.toDataURL('image/png'));
  };

  const clearPad = () => {
    const canvas = padCanvasRef.current;
    if (canvas) {
      canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    }
    setSignatureDataUrl(null);
  };

  const handleUploadSig = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSignatureDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Dragging signature on live page
  const updateSigPositionFromEvent = (clientX, clientY) => {
    const frame = pageFrameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const nx = Math.max(0.06, Math.min(0.94, (clientX - rect.left) / rect.width));
    const ny = Math.max(0.05, Math.min(0.95, (clientY - rect.top) / rect.height));
    setXPct(nx);
    setYPct(ny);
  };

  const handleFrameClick = (e) => {
    if (!signatureDataUrl) return;
    updateSigPositionFromEvent(e.clientX, e.clientY);
  };

  const handleSigPointerDown = (e) => {
    e.stopPropagation();
    draggingSigRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handleSigPointerMove = (e) => {
    if (!draggingSigRef.current) return;
    updateSigPositionFromEvent(e.clientX, e.clientY);
  };

  const handleSigPointerUp = () => {
    draggingSigRef.current = false;
  };

  const handleApplySign = async (shouldDownload) => {
    if (!activeFile || !signatureDataUrl) {
      setError('Create or upload a signature first');
      return;
    }

    setProcessing(true);
    setError(null);
    setProgress(0);

    try {
      const pdfBlob = await signPdf(
        activeFile,
        signatureDataUrl,
        { pageNumber: pageNum, applyToAll, xPct, yPct, widthPct },
        setProgress
      );
      const base = activeFile.name.replace(/\.pdf$/i, '');
      const filename = `${base}-signed.pdf`;

      if (shouldDownload) downloadBlob(pdfBlob, filename);
      await commitResultToWorkspace(pdfBlob, filename, `Signed (page ${applyToAll ? 'all' : pageNum})`, 'sign');
      showToast('Signature embedded in PDF', 'success');
    } catch (err) {
      const msg = err?.message || 'Failed to sign PDF';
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
            <p>Open a PDF to draw, type, or upload a signature and place it live on any page.</p>
            <button type="button" className="studio-btn-primary" onClick={onTriggerOpenFile}>
              Open PDF
            </button>
          </div>
        </div>
        <aside className="studio-inspector">
          <div className="inspector-section">
            <h3 className="inspector-heading">Sign PDF</h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
              Draw with mouse or touch, type a cursive signature, or upload a transparent PNG.
            </p>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="studio-split">
      <ProgressIndicator isLoading={processing} progress={progress} message="Embedding signature..." />

      <input
        ref={uploadSigRef}
        type="file"
        accept="image/png,image/jpeg"
        onChange={handleUploadSig}
        style={{ display: 'none' }}
      />

      <div className="studio-stage">
        <div className="stage-header">
          <div className="stage-title-group">
            <h2>Sign PDF</h2>
            <p>Click or drag your signature directly on the page to position it.</p>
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
            <div
              ref={pageFrameRef}
              className="stamp-page-frame"
              onClick={handleFrameClick}
              style={{ cursor: signatureDataUrl ? 'crosshair' : 'default' }}
            >
              <img src={previewUrl} alt={`Page ${pageNum}`} className="stamp-page-img" />
              {signatureDataUrl && (
                <div
                  className="sig-placed-overlay"
                  style={{
                    left: `${xPct * 100}%`,
                    top: `${yPct * 100}%`,
                    width: `${widthPct * 100}%`
                  }}
                  onPointerDown={handleSigPointerDown}
                  onPointerMove={handleSigPointerMove}
                  onPointerUp={handleSigPointerUp}
                >
                  <img src={signatureDataUrl} alt="Signature preview" />
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: 'var(--text-muted)' }}>Loading page preview...</p>
          )}
        </div>
      </div>

      <aside className="studio-inspector">
        <div className="inspector-section">
          <div className="segmented-control" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <button
              type="button"
              className={`segmented-btn ${sigTab === 'draw' ? 'active' : ''}`}
              onClick={() => setSigTab('draw')}
            >
              Draw
            </button>
            <button
              type="button"
              className={`segmented-btn ${sigTab === 'type' ? 'active' : ''}`}
              onClick={() => setSigTab('type')}
            >
              Type
            </button>
            <button
              type="button"
              className={`segmented-btn ${sigTab === 'upload' ? 'active' : ''}`}
              onClick={() => setSigTab('upload')}
            >
              Upload
            </button>
          </div>

          {sigTab === 'draw' && (
            <>
              <canvas
                ref={padCanvasRef}
                width={420}
                height={140}
                className="sig-pad-canvas"
                onPointerDown={handlePadDown}
                onPointerMove={handlePadMove}
                onPointerUp={handlePadUp}
                onPointerLeave={handlePadUp}
              />
              <div className="stage-toolbar" style={{ justifyContent: 'space-between' }}>
                <div className="stage-toolbar">
                  {[
                    ['#111827', 'Black'],
                    ['#1d4ed8', 'Blue'],
                    ['#b91c1c', 'Red']
                  ].map(([hex, label]) => (
                    <button
                      type="button"
                      key={hex}
                      className={`stage-chip ${inkColor === hex ? 'active' : ''}`}
                      onClick={() => setInkColor(hex)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button type="button" className="stage-chip" onClick={clearPad}>
                  Clear
                </button>
              </div>
            </>
          )}

          {sigTab === 'type' && (
            <>
              <div className="inspector-field">
                <label>Signature Text</label>
                <input
                  type="text"
                  className="inspector-input"
                  value={typedText}
                  onChange={(e) => setTypedText(e.target.value)}
                  placeholder="Your Name"
                />
              </div>
              <div className="stage-toolbar">
                {[
                  ['#111827', 'Black'],
                  ['#1d4ed8', 'Blue'],
                  ['#b91c1c', 'Red']
                ].map(([hex, label]) => (
                  <button
                    type="button"
                    key={hex}
                    className={`stage-chip ${inkColor === hex ? 'active' : ''}`}
                    onClick={() => setInkColor(hex)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}

          {sigTab === 'upload' && (
            <button
              type="button"
              className="studio-btn-secondary studio-btn-full"
              onClick={() => uploadSigRef.current?.click()}
            >
              Choose Signature PNG / JPG
            </button>
          )}
        </div>

        <div className="inspector-section">
          <div className="inspector-field">
            <label>
              <span>Signature Width</span>
              <span>{Math.round(widthPct * 100)}%</span>
            </label>
            <input
              type="range"
              min="0.08"
              max="0.55"
              step="0.01"
              value={widthPct}
              onChange={(e) => setWidthPct(parseFloat(e.target.value))}
              className="slider"
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={applyToAll}
              onChange={(e) => setApplyToAll(e.target.checked)}
            />
            Apply to all {totalPages} pages
          </label>
        </div>

        <div className="inspector-footer">
          <button
            type="button"
            className="studio-btn-secondary studio-btn-full"
            disabled={!signatureDataUrl || processing}
            onClick={() => handleApplySign(false)}
          >
            Apply & Continue Editing
          </button>
          <button
            type="button"
            className="studio-btn-primary studio-btn-full"
            disabled={!signatureDataUrl || processing}
            onClick={() => handleApplySign(true)}
          >
            Sign & Download PDF
          </button>
        </div>
      </aside>
    </div>
  );
}

export default SignStudio;
