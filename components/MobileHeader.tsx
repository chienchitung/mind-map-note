import React, { useEffect, useRef, useState } from 'react';
import { ViewMode, MindMapLayout } from '../types';
import {
  ChatbotIcon, CheckIcon, CopyIcon, DocumentIcon, EditorIcon, ExportIcon, HistoryIcon, LogicDiagramIcon, MenuIcon,
  MicIcon, MindMapIcon, MindMapLayoutIcon, MoreIcon, OrganizationalChartIcon, PreviewIcon, RedoIcon, SearchIcon, UndoIcon, UploadIcon,
} from './icons';
import Spinner from './Spinner';
import NoteFacts from './NoteFacts';
import { useDismiss } from '../hooks/useDismiss';
import { useTranslation } from '../contexts/LanguageContext';
import type { EditMode } from './Editor';

interface MobileHeaderProps {
  title: string;
  hasNote: boolean;
  // Typing in the note: undo, redo and Done take the place of the rest.
  isEditing: boolean;
  // Slid out of the way while scrolling down.
  isHidden: boolean;
  viewMode: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  mindMapLayout: MindMapLayout;
  onLayoutChange: (layout: MindMapLayout) => void;
  editorMode: EditMode;
  onEditorModeChange: (mode: EditMode) => void;
  markdown: string;
  createdAt?: number;
  updatedAt?: number;
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onToggleAIPanel: () => void;
  isAILoading: boolean;
  onFindInNote: () => void;
  onShowVersionHistory: () => void;
  onCopyNote: () => void;
  // Starts recording at once.
  onRecord: () => void;
  onImportRecordings: () => void;
  onExportMarkdown: () => void;
  onExportPDF: () => void;
  onExportMindMapImage: () => void;
  account: React.ReactNode;
}

interface MenuItem {
  key: string;
  label: string;
  Icon: React.FC<{ className?: string }>;
  onClick: () => void;
  disabled?: boolean;
  checked?: boolean;
}

