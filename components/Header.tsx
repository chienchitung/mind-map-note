import React, { useState, useRef, useEffect } from 'react';
import { ViewMode, MindMapLayout } from '../types';
import { LogoIcon, EditorIcon, MindMapIcon, ExportIcon, DocumentIcon, UndoIcon, RedoIcon, PreviewIcon, MindMapLayoutIcon, LogicDiagramIcon, OrganizationalChartIcon, TreeLayoutIcon, ChevronDownIcon, ChatbotIcon, MenuIcon, SearchIcon, MicIcon, FullMapIcon } from './icons';
import type { CloudStatus } from '../hooks/useCloudSync';
import type { CloudUser } from '../services/cloudSync';
import AccountButton from './AccountButton';
import Spinner from './Spinner';
import { useTranslation } from '../contexts/LanguageContext';

interface HeaderProps {
  viewMode: ViewMode;
  onViewChange: (mode: ViewMode) => void;
  // Beside the Markdown source only: the standard editor looks the same.
  hasPreview: boolean;
  mindMapLayout: MindMapLayout;
  onLayoutChange: (layout: MindMapLayout) => void;
  onExportMindMapImage: () => void;
  onExportMarkdown: () => void;
  onExportPDF: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenSearch: () => void;
  onShowHelp: () => void;
  activeNoteId: string | null;
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
  onToggleAIPanel: () => void;
  isAILoading: boolean;
  isAIPanelOpen: boolean;
  onOpenVoiceNote: () => void;
  onOpenSettings: () => void;
  onOpenAccount: () => void;
  cloudStatus: CloudStatus;
  cloudUser: CloudUser;
  onSignOut: () => void;
  onReturnToNotes: () => void;
  sidebarVisible: boolean;
  onToggleSidebar: () => void;
  onFocusRead: () => void;
}

