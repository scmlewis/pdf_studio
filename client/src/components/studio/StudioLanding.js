import React, { useState, useRef, useCallback } from 'react';
import { useWorkspace, STUDIO_MODES } from '../../context/WorkspaceContext';
import {
  ReorderIcon,
  CombineIcon,
  SplitIcon,
  ImageIcon,
  SignIcon,
  CropIcon,
  WatermarkIcon,
  CompressIcon,
  ConvertIcon,
  PDFIcon
} from '../Icons';
import './Studio.css';

const MODE_ICONS = {
  pages: ReorderIcon,
  merge: CombineIcon,
  split: SplitIcon,
  images: ImageIcon,
  sign: SignIcon,
  crop: CropIcon,
  stamp: WatermarkIcon,
  optimize: CompressIcon,
  convert: ConvertIcon
};

function StudioLanding() {
  const { openFiles, enterModeWithoutFile, setCommandOpen, theme, toggleTheme } = useWorkspace();
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);
  const fileInputRef = useRef(null);

  const handleDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files?.length > 0) {
      openFiles(e.dataTransfer.files);
    }
  }, [openFiles]);

  const handleFileChange = (e) => {
    if (e.target.files?.length > 0) {
      openFiles(e.target.files);
    }
    e.target.value = '';
  };

  return (
    <div
      className={`studio-landing ${isDragging ? 'is-dragging' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />

      <header className="landing-nav">
        <div className="landing-brand">
          <span className="brand-mark" aria-hidden="true">
            <PDFIcon />
          </span>
          <span className="brand-name">PDF Studio</span>
        </div>
        <div className="landing-nav-actions">
          <button
            type="button"
            className="nav-cmd-btn"
            onClick={() => setCommandOpen(true)}
          >
            <span>Quick actions</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button
            type="button"
            className="nav-icon-btn"
            onClick={toggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      <main className="landing-main">
        <section className="landing-hero">
          <div className="landing-copy">
            <span className="landing-eyebrow">100% Local PDF Studio</span>
            <h1 className="landing-title">One workspace for every PDF edit.</h1>
            <p className="landing-subtitle">
              Reorder, rotate, stamp, compress, split, or convert directly in your browser. Files never leave your device.
            </p>
            <div className="landing-cta-row">
              <button
                type="button"
                className="studio-btn-primary"
                onClick={() => fileInputRef.current?.click()}
              >
                Open PDF
              </button>
              <button
                type="button"
                className="studio-btn-secondary"
                onClick={() => enterModeWithoutFile('merge')}
              >
                Merge Multiple
              </button>
            </div>
          </div>

          <button
            type="button"
            className={`landing-drop-stage ${isDragging ? 'active' : ''}`}
            onClick={() => fileInputRef.current?.click()}
          >
            <div className="drop-stage-sheet" aria-hidden="true">
              <div className="sheet-line short" />
              <div className="sheet-line" />
              <div className="sheet-line" />
              <div className="sheet-line medium" />
              <div className="sheet-badge">
                <PDFIcon />
              </div>
            </div>
            <div className="drop-stage-copy">
              <strong>{isDragging ? 'Release to open in Studio' : 'Drop PDF files here'}</strong>
              <span>Single file opens the Visual Page Stage. Multiple files open Merge.</span>
            </div>
          </button>
        </section>

        <section className="landing-modes" aria-label="Studio modes">
          <div className="landing-modes-grid">
            {STUDIO_MODES.map((mode) => {
              const Icon = MODE_ICONS[mode.id];
              return (
                <button
                  type="button"
                  key={mode.id}
                  className="landing-mode-card"
                  onClick={() => enterModeWithoutFile(mode.id)}
                >
                  <div className="mode-card-head">
                    <span className="mode-card-icon">
                      <Icon />
                    </span>
                    <kbd>{mode.shortcut}</kbd>
                  </div>
                  <h3>{mode.label}</h3>
                  <p>{mode.shortDesc}</p>
                </button>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}

export default StudioLanding;
