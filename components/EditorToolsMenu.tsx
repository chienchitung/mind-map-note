import React, { useRef, useState } from 'react';
import { CopyIcon, HistoryIcon, MoreIcon } from './icons';
import NoteFacts from './NoteFacts';
import { useDismiss } from '../hooks/useDismiss';
import { useTranslation } from '../contexts/LanguageContext';

interface EditorToolsMenuProps {
  markdown: string;
  createdAt?: number;
  updatedAt?: number;
  onCopy: () => void;
  onShowVersionHistory?: () => void;
}

// The editor toolbar's less-used tools, in one menu when the editor is too
// narrow to show them side by side.
const EditorToolsMenu: React.FC<EditorToolsMenuProps> = ({ markdown, createdAt, updatedAt, onCopy, onShowVersionHistory }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  useDismiss(isOpen, containerRef, () => setIsOpen(false));
  const itemClass = 'w-full flex items-center gap-3 px-3 py-2 text-sm text-left rounded-xl transition-colors duration-150 ease-apple text-text-secondary hover:bg-secondary hover:text-text-main';
  const run = (action: () => void) => () => { setIsOpen(false); action(); };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setIsOpen(open => !open)}
        className={`p-2 rounded-full transition-all duration-150 ease-apple active:scale-90 text-text-secondary hover:bg-secondary ${isOpen ? 'bg-secondary' : ''}`}
        title={t('header.more')}
        aria-label={t('editor.moreTools')}
        aria-haspopup="menu"
        aria-expanded={isOpen}
      >
        <MoreIcon className="w-4 h-4" />
      </button>
      {isOpen && (
        <div role="menu" className="absolute top-full right-0 mt-2 w-56 glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md z-30 p-1.5">
          {onShowVersionHistory && (
            <button role="menuitem" className={itemClass} onClick={run(onShowVersionHistory)}>
              <HistoryIcon className="w-5 h-5" />{t('versionHistory.title')}
            </button>
          )}
          <button role="menuitem" className={itemClass} onClick={run(onCopy)}>
            <CopyIcon className="w-5 h-5" />{t('editor.copyContent')}
          </button>
          <div className="h-px bg-border-color my-1" />
          <NoteFacts markdown={markdown} createdAt={createdAt} updatedAt={updatedAt} />
        </div>
      )}
    </div>
  );
};

export default EditorToolsMenu;
