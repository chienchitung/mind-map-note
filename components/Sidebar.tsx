import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FileSystemTree, MindMapNode } from '../types';
import FileExplorer from './FileExplorer';
import OutlineView from './OutlineView';
import type { DriveAudioControls } from '../hooks/useDriveAudio';
import VoiceRecordingsPanel from './VoiceRecordingsPanel';
import TrashPanel from './TrashPanel';
import useLocalStorage from '../hooks/useLocalStorage';
import { useIsMobile } from '../hooks/useMediaQuery';
import { PlusIcon, FolderPlusIcon, ExpandAllIcon, CollapseAllIcon, SortIcon, CheckIcon } from './icons';
import { DEFAULT_FILE_SORT, defaultDirectionFor, type FileSort, type FileSortDirection, type FileSortKey } from '../utils/fileSort';
import type { StoredVoiceRecording, VoiceRecordingSummary } from '../services/voiceRecordingStorage';
import { useTranslation } from '../contexts/LanguageContext';

import Icon from './WorkspaceIcon';

interface SidebarProps {
  recent: string[];
  favorites: string[];
  onSearch: () => void;
  onSettings: () => void;
  activeTab: SidebarTab;
  setActiveTab: (tab: SidebarTab) => void;
  tree: FileSystemTree;
  activeNoteId: string | null;
  onSelectNote: (noteId: string) => void;
  onCreateNode: (type: 'file' | 'folder', parentId: string | null) => string;
  onRenameNode: (nodeId: string, newName: string) => void;
  onDeleteNode: (nodeId: string) => void;
  onRestoreNode: (nodeId: string) => void;
  onPermanentlyDeleteNode: (nodeId: string) => void;
  onMoveNode: (nodeId: string, newParentId: string | null, beforeNodeId?: string | null) => void;
  onExportFolderMarkdown: (folderId: string) => void;
  onExportFolderMarkdownZip: (folderId: string) => void;
  onExportFolderPDF: (folderId: string) => void;
  onAskFolder: (folderId: string) => void;
  mindMapData: MindMapNode | null;
  activeLine: number;
  onOutlineNodeClick: (lineNumber: number) => void;
  voiceRecordingsBytes: number | null;
  voiceRecordings: VoiceRecordingSummary[] | null;
  driveAudio: DriveAudioControls;
  onGetVoiceRecording: (noteId: string) => Promise<StoredVoiceRecording | undefined>;
  onDeleteVoiceRecording: (noteId: string) => Promise<void>;
  onRegenerateVoiceNote: (noteId: string) => void;
  onClearVoiceRecordings: () => void;
}

export type SidebarTab = 'files' | 'recent' | 'favorites' | 'outline' | 'recordings' | 'trash';