// The phone header: one row with the note's title, and everything that
// isn't needed all the time in the "⋯" menu.
const MobileHeader: React.FC<MobileHeaderProps> = ({
  title, hasNote, isEditing, isHidden, viewMode, onViewChange, mindMapLayout, onLayoutChange, editorMode, onEditorModeChange,
  markdown, createdAt, updatedAt, onToggleSidebar, onOpenSearch, onUndo, onRedo, canUndo, canRedo, onToggleAIPanel, isAILoading,
  onFindInNote, onShowVersionHistory, onCopyNote, onRecord, onImportRecordings, onExportMarkdown, onExportPDF, onExportMindMapImage, account,
}) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(isMenuOpen, menuRef, () => setIsMenuOpen(false));
  useEffect(() => { if (isEditing) setIsMenuOpen(false); }, [isEditing]);

  const isMindMapView = viewMode === ViewMode.MindMap;
  const iconButtonClass = 'w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-full text-text-secondary transition-all duration-150 ease-apple active:scale-90 active:bg-secondary disabled:opacity-30';
  // Keeps the note focused (and the keyboard up) when a button is tapped.
  const keepFocus = (event: React.MouseEvent) => event.preventDefault();

  const views = [
    { mode: ViewMode.Editor, label: t('header.viewEdit'), ariaLabel: t('header.editorMode'), Icon: EditorIcon },
    { mode: ViewMode.Preview, label: t('header.viewPreview'), ariaLabel: t('header.previewMode'), Icon: PreviewIcon },
    { mode: ViewMode.MindMap, label: t('header.viewMindMap'), ariaLabel: t('header.mindMapMode'), Icon: MindMapIcon },
  ];

  const groups: MenuItem[][] = [
    isMindMapView ? [
      { key: 'layout-map', label: t('header.layoutMindMap'), Icon: MindMapLayoutIcon, onClick: () => onLayoutChange(MindMapLayout.MindMap), checked: mindMapLayout === MindMapLayout.MindMap },
      { key: 'layout-logic', label: t('header.layoutLogic'), Icon: LogicDiagramIcon, onClick: () => onLayoutChange(MindMapLayout.Logic), checked: mindMapLayout === MindMapLayout.Logic },
      { key: 'layout-org', label: t('header.layoutOrganizational'), Icon: OrganizationalChartIcon, onClick: () => onLayoutChange(MindMapLayout.Organizational), checked: mindMapLayout === MindMapLayout.Organizational },
    ] : [],
    [
      { key: 'ai', label: t('header.aiPartner'), Icon: ChatbotIcon, onClick: onToggleAIPanel, disabled: !hasNote || isAILoading },
      { key: 'import', label: t('header.importRecordings'), Icon: UploadIcon, onClick: onImportRecordings },
    ],
    [
      ...(viewMode === ViewMode.Editor ? [{ key: 'find', label: t('findReplace.title'), Icon: SearchIcon, onClick: onFindInNote, disabled: !hasNote }] : []),
      { key: 'undo', label: t('header.undo'), Icon: UndoIcon, onClick: onUndo, disabled: !canUndo },
      { key: 'redo', label: t('header.redo'), Icon: RedoIcon, onClick: onRedo, disabled: !canRedo },
      { key: 'history', label: t('versionHistory.title'), Icon: HistoryIcon, onClick: onShowVersionHistory, disabled: !hasNote },
      { key: 'copy', label: t('editor.copyContent'), Icon: CopyIcon, onClick: onCopyNote, disabled: !hasNote },
    ],
    isMindMapView
      ? [{ key: 'export-jpg', label: t('header.exportMindMapImage'), Icon: ExportIcon, onClick: onExportMindMapImage, disabled: !hasNote }]
      : [
          { key: 'export-md', label: t('header.exportMarkdown'), Icon: ExportIcon, onClick: onExportMarkdown, disabled: !hasNote },
          { key: 'export-pdf', label: t('header.exportPDF'), Icon: DocumentIcon, onClick: onExportPDF, disabled: !hasNote },
        ],
  ].filter(group => group.length > 0);

  const segmentClass = (active: boolean) => `flex-1 flex items-center justify-center gap-1.5 min-h-[36px] text-[13px] font-medium rounded-full transition-colors duration-150 ease-apple ${
    active ? 'bg-accent text-white' : 'text-text-secondary'
  }`;

  return (
    <header
      className={`mobile-header glass-surface-solid absolute inset-x-0 top-0 z-30 flex items-center gap-0.5 px-1.5 border-b border-border-color/70 transition-transform duration-200 ease-apple ${isHidden ? '-translate-y-full' : ''}`}
      // Off screen: out of reach of the keyboard and screen readers too.
      inert={isHidden}
    >
      <button onClick={onToggleSidebar} className={iconButtonClass} aria-label={t('header.toggleSidebar')}>
        <MenuIcon className="w-5 h-5" />
      </button>
      <h1 className="flex-1 min-w-0 truncate text-[15px] font-semibold text-text-main">{title}</h1>

      {isEditing ? (
        <>
          <button onMouseDown={keepFocus} onClick={onUndo} disabled={!canUndo} className={iconButtonClass} aria-label={t('header.undo')}>
            <UndoIcon className="w-5 h-5" />
          </button>
          <button onMouseDown={keepFocus} onClick={onRedo} disabled={!canRedo} className={iconButtonClass} aria-label={t('header.redo')}>
            <RedoIcon className="w-5 h-5" />
          </button>
          <button onClick={() => (document.activeElement as HTMLElement | null)?.blur()} className="h-10 px-3 flex-shrink-0 text-[15px] font-semibold text-accent">
            {t('header.doneEditing')}
          </button>
        </>
      ) : (
        <>
          <button onClick={onOpenSearch} className={iconButtonClass} aria-label={t('header.searchNotes')}>
            <SearchIcon className="w-5 h-5" />
          </button>
          <button onClick={onRecord} className={iconButtonClass} aria-label={t('voiceNote.quickRecord')}>
            <MicIcon className="w-5 h-5" />
          </button>
          <div ref={menuRef} className="relative">
            <button
              onClick={() => setIsMenuOpen(open => !open)}
              className={`${iconButtonClass} ${isMenuOpen ? 'bg-secondary' : ''}`}
              aria-label={t('header.moreOptions')}
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
            >
              {isAILoading ? <Spinner className="w-5 h-5" /> : <MoreIcon className="w-5 h-5" />}
            </button>
            {isMenuOpen && (
              <div role="menu" className="mobile-menu absolute top-full -right-10 mt-1.5 w-72 overflow-y-auto overscroll-contain glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md p-1.5">
                <div className="flex p-1 mb-1 rounded-full bg-secondary">
                  {views.map(({ mode, label, ariaLabel, Icon }) => (
                    <button
                      key={mode}
                      onClick={() => { onViewChange(mode); setIsMenuOpen(false); }}
                      className={segmentClass(viewMode === mode)}
                      aria-label={ariaLabel}
                      aria-pressed={viewMode === mode}
                    >
                      <Icon className="w-4 h-4" />{label}
                    </button>
                  ))}
                </div>
                {groups.map((group, index) => (
                  <React.Fragment key={group[0].key}>
                    {index > 0 && <div className="h-px bg-border-color/70 my-1 mx-2" />}
                    {group.map(({ key, label, Icon, onClick, disabled, checked }) => (
                      <button
                        key={key}
                        role={checked === undefined ? 'menuitem' : 'menuitemradio'}
                        aria-checked={checked}
                        onClick={() => { setIsMenuOpen(false); onClick(); }}
                        disabled={disabled}
                        className="w-full flex items-center gap-3 px-3 min-h-[42px] text-[15px] text-left rounded-xl text-text-main active:bg-secondary disabled:opacity-35"
                      >
                        <Icon className="w-5 h-5 text-text-secondary" />
                        <span className="flex-1">{label}</span>
                        {checked && <CheckIcon className="w-4 h-4 text-accent" />}
                      </button>
                    ))}
                  </React.Fragment>
                ))}
                {viewMode === ViewMode.Editor && (
                  <>
                    <div className="h-px bg-border-color/70 my-1 mx-2" />
                    <div className="flex items-center gap-3 px-3 py-1.5">
                      <span className="flex-1 text-[15px] text-text-main">{t('editor.modeLabel')}</span>
                      <div className="flex w-28 p-0.5 rounded-full bg-secondary">
                        <button onClick={() => onEditorModeChange('plain')} className={segmentClass(editorMode === 'plain')} aria-label={t('editor.plainModeLabel')} aria-pressed={editorMode === 'plain'}>MD</button>
                        <button onClick={() => onEditorModeChange('rich')} className={segmentClass(editorMode === 'rich')} aria-label={t('editor.richModeLabel')} aria-pressed={editorMode === 'rich'}>Aa</button>
                      </div>
                    </div>
                  </>
                )}
                {hasNote && (
                  <>
                    <div className="h-px bg-border-color/70 my-1 mx-2" />
                    <NoteFacts markdown={markdown} createdAt={createdAt} updatedAt={updatedAt} />
                  </>
                )}
              </div>
            )}
          </div>
          <div className="px-1">{account}</div>
        </>
      )}
    </header>
  );
};

export default MobileHeader;
