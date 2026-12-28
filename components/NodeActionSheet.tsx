import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FileSystemNode } from '../types';
import { ArchiveIcon, ChatbotIcon, ChevronRightIcon, DocumentIcon, ExportIcon, FolderIcon, PencilIcon, PlusIcon, TrashIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';

interface NodeActionSheetProps {
  node: FileSystemNode;
  onClose: () => void;
  onRename: () => void;
  onMove: () => void;
  onCreateNote: () => void;
  onExportMarkdown: () => void;
  onExportMarkdownZip: () => void;
  onExportPDF: () => void;
  onAskAI: () => void;
  onDelete: () => void;
}

// What a phone shows for a row's "⋯" button: the full name, then the actions.
const NodeActionSheet: React.FC<NodeActionSheetProps> = ({ node, onClose, onRename, onMove, onCreateNote, onExportMarkdown, onExportMarkdownZip, onExportPDF, onAskAI, onDelete }) => {
  const { t } = useTranslation();
  const [isExporting, setIsExporting] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sheetRef.current?.focus({ preventScroll: true });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only the sheet: App's own Escape would close the side bar as well.
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const item = (Icon: React.FC<{ className?: string }>, label: string, action: () => void, extra: { danger?: boolean; stays?: boolean } = {}) => (
    <button
      key={label}
      type="button"
      onClick={() => { if (!extra.stays) onClose(); action(); }}
      className={`w-full min-h-[50px] px-3 flex items-center gap-3.5 text-left text-base rounded-xl active:bg-secondary ${extra.danger ? 'text-red-500' : ''}`}
    >
      <Icon className="w-5 h-5 flex-shrink-0" />
      <span className="flex-grow">{label}</span>
      {extra.stays && <ChevronRightIcon className="w-4 h-4 flex-shrink-0 text-text-secondary" />}
    </button>
  );

  // Outside the side bar, whose slide-in transform would confine it.
  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-end bg-black/40 node-sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="node-sheet-title"
        className="node-sheet w-full max-h-[85%] overflow-y-auto overscroll-contain rounded-t-[20px] bg-elevated text-text-main px-3 pt-2.5 outline-none"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="w-9 h-1 mx-auto mb-3 rounded-full bg-border-color" aria-hidden="true" />
        <h2 id="node-sheet-title" className="px-3 pb-2.5 mb-1 text-[15px] font-semibold leading-snug break-words border-b border-border-color/70">{node.name}</h2>
        {isExporting ? (
          <>
            {item(ExportIcon, t('fileExplorer.exportFolderMarkdown'), onExportMarkdown)}
            {item(ArchiveIcon, t('fileExplorer.exportFolderMarkdownZip'), onExportMarkdownZip)}
            {item(DocumentIcon, t('fileExplorer.exportFolderPDF'), onExportPDF)}
          </>
        ) : (
          <>
            {node.type === 'folder' && item(ChatbotIcon, t('fileExplorer.askFolder'), onAskAI)}
            {item(PencilIcon, t('fileExplorer.rename'), onRename)}
            {item(FolderIcon, t('fileExplorer.moveTo'), onMove)}
            {node.type === 'folder' && item(PlusIcon, t('fileExplorer.newNoteHere'), onCreateNote)}
            {node.type === 'folder' && item(ExportIcon, t('fileExplorer.exportFolder'), () => setIsExporting(true), { stays: true })}
            {item(TrashIcon, t('common.delete'), onDelete, { danger: true })}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default NodeActionSheet;
