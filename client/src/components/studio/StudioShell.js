import React, { useState, useRef, lazy, Suspense } from 'react';
import { useWorkspace, STUDIO_MODES } from '../../context/WorkspaceContext';
import { downloadBlob } from '../../utils/pdfApi';
import { formatFileSize } from '../../utils/fileValidation';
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

const PagesStudio = lazy(() => import('./PagesStudio'));
const MergeStudio = lazy(() => import('./MergeStudio'));
const SplitStudio = lazy(() => import('./SplitStudio'));
const ImagesStudio = lazy(() => import('./ImagesStudio'));
const SignStudio = lazy(() => import('./SignStudio'));
const CropStudio = lazy(() => import('./CropStudio'));
const StampStudio = lazy(() => import('./StampStudio'));
const OptimizeStudio = lazy(() => import('./OptimizeStudio'));
const ConvertStudio = lazy(() => import('./ConvertStudio'));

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

function StudioShell({ onTriggerOpenFile }) {
  const {
    activeMode,
    setActiveMode,
    activeFile,
    history,
    historyIndex,
    canUndo,
    canRedo,
    undo,
    redo,
    jumpToHistory,
    closeWorkspace,
    theme,
    toggleTheme,
    setCommandOpen,
    openFiles
  } = useWorkspace();

  const [showHistory, setShowHistory] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const handleDragEnter = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  };

  const handleDragLeave = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current -= 1;
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0;
      setDragOver(false);
    }
  };

  const handleDragOver = (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  };

  const handleDrop = (e) => {
    if (!e.dataTransfer?.files?.length) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragOver(false);
    openFiles(e.dataTransfer.files, activeMode);
  };

  const renderActiveStudio = () => {
    switch (activeMode) {
      case 'pages':
        return <PagesStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'merge':
        return <MergeStudio />;
      case 'split':
        return <SplitStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'images':
        return <ImagesStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'sign':
        return <SignStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'crop':
        return <CropStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'stamp':
        return <StampStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'optimize':
        return <OptimizeStudio onTriggerOpenFile={onTriggerOpenFile} />;
      case 'convert':
        return <ConvertStudio onTriggerOpenFile={onTriggerOpenFile} />;
      default:
        return <PagesStudio onTriggerOpenFile={onTriggerOpenFile} />;
    }
  };

  return (
    <div
      className="studio-shell"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragOver && (
        <div className="global-drop-overlay">
          <div className="drop-overlay-content">
            <div className="drop-icon"><PDFIcon /></div>
            <h2 className="drop-title">Drop PDF to load into Studio</h2>
            <p className="drop-subtitle">Replaces the active workspace document</p>
          </div>
        </div>
      )}

      {/* Top Studio Bar */}
      <header className="studio-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-brand"
            onClick={closeWorkspace}
            title="Return to Studio Home"
          >
            <span className="brand-mark small"><PDFIcon /></span>
            <span>PDF Studio</span>
          </button>

          <div className="topbar-divider" />

          {activeFile ? (
            <div className="active-doc-pill">
              <span className="active-doc-name" title={activeFile.name}>{activeFile.name}</span>
              <span className="active-doc-size">{formatFileSize(activeFile.size)}</span>
              <button
                type="button"
                className="active-doc-replace"
                onClick={onTriggerOpenFile}
              >
                Replace
              </button>
            </div>
          ) : (
            <button type="button" className="topbar-open-btn" onClick={onTriggerOpenFile}>
              Open PDF
            </button>
          )}
        </div>

        <div className="topbar-right">
          {history.length > 0 && (
            <div className="history-controls">
              <button
                type="button"
                className="topbar-btn"
                onClick={undo}
                disabled={!canUndo}
                title="Undo (Ctrl+Z)"
              >
                Undo
              </button>
              <button
                type="button"
                className="topbar-btn"
                onClick={redo}
                disabled={!canRedo}
                title="Redo (Ctrl+Y)"
              >
                Redo
              </button>
              <div className="history-dropdown-wrap">
                <button
                  type="button"
                  className={`topbar-btn ${showHistory ? 'active' : ''}`}
                  onClick={() => setShowHistory(v => !v)}
                  title="Session version history"
                >
                  v{historyIndex + 1}/{history.length}
                </button>
                {showHistory && (
                  <div className="history-popover">
                    <div className="history-popover-title">Session History</div>
                    {history.map((entry, idx) => (
                      <button
                        type="button"
                        key={entry.timestamp + idx}
                        className={`history-row ${idx === historyIndex ? 'current' : ''}`}
                        onClick={() => {
                          jumpToHistory(idx);
                          setShowHistory(false);
                        }}
                      >
                        <span className="history-step">v{idx + 1}</span>
                        <span className="history-label">{entry.label}</span>
                        <span className="history-size">{formatFileSize(entry.file.size)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeFile && (
            <button
              type="button"
              className="topbar-download-btn"
              onClick={() => downloadBlob(activeFile, activeFile.name)}
            >
              Download
            </button>
          )}

          <button
            type="button"
            className="nav-cmd-btn compact"
            onClick={() => setCommandOpen(true)}
            title="Open Command Palette (Ctrl+K)"
          >
            <kbd>Ctrl K</kbd>
          </button>

          <button
            type="button"
            className="topbar-btn"
            onClick={toggleTheme}
            title="Toggle color theme"
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      {/* Main Studio Body: Left Tool Rail + Active Module */}
      <div className="studio-body">
        <nav className="studio-rail" aria-label="Studio tools">
          {STUDIO_MODES.map((mode) => {
            const Icon = MODE_ICONS[mode.id];
            const isActive = activeMode === mode.id;
            return (
              <button
                type="button"
                key={mode.id}
                className={`rail-item ${isActive ? 'active' : ''}`}
                onClick={() => setActiveMode(mode.id)}
                title={`${mode.label} (${mode.shortcut})`}
              >
                <span className="rail-icon"><Icon /></span>
                <span className="rail-label">{mode.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="studio-workspace">
          <Suspense fallback={<div className="studio-loading-pane">Loading studio module...</div>}>
            <div key={activeMode} className="studio-mode-transition">
              {renderActiveStudio()}
            </div>
          </Suspense>
        </div>
      </div>
    </div>
  );
}

export default StudioShell;
