import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { getAppSettings } from '../utils/pdfApi';
import { savePDF } from '../utils/pdfStorage';

const WorkspaceContext = createContext(null);

export const STUDIO_MODES = [
  {
    id: 'pages',
    label: 'Pages',
    shortDesc: 'Reorder, rotate, delete, or extract pages on one visual stage',
    shortcut: '1',
    keywords: ['reorder', 'rotate', 'delete', 'extract', 'organize', 'pages', 'remove']
  },
  {
    id: 'merge',
    label: 'Merge',
    shortDesc: 'Combine multiple PDFs in custom drag-and-drop order',
    shortcut: '2',
    keywords: ['combine', 'merge', 'join', 'append']
  },
  {
    id: 'split',
    label: 'Split',
    shortDesc: 'Split into individual files, chunks, or custom ranges with ZIP export',
    shortcut: '3',
    keywords: ['split', 'slice', 'zip', 'separate', 'range']
  },
  {
    id: 'images',
    label: 'Images',
    shortDesc: 'Export PDF pages to JPG/PNG (ZIP) or turn images into a PDF',
    shortcut: '4',
    keywords: ['jpg', 'jpeg', 'png', 'image', 'photo', 'picture', 'pdf to jpg', 'jpg to pdf']
  },
  {
    id: 'sign',
    label: 'Sign',
    shortDesc: 'Draw, type, or upload a signature and place it live on any page',
    shortcut: '5',
    keywords: ['sign', 'signature', 'esign', 'draw', 'initials']
  },
  {
    id: 'crop',
    label: 'Crop',
    shortDesc: 'Trim margins visually on a live page preview for one or all pages',
    shortcut: '6',
    keywords: ['crop', 'trim', 'margins', 'cut', 'resize']
  },
  {
    id: 'stamp',
    label: 'Stamp',
    shortDesc: 'Add watermarks and page numbers with real-time page preview',
    shortcut: '7',
    keywords: ['watermark', 'page numbers', 'number', 'stamp', 'overlay', 'footer', 'header']
  },
  {
    id: 'optimize',
    label: 'Optimize',
    shortDesc: 'Compress object streams and edit or scrub PDF metadata',
    shortcut: '8',
    keywords: ['compress', 'optimize', 'shrink', 'metadata', 'title', 'author', 'properties']
  },
  {
    id: 'convert',
    label: 'Convert',
    shortDesc: 'Extract plain text or structured Markdown with live HTML preview',
    shortcut: '9',
    keywords: ['convert', 'markdown', 'text', 'txt', 'md', 'extract text']
  }
];

export function WorkspaceProvider({ children }) {
  const [activeMode, setActiveMode] = useState(null); // null = Studio Landing
  const [history, setHistory] = useState([]);         // [{ file: File, label: string, timestamp: number }]
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [queuedMergeFiles, setQueuedMergeFiles] = useState([]);
  const [toast, setToast] = useState(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem('pdfStudioTheme');
    if (saved === 'light' || saved === 'dark') return saved;
    const settings = getAppSettings();
    if (settings.darkModeAuto && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'dark';
  });

  const activeEntry = historyIndex >= 0 ? history[historyIndex] : null;
  const activeFile = activeEntry ? activeEntry.file : null;
  const canUndo = historyIndex > 0;
  const canRedo = historyIndex >= 0 && historyIndex < history.length - 1;

  // Sync theme to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('pdfStudioTheme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback((message, type = 'success') => {
    const settings = getAppSettings();
    if (!settings.notificationsEnabled && type !== 'error') return;
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Expose legacy window hooks so existing helpers remain compatible
  useEffect(() => {
    window.showToast = showToast;
  }, [showToast]);

  // Load initial file(s) from landing or dropzone
  const openFiles = useCallback((files, preferredMode = null) => {
    const pdfFiles = Array.from(files || []).filter(
      f => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (pdfFiles.length === 0) {
      showToast('Please select PDF files only', 'error');
      return;
    }

    const first = pdfFiles[0];
    setHistory([{ file: first, label: 'Original document', timestamp: Date.now() }]);
    setHistoryIndex(0);

    if (pdfFiles.length > 1) {
      setQueuedMergeFiles(pdfFiles);
      setActiveMode(preferredMode || 'merge');
    } else {
      setQueuedMergeFiles([first]);
      setActiveMode(preferredMode || 'pages');
    }
  }, [showToast]);

  // Commit a processed PDF Blob into the active workspace so the user can chain further edits
  const commitResultToWorkspace = useCallback(async (blob, filename, actionLabel, operationKey = 'edit') => {
    const nextFile = new File([blob], filename, { type: 'application/pdf' });
    setHistory(prev => {
      const sliced = prev.slice(0, historyIndex + 1);
      return [...sliced, { file: nextFile, label: actionLabel, timestamp: Date.now() }];
    });
    setHistoryIndex(prev => prev + 1);

    // Persist to IndexedDB + Recent Files
    await savePDF(filename, blob, operationKey);
    if (window.addRecentFile) {
      window.addRecentFile(filename, operationKey, blob.size);
    }
  }, [historyIndex]);

  const undo = useCallback(() => {
    if (historyIndex > 0) {
      setHistoryIndex(prev => prev - 1);
      showToast('Reverted to previous version', 'info');
    }
  }, [historyIndex, showToast]);

  const redo = useCallback(() => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(prev => prev + 1);
      showToast('Restored next version', 'info');
    }
  }, [historyIndex, history.length, showToast]);

  const jumpToHistory = useCallback((idx) => {
    if (idx >= 0 && idx < history.length) {
      setHistoryIndex(idx);
    }
  }, [history.length]);

  const closeWorkspace = useCallback(() => {
    setActiveMode(null);
    setHistory([]);
    setHistoryIndex(-1);
    setQueuedMergeFiles([]);
  }, []);

  const enterModeWithoutFile = useCallback((modeId) => {
    setActiveMode(modeId);
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        activeMode,
        setActiveMode,
        activeFile,
        activeEntry,
        history,
        historyIndex,
        canUndo,
        canRedo,
        undo,
        redo,
        jumpToHistory,
        queuedMergeFiles,
        setQueuedMergeFiles,
        openFiles,
        commitResultToWorkspace,
        closeWorkspace,
        enterModeWithoutFile,
        theme,
        toggleTheme,
        toast,
        showToast,
        commandOpen,
        setCommandOpen
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}