// Combines the file explorer and the current note's outline behind a single
// tab switcher instead of two separately-collapsible panels — one set of
// open/close controls to learn, and the outline is now available in every
// view mode (previously only shown alongside the editor).
const Sidebar: React.FC<SidebarProps> = ({
  recent, favorites, onSearch, onSettings,
  activeTab,
  setActiveTab,
  tree,
  activeNoteId,
  onSelectNote,
  onCreateNode,
  onRenameNode,
  onDeleteNode,
  onRestoreNode,
  onPermanentlyDeleteNode,
  onMoveNode,
  onExportFolderMarkdown,
  onExportFolderMarkdownZip,
  onExportFolderPDF,
  onAskFolder,
  mindMapData,
  activeLine,
  onOutlineNodeClick,
  voiceRecordingsBytes,
  voiceRecordings,
  driveAudio,
  onGetVoiceRecording,
  onDeleteVoiceRecording,
  onRegenerateVoiceNote,
  onClearVoiceRecordings,
}) => {
  const { t } = useTranslation();
  // Folders are collapsed until opened; the open ones are remembered.
  const [expandedFolderIds, setExpandedFolderIds] = useLocalStorage<string[]>('mind-map-expanded-folders', []);
  const expandedFolderIdSet = useMemo(() => new Set(expandedFolderIds), [expandedFolderIds]);
  const handleToggleFolder = (folderId: string) => setExpandedFolderIds(current => (
    current.includes(folderId) ? current.filter(id => id !== folderId) : [...current, folderId]
  ));
  // Every folder in the list (not the trash), however deep.
  const folderIds = useMemo(() => {
    const ids: string[] = [];
    const walk = (id: string) => tree[id]?.childrenIds.forEach(childId => {
      if (tree[childId]?.type !== 'folder') return;
      ids.push(childId);
      walk(childId);
    });
    walk('root');
    return ids;
  }, [tree]);
  const isAnyFolderOpen = folderIds.some(id => expandedFolderIdSet.has(id));
  const toggleAllLabel = t(isAnyFolderOpen ? 'sidebar.collapseAll' : 'sidebar.expandAll');

  // A note opened from elsewhere (search, a link, a recording) is shown in
  // the list. Not the one already open at the start: that begins collapsed.
  const shownNoteIdRef = useRef(activeNoteId);
  useEffect(() => {
    if (shownNoteIdRef.current === activeNoteId) return;
    shownNoteIdRef.current = activeNoteId;
    const closed: string[] = [];
    let folderId = activeNoteId ? tree[activeNoteId]?.parentId : null;
    while (folderId && folderId !== 'root') {
      if (!expandedFolderIdSet.has(folderId)) closed.push(folderId);
      folderId = tree[folderId]?.parentId;
    }
    if (closed.length > 0) setExpandedFolderIds([...expandedFolderIds, ...closed]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNoteId]);

  const [justCreatedNodeId, setJustCreatedNodeId] = useState<string | null>(null);
  const clearJustCreatedNodeId = useCallback(() => setJustCreatedNodeId(null), []);

  const handleCreateNoteIn = (folderId: string) => {
    if (!expandedFolderIdSet.has(folderId)) handleToggleFolder(folderId);
    const id = onCreateNode('file', folderId);
    // On a phone the new note opens instead, to be written.
    if (!isMobile) setJustCreatedNodeId(id);
  };

  const [fileSort, setFileSort] = useLocalStorage<FileSort>('mind-map-file-sort', DEFAULT_FILE_SORT);
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isSortMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target as Node)) setIsSortMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isSortMenuOpen]);
  const sortKeyLabel: Record<FileSortKey, string> = {
    manual: t('sidebar.sortManual'),
    name: t('sidebar.sortName'),
    created: t('sidebar.sortCreated'),
    updated: t('sidebar.sortUpdated'),
  };
  const directionLabel = (direction: FileSortDirection) => (fileSort.key === 'name'
    ? t(direction === 'asc' ? 'sidebar.sortNameAsc' : 'sidebar.sortNameDesc')
    : t(direction === 'asc' ? 'sidebar.sortOldestFirst' : 'sidebar.sortNewestFirst'));
  const sortSummary = t('sidebar.sortSummary', {
    mode: fileSort.key === 'manual' ? sortKeyLabel.manual : `${sortKeyLabel[fileSort.key]} · ${directionLabel(fileSort.direction)}`,
  });
  const sortMenuItemClass = 'w-full text-left px-3 py-1.5 text-sm rounded-xl hover:bg-accent hover:text-white transition-colors duration-150 ease-apple flex items-center gap-2';

  const isMobile = useIsMobile();
  const toolButton = 'p-1.5 max-md:w-11 max-md:h-11 max-md:flex-shrink-0 max-md:flex max-md:items-center max-md:justify-center rounded-full transition-all duration-150 ease-apple active:scale-90';
  const toolIcon = 'w-4 h-4 max-md:w-5 max-md:h-5';
  const collection = (activeTab === 'favorites' ? favorites : recent).filter(id => tree[id]?.type === 'file' && !tree[id].deletedAt);
  const nav = (tab: SidebarTab, icon: React.ComponentProps<typeof Icon>['name'], label: string) => (
    <button type="button" aria-pressed={activeTab === tab} className="workspace-nav" onClick={() => setActiveTab(tab)}>
      <Icon name={icon} />{label}
    </button>
  );
  const tabClass = (tab: SidebarTab) =>
    `flex-auto min-w-0 truncate px-2 max-md:px-1 py-1.5 max-md:min-h-[40px] text-sm max-[359px]:text-xs font-medium rounded-full transition-all duration-150 ease-apple ${
      activeTab === tab ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
    }`;

  return (
    <div className="h-full bg-primary flex flex-col workspace-side">
      <div className="flex flex-col gap-1 px-3 pt-3 pb-2 flex-shrink-0">
        {!isMobile ? <nav className="workspace-navigation">
          <button type="button" onClick={onSearch} className="workspace-nav search-notes"><Icon name="search" />{t('header.searchNotes')}<kbd className="ml-auto text-xs">{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl '}K</kbd></button>
          {nav('files', 'files', t('workspace.all'))}
          {nav('recent', 'history', t('workspace.recent'))}
          {nav('favorites', 'star', t('workspace.favorites'))}
          {nav('recordings', 'audio-lines', t('workspace.recordings'))}
          {activeTab === 'outline' && <div className="workspace-nav text-accent"><Icon name="list-tree" />{t('sidebar.tabOutline')}</div>}
        </nav> : <div className="flex rounded-full bg-secondary p-1 min-w-0">
          <button onClick={() => setActiveTab('files')} className={tabClass('files')}>{t('sidebar.tabFiles')}</button>
          <button onClick={() => setActiveTab('outline')} className={tabClass('outline')}>{t('sidebar.tabOutline')}</button>
          <button onClick={() => setActiveTab('recordings')} className={tabClass('recordings')}>{t('sidebar.tabRecordings')}</button>
          <button onClick={() => setActiveTab('trash')} className={tabClass('trash')}>{t('sidebar.tabTrash')}</button>
        </div>}
        {activeTab === 'files' && (
          <div className="flex items-center justify-end gap-0.5 max-md:mt-1.5">
            {!isMobile && <span className="text-xs pl-2 mr-auto text-text-secondary truncate">{t('workspace.folders')}</span>}
            {isMobile && (
              <button onClick={() => onCreateNode('file', 'root')} className="flex-1 min-w-0 h-11 mr-1.5 px-3 flex items-center justify-center gap-2 rounded-full bg-accent text-white text-[15px] font-semibold active:opacity-80">
                <PlusIcon className="w-5 h-5 flex-shrink-0" />
                <span className="truncate">{t('sidebar.newNote')}</span>
              </button>
            )}
            <div className="relative" ref={sortMenuRef}>
              <button
                onClick={() => setIsSortMenuOpen(open => !open)}
                className={`${toolButton} ${
                  fileSort.key !== 'manual'
                    ? 'bg-accent/10 text-accent hover:bg-accent/20'
                    : isSortMenuOpen ? 'bg-secondary text-text-main' : 'text-text-secondary hover:bg-secondary'
                }`}
                title={sortSummary}
                aria-label={sortSummary}
                aria-expanded={isSortMenuOpen}
              >
                <SortIcon className={toolIcon} />
              </button>
              {isSortMenuOpen && (
                <div className="glass-surface-solid absolute right-0 top-full mt-1.5 z-30 w-52 border border-border-color/70 rounded-2xl shadow-apple-md py-1.5 px-1.5 text-text-main" role="menu">
                  <p className="px-3 pt-1 pb-0.5 text-[11px] text-text-secondary">{t('sidebar.sortTitle')}</p>
                  {(['manual', 'name', 'created', 'updated'] as FileSortKey[]).map(key => (
                    <button
                      key={key}
                      role="menuitemradio"
                      aria-checked={fileSort.key === key}
                      onClick={() => setFileSort({ key, direction: fileSort.key === key ? fileSort.direction : defaultDirectionFor(key) })}
                      className={sortMenuItemClass}
                    >
                      <CheckIcon className={`w-4 h-4 flex-shrink-0 ${fileSort.key === key ? '' : 'invisible'}`} />
                      <span>{sortKeyLabel[key]}</span>
                      {key === 'manual' && <span className="ml-auto text-[11px] opacity-60">{t('sidebar.sortManualHint')}</span>}
                    </button>
                  ))}
                  {fileSort.key !== 'manual' && (
                    <div className="flex gap-1 px-1.5 pt-1 pb-0.5" role="radiogroup" aria-label={t('sidebar.sortTitle')}>
                      {(fileSort.key === 'name' ? ['asc', 'desc'] as const : ['desc', 'asc'] as const).map(direction => (
                        <button
                          key={direction}
                          role="radio"
                          aria-checked={fileSort.direction === direction}
                          onClick={() => setFileSort({ ...fileSort, direction })}
                          className={`flex-1 py-1 text-xs rounded-lg transition-colors duration-150 ease-apple ${
                            fileSort.direction === direction ? 'bg-accent text-white' : 'bg-secondary text-text-secondary hover:text-text-main'
                          }`}
                        >
                          {directionLabel(direction)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            {!isMobile && <button onClick={() => setJustCreatedNodeId(onCreateNode('file', 'root'))} className={`${toolButton} hover:bg-secondary text-text-secondary`} title={t('sidebar.newNote')} aria-label={t('sidebar.newNote')}>
              <PlusIcon className="w-4 h-4" />
            </button>}
            <button onClick={() => setJustCreatedNodeId(onCreateNode('folder', 'root'))} className={`${toolButton} hover:bg-secondary text-text-secondary`} title={t('sidebar.newFolder')} aria-label={t('sidebar.newFolder')}>
              <FolderPlusIcon className={toolIcon} />
            </button>
            {folderIds.length > 0 && (
              <button onClick={() => setExpandedFolderIds(isAnyFolderOpen ? [] : folderIds)} className={`${toolButton} hover:bg-secondary text-text-secondary`} title={toggleAllLabel} aria-label={toggleAllLabel}>
                {isAnyFolderOpen ? <CollapseAllIcon className={toolIcon} /> : <ExpandAllIcon className={toolIcon} />}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="flex-grow overflow-hidden">
        {activeTab === 'files' ? (
          <FileExplorer
            tree={tree}
            activeNoteId={activeNoteId}
            onSelectNote={onSelectNote}
            onRenameNode={onRenameNode}
            onDeleteNode={onDeleteNode}
            onCreateNoteIn={handleCreateNoteIn}
            onMoveNode={onMoveNode}
            onExportFolderMarkdown={onExportFolderMarkdown}
            onExportFolderMarkdownZip={onExportFolderMarkdownZip}
            onExportFolderPDF={onExportFolderPDF}
            onAskFolder={onAskFolder}
            expandedFolderIds={expandedFolderIdSet}
            onToggleFolder={handleToggleFolder}
            autoRenameNodeId={justCreatedNodeId}
            onAutoRenameHandled={clearJustCreatedNodeId}
            sort={fileSort}
          />
        ) : activeTab === 'favorites' || activeTab === 'recent' ? (
          <div className="h-full overflow-auto px-3">
            {!collection.length && <p className="text-sm text-text-secondary p-3">{t(activeTab === 'favorites' ? 'workspace.emptyStars' : 'workspace.empty')}</p>}
            {collection.map(id => <button type="button" key={id} className="workspace-nav" aria-pressed={id === activeNoteId} onClick={() => onSelectNote(id)}>
              <Icon name="file-text" /><span className="truncate">{tree[id].name}</span>
            </button>)}
          </div>
        ) : activeTab === 'recordings' ? (
          <VoiceRecordingsPanel
            voiceRecordingsBytes={voiceRecordingsBytes}
            voiceRecordings={voiceRecordings}
            driveAudio={driveAudio}
            onGetVoiceRecording={onGetVoiceRecording}
            onDeleteVoiceRecording={onDeleteVoiceRecording}
            onRegenerateVoiceNote={onRegenerateVoiceNote}
            onClearVoiceRecordings={onClearVoiceRecordings}
            getNoteTitle={(noteId) => tree[noteId]?.name}
            onSelectNote={onSelectNote}
          />
        ) : activeTab === 'trash' ? (
          <TrashPanel
            tree={tree}
            onRestoreNode={onRestoreNode}
            onPermanentlyDeleteNode={onPermanentlyDeleteNode}
          />
        ) : mindMapData ? (
          <OutlineView data={mindMapData} activeLine={activeLine} onNodeClick={onOutlineNodeClick} />
        ) : (
          <div className="p-6 text-sm text-text-secondary text-center">{t('sidebar.selectOrCreateNote')}</div>
        )}
      </div>
      {!isMobile && <div className="workspace-bottom mx-3 py-2 border-t border-border-color/60">
        {nav('trash', 'trash-2', t('sidebar.tabTrash'))}
        <button type="button" className="workspace-nav" onClick={onSettings}><Icon name="settings" />{t('header.settings')}</button>
      </div>}
    </div>
  );
};

export default Sidebar;