const Header: React.FC<HeaderProps> = ({
  viewMode,
  onViewChange,
  hasPreview,
  mindMapLayout,
  onLayoutChange,
  onExportMindMapImage,
  onExportMarkdown,
  onExportPDF,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onOpenSearch,
  onShowHelp,
  activeNoteId,
  theme,
  onThemeChange,
  onToggleAIPanel,
  isAILoading,
  isAIPanelOpen,
  onOpenVoiceNote,
  onOpenSettings,
  onOpenAccount,
  cloudStatus,
  cloudUser,
  onSignOut,
  onFocusRead,
  onReturnToNotes,
  sidebarVisible,
  onToggleSidebar,
}) => {
  const { t } = useTranslation();
  const iconButtonClass = "p-2 rounded-full transition-all duration-150 ease-apple active:scale-90";
  const enabledClass = "hover:bg-secondary text-text-secondary";
  const disabledClass = "text-text-secondary/40 cursor-not-allowed";

  const layoutOptions = [
    { id: MindMapLayout.MindMap, label: t('header.layoutMindMap'), Icon: MindMapLayoutIcon },
    { id: MindMapLayout.Logic, label: t('header.layoutLogic'), Icon: LogicDiagramIcon },
    { id: MindMapLayout.Organizational, label: t('header.layoutOrganizational'), Icon: OrganizationalChartIcon },
    { id: MindMapLayout.Tree, label: t('header.layoutTree'), Icon: TreeLayoutIcon },
  ];

  const [isLayoutDropdownOpen, setIsLayoutDropdownOpen] = useState(false);
  const [isExportDropdownOpen, setIsExportDropdownOpen] = useState(false);
  const layoutDropdownRef = useRef<HTMLDivElement>(null);
  const exportDropdownRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (layoutDropdownRef.current && !layoutDropdownRef.current.contains(event.target as Node)) {
        setIsLayoutDropdownOpen(false);
      }
      if (exportDropdownRef.current && !exportDropdownRef.current.contains(event.target as Node)) {
        setIsExportDropdownOpen(false);
      }
    };
    // Capture phase: the mind map canvas has its own mousedown handling
    // (d3-zoom/d3-drag) that can stop the event from bubbling up to
    // document, which would otherwise make this listener never see clicks
    // on the canvas at all. Capturing runs before that, so it always fires.
    document.addEventListener('mousedown', handleClickOutside, true);
    return () => document.removeEventListener('mousedown', handleClickOutside, true);
  }, []);

  const handleThemeToggle = () => {
    onThemeChange(theme === 'dark' ? 'light' : 'dark');
  };

  const handleViewChange = (mode: ViewMode) => onViewChange(mode);

  const CurrentLayoutIcon = layoutOptions.find(opt => opt.id === mindMapLayout)?.Icon || MindMapLayoutIcon;
  const isMindMapView = viewMode === ViewMode.MindMap;

  // In Mind Map view there's only one export format, so it's a direct
  // click; in Editor/Preview there's a choice, so it's a small dropdown.
  const exportMenuItems = isMindMapView
    ? [{ key: 'export-jpg', onClick: onExportMindMapImage, icon: ExportIcon, label: t('header.exportMindMapImage') }]
    : [
        { key: 'export-md', onClick: onExportMarkdown, icon: ExportIcon, label: t('header.exportMarkdown') },
        { key: 'export-pdf', onClick: onExportPDF, icon: DocumentIcon, label: t('header.exportPDF') },
      ];

  return (
    <>
    <header ref={headerRef} className="workspace-header glass-surface flex items-center justify-between px-3 md:px-5 py-3 md:py-3.5 border-b border-border-color/70 flex-wrap gap-3 md:gap-4 flex-shrink-0 z-30 relative">
      <div className="flex items-center gap-2 md:gap-4 flex-grow min-w-0">
        <button onClick={onToggleSidebar} className={`${iconButtonClass} ${enabledClass} flex-shrink-0`} title={t('header.sidebar')} aria-label={t('header.toggleSidebar')}>
          <MenuIcon className="w-5 h-5" />
        </button>
        <button type="button" onClick={onReturnToNotes} title={t('header.returnToNotes')} aria-label={t('header.returnToNotes')}
          className="flex items-center gap-2.5 flex-shrink-0 rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent">
            <span className="w-7 h-7 logo-tile flex-shrink-0">
              <LogoIcon className="w-full h-full" />
            </span>
            <span className="wordmark hidden md:block text-[15px] md:text-base whitespace-nowrap tracking-tight leading-none">
              <span className="text-text-main">MindMap</span><span className="text-accent">Note</span>
            </span>
        </button>
          {!sidebarVisible && <button
            onClick={onOpenSearch}
            className="workspace-search flex items-center gap-2 w-full max-w-sm bg-secondary hover:bg-border-color/50 border border-transparent dark:border-border-color px-3 py-1.5 rounded-full text-sm text-text-secondary transition-colors duration-150 ease-apple"
            aria-label={t('search.ariaLabel')}
          >
            <SearchIcon className="w-4 h-4 flex-shrink-0" />
            <span className="flex-grow text-left truncate">{t('search.trigger')}</span>
            <kbd className="text-[11px] font-sans text-text-secondary/80">⌘K</kbd>
          </button>}
      </div>
      <div className="flex items-center gap-2 md:gap-3 flex-shrink-0">
        <div className="workspace-views flex rounded-full bg-secondary p-1">
          <button
            onClick={() => handleViewChange(ViewMode.Editor)}
            title={`${t('header.editorMode')} (⌘1)`}
            aria-label={t('header.editorMode')}
            aria-pressed={viewMode === ViewMode.Editor}
            className={`px-3 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
              viewMode === ViewMode.Editor ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
            }`}
          >
            <EditorIcon className="w-5 h-5" /><span className="workspace-label">{t('header.viewNote')}</span>
          </button>
          {hasPreview && (
          <button
            onClick={() => handleViewChange(ViewMode.Preview)}
            title={`${t('header.previewMode')} (⌘2)`}
            aria-label={t('header.previewMode')}
            aria-pressed={viewMode === ViewMode.Preview}
            className={`px-3 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
              viewMode === ViewMode.Preview ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
            }`}
          >
            <PreviewIcon className="w-5 h-5" /><span className="workspace-label">{t('workspace.split')}</span>
          </button>
          )}
          <button
            onClick={() => handleViewChange(ViewMode.MindMap)}
            title={`${t('header.mindMapMode')} (⌘3)`}
            aria-label={t('header.mindMapMode')}
            aria-pressed={viewMode === ViewMode.MindMap}
            className={`px-3 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
              viewMode === ViewMode.MindMap ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
            }`}
          >
            <MindMapIcon className="w-5 h-5" /><span className="workspace-label">{t('header.viewMindMap')}</span>
          </button>
        </div>

        {!isMindMapView && (
          <button
            onClick={onFocusRead}
            disabled={!activeNoteId}
            className={`${iconButtonClass} bg-secondary ${activeNoteId ? enabledClass : disabledClass}`}
            title={`${t('focus.start')} (⌘4)`}
            aria-label={t('focus.start')}
          >
            <FullMapIcon className="w-5 h-5" />
          </button>
        )}

        {viewMode === ViewMode.MindMap && (
          <div ref={layoutDropdownRef} className="relative">
            <button
              onClick={() => setIsLayoutDropdownOpen(prev => !prev)}
              className="flex items-center gap-1.5 p-2 rounded-full bg-secondary hover:bg-border-color/60 text-text-secondary transition-colors duration-150 ease-apple"
              title={t('header.switchLayout')}
              aria-label={t('header.switchLayout')}
              aria-haspopup="menu"
              aria-expanded={isLayoutDropdownOpen}
            >
              <CurrentLayoutIcon className="w-5 h-5" />
              <ChevronDownIcon className="w-4 h-4" />
            </button>
            {isLayoutDropdownOpen && (
              <div className="absolute top-full right-0 mt-2 w-40 glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md z-20 p-1.5 overflow-hidden">
                {layoutOptions.map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => {
                      onLayoutChange(id);
                      setIsLayoutDropdownOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-sm text-left rounded-xl transition-colors duration-150 ease-apple ${
                      mindMapLayout === id ? 'bg-accent text-white' : 'text-text-secondary hover:bg-secondary'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

          <button
            onClick={onOpenVoiceNote}
            className={`${iconButtonClass} bg-secondary ${enabledClass}`}
            title={t('header.voiceNote')}
            aria-label={t('header.voiceNote')}
          >
            <MicIcon className="w-5 h-5" /><span className="workspace-label">{t('workspace.record')}</span>
          </button>

        <button
          onClick={onToggleAIPanel}
          disabled={!activeNoteId || isAILoading}
          className={`p-2 rounded-full transition-all duration-150 ease-apple active:scale-90 ${
            isAIPanelOpen
              ? 'bg-accent text-white'
              : 'bg-secondary text-text-secondary'
          } ${activeNoteId && !isAILoading ? 'hover:bg-border-color/60' : 'cursor-not-allowed opacity-50'}`}
          title={t('header.aiPartner')}
          data-assistant aria-label={t('header.aiPartner')}
          aria-pressed={isAIPanelOpen}
        >
          {isAILoading ? <Spinner className="w-5 h-5" /> : <ChatbotIcon className="w-5 h-5" />}<span className="workspace-label">{t('workspace.assistant')}</span>
        </button>

          <div className="flex items-center gap-1">
               <button onClick={onUndo} disabled={!canUndo} className={`${iconButtonClass} ${canUndo ? enabledClass : disabledClass}`} title={`${t('header.undo')} (⌘Z)`} aria-label={t('header.undo')}>
                  <UndoIcon className="w-5 h-5" />
              </button>
              <button onClick={onRedo} disabled={!canRedo} className={`${iconButtonClass} ${canRedo ? enabledClass : disabledClass}`} title={`${t('header.redo')} (⌘⇧Z)`} aria-label={t('header.redo')}>
                  <RedoIcon className="w-5 h-5" />
              </button>
              <div className="w-px h-5 bg-border-color mx-1"></div>
              {isMindMapView ? (
                <button onClick={onExportMindMapImage} disabled={!activeNoteId} className={`${iconButtonClass} ${activeNoteId ? enabledClass : disabledClass}`} title={exportMenuItems[0].label} aria-label={exportMenuItems[0].label}>
                    <ExportIcon className="w-5 h-5" />
                </button>
              ) : (
                <div ref={exportDropdownRef} className="relative">
                  <button
                    onClick={() => setIsExportDropdownOpen(prev => !prev)}
                    disabled={!activeNoteId}
                    className={`${iconButtonClass} ${activeNoteId ? enabledClass : disabledClass}`}
                    title={t('header.exportNote')}
                    aria-label={t('header.exportNote')}
                    aria-haspopup="menu"
                    aria-expanded={isExportDropdownOpen}
                  >
                    <ExportIcon className="w-5 h-5" />
                  </button>
                  {isExportDropdownOpen && (
                    <div className="absolute top-full right-0 mt-2 w-56 glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md z-20 p-1.5 overflow-hidden">
                      {exportMenuItems.map(({ key, onClick, icon: Icon, label }) => (
                        <button
                          key={key}
                          onClick={() => { onClick(); setIsExportDropdownOpen(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2 text-sm text-left rounded-xl transition-colors duration-150 ease-apple text-text-secondary hover:bg-secondary hover:text-text-main"
                        >
                          <Icon className="w-5 h-5" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>
        <AccountButton user={cloudUser} status={cloudStatus} onOpenAccount={onOpenAccount} onSignOut={onSignOut} onOpenSettings={onOpenSettings} onShowHelp={onShowHelp} theme={theme} onToggleTheme={handleThemeToggle} />
      </div>
    </header>
    </>
  );
};

export default Header;
