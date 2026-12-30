import WorkspaceIcon from './components/WorkspaceIcon';
import { transcriptLines, type TranscriptLine } from './utils/transcriptFile';
import React, { useState, useMemo, useEffect, useRef, useCallback, Suspense, lazy } from 'react';
import { flushSync } from 'react-dom';
import { ViewMode, MindMapLayout, FileSystemTree, NotesContent, Images } from './types';
import { getVoiceRecordingSummaries, VoiceRecordingSummary } from './services/voiceRecordingStorage';
import { CloudUser, signOut as cloudSignOut } from './services/cloudSync';
import { clearDeviceData, isSavingStopped, leaveToSignIn, onDeviceCleared } from './services/localData';
import { useHistory } from './hooks/useHistory';
import { useFileSystem } from './hooks/useFileSystem';
import useLocalStorage from './hooks/useLocalStorage';
import { useTheme, type ThemeChoice } from './hooks/useTheme';
import { useIsMobile, useNarrowWorkspace } from './hooks/useMediaQuery';
import { useBackToClose } from './hooks/useBackToClose';
import { EDITING_SCROLLER, FOCUS_SCROLLER, READING_SCROLLER, goToNotePlace, notePlace } from './utils/notePlace';
import KeyGuide, { type KeyPurpose } from './components/KeyGuide';
import { useVoiceNotePipeline, VoiceRecordingData } from './hooks/useVoiceNotePipeline';
import { useVoiceRecordingsStorage } from './hooks/useVoiceRecordingsStorage';
import Header from './components/Header';
import Editor, { type EditMode, type EditorHandle } from './components/Editor';
import MobileHeader from './components/MobileHeader';
import AccountButton from './components/AccountButton';
import { useVisualViewportHeight } from './hooks/useVisualViewportHeight';
import type { MindMapHandle } from './components/MindMap';
import HelpModal from './components/HelpModal';
import VersionHistoryModal from './components/VersionHistoryModal';
import { saveNoteVersion } from './services/noteVersionStorage';
import Sidebar, { type SidebarTab } from './components/Sidebar';
import type { ChatMessage } from './components/AIPanel';
import SettingsModal from './components/SettingsModal';
import DrivePromptModal from './components/DrivePromptModal';
import AccountModal from './components/AccountModal';
import CloudConflictModal from './components/CloudConflictModal';
import { useCloudSync } from './hooks/useCloudSync';
import { useDriveAudio } from './hooks/useDriveAudio';
import { useTranscriptSync } from './hooks/useTranscriptSync';
import { useSettingsSync, markSettingsChanged, markThemeChanged } from './hooks/useSettingsSync';
import SearchPalette from './components/SearchPalette';
import { watchAddedText } from './utils/revealAddedText';
import { collectNotes } from './utils/noteCollection';
import { markdownToPlainText } from './utils/markdownToPlainText';
import Toast from './components/Toast';
import Spinner from './components/Spinner';
import VoiceNoteStatusPill from './components/VoiceNoteStatusPill';
// Keep this small modal in the entry bundle: an old tab should never need
// to fetch a deleted hashed chunk just to open the recorder.
import VoiceNoteModal from './components/VoiceNoteModal';
import { formatLength } from './utils/formatLength';
import NoteRecording from './components/NoteRecording';
import RecordingDraftModal from './components/RecordingDraftModal';
import { useUnfinishedRecordings } from './hooks/useUnfinishedRecordings';
import { useImportQueue, type ImportQueue } from './hooks/useImportQueue';
import { useWakeLock } from './hooks/useWakeLock';
import { isTranscriptFile, parseTranscript, readTranscriptFile, type ImportedTranscript } from './utils/transcriptFile';
import { parseMarkdownToMindMap, findBlockOrdinal, findMindMapNode, stripInlineMarkdown } from './utils/markdownParser';
import { toggleTaskLine } from './utils/tasks';
import { normalizeAiMarkdown } from './utils/normalizeAiMarkdown';
import { useTranslation } from './contexts/LanguageContext';
import { TRANSCRIPTION_LANGUAGE_STORAGE_KEY, type TranscriptionLanguage } from './utils/transcriptionLanguage';
import { buildFolderExportDocument, buildFolderExportZip } from './utils/folderExport';
import { downloadBlob, sanitizeFilename } from './utils/downloadBlob';
import { parseBackup } from './utils/backupValidation';
import { resolveMarkdownImages } from './utils/resolveMarkdownImages';
// Statically imported for the same reason as in useVoiceNotePipeline.ts —
// keeps this out of its own lazy chunk, which a deployment mid-session
// (e.g. while a chat reply is in flight) could otherwise 404 on.
import { buildChatInstruction, createChatSession, type FolderContext, streamChatReply, MissingApiKeyError, extractGeminiErrorMessage, type ChatSession } from './services/geminiChatService';

// The AI chat panel (and the @google/genai SDK it pulls in) is only ever
// needed once a user with an API key opens it, so it's loaded on demand
// instead of padding out everyone's initial bundle.
const AIPanel = lazy(() => import('./components/AIPanel'));
// The preview renderer brings Markdown parsing, KaTeX (math) and code
// highlighting, several hundred KB together, so it loads just after the app
// starts instead of holding up its first paint.
const MarkdownPreview = lazy(() => import('./components/MarkdownPreview'));
const NoteReader = lazy(() => import('./components/NoteReader'));
const FocusReader = lazy(() => import('./components/FocusReader'));
// The mind map view (and d3) loads the first time it's opened.
const MindMap = lazy(() => import('./components/MindMap'));

const AI_PANEL_WIDTH_KEY = 'mindmap-ai-panel-width';
const AI_PANEL_DEFAULT_WIDTH = 380;
const AI_PANEL_MIN_WIDTH = 360;
// Leaves the editor at least this much room beside the panel.
const clampAIPanelWidth = (width: number) =>
  Math.round(Math.max(AI_PANEL_MIN_WIDTH, Math.min(width, window.innerWidth * 0.6, 960)));

// Identifies exported workspace backup files so imports can sanity-check
// they're not some unrelated JSON file.
const BACKUP_APP_ID = 'mind-map-note';
const BACKUP_VERSION = 1;

// Custom hook to debounce a value.
const useDebounce = <T,>(value: T, delay: number): T => {
    const [debouncedValue, setDebouncedValue] = useState<T>(value);
    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedValue(value);
        }, delay);
        return () => {
            clearTimeout(handler);
        };
    }, [value, delay]);
    return debouncedValue;
};


// The note open in this tab, for when it's reloaded.
const TAB_NOTE_KEY = 'mind-map-tab-note-id';
const readTabNote = (): string | null => {
  try { return sessionStorage.getItem(TAB_NOTE_KEY); } catch { return null; }
};
const writeTabNote = (id: string | null) => {
  try {
    if (id && !isSavingStopped()) sessionStorage.setItem(TAB_NOTE_KEY, id);
    else sessionStorage.removeItem(TAB_NOTE_KEY);
  } catch { /* not essential */ }
};
onDeviceCleared(() => writeTabNote(null));

const App: React.FC<{ signedInUser: CloudUser; busyRef: React.RefObject<boolean> }> = ({ signedInUser, busyRef }) => {
  const { t, language } = useTranslation();
  const { tree, notes, images, externalChange, createNode, updateNote, saveNoteImmediately, renameNode, deleteNode, restoreNode, permanentlyDeleteNode, moveNode, addImage, restoreFromBackup, storageError, dismissStorageError } = useFileSystem();
  
  const findFirstFile = () => {
      const root = tree['root'];
      if (!root) return null;
      const queue = [...root.childrenIds];
      while (queue.length > 0) {
        const nodeId = queue.shift()!;
        const node = tree[nodeId];
        if (node.type === 'file') return node.id;
        if (node.type === 'folder') {
            queue.push(...node.childrenIds);
        }
      }
      return null;
  };

  // The open note is remembered by each tab for its own reloads; a new tab
  // starts from the one opened last anywhere. Either may since be deleted.
  const [persistedActiveNoteId, setPersistedActiveNoteId] = useLocalStorage<string | null>('mind-map-last-active-note-id', null);

  const isOpenable = (id: string | null) => Boolean(id && tree[id]?.type === 'file' && !tree[id].deletedAt);
  const [activeNoteId, setActiveNoteIdState] = useState<string | null>(() => {
    return [readTabNote(), persistedActiveNoteId].find(isOpenable) ?? findFirstFile();
  });
  useEffect(() => writeTabNote(activeNoteId), [activeNoteId]);

  const setActiveNoteId = useCallback((id: string | null) => {
    setActiveNoteIdState(id);
    setPersistedActiveNoteId(id);
  }, [setPersistedActiveNoteId]);

  // If the active note disappears — deleted from another view, or just
  // moved to the trash — fall back to another file. First to the one opened
  // last: a tab opened before another had saved that note only gets it now.
  useEffect(() => {
    if (activeNoteId && (!tree[activeNoteId] || tree[activeNoteId].deletedAt)) {
      setActiveNoteId(isOpenable(persistedActiveNoteId) ? persistedActiveNoteId : findFirstFile());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, activeNoteId]);

  const activeNoteContent = useMemo(() => activeNoteId ? notes[activeNoteId] ?? '' : '', [notes, activeNoteId]);

  // `markdown` is the live text bound to the editor/mind map and updates on every
  // keystroke. Undo/redo history and localStorage persistence only record a new
  // snapshot once typing settles (see the debounced effect below) instead of once
  // per keystroke, so the undo stack stays meaningful and writes stay cheap.
  const [markdown, setMarkdown] = useState<string>(activeNoteContent);
  const markdownRef = useRef(markdown);
  useEffect(() => { markdownRef.current = markdown; }, [markdown]);

  // Typing only reaches storage after the debounce below, so refreshing or
  // closing the tab right after an edit used to lose it. Save the open
  // note's latest text the moment the page is hidden or unloading.
  const activeNoteIdRef = useRef(activeNoteId);
  useEffect(() => { activeNoteIdRef.current = activeNoteId; }, [activeNoteId]);
  const notesRef = useRef(notes);
  useEffect(() => { notesRef.current = notes; }, [notes]);

  // Which note `markdown` holds. It catches up with activeNoteId one render
  // later, together with the content, so a note switch can be told from an
  // edit to the same note. Anything that saves `markdown` must save it to
  // this note: in that one render activeNoteId is already the next one.
  const [markdownNoteId, setMarkdownNoteId] = useState(activeNoteId);
  const markdownNoteIdRef = useRef(markdownNoteId);
  useEffect(() => { markdownNoteIdRef.current = markdownNoteId; }, [markdownNoteId]);

  useEffect(() => {
    const saveNow = () => {
      if (markdownNoteIdRef.current) saveNoteImmediately(markdownNoteIdRef.current, markdownRef.current);
    };
    const handleVisibilityChange = () => { if (document.visibilityState === 'hidden') saveNow(); };
    window.addEventListener('pagehide', saveNow);
    window.addEventListener('beforeunload', saveNow);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', saveNow);
      window.removeEventListener('beforeunload', saveNow);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [saveNoteImmediately]);

  const {
    state: committedMarkdown,
    set: commitMarkdown,
    undo,
    redo,
    canUndo,
    canRedo,
    reset: resetHistory,
  } = useHistory<string>(activeNoteContent);

  const typedText = useMemo(() => ({ noteId: markdownNoteId, text: markdown }), [markdownNoteId, markdown]);
  const settledText = useDebounce(typedText, 500);
  const debouncedMarkdown = settledText.text;

  // Another tab changed the note open here: show its version, unless this
  // tab has its own unsaved edits to it (then the latest writer wins).
  useEffect(() => {
    const noteId = activeNoteIdRef.current;
    if (!noteId || externalChange.version === 0) return;
    const previousText = externalChange.previousNotes[noteId];
    const nextText = notes[noteId];
    if (nextText === undefined || nextText === previousText) return;
    if (markdownRef.current !== previousText) return;
    setMarkdown(nextText);
    resetHistory(nextText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalChange]);

  useEffect(() => {
    const noteId = activeNoteId;
    const content = noteId ? notes[noteId] ?? '' : '';
    setMarkdown(content);
    setMarkdownNoteId(noteId);
    resetHistory(content);

    return () => {
      // Flush any edits to the outgoing note that hadn't been persisted yet
      // (typed within the last debounce window right before switching away).
      // Garbage-collects orphaned images here (not in the debounced update
      // below): resetHistory() above already wipes this note's undo stack
      // the moment we leave it, so there's no more recoverability to protect
      // — see updateNote's own comment in useFileSystem.ts.
      const text = markdownRef.current;
      const editedSinceOpened = text !== (notes[noteId ?? ''] ?? '');
      const unsaved = text !== (notesRef.current[noteId ?? ''] ?? '');
      if (noteId && (editedSinceOpened || unsaved)) {
        updateNote(noteId, text, { collectGarbage: true });
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeNoteId]);

  // Commit a history snapshot and persist to storage once typing settles.
  // The pause can end just as another note is opened. The text then still
  // belongs to the note being left, which the effect above saves.
  useEffect(() => {
    const noteId = activeNoteId;
    if (!noteId || settledText.noteId !== noteId) return;
    if (debouncedMarkdown !== committedMarkdown) {
      commitMarkdown(debouncedMarkdown);
    }
    if (debouncedMarkdown !== (notes[noteId] ?? '')) {
      updateNote(noteId, debouncedMarkdown);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledText]);

  // Undo/redo moves the committed snapshot; mirror it back into the live editor text.
  // Not while another note is being opened: the snapshot is the last note's.
  useEffect(() => {
    if (activeNoteIdRef.current === markdownNoteIdRef.current) setMarkdown(committedMarkdown);
  }, [committedMarkdown]);

  // Discrete, already-atomic edits (renaming a node, dragging to reparent in the
  // mind map) should land in undo history immediately rather than waiting for
  // the typing-pause debounce used for continuous keystrokes.
  const commitMarkdownNow = useCallback((newMarkdown: string) => {
    setMarkdown(newMarkdown);
    commitMarkdown(newMarkdown);
  }, [commitMarkdown]);


  // Persisted so a refresh reopens on whichever view/layout was last used
  // instead of always resetting to the editor and the default mind-map
  // layout — same reasoning as Editor.tsx's own rich/plain mode toggle.
  const isMobile = useIsMobile();
  const [chosenViewMode, setViewMode] = useLocalStorage<ViewMode>('mind-map-view-mode', ViewMode.Editor);
  const [editorMode, setEditorMode] = useLocalStorage<EditMode>('mind-map-editor-mode', 'rich');
  // Split shows a rendered preview for Markdown and a map for formatted notes.
  const hasPreview = !isMobile;
  const viewMode = chosenViewMode === ViewMode.Preview && !hasPreview ? ViewMode.Editor : chosenViewMode;
  // A phone and a computer each keep their own layout: the tree is the one
  // that fits a narrow screen at a readable size.
  const [desktopLayout, setDesktopLayout] = useLocalStorage<MindMapLayout>('mind-map-layout', MindMapLayout.MindMap);
  const [phoneLayout, setPhoneLayout] = useLocalStorage<MindMapLayout>('mind-map-layout-phone', MindMapLayout.Tree);
  const mindMapLayout = isMobile ? phoneLayout : desktopLayout;
  const setMindMapLayout = isMobile ? setPhoneLayout : setDesktopLayout;
  const { theme, themeChoice, setThemeChoice } = useTheme();
  const chooseTheme = (choice: ThemeChoice) => { markThemeChanged(); setThemeChoice(choice); };
  // Non-null while a folder-wide PDF export is in flight — see
  // handleExportFolderPDF. Swaps #print-only-content's source over to the
  // combined document for the duration of the print, then clears itself.
  const [folderPrintOverride, setFolderPrintOverride] = useState<{ title: string; markdown: string } | null>(null);
  // The hidden print copy follows the debounced text, since re-typesetting
  // every formula on each keystroke made typing in math-heavy notes lag.
  // Right before printing it's synced to the exact latest text.
  const [printSnapshot, setPrintSnapshot] = useState<string | null>(null);
  useEffect(() => {
    const handleBeforePrint = () => flushSync(() => setPrintSnapshot(markdownRef.current));
    const handleAfterPrint = () => setPrintSnapshot(null);
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  const [scrollToLine, setScrollToLine] = useState<number | null>(null);
  // Consumed by RichTextEditor (Aa mode) and MarkdownPreview — unlike
  // scrollToLine (a raw textarea line offset, meaningless to either of
  // those), this identifies "the Nth heading/list-item in document order",
  // which each can locate independently in its own rendering. See
  // findBlockOrdinal in utils/markdownParser.ts.
  const [scrollToBlockOrdinal, setScrollToBlockOrdinal] = useState<number | null>(null);
  const [activeLine, setActiveLine] = useState<number>(0);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState(false);
  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // A key turned out to be missing: which, and what to go on with once
  // it's there (by way of latestActionsRef, whose functions know the key).
  const [keyGuide, setKeyGuide] = useState<{ purpose: KeyPurpose; next: () => void } | null>(null);
  const [afterKeys, setAfterKeys] = useState<{ next: () => void } | null>(null);
  const [apiKey, setApiKey] = useLocalStorage<string>('gemini-api-key', '');
  const [groqApiKey, setGroqApiKey] = useLocalStorage<string>('groq-api-key', '');
  const [transcriptionLanguage, setTranscriptionLanguage] = useLocalStorage<TranscriptionLanguage>(TRANSCRIPTION_LANGUAGE_STORAGE_KEY, 'auto');
  const [isVoiceNoteModalOpen, setIsVoiceNoteModalOpen] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // Transient confirmation/error feedback (e.g. backup exported/imported),
  // distinct from storageError which persists until the underlying problem
  // is resolved.
  const [actionMessage, setActionMessage] = useState<{
    text: string;
    variant: 'success' | 'warning';
    // Text just added to the note, which the message offers to take out again.
    added?: { noteId: string; note: string };
  } | null>(null);
  useEffect(() => {
    if (!actionMessage) return;
    const timeoutId = setTimeout(() => setActionMessage(null), actionMessage.added ? 10_000 : 5000);
    return () => clearTimeout(timeoutId);
  }, [actionMessage]);

  const mindMapRef = useRef<MindMapHandle>(null);

  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // The file explorer + outline sidebar is one unified panel now. Its open
  // state is remembered on desktop (where it sits inline next to the
  // content); on mobile it's a full-screen drawer that always starts closed
  // so it doesn't eat the whole screen on load.
  useVisualViewportHeight(isMobile);
  const editorRef = useRef<EditorHandle>(null);

  // Phones: the header slides away while reading down the note and returns
  // on scrolling up, at the top, or while typing.
  const [isEditingNote, setIsEditingNote] = useState(false);
  // Phones: a note opens for reading, so a stray tap can't change it. The
  // one being edited, until Done is pressed or another note is opened.
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const isPhoneEditing = isMobile && editingNoteId !== null && editingNoteId === activeNoteId;
  const isPhoneReading = isMobile && !isPhoneEditing;
  useEffect(() => { setEditingNoteId(id => (id === activeNoteId ? id : null)); }, [activeNoteId]);
  // A blank note just made on a phone, which takes its name from its title.
  const [newNoteId, setNewNoteId] = useState<string | null>(null);
  const startPhoneEditing = () => {
    const place = viewMode === ViewMode.MindMap ? null : notePlace(READING_SCROLLER);
    setIsTranscriptOpen(false);
    setScrollToLine(null);
    setEditingNoteId(activeNoteId);
    if (place) goToNotePlace(EDITING_SCROLLER, place);
  };
  const stopPhoneEditing = () => {
    const place = viewMode === ViewMode.MindMap ? null : notePlace(EDITING_SCROLLER);
    (document.activeElement as HTMLElement | null)?.blur();
    setEditingNoteId(null);
    if (place) goToNotePlace(READING_SCROLLER, place);
  };
  // Only the note, over the whole window.
  const [isFocusReading, setIsFocusReading] = useState(false);
  useEffect(() => { setIsFocusReading(false); }, [activeNoteId]);
  const noteScroller = isPhoneReading ? READING_SCROLLER : EDITING_SCROLLER;
  const startFocusReading = () => {
    if (!activeNoteId) return;
    const place = viewMode === ViewMode.MindMap ? null : notePlace(noteScroller);
    setIsFocusReading(true);
    if (place) goToNotePlace(FOCUS_SCROLLER, place);
  };
  const stopFocusReading = () => {
    const place = viewMode === ViewMode.MindMap ? null : notePlace(FOCUS_SCROLLER);
    setIsFocusReading(false);
    if (place) goToNotePlace(noteScroller, place);
  };
  // Also when leaving the new note without pressing Done.
  const isWritingNewNote = isPhoneEditing && newNoteId === activeNoteId;
  useEffect(() => {
    if (!newNoteId || isWritingNewNote || newNoteId === editingNoteId) return;
    setNewNoteId(null);
    const title = (newNoteId === activeNoteId ? markdownRef.current : getCloudSnapshot().notes[newNoteId])?.match(/^#{1,6}\s+(.+)$/m)?.[1];
    const name = title && markdownToPlainText(title).trim();
    if (name && tree[newNoteId]?.name === t('app.untitledNoteName')) renameNode(newNoteId, name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newNoteId, isWritingNewNote, editingNoteId]);
  // Phones start out reading: the editor is fetched before it's asked for.
  useEffect(() => {
    if (!isMobile) return;
    const timer = setTimeout(() => { void import('./components/RichTextEditor'); }, 3000);
    return () => clearTimeout(timer);
  }, [isMobile]);
  const findOnOpenRef = useRef(false);
  useEffect(() => {
    if (!isPhoneEditing || !findOnOpenRef.current) return;
    findOnOpenRef.current = false;
    editorRef.current?.openFind();
  }, [isPhoneEditing]);
  const [isHeaderHidden, setIsHeaderHidden] = useState(false);
  // For a note made from a recording (see NoteRecording).
  const [isTranscriptOpen, setIsTranscriptOpen] = useState(false);
  useEffect(() => { setIsTranscriptOpen(false); }, [activeNoteId]);
  const lastScrollRef = useRef<{ target: EventTarget | null; top: number }>({ target: null, top: 0 });
  // Finishing an edit, or showing something else, starts with the header in view.
  useEffect(() => {
    setIsHeaderHidden(false);
    lastScrollRef.current = { target: null, top: 0 };
  }, [isEditingNote, isPhoneEditing, activeNoteId, viewMode, editorMode, isTranscriptOpen]);
  const handleNoteScroll = (event: React.UIEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    // Only the note itself, not e.g. a code block scrolled sideways in it.
    if (!isMobile || !target.matches('.rich-editor-content, .editor-textarea, .note-scroll')) return;
    const { scrollTop: top } = target;
    const last = lastScrollRef.current;
    if (last.target !== target) { lastScrollRef.current = { target, top }; return; }
    // Past the end, iOS bounces back up: not the reader scrolling up.
    const isAtEnd = top + target.clientHeight >= target.scrollHeight - 4;
    if (top < 60) setIsHeaderHidden(false);
    else if (top - last.top > 6) setIsHeaderHidden(true);
    else if (last.top - top > 6 && !isAtEnd) setIsHeaderHidden(false);
    else return;
    last.top = top;
  };

  const [sidebarTab, setSidebarTab] = useLocalStorage<SidebarTab>('mind-map-sidebar-tab', 'files');
  const [isSidebarOpenDesktop, setIsSidebarOpenDesktop] = useLocalStorage<boolean>('mind-map-sidebar-open', true);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isAIPanelOpen, setIsAIPanelOpen] = useState(false);
  const narrow = useNarrowWorkspace();
  const isSidebarVisible = isMobile ? isMobileSidebarOpen : isSidebarOpenDesktop && !(narrow && isAIPanelOpen);
  const toggleSidebar = useCallback(() => {
    if (isMobile) {
      // Puts the keyboard away.
      (document.activeElement as HTMLElement | null)?.blur();
      setIsMobileSidebarOpen(prev => !prev);
    }
    else if (narrow && isAIPanelOpen) {
      setIsAIPanelOpen(false);
      setIsSidebarOpenDesktop(true);
    } else setIsSidebarOpenDesktop(prev => !prev);
  }, [isMobile, narrow, isAIPanelOpen, setIsSidebarOpenDesktop]);
  const closeSidebar = useCallback(() => {
    if (isMobile) setIsMobileSidebarOpen(false);
    else setIsSidebarOpenDesktop(false);
  }, [isMobile, setIsSidebarOpenDesktop]);

  // AI conversations are kept per note or folder.
  const [chatSession, setChatSession] = useState<ChatSession | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  // The folder the AI is asked about, instead of the open note. Stays while
  // other notes are opened, so an answer's sources can be looked up.
  const [chosenChatFolderId, setChatFolderId] = useState<string | null>(null);
  const chatFolder = chosenChatFolderId && !tree[chosenChatFolderId]?.deletedAt ? tree[chosenChatFolderId] : undefined;
  const chatTargetId = chatFolder?.id ?? activeNoteId;
  const [isAILoading, setIsAILoading] = useState(false);
  const [isAIStreaming, setIsAIStreaming] = useState(false);
  // On desktop the panel stays mounted (width just collapses to 0) so its
  // open/close slide animates — but mounting it unconditionally from the
  // start would trigger the lazy AIPanel chunk immediately for everyone.
  // Only start mounting it once the user has actually opened it.
  const [hasOpenedAIPanel, setHasOpenedAIPanel] = useState(false);
  // Desktop AI panel width, dragged from its left edge and remembered.
  const [aiPanelWidth, setAIPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(AI_PANEL_WIDTH_KEY));
      if (saved) return saved;
    } catch { /* storage unavailable */ }
    return AI_PANEL_DEFAULT_WIDTH;
  });
  const [isResizingAIPanel, setIsResizingAIPanel] = useState(false);
  const handleAIPanelResizeStart = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsResizingAIPanel(true);
    let latestWidth = aiPanelWidth;
    const handleMove = (moveEvent: PointerEvent) => {
      latestWidth = clampAIPanelWidth(window.innerWidth - moveEvent.clientX);
      setAIPanelWidth(latestWidth);
    };
    const handleUp = () => {
      setIsResizingAIPanel(false);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.style.removeProperty('cursor');
      document.body.style.removeProperty('user-select');
      try { localStorage.setItem(AI_PANEL_WIDTH_KEY, String(latestWidth)); } catch { /* storage unavailable */ }
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };
  useEffect(() => {
    if (isAIPanelOpen) setHasOpenedAIPanel(true);
  }, [isAIPanelOpen]);

  // Bumped on every new session and on note switch, so a fire-and-forget
  // callback from an old/abandoned session (e.g. a context-priming failure
  // that lands after the user has already moved on) can recognize it's
  // stale and skip updating state for whatever session is current now.
  const chatSessionTokenRef = useRef(0);
  // The in-flight chat request's AbortController, if any — lets the AI
  // panel's stop button actually cancel a reply that's still generating,
  // rather than the button just sitting there disabled with no effect.
  const chatAbortControllerRef = useRef<AbortController | null>(null);
  const previousChatTargetRef = useRef(chatTargetId);
  // Each note, and each folder asked about, keeps its own conversation — switching notes doesn't discard
  // one, it just stashes it here and swaps in whichever conversation (if
  // any) belongs to the note being switched to, so leaving and coming back
  // continues right where it left off instead of restarting every time.
  const chatSessionsByNoteRef = useRef<Record<string, { session: ChatSession; messages: ChatMessage[] }>>({});
  useEffect(() => {
    const previousTargetId = previousChatTargetRef.current;
    if (previousTargetId === chatTargetId) return;
    previousChatTargetRef.current = chatTargetId;
    chatAbortControllerRef.current?.abort();
    setIsAILoading(false);
    setIsAIStreaming(false);

    // Invalidate any in-flight session-creation callback from the outgoing
    // note so it can't land after we've already moved on to another one.
    chatSessionTokenRef.current++;

    if (previousTargetId && chatSession) {
      chatSessionsByNoteRef.current[previousTargetId] = { session: chatSession, messages: chatMessages };
    }

    const cached = chatTargetId ? chatSessionsByNoteRef.current[chatTargetId] : undefined;
    if (cached) {
      setChatSession(cached.session);
      setChatMessages(cached.messages);
    } else {
      setChatSession(null);
      setChatMessages([]);
      // The panel was already open and showing a different note's
      // conversation — prime a fresh one for this note right away instead
      // of leaving it looking stuck/empty until the user does something.
      // `notes[activeNoteId]` (not the live `markdown` state) is used here
      // since `markdown` is a separate, debounced editor buffer that hasn't
      // necessarily caught up to the new note yet at this exact point.
      if (isAIPanelOpen && chatTargetId && apiKey) {
        void startNewChatSession(notes[chatTargetId]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatTargetId]);


  const activeNoteName = activeNoteId ? tree[activeNoteId]?.name ?? t('app.untitledNote') : t('app.untitledNote');
  const mindMapData = useMemo(() => parseMarkdownToMindMap(markdown, activeNoteName), [markdown, activeNoteName]);



  useEffect(() => {
    const body = document.body;
    body.classList.remove('light', 'dark');
    body.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isFocusReading) {
        if (e.key === 'Escape') { stopFocusReading(); return; }
        // What the rest would open lies underneath.
        if (!(e.metaKey || e.ctrlKey) || !['z', 'y'].includes(e.key.toLowerCase())) return;
      }
      const isEditing = 
        e.target instanceof HTMLInputElement || 
        e.target instanceof HTMLTextAreaElement || 
        (e.target instanceof HTMLElement && e.target.isContentEditable);

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        if (!isEditing) {
          e.preventDefault();
          setIsHelpModalOpen(prev => !prev);
        }
      }
      
      if (e.metaKey || e.ctrlKey) {
          switch (e.key.toLowerCase()) {
              case '1': e.preventDefault(); setViewMode(ViewMode.Editor); break;
              case '2': e.preventDefault(); if (hasPreview) setViewMode(ViewMode.Preview); break;
              case '3': e.preventDefault(); setViewMode(ViewMode.MindMap); break;
              case '4': e.preventDefault(); startFocusReading(); break;
              case 'f': case 'k': e.preventDefault(); setIsSearchOpen(true); break;
              // The formatted editor undoes its own typing and marks the
              // key handled; undoing here as well undid twice.
              case 'z':
                  if (e.defaultPrevented) break;
                  e.preventDefault();
                  if (e.shiftKey) { if (canRedo) redo(); } else { if (canUndo) undo(); }
                  break;
              case 'y': if (e.defaultPrevented) break; e.preventDefault(); if (canRedo) redo(); break;
          }
      }

      if (e.key === 'Escape') {
        if (isHelpModalOpen) setIsHelpModalOpen(false);
        if (isAIPanelOpen) setIsAIPanelOpen(false);
        if (isSettingsOpen) setIsSettingsOpen(false);
        setKeyGuide(null);
        if (isVoiceNoteModalOpen) setIsVoiceNoteModalOpen(false);
        if (isMobile && isMobileSidebarOpen) setIsMobileSidebarOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, canRedo, undo, redo, isHelpModalOpen, isAIPanelOpen, isSettingsOpen, isVoiceNoteModalOpen, isMobile, isMobileSidebarOpen, hasPreview, isFocusReading, activeNoteId, viewMode, noteScroller]);

  useEffect(() => {
    if (viewMode === ViewMode.MindMap && mindMapData) {
        setSelectedNodeId(mindMapData.id);
    } else {
        setSelectedNodeId(null);
    }
  }, [viewMode, mindMapData]);


  const handleExportMindMapImage = () => {
    mindMapRef.current?.exportAsJPG();
  };

  const handleCopyNote = () => {
    navigator.clipboard.writeText(resolveMarkdownImages(markdown, images))
      .then(() => setActionMessage({ text: t('editor.copied'), variant: 'success' }))
      .catch(error => console.error('Failed to copy the note:', error));
  };

  const handleExportMarkdown = () => {
    // Resolve image://<id> references to real image data — that scheme only
    // means anything inside this app; a plain .md file opened anywhere else
    // would otherwise show every image as broken.
    const blob = new Blob([resolveMarkdownImages(markdown, images)], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(blob, `${sanitizeFilename(activeNoteName)}.md`);
  };

  // PDF export leans on the browser's native print-to-PDF instead of a
  // client-side PDF library: the hidden #print-only container (rendered
  // below) is styled to show only itself under `@media print` (see
  // index.css), so triggering print produces a real, text-searchable PDF
  // with no added dependency.
  //
  // The note's name is deliberately not repeated as a heading inside that
  // container (the note's own content almost always already starts with
  // one) — instead this swaps `document.title` to the note's name for the
  // duration of the print, so it shows up in the browser's own native print
  // header instead of being duplicated in the page body. Restored via the
  // `afterprint` event rather than immediately after `window.print()`
  // returns, since some browsers treat the print dialog as async.
  const handleExportPDF = () => {
    const previousTitle = document.title;
    document.title = activeNoteName || previousTitle;
    const restoreTitle = () => {
      document.title = previousTitle;
      window.removeEventListener('afterprint', restoreTitle);
    };
    window.addEventListener('afterprint', restoreTitle);
    window.print();
  };

  // Notes-to-export helper shared by both single-note and folder export: the
  // active note's `notes` entry can lag the live `markdown` buffer by up to
  // the typing-pause debounce, so its latest keystrokes are patched in
  // explicitly — same reasoning as handleExportBackup below.
  const getNotesForExport = (): NotesContent =>
    markdownNoteId ? { ...notes, [markdownNoteId]: markdown } : notes;

  // Same as getNotesForExport, but with every image://<id> reference
  // resolved to real image data first — for exports that leave the app
  // entirely as a plain .md/.zip file, where that internal-only scheme
  // would otherwise show every image as broken. Not used for the PDF
  // export path: that one already renders through MarkdownPreview, which
  // resolves image:// on its own for the print view.
  const getNotesForExternalExport = (): NotesContent => {
    const source = getNotesForExport();
    const resolved: NotesContent = {};
    for (const id of Object.keys(source)) {
      resolved[id] = resolveMarkdownImages(source[id], images);
    }
    return resolved;
  };

  const handleExportFolderMarkdown = (folderId: string) => {
    const doc = buildFolderExportDocument(tree, getNotesForExternalExport(), folderId);
    if (!doc) return;
    const blob = new Blob([doc.markdown], { type: 'text/markdown;charset=utf-8' });
    downloadBlob(blob, `${sanitizeFilename(doc.title)}.md`);
  };

  // Alternative to handleExportFolderMarkdown above: one .md file per note
  // (preserving the sidebar's folder structure) packaged as a .zip, instead
  // of concatenating everything into a single combined document.
  const handleExportFolderMarkdownZip = async (folderId: string) => {
    const archive = await buildFolderExportZip(tree, getNotesForExternalExport(), folderId);
    if (!archive) return;
    downloadBlob(archive.blob, `${archive.title}.zip`);
  };

  // Reuses the exact same print-to-PDF mechanism as handleExportPDF, but the
  // #print-only-content container needs to render the combined document
  // first — so this stashes it in state and lets the effect below (which
  // only fires once that's actually committed to the DOM) trigger the print,
  // rather than racing window.print() against a render that hasn't happened
  // yet.
  const handleExportFolderPDF = (folderId: string) => {
    const doc = buildFolderExportDocument(tree, getNotesForExport(), folderId);
    if (!doc) return;
    setFolderPrintOverride(doc);
  };

  useEffect(() => {
    if (!folderPrintOverride) return;
    const previousTitle = document.title;
    document.title = folderPrintOverride.title || previousTitle;
    const cleanup = () => {
      document.title = previousTitle;
      setFolderPrintOverride(null);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    return () => window.removeEventListener('afterprint', cleanup);
  }, [folderPrintOverride]);

  const handleExportBackup = () => {
    // Include the active note's latest keystrokes even if the typing-pause
    // debounce hasn't flushed them into `notes` yet.
    const notesToExport = getNotesForExport();

    const backup = {
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: new Date().toISOString(),
      tree,
      notes: notesToExport,
      images,
    };

    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadBlob(blob, `mindmap-note-backup-${dateStr}.json`);

    setActionMessage({ text: t('app.exportedBackup'), variant: 'success' });
  };

  // Replaces the whole workspace (backup import, cloud restore). The open
  // note's editor text is swapped too: otherwise it kept showing, and on
  // the next keystroke saved back, the note's pre-restore content.
  const restoreWorkspace = useCallback((data: { tree: FileSystemTree; notes: NotesContent; images: Images }, lastNoteId?: string | null) => {
    restoreFromBackup(data);
    const noteId = activeNoteIdRef.current;
    const node = noteId ? data.tree[noteId] : undefined;
    if (noteId && node?.type === 'file' && !node.deletedAt) {
      const content = data.notes[noteId] ?? '';
      // A merge often leaves the open note as it is: keep its undo history.
      if (content === markdownRef.current) return;
      markdownRef.current = content;
      setMarkdown(content);
      resetHistory(content);
    } else if (lastNoteId && data.tree[lastNoteId]?.type === 'file' && !data.tree[lastNoteId].deletedAt) {
      setActiveNoteId(lastNoteId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restoreFromBackup]);

  // What cloud backups save: the open note's latest typing included, even
  // before the typing-pause debounce has flushed it into `notes`.
  const cloudSnapshotRef = useRef({ tree, notes, images, markdown, markdownNoteId });
  cloudSnapshotRef.current = { tree, notes, images, markdown, markdownNoteId };
  const getCloudSnapshot = useCallback(() => {
    const snapshot = cloudSnapshotRef.current;
    const noteId = snapshot.markdownNoteId;
    const notesWithTyping = noteId && snapshot.notes[noteId] !== undefined && snapshot.notes[noteId] !== snapshot.markdown
      ? { ...snapshot.notes, [noteId]: snapshot.markdown }
      : snapshot.notes;
    return { tree: snapshot.tree, notes: notesWithTyping, images: snapshot.images };
  }, []);
  const handleSessionEnded = useCallback(() => leaveToSignIn('expired'), []);
  const cloudSync = useCloudSync({ signedInUser, tree, notes, images, getSnapshot: getCloudSnapshot, onRestore: restoreWorkspace, onSessionEnded: handleSessionEnded });
  const isSigningOutRef = useRef(false);
  // Audio that is only on this device would be gone for good: asks first.
  const confirmLosingAudio = async (recordings: VoiceRecordingSummary[]): Promise<boolean> => {
    if (!driveAudio.isUpToDate(recordings)) await driveAudio.sync();
    const count = recordings.filter(recording => recording.hasAudio && !driveAudio.isSaved(recording)).length;
    return count === 0 || window.confirm(t('cloud.signOutAudioConfirm', { count }));
  };
  // Signing out leaves nothing of the account's on this device. What only
  // exists here (unsaved notes, audio) is asked about first. What is known
  // to be saved isn't checked again, so it's normally quick.
  const handleSignOut = async () => {
    if (isSigningOutRef.current) return;
    if (voiceNotePipeline.state.stage !== 'idle' || importQueue.isRunning) {
      setActionMessage({ text: t('cloud.signOutVoiceBusy'), variant: 'warning' });
      return;
    }
    isSigningOutRef.current = true;
    try {
      const recordings = await getVoiceRecordingSummaries();
      const isWaiting = cloudSync.status !== 'synced' || (driveAudio.status !== 'browser' && !driveAudio.isUpToDate(recordings));
      setActionMessage({ text: t(isWaiting ? 'cloud.signOutSaving' : 'cloud.signOutWorking'), variant: 'success' });
      if (!await confirmLosingAudio(recordings)) {
        setActionMessage(null);
        return;
      }
      if (!(await cloudSync.saveEverything() && await areTranscriptsSaved(recordings)) && !window.confirm(t('cloud.signOutUnsavedConfirm'))) {
        setActionMessage(null);
        return;
      }
      await settingsSync.saveOpenNote();
      await cloudSignOut();
      await clearDeviceData();
      leaveToSignIn('signedOut');
    } catch (error) {
      console.error('Sign-out failed:', error);
      // Still signed in if the server couldn't be reached. Past that point
      // the page has to go, as nothing is saved any more.
      if (isSavingStopped()) leaveToSignIn('clearFailed');
      else setActionMessage({ text: t('cloud.signOutFailed'), variant: 'warning' });
    } finally {
      isSigningOutRef.current = false;
    }
  };
  // null: the user changed their mind.
  const handleDeleteAccount = async (): Promise<boolean | null> => {
    try {
      if (!await confirmLosingAudio(await getVoiceRecordingSummaries())) return null;
    } catch (error) {
      console.error('Failed to read voice recordings:', error);
      return false;
    }
    const deleted = await cloudSync.deleteAccount();
    if (deleted) {
      try {
        await clearDeviceData();
        leaveToSignIn('deleted');
      } catch (error) {
        console.error('Clearing this device failed:', error);
        leaveToSignIn('clearFailed');
      }
    }
    return deleted;
  };
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const localNoteCount = useMemo(
    () => Object.values(tree).filter(node => node.type === 'file' && !node.deletedAt).length,
    [tree],
  );

  const handleImportBackup = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      let data: unknown;
      try {
        data = JSON.parse(reader.result as string);
      } catch (error) {
        console.error('Failed to parse backup file', error);
        setActionMessage({ text: t('app.importBackupReadError'), variant: 'warning' });
        return;
      }

      const backup = parseBackup(data);
      if (!backup) {
        setActionMessage({ text: t('app.importBackupInvalid'), variant: 'warning' });
        return;
      }

      if (!window.confirm(t('app.importBackupConfirm'))) {
        return;
      }

      restoreWorkspace(backup);
      setActionMessage({ text: t('app.importBackupSuccess'), variant: 'success' });
    };
    reader.onerror = () => {
      setActionMessage({ text: t('app.importBackupReadFileError'), variant: 'warning' });
    };
    reader.readAsText(file);
  };

  const handleNodeUpdate = (nodeId: string, newName: string) => {
    if (!mindMapData) return;
    const targetNode = findMindMapNode(mindMapData, nodeId);

    if (targetNode && targetNode.name !== newName && newName.trim() !== '') {
        const lines = markdown.split('\n');
        const originalLine = targetNode.originalLine;
        // A replacer function, so "$&"-style patterns in the new name stay literal.
        // Only after the bullet and box, which may hold the same characters.
        const start = targetNode.prefix.length;
        const updatedLine = originalLine.slice(0, start) + originalLine.slice(start).replace(targetNode.name, () => newName.trim());
        lines[targetNode.lineNumber] = updatedLine;
        commitMarkdownNow(lines.join('\n'));
    }
  };

  const handleNodeTaskToggle = (nodeId: string) => {
    const targetNode = mindMapData && findMindMapNode(mindMapData, nodeId);
    if (!targetNode) return;
    const lines = markdown.split('\n');
    lines[targetNode.lineNumber] = toggleTaskLine(targetNode.originalLine);
    commitMarkdownNow(lines.join('\n'));
  };

  // Matches the same `![alt](url)` syntax the mind-map parser itself looks
  // for (see markdownParser.ts) — used here to add, replace, or strip a
  // node's image directly from the mind map, without the user needing to
  // find that line in the text/rich editor.
  const NODE_IMAGE_MARKDOWN_REGEX = /!\[.*?\]\(.*?\)/;

  const handleNodeImageUpdate = (nodeId: string, dataUrl: string | null) => {
    if (!mindMapData) return;
    const targetNode = findMindMapNode(mindMapData, nodeId);
    if (!targetNode) return;

    const lines = markdown.split('\n');
    const originalLine = targetNode.originalLine;
    const hasExistingImage = NODE_IMAGE_MARKDOWN_REGEX.test(originalLine);

    let updatedLine: string;
    if (dataUrl === null) {
        updatedLine = originalLine.replace(NODE_IMAGE_MARKDOWN_REGEX, '').replace(/\s+$/, '');
    } else {
        const imageId = addImage(dataUrl);
        const alt = stripInlineMarkdown(targetNode.name) || 'image';
        const imageMarkdown = `![${alt}](image://${imageId})`;
        updatedLine = hasExistingImage
            ? originalLine.replace(NODE_IMAGE_MARKDOWN_REGEX, imageMarkdown)
            : `${originalLine.trimEnd()} ${imageMarkdown}`;
    }
    lines[targetNode.lineNumber] = updatedLine;
    commitMarkdownNow(lines.join('\n'));
  };

  const handleOutlineNodeClick = (lineNumber: number) => {
    setIsTranscriptOpen(false);
    setScrollToLine(lineNumber);
    setScrollToBlockOrdinal(mindMapData ? findBlockOrdinal(mindMapData, lineNumber) : null);
    // Marks the clicked entry active (blue highlight) immediately. Without
    // this, activeLine only ever moved via the plain textarea's own cursor
    // tracking (see Editor's onCursorActivity) — scrolling to a line, on
    // its own, never touches the cursor, so a click here never highlighted
    // anything, in any editor mode.
    setActiveLine(lineNumber);
    if (isMobile) setIsMobileSidebarOpen(false);
  };

  const voiceRecordingsStorage = useVoiceRecordingsStorage();
  const settingsSync = useSettingsSync({
    user: cloudSync.user,
    geminiApiKey: apiKey,
    groqApiKey,
    transcriptionLanguage,
    apply: (settings) => {
      setApiKey(settings.geminiApiKey);
      setGroqApiKey(settings.groqApiKey);
      setTranscriptionLanguage(settings.transcriptionLanguage);
    },
    themeChoice,
    applyTheme: setThemeChoice,
    openNoteId: activeNoteId,
    isFirstLoad: cloudSync.isFirstLoad,
  });
  const { areTranscriptsSaved } = useTranscriptSync({
    user: cloudSync.user,
    recordings: voiceRecordingsStorage.recordings,
    tree,
    refreshRecordings: voiceRecordingsStorage.refreshRecordings,
  });

  const driveAudio = useDriveAudio({
    user: cloudSync.user,
    recordings: voiceRecordingsStorage.recordings,
    getNoteTitle: (noteId) => tree[noteId]?.name,
  });
  const [isDrivePromptClosed, setIsDrivePromptClosed] = useState(false);
  const [isDriveReminderClosed, setIsDriveReminderClosed] = useState(false);

  // Creates a new note from the AI-generated Markdown once the record →
  // transcribe → generate pipeline finishes, naming it after the note's own
  // first heading when there is one (falling back to the default name the
  // same way a blank new note does). Runs regardless of whether the voice
  // note modal is currently open or minimized to the background.
  //
  // Also persists the raw transcript and audio segments behind the note
  // (see useVoiceRecordingsStorage) — this is best-effort: the note itself
  // is already created and saved by this point, so a failure here (e.g. the
  // browser's storage quota) is surfaced as a warning rather than treated
  // as the whole operation failing.
  //
  // One of several imported files leaves the user where they are.
  const importQueueRef = useRef<ImportQueue | null>(null);
  const handleVoiceNoteGenerated = (generatedMarkdown: string, recording: VoiceRecordingData, clearDraft: () => Promise<void>) => {
    const newNoteId = createNode('file', 'root');
    updateNote(newNoteId, generatedMarkdown, { collectGarbage: true });
    const firstHeadingMatch = generatedMarkdown.match(/^#{1,6}\s+(.+)$/m);
    if (firstHeadingMatch) {
      renameNode(newNoteId, markdownToPlainText(firstHeadingMatch[1]) || firstHeadingMatch[1].trim());
    }
    const isQueued = importQueueRef.current?.finish(newNoteId) ?? false;
    if (!isQueued) {
      setActiveNoteId(newNoteId);
      setIsVoiceNoteModalOpen(false);
    }
    // A segment Groq couldn't transcribe (e.g. rejected as an undecodable
    // clip) is skipped rather than aborting the whole recording — the note
    // still gets generated from whatever did transcribe, but the user
    // should know it may be missing a piece rather than assuming it's
    // complete.
    if (!isQueued) setActionMessage(
      recording.skippedSegmentCount > 0
        ? { text: t('app.voiceNotePartialTranscript', { count: recording.skippedSegmentCount }), variant: 'warning' }
        : { text: t('app.voiceNoteCreated'), variant: 'success' }
    );

    const save = () => voiceRecordingsStorage.saveRecording(newNoteId, recording.transcript, recording.timestampedTranscript, recording.segments);
    // Short of space: the draft holds the same audio, so try again without it.
    save().catch(async () => { await clearDraft(); await save(); }).then(clearDraft).catch(error => {
      console.error('Failed to save voice recording:', error);
      setActionMessage({ text: t('app.voiceNoteSaveError'), variant: 'warning' });
    });
  };

  // Only toast a pipeline error if the modal isn't open to show it inline —
  // this is what makes an error surfaceable while the recorder is minimized.
  const handleVoiceNoteError = useCallback((message: string) => {
    if (importQueueRef.current?.fail(message)) return;
    if (!isVoiceNoteModalOpen) {
      setActionMessage({ text: t('app.voiceNoteErrorPrefix', { message }), variant: 'warning' });
    }
  }, [isVoiceNoteModalOpen, t]);

  // Lives at the App level (not inside the modal) so recording and the
  // transcribe/generate pipeline keep running even while the modal is
  // minimized — closing the modal only hides the UI, never cancels it.
  const voiceNotePipeline = useVoiceNotePipeline({
    groqApiKey,
    geminiApiKey: apiKey,
    onNoteGenerated: handleVoiceNoteGenerated,
    onError: handleVoiceNoteError,
    insertImage: addImage,
    isPatient: () => importQueueRef.current?.activeIdRef.current != null,
  });
  const { stage: voiceStage } = voiceNotePipeline.state;
  const { missedSeconds } = voiceNotePipeline.state;
  // The recorder's window says so itself.
  const isRecorderOpenRef = useRef(false);
  useEffect(() => { isRecorderOpenRef.current = isVoiceNoteModalOpen; });
  useEffect(() => {
    if (missedSeconds > 0 && !isRecorderOpenRef.current) setActionMessage({ text: t('voiceNote.missed', { length: formatLength(t, missedSeconds) }), variant: 'warning' });
  }, [missedSeconds, t]);
  const importQueue = useImportQueue(voiceStage, voiceNotePipeline.actions);
  useEffect(() => { importQueueRef.current = importQueue; });
  useWakeLock(voiceStage === 'recording' || voiceStage === 'processing' || importQueue.isRunning);

  // The files and transcripts not finished yet are only in this tab.
  const hasUnfinishedImport = importQueue.isRunning || importQueue.unfinishedCount > 0;
  useEffect(() => {
    if (!hasUnfinishedImport) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnfinishedImport]);

  const wasImportingRef = useRef(false);
  useEffect(() => {
    const hasEnded = wasImportingRef.current && !importQueue.isRunning;
    wasImportingRef.current = importQueue.isRunning;
    // Stopped by the user, or the list shows it already.
    if (!hasEnded || isVoiceNoteModalOpen) return;
    const { doneCount: done, unfinishedCount: count } = importQueue;
    setActionMessage(count > 0
      ? { text: t('import.summaryUnfinished', { done, count }), variant: 'warning' }
      : { text: t('import.summary', { done }), variant: 'success' });
    if (count === 0) importQueue.clear();
  }, [importQueue, isVoiceNoteModalOpen, t]);
  // A recording and the AI conversations live only in this tab's memory, so
  // a new version mustn't reload it (see useAutoUpdate).
  useEffect(() => {
    busyRef.current = voiceNotePipeline.state.stage !== 'idle' || hasUnfinishedImport || isAILoading || chatMessages.length > 0
      || Object.values(chatSessionsByNoteRef.current).some(chat => chat.messages.length > 0);
  });

  // From the recordings list: writes a new note from a recording's saved
  // transcript, showing progress in the voice note window as usual.
  const handleRegenerateVoiceNote = async (noteId: string) => {
    if (voiceNotePipeline.state.stage !== 'idle' || importQueue.isRunning) {
      setIsVoiceNoteModalOpen(true);
      setActionMessage({ text: t('app.regenerateBusy'), variant: 'warning' });
      return;
    }
    if (!apiKey) {
      askForKeys('import', () => { void latestActionsRef.current?.handleRegenerateVoiceNote(noteId); });
      return;
    }
    const recording = await voiceRecordingsStorage.getRecording(noteId).catch(() => undefined);
    if (!recording?.transcript?.trim()) {
      setActionMessage({ text: t('app.regenerateNoTranscript'), variant: 'warning' });
      return;
    }
    voiceNotePipeline.actions.regenerateFromTranscript(recording.transcript, recording.timestampedTranscript ?? '');
    setIsVoiceNoteModalOpen(true);
  };

  // Rather than opening the recorder and only then finding a key missing,
  // asks for it at once and then carries on. Every voice note needs Gemini; Groq
  // only when there is a recording to transcribe. Something already running
  // just comes back into view.
  const askForKeys = (purpose: KeyPurpose, next: () => void) => {
    setIsVoiceNoteModalOpen(false);
    setKeyGuide({ purpose, next });
  };
  const saveKeys = ({ gemini, groq }: { gemini?: string; groq?: string }) => {
    if (gemini || groq) markSettingsChanged();
    if (gemini) setApiKey(gemini);
    if (groq) setGroqApiKey(groq);
  };
  const handleKeysGiven = (keys: { gemini?: string; groq?: string }) => {
    saveKeys(keys);
    if (keyGuide) setAfterKeys({ next: keyGuide.next });
    setKeyGuide(null);
  };
  useEffect(() => {
    if (!afterKeys) return;
    setAfterKeys(null);
    afterKeys.next();
  }, [afterKeys]);
  const isVoiceNoteBusy = voiceStage !== 'idle' || importQueue.isRunning;
  const handleOpenVoiceNote = () => {
    if (!isVoiceNoteBusy && !apiKey) askForKeys('record', () => latestActionsRef.current?.handleQuickRecord());
    else setIsVoiceNoteModalOpen(true);
  };
  const handleOpenImport = () => {
    if (!isVoiceNoteBusy) voiceNotePipeline.actions.setInputMode('upload');
    if (!isVoiceNoteBusy && !apiKey) askForKeys('import', () => setIsVoiceNoteModalOpen(true));
    else setIsVoiceNoteModalOpen(true);
  };

  const unfinishedRecordings = useUnfinishedRecordings();
  const unfinishedRecording = isVoiceNoteBusy || isVoiceNoteModalOpen || isSettingsOpen || keyGuide || afterKeys || cloudSync.conflict ? undefined : unfinishedRecordings.next;
  const handleResumeRecording = async () => {
    if (!unfinishedRecording) return;
    if (!apiKey || !groqApiKey) return askForKeys('files', () => { void latestActionsRef.current?.handleResumeRecording(); });
    await voiceNotePipeline.actions.resumeDraft(unfinishedRecording);
    setIsVoiceNoteModalOpen(true);
  };

  // The microphone in the phone header: records at once, and shows the
  // window when it has started (the browser may ask for permission first).
  const isQuickRecordingRef = useRef(false);
  const showsWhenRecordingRef = useRef(false);
  const handleQuickRecord = () => {
    if (isVoiceNoteBusy) setIsVoiceNoteModalOpen(true);
    else if (!apiKey || !groqApiKey) askForKeys('record', () => latestActionsRef.current?.handleQuickRecord());
    else if (!isQuickRecordingRef.current) {
      isQuickRecordingRef.current = true;
      showsWhenRecordingRef.current = true;
      void voiceNotePipeline.actions.startRecording().finally(() => { isQuickRecordingRef.current = false; });
    }
  };
  useEffect(() => {
    if (voiceStage === 'recording' && showsWhenRecordingRef.current) setIsVoiceNoteModalOpen(true);
    if (voiceStage !== 'idle') showsWhenRecordingRef.current = false;
  }, [voiceStage]);

  const importTranscript = ({ transcript, timestampedTranscript }: ImportedTranscript) =>
    voiceNotePipeline.actions.regenerateFromTranscript(transcript, timestampedTranscript);
  const handleImportFiles = (files: File[]) => {
    if (!groqApiKey && files.some(file => !isTranscriptFile(file))) {
      askForKeys('files', () => { setIsVoiceNoteModalOpen(true); latestActionsRef.current?.handleImportFiles(files); });
    } else if (files.length > 1) {
      importQueue.add(files);
    } else if (isTranscriptFile(files[0])) {
      readTranscriptFile(files[0]).then(importTranscript).catch((error: Error) => setActionMessage({ text: error.message, variant: 'warning' }));
    } else {
      void voiceNotePipeline.actions.selectFile(files[0]);
    }
  };

  // On mobile the sidebar is a full-screen drawer, so picking a note should
  // also dismiss it — staying open would just cover the note you just opened.
  // Unlike handleSelectNote, keeps the mobile sidebar open so the new
  // item's inline rename field (started by Sidebar) stays visible.
  const handleCreateNode = useCallback((type: 'file' | 'folder', parentId: string | null) => {
    const id = createNode(type, parentId);
    if (type === 'file') setActiveNoteId(id);
    // On a phone, straight to writing it.
    if (type === 'file' && isMobile) {
      setIsMobileSidebarOpen(false);
      setViewMode(ViewMode.Editor);
      setNewNoteId(id);
      setEditingNoteId(id);
    }
    return id;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createNode, setActiveNoteId, isMobile]);

  const handleSelectNote = useCallback((noteId: string) => {
    setActiveNoteId(noteId);
    if (isMobile) setIsMobileSidebarOpen(false);
  }, [setActiveNoteId, isMobile]);

  const handleSearchResultClick = (noteId: string) => setActiveNoteId(noteId);

  // Shared by the initial open (when no session exists yet), the panel's
  // own "clear conversation, start over" button, and auto-priming a fresh
  // conversation when switching to a note that doesn't have one cached yet
  // (see chatSessionsByNoteRef) — that last caller passes `contentOverride`
  // since it can't rely on the live `markdown` buffer, which lags a note
  // switch by a render.
  const getChatFolderContext = (knownIds?: string[]): FolderContext => ({
    name: folderLabel(chatFolder!.id),
    notes: collectNotes(tree, getCloudSnapshot().notes, chatFolder!.id, knownIds),
  });
  const startNewChatSession = async (contentOverride?: string) => {
    const folder = chatFolder && getChatFolderContext();
    const content = folder || (contentOverride ?? markdown);
    if (!chatTargetId || !content || !apiKey) return;
    if (folder && folder.notes.included === 0) {
      setChatSession(null);
      setChatMessages([{ role: 'model', text: t(folder.notes.leftOut.length ? 'aiPanel.folderTooLong' : 'aiPanel.folderEmpty', { name: folder.name }), noActions: true }]);
      return;
    }

    setIsAILoading(true);
    setChatMessages([]);

    const sessionToken = ++chatSessionTokenRef.current;

    try {
      const session = await createChatSession(content, apiKey);
      if (chatSessionTokenRef.current !== sessionToken) return;
      setChatSession(session);
      const greeting = folder
        ? t('aiPanel.folderGreeting', { name: folder.name, count: folder.notes.included })
          + (folder.notes.leftOut.length ? `\n\n${t('aiPanel.folderLeftOut', { count: folder.notes.leftOut.length })}` : '')
        : t('aiPanel.greeting', { noteName: activeNoteName });
      const suggestions = folder
        ? [t('aiPanel.suggestFolderSummary'), t('aiPanel.suggestFolderThemes'), t('aiPanel.suggestFolderQuiz')]
        : [t('aiPanel.suggestSummary'), t('aiPanel.suggestQuiz'), t('aiPanel.suggestSimpler')];
      setChatMessages([{ role: 'model', text: greeting, noActions: true, suggestions }]);
    } catch (error) {
      console.error("Failed to start chat session:", error);
      if (error instanceof MissingApiKeyError) {
        setIsAIPanelOpen(false);
        askForKeys('ai', () => { void latestActionsRef.current?.handleToggleAIPanel(); });
        return;
      }
      const errorMessage = extractGeminiErrorMessage(error);
      setChatMessages([{ role: 'model', text: t('aiPanel.errorPrefix', { error: errorMessage }), noActions: true }]);
    } finally {
      setIsAILoading(false);
    }
  };

  const handleToggleAIPanel = async () => {
    if (isAIPanelOpen) {
      setIsAIPanelOpen(false);
      return;
    }

    if (!chatFolder && (!activeNoteId || !markdown)) return;

    if (!apiKey) {
      askForKeys('ai', () => { void latestActionsRef.current?.handleToggleAIPanel(); });
      return;
    }

    setIsAIPanelOpen(true);

    // A session for this note is already active — either the panel was
    // just collapsed, or the note-switch effect above already restored this
    // note's own cached conversation. Either way, show it as-is instead of
    // discarding it and re-priming a brand new session.
    if (chatSession) return;

    await startNewChatSession();
  };

  const folderLabel = (folderId: string) => (folderId === 'root' ? t('aiPanel.allNotes') : tree[folderId]?.name ?? '');
  // What "the folder" is in the panel: the one being asked about, or the
  // open note's own.
  const offeredFolderId = chatFolder?.id ?? (activeNoteId ? tree[activeNoteId]?.parentId ?? 'root' : 'root');
  const handleAskFolder = (folderId: string) => {
    if (!apiKey) {
      askForKeys('ai', () => latestActionsRef.current?.handleAskFolder(folderId));
      return;
    }
    if (isMobile) setIsMobileSidebarOpen(false);
    setIsAIPanelOpen(true);
    // Otherwise the effect above opens its conversation.
    if (folderId === chatTargetId) {
      if (!chatSession) void startNewChatSession();
    } else setChatFolderId(folderId);
  };
  const handleOpenChatSource = (number: number) => {
    const id = chatSession?.sourceIds?.[number - 1];
    if (!id || !tree[id] || tree[id].deletedAt) {
      setActionMessage({ text: t('aiPanel.sourceGone'), variant: 'warning' });
      return;
    }
    setActiveNoteId(id);
    if (isMobile) setIsAIPanelOpen(false);
  };

  // The AI panel's own "clear conversation" button — explicitly discards
  // the current conversation and primes a fresh session for the active note.
  const handleNewConversation = () => {
    chatSessionTokenRef.current++; // invalidate any in-flight callback from the old session
    startNewChatSession();
  };

  const handleSendChatMessage = async (message: string) => {
    if (!chatSession || !message.trim()) return;

    const userMessage: ChatMessage = { role: 'user', text: message };
    setChatMessages(prev => [...prev, userMessage]);
    setIsAILoading(true);

    // Notes added or changed since the last question count too.
    if (chatFolder) {
      const folder = getChatFolderContext(chatSession.sourceIds);
      chatSession.sourceIds = folder.notes.ids;
      chatSession.systemInstruction = buildChatInstruction(folder);
    }

    const controller = new AbortController();
    chatAbortControllerRef.current = controller;
    // A note switch bumps this token (and aborts the request), so a late
    // chunk can never land in another note's conversation.
    const sessionToken = chatSessionTokenRef.current;
    const isCurrent = () => chatSessionTokenRef.current === sessionToken;
    let replyStarted = false;
    let replyText = '';

    try {
      for await (const text of streamChatReply(chatSession, message, controller.signal)) {
        if (!isCurrent()) return;
        replyText = normalizeAiMarkdown(text);
        const streamed: ChatMessage = { role: 'model', text: replyText };
        if (!replyStarted) {
          replyStarted = true;
          setIsAIStreaming(true);
          setChatMessages(prev => [...prev, streamed]);
        } else {
          setChatMessages(prev => [...prev.slice(0, -1), streamed]);
        }
      }
    } catch (error) {
      if (!isCurrent()) return;
      // A stopped or failed reply keeps whatever had already streamed in,
      // followed by a short note, rather than looking like it vanished.
      const aborted = controller.signal.aborted;
      if (!aborted) console.error("Chat error:", error);
      const notice = aborted
        ? t('app.chatStopped')
        : t('app.chatErrorPrefix', { error: extractGeminiErrorMessage(error) });
      const hasText = replyText.trim() !== '';
      const failed: ChatMessage = hasText
        ? { role: 'model', text: `${replyText}\n\n*${notice}*` }
        : { role: 'model', text: notice, noActions: true };
      setChatMessages(prev => (replyStarted ? [...prev.slice(0, -1), failed] : [...prev, failed]));
    } finally {
      // Only clear the ref if it's still pointing at *this* request's
      // controller — a stale finally from an already-superseded send
      // shouldn't null out a newer one still in flight.
      if (chatAbortControllerRef.current === controller) {
        chatAbortControllerRef.current = null;
      }
      if (isCurrent()) {
        setIsAILoading(false);
        setIsAIStreaming(false);
      }
    }
  };

  // Appends an AI reply to the end of the open note, as a single undoable
  // step, and shows where it went.
  const handleInsertChatReply = (text: string) => {
    if (!activeNoteId) return;
    const before = markdownRef.current;
    const base = before.replace(/\s+$/, '');
    const note = `${base}${base ? '\n\n' : ''}${text.trim()}\n`;
    const showAdded = watchAddedText();
    // What was typed just now is a step of its own, so undoing keeps it.
    commitMarkdown(before);
    flushSync(() => {
      commitMarkdownNow(note);
      setIsTranscriptOpen(false);
      // On a phone the panel covers the note.
      if (isMobile) setIsAIPanelOpen(false);
      setActionMessage({
        text: t('aiPanel.insertedIntoNote', { name: tree[activeNoteId]?.name ?? '' }),
        variant: 'success',
        added: { noteId: activeNoteId, note },
      });
    });
    requestAnimationFrame(showAdded);
  };
  const canTakeOut = Boolean(actionMessage?.added && actionMessage.added.noteId === markdownNoteId && actionMessage.added.note === markdown);
  // Once the note has changed again, undoing would take back something else.
  useEffect(() => {
    if (actionMessage?.added && !canTakeOut) setActionMessage(null);
  }, [actionMessage, canTakeOut]);

  // Puts a saved version back as the open note's content, as one undoable
  // step, after keeping the content it replaces as a version of its own.
  const handleRestoreVersion = (content: string) => {
    if (!activeNoteId) return;
    void saveNoteVersion(activeNoteId, markdownRef.current).catch(error => console.warn('Failed to save a note version:', error));
    commitMarkdownNow(content);
    setIsVersionHistoryOpen(false);
    setActionMessage({ text: t('app.versionRestored'), variant: 'success' });
  };

  const handleStopChatGeneration = () => {
    chatAbortControllerRef.current?.abort();
  };

  const [recent, setRecent] = useLocalStorage<string[]>('mind-map-recent-' + signedInUser.id, []);
  const [favorites, setFavorites] = useLocalStorage<string[]>('mind-map-stars-' + signedInUser.id, []);
  useEffect(() => {
    if (activeNoteId && recent[0] !== activeNoteId) {
      setRecent(ids => [activeNoteId, ...ids.filter(id => id !== activeNoteId)].slice(0, 25));
    }
  }, [activeNoteId, recent, setRecent]);
  const note = activeNoteId ? tree[activeNoteId] : undefined;
  const starred = !!note && favorites.includes(note.id);
  const recording = voiceRecordingsStorage.recordings?.find(item => item.noteId === activeNoteId);
  const [source, setSource] = useState<{ key: string; lines: TranscriptLine[] } | null>(null);
  const sourceKey = recording ? recording.noteId + ':' + recording.createdAt : '';
  const [jump, setJump] = useState<{ key: string; seconds: number } | null>(null);
  useEffect(() => {
    if (!isAIPanelOpen || !recording || chatFolder || sourceKey === source?.key) return;
    let current = true;
    voiceRecordingsStorage.getRecording(recording.noteId).then(stored => {
      if (current && stored) setSource({ key: sourceKey, lines: transcriptLines(stored.timestampedTranscript || stored.transcript) });
    }).catch(() => { /* A reply can still be read without its recording. */ });
    return () => { current = false; };
  }, [isAIPanelOpen, sourceKey, chatFolder, source?.key, recording]);
  const mapPanel = (
            <div className="mindmap-pane p-4 md:p-6 lg:p-8 h-full w-full">
              {mindMapData ? (
                <Suspense fallback={<div className="h-full flex items-center justify-center"><Spinner className="w-6 h-6 text-accent" /></div>}>
                  <MindMap
                      ref={mindMapRef}
                      data={mindMapData}
                      layout={mindMapLayout}
                      onNodeUpdate={handleNodeUpdate}
                      onNodeImageUpdate={handleNodeImageUpdate}
                      onTaskToggle={handleNodeTaskToggle}
                      selectedNodeId={selectedNodeId}
                      setSelectedNodeId={setSelectedNodeId}
                      images={images}
                      theme={theme}
                      noteId={activeNoteId}
                      compact={isMobile}
                      readOnly={isPhoneReading}
                  />
                </Suspense>
              ) : <div className="text-center text-text-secondary text-sm">{t('mindMap.emptyState')}</div>}
            </div>
  );

  const sidebarElement = (
    <Sidebar
      recent={recent} favorites={favorites}
      onSearch={() => setIsSearchOpen(true)} onSettings={() => setIsSettingsOpen(true)}
      activeTab={sidebarTab}
      setActiveTab={setSidebarTab}
      tree={tree}
      activeNoteId={activeNoteId}
      onSelectNote={handleSelectNote}
      onCreateNode={handleCreateNode}
      onRenameNode={renameNode}
      onDeleteNode={deleteNode}
      onRestoreNode={restoreNode}
      onPermanentlyDeleteNode={permanentlyDeleteNode}
      onMoveNode={moveNode}
      onExportFolderMarkdown={handleExportFolderMarkdown}
      onExportFolderMarkdownZip={handleExportFolderMarkdownZip}
      onExportFolderPDF={handleExportFolderPDF}
      onAskFolder={handleAskFolder}
      mindMapData={mindMapData}
      activeLine={activeLine}
      onOutlineNodeClick={handleOutlineNodeClick}
      voiceRecordingsBytes={voiceRecordingsStorage.totalBytes}
      voiceRecordings={voiceRecordingsStorage.recordings}
      driveAudio={driveAudio}
      onGetVoiceRecording={voiceRecordingsStorage.getRecording}
      onRegenerateVoiceNote={handleRegenerateVoiceNote}
      onDeleteVoiceRecording={async (noteId) => {
        try {
          await voiceRecordingsStorage.deleteRecording(noteId);
        } catch (error) {
          console.error('Failed to delete voice recording:', error);
          setActionMessage({ text: t('app.deleteRecordingError'), variant: 'warning' });
        }
      }}
      onClearVoiceRecordings={async () => {
        try {
          await voiceRecordingsStorage.clearAll();
          setActionMessage({ text: t('app.clearRecordingsSuccess'), variant: 'success' });
        } catch (error) {
          console.error('Failed to clear voice recordings:', error);
          setActionMessage({ text: t('app.clearRecordingsError'), variant: 'warning' });
        }
      }}
    />
  );

  const latestActions = { handleQuickRecord, handleOpenImport, handleResumeRecording, handleImportFiles, handleRegenerateVoiceNote, handleToggleAIPanel, handleAskFolder };
  const latestActionsRef = useRef<typeof latestActions | null>(null);
  latestActionsRef.current = latestActions;

  // The first one open is what "back" closes on a phone.
  useBackToClose(isMobile, [
    { isOpen: isFocusReading, close: stopFocusReading },
    { isOpen: Boolean(keyGuide), close: () => setKeyGuide(null) },
    { isOpen: isSearchOpen, close: () => setIsSearchOpen(false) },
    { isOpen: isSettingsOpen, close: () => setIsSettingsOpen(false) },
    { isOpen: isHelpModalOpen, close: () => setIsHelpModalOpen(false) },
    { isOpen: isAccountOpen, close: () => setIsAccountOpen(false) },
    { isOpen: isVersionHistoryOpen, close: () => setIsVersionHistoryOpen(false) },
    // A recording goes on in the background.
    { isOpen: isVoiceNoteModalOpen, close: () => setIsVoiceNoteModalOpen(false) },
    { isOpen: isAIPanelOpen, close: () => setIsAIPanelOpen(false) },
    { isOpen: isMobileSidebarOpen, close: () => setIsMobileSidebarOpen(false) },
    { isOpen: isPhoneEditing, close: stopPhoneEditing },
  ]);

  const aiPanelElement = (
    <Suspense fallback={<div className="h-full flex items-center justify-center"><Spinner className="w-6 h-6 text-accent" /></div>}>
      <AIPanel
        lines={source?.key === sourceKey && !chatFolder && recording && (recording.hasAudio || driveAudio.isSaved(recording)) ? source.lines : []}
        onJump={seconds => {
          if (isMobile) { setIsAIPanelOpen(false); setEditingNoteId(null); }
          setViewMode(ViewMode.Editor);
          setIsTranscriptOpen(true);
          setJump({ key: sourceKey, seconds });
        }}
        onToggleCollapse={() => setIsAIPanelOpen(false)}
        isFullScreen={isMobile}
        onNewConversation={handleNewConversation}
        messages={chatMessages}
        onSendMessage={handleSendChatMessage}
        onStopGenerating={handleStopChatGeneration}
        isLoading={isAILoading}
        isStreaming={isAIStreaming}
        onInsertReply={handleInsertChatReply}
        folderName={folderLabel(offeredFolderId)}
        isAskingFolder={!!chatFolder}
        onAskFolder={() => handleAskFolder(offeredFolderId)}
        onAskNote={() => setChatFolderId(null)}
        sourceName={number => tree[chatSession?.sourceIds?.[number - 1] ?? '']?.name}
        onOpenSource={handleOpenChatSource}
        images={images}
      />
    </Suspense>
  );

  const showDriveReminder = driveAudio.status === 'reconnect' && driveAudio.unsavedCount > 0 && !isDriveReminderClosed;

  const mobileHeader = (
    <MobileHeader
      title={activeNoteId ? activeNoteName : 'MindMapNote'}
      hasNote={Boolean(activeNoteId)}
      isEditing={isPhoneEditing}
      onDoneEditing={stopPhoneEditing}
      isHidden={isHeaderHidden && !isPhoneEditing && viewMode !== ViewMode.MindMap}
      viewMode={viewMode}
      mindMapLayout={mindMapLayout}
      onLayoutChange={setMindMapLayout}
      editorMode={editorMode}
      onEditorModeChange={setEditorMode}
      markdown={markdown}
      createdAt={activeNoteId ? tree[activeNoteId]?.createdAt : undefined}
      updatedAt={activeNoteId ? tree[activeNoteId]?.updatedAt : undefined}
      onToggleSidebar={toggleSidebar}
      onOpenSearch={() => setIsSearchOpen(true)}
      onUndo={undo}
      onRedo={redo}
      canUndo={canUndo}
      canRedo={canRedo}
      onToggleAIPanel={handleToggleAIPanel}
      isAILoading={isAILoading && !isAIPanelOpen}
      onFocusRead={startFocusReading}
      onFindInNote={() => { findOnOpenRef.current = true; startPhoneEditing(); }}
      onShowVersionHistory={() => setIsVersionHistoryOpen(true)}
      onCopyNote={handleCopyNote}
      onRecord={handleQuickRecord}
      onImportRecordings={handleOpenImport}
      onExportMarkdown={handleExportMarkdown}
      onExportPDF={handleExportPDF}
      onExportMindMapImage={handleExportMindMapImage}
      account={(
        <AccountButton
          user={cloudSync.user}
          status={cloudSync.status}
          onOpenAccount={() => setIsAccountOpen(true)}
          onSignOut={() => { void handleSignOut(); }}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onShowHelp={() => setIsHelpModalOpen(true)}
          theme={theme}
          onToggleTheme={() => chooseTheme(theme === 'dark' ? 'light' : 'dark')}
        />
      )}
    />
  );

  return (
    <div className="app-shell flex flex-col h-screen font-sans bg-primary print:h-auto print:overflow-visible print:bg-white">
    {cloudSync.isFirstLoad && (
      <div className="fixed inset-0 z-[70] bg-primary flex flex-col items-center justify-center gap-4 px-5 text-center">
        {cloudSync.status === 'error' ? (
          <>
            <p className="text-sm text-text-main leading-relaxed" role="alert">{t('cloud.firstLoadFailed')}</p>
            <button type="button" className="px-5 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90" onClick={cloudSync.retryFirstLoad}>{t('gate.retry')}</button>
            <button type="button" className="text-sm text-text-secondary hover:underline" onClick={cloudSync.skipFirstLoad}>{t('cloud.firstLoadSkip')}</button>
          </>
        ) : (
          <p className="flex items-center gap-2 text-sm text-text-secondary" role="status"><Spinner className="w-4 h-4" />{t('cloud.firstLoad')}</p>
        )}
      </div>
    )}
    {isFocusReading && activeNoteId && (
      <Suspense fallback={null}>
        <FocusReader
          title={activeNoteName}
          markdown={markdown}
          images={images}
          updatedAt={tree[activeNoteId]?.updatedAt}
          onMarkdownChange={commitMarkdownNow}
          onClose={stopFocusReading}
        />
      </Suspense>
    )}
    {/* Only built once the notes are there, so the editor starts with them. */}
    {!cloudSync.isFirstLoad && (
    <div className="print:hidden flex flex-col h-full relative" inert={isFocusReading}>
      {isMobile ? mobileHeader : (
      <Header
        sidebarVisible={isSidebarVisible}
        onReturnToNotes={() => {
          setViewMode(ViewMode.Editor);
          setIsTranscriptOpen(false);
          setIsAIPanelOpen(false);
          setIsSidebarOpenDesktop(true);
          setSidebarTab('files');
          requestAnimationFrame(() => document.querySelector(EDITING_SCROLLER)?.scrollTo(0, 0));
        }}
        viewMode={viewMode}
        onViewChange={mode => { setIsTranscriptOpen(false); setViewMode(mode); }}
        hasPreview={hasPreview}
        mindMapLayout={mindMapLayout}
        onLayoutChange={setMindMapLayout}
        onExportMindMapImage={handleExportMindMapImage}
        onExportMarkdown={handleExportMarkdown}
        onExportPDF={handleExportPDF}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        onOpenSearch={() => setIsSearchOpen(true)}
        onShowHelp={() => setIsHelpModalOpen(true)}
        activeNoteId={activeNoteId}
        theme={theme}
        onThemeChange={chooseTheme}
        onToggleAIPanel={handleToggleAIPanel}
        isAILoading={isAILoading && !isAIPanelOpen}
        isAIPanelOpen={isAIPanelOpen}
        onOpenVoiceNote={handleOpenVoiceNote}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenAccount={() => setIsAccountOpen(true)}
        cloudStatus={cloudSync.status}
        cloudUser={cloudSync.user}
        onSignOut={() => { void handleSignOut(); }}
        onToggleSidebar={toggleSidebar}
        onFocusRead={startFocusReading}
      />
      )}
      <div className="flex-grow flex overflow-hidden relative">
        {isMobile ? (
          <>
            {/* Both stay mounted (rather than only rendering while open) so
                closing animates too, not just opening — a transform/opacity
                transition needs the element present on both sides of the
                state change to have something to animate between. */}
            <div
              className={`fixed inset-0 bg-black/40 z-40 transition-opacity duration-300 ease-apple ${
                isMobileSidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              onClick={closeSidebar}
            />
            <aside
              className={`fixed inset-y-0 left-0 w-[85vw] max-w-sm bg-primary z-50 transition-transform duration-300 ease-apple ${
                isMobileSidebarOpen ? 'translate-x-0 shadow-apple-lg' : '-translate-x-full'
              }`}
            >
              {sidebarElement}
            </aside>
          </>
        ) : (
          <aside inert={!isSidebarVisible} className={`h-full flex-shrink-0 transition-all duration-300 ease-in-out ${isSidebarVisible ? 'w-[min(25vw,252px)] border-r border-border-color/60' : 'w-0'}`}>
            <div className="h-full overflow-hidden">
              {sidebarElement}
            </div>
          </aside>
        )}

        <main className="workspace-main min-w-0 flex-grow flex flex-col overflow-hidden"  onScrollCapture={handleNoteScroll}>
          <NoteRecording
            recording={recording}
            jump={jump}
            meta={!isMobile && note && (
              <div className="note-info">
                <WorkspaceIcon name="folder" size={16} />
                <span className="truncate">{note.parentId && note.parentId !== 'root' ? tree[note.parentId]?.name : t('workspace.all')}</span>
                <WorkspaceIcon name="chevron-right" size={14} />
                <span className="truncate">{note.name}</span>
                <div className="ml-auto" />
                {note.createdAt && <span className="meta-date"><WorkspaceIcon name="calendar-days" size={15} />{new Date(note.createdAt).toLocaleDateString(language === 'zh' ? 'zh-TW' : 'en-US', { month: 'short', day: 'numeric' })}</span>}
                {cloudSync.status === 'synced' && <span className="meta-sync" title={t('cloud.statusSynced')}><WorkspaceIcon name="cloud-check" size={16} />{t('workspace.synced')}</span>}
                <button type="button" title={t('sidebar.tabOutline')} aria-label={t('sidebar.tabOutline')} onClick={() => { setSidebarTab('outline'); setIsSidebarOpenDesktop(true); if (narrow) setIsAIPanelOpen(false); }}>
                  <WorkspaceIcon name="list-tree" size={17} /><span className="meta-outline">{t('sidebar.tabOutline')}</span>
                </button>
                <button type="button" title={t(starred ? 'workspace.unstar' : 'workspace.star')} aria-label={t(starred ? 'workspace.unstar' : 'workspace.star')} aria-pressed={starred}
                  onClick={() => setFavorites(ids => starred ? ids.filter(id => id !== note.id) : [note.id, ...ids])}>
                  <WorkspaceIcon name="star" filled={starred} />
                </button>
              </div>
            )}
            driveAudio={driveAudio}
            onGetVoiceRecording={voiceRecordingsStorage.getRecording}
            isTranscriptOpen={isTranscriptOpen}
            onTranscriptOpenChange={setIsTranscriptOpen}
            isMindMap={viewMode === ViewMode.MindMap}
            isPhone={isMobile}
            phoneBar={activeNoteId && isPhoneReading ? { onMindMapChange: shown => setViewMode(shown ? ViewMode.MindMap : ViewMode.Editor), onEdit: startPhoneEditing } : null}
            isBarHidden={isMobile && isHeaderHidden}
          >
          {!activeNoteId ? (
              <div className="w-full h-full flex items-center justify-center text-text-secondary text-sm">
                {t('app.selectOrCreateNote')}
              </div>
          ) : viewMode !== ViewMode.MindMap && isPhoneReading ? (
            <Suspense fallback={<div className="h-full flex items-center justify-center"><Spinner className="w-6 h-6 text-accent" /></div>}>
              <NoteReader
                key={activeNoteId}
                markdown={markdown}
                images={images}
                updatedAt={tree[activeNoteId]?.updatedAt}
                scrollToBlockOrdinal={scrollToBlockOrdinal}
                onScrollComplete={() => { setScrollToBlockOrdinal(null); setScrollToLine(null); }}
                onMarkdownChange={commitMarkdownNow}
              />
            </Suspense>
          ) : viewMode !== ViewMode.MindMap ? (
            <div className="flex h-full w-full relative">
                <div className={`flex-grow h-full ${viewMode === ViewMode.Preview ? 'w-1/2' : 'w-full'}`}>
                    <div className="h-full">
                        <Editor
                            ref={editorRef}
                            mode={editorMode}
                            onModeChange={setEditorMode}
                            compact={isMobile}
                            isEditing={isEditingNote}
                            onEditingChange={setIsEditingNote}
                            selectsTitle={isWritingNewNote && markdownNoteId === newNoteId}
                            value={markdown}
                            noteId={markdownNoteId}
                            onChange={setMarkdown}
                            onImagePasted={addImage}
                            images={images}
                            scrollToLine={scrollToLine}
                            onScrollComplete={() => {
                              setScrollToLine(null)
                            }}
                            scrollToBlockOrdinal={scrollToBlockOrdinal}
                            onBlockScrollComplete={() => setScrollToBlockOrdinal(null)}
                            onCursorActivity={setActiveLine}
                            createdAt={activeNoteId ? tree[activeNoteId]?.createdAt : undefined}
                            updatedAt={activeNoteId ? tree[activeNoteId]?.updatedAt : undefined}
                            onShowVersionHistory={activeNoteId ? () => setIsVersionHistoryOpen(true) : undefined}
                        />
                    </div>
                </div>
              {viewMode === ViewMode.Preview && editorMode === 'rich' && (
                <div className="w-1/2 min-w-0 border-l border-border-color">{mapPanel}</div>
              )}
              {viewMode === ViewMode.Preview && editorMode === 'plain' && (
                  <div className="note-scroll flex-grow h-full overflow-y-auto w-1/2 border-l border-border-color/60">
                    <Suspense fallback={<div className="h-full flex items-center justify-center"><Spinner className="w-6 h-6 text-accent" /></div>}>
                      <div className="note-column">
                        <MarkdownPreview
                          markdown={markdown}
                          images={images}
                          scrollToBlockOrdinal={scrollToBlockOrdinal}
                          onScrollComplete={() => setScrollToBlockOrdinal(null)}
                          onMarkdownChange={commitMarkdownNow}
                        />
                      </div>
                    </Suspense>
                  </div>
              )}
            </div>
          ) : (
            mapPanel
          )}
          </NoteRecording>
        </main>

        {isMobile ? (
          isAIPanelOpen && (
            // As tall as what the keyboard leaves, so the question box stays in view.
            <aside className="fixed inset-x-0 top-[var(--app-top,0px)] h-[var(--app-height,100dvh)] bg-secondary z-50">
              {aiPanelElement}
            </aside>
          )
        ) : (
          <aside inert={!isAIPanelOpen}
            className={`relative h-full flex-shrink-0 ${isResizingAIPanel ? '' : 'transition-[width] duration-300 ease-in-out'} ${isAIPanelOpen ? 'border-l border-border-color/60' : ''}`}
            style={{ width: isAIPanelOpen ? clampAIPanelWidth(aiPanelWidth) : 0 }}
          >
              {isAIPanelOpen && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  aria-label={t('aiPanel.resize')}
                  title={t('aiPanel.resize')}
                  onPointerDown={handleAIPanelResizeStart}
                  onDoubleClick={() => {
                    setAIPanelWidth(AI_PANEL_DEFAULT_WIDTH);
                    try { localStorage.removeItem(AI_PANEL_WIDTH_KEY); } catch { /* storage unavailable */ }
                  }}
                  className={`absolute inset-y-0 -left-1 w-2 z-10 cursor-col-resize transition-colors duration-150 hover:bg-accent/40 ${isResizingAIPanel ? 'bg-accent/50' : ''}`}
                />
              )}
              <div className="h-full overflow-hidden">
                  {hasOpenedAIPanel && aiPanelElement}
              </div>
          </aside>
        )}
      </div>
      <HelpModal isOpen={isHelpModalOpen} onClose={() => setIsHelpModalOpen(false)} />
      {isVersionHistoryOpen && activeNoteId && (
        <VersionHistoryModal
          noteId={activeNoteId}
          noteName={tree[activeNoteId]?.name ?? ''}
          images={images}
          onRestore={handleRestoreVersion}
          onClose={() => setIsVersionHistoryOpen(false)}
        />
      )}
      <SearchPalette
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        tree={tree}
        notes={notes}
        activeNoteId={activeNoteId}
        onSelect={handleSearchResultClick}
      />
      <AccountModal
        isOpen={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        user={cloudSync.user}
        status={cloudSync.status}
        lastSyncedAt={cloudSync.lastSyncedAt}
        errorMessage={cloudSync.errorMessage}
        onSignOut={() => { void handleSignOut(); }}
        onDeleteAccount={handleDeleteAccount}
        onBackupNow={cloudSync.backupNow}
        onRestoreFromCloud={cloudSync.restoreFromCloud}
        onRestoreFromHistory={cloudSync.restoreFromHistory}
        onMessage={(text, variant) => setActionMessage({ text, variant })}
        onExportBackup={handleExportBackup}
        onImportBackup={(file) => { setIsAccountOpen(false); handleImportBackup(file); }}
      />
      {unfinishedRecording && (
        <RecordingDraftModal
          key={unfinishedRecording.id}
          draft={unfinishedRecording}
          onResume={handleResumeRecording}
          onClose={() => unfinishedRecordings.dismiss(unfinishedRecording.id)}
        />
      )}
      {driveAudio.status === 'undecided' && !driveAudio.checking && driveAudio.unsavedCount > 0 && !isDrivePromptClosed && !cloudSync.conflict
        && !isVoiceNoteBusy && !isVoiceNoteModalOpen && !unfinishedRecording && (
        <DrivePromptModal drive={driveAudio} onClose={() => setIsDrivePromptClosed(true)} />
      )}
      {cloudSync.conflict && (
        <CloudConflictModal
          reason={cloudSync.conflict.reason}
          meta={cloudSync.conflict.meta}
          localNoteCount={localNoteCount}
          onUseCloud={async () => {
            const ok = await cloudSync.restoreFromCloud();
            if (ok) setActionMessage({ text: t('cloud.restoreDone'), variant: 'success' });
            return ok;
          }}
          onUseLocal={async () => {
            const ok = await cloudSync.keepThisDevice();
            if (ok) setActionMessage({ text: t('cloud.backupDone'), variant: 'success' });
            return ok;
          }}
          onLater={cloudSync.dismissConflict}
        />
      )}
      {keyGuide && (
        <KeyGuide
          key={keyGuide.purpose}
          purpose={keyGuide.purpose}
          geminiKey={apiKey}
          groqKey={groqApiKey}
          onDone={handleKeysGiven}
          onKeep={saveKeys}
          onUseTranscript={(gemini) => {
            setKeyGuide(null);
            saveKeys({ gemini });
            if (gemini) setAfterKeys({ next: () => latestActionsRef.current?.handleOpenImport() });
            else handleOpenImport();
          }}
          onClose={() => setKeyGuide(null)}
        />
      )}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        themeChoice={themeChoice}
        onThemeChange={chooseTheme}
        apiKey={apiKey}
        onSaveApiKey={(value) => { if (value !== apiKey) markSettingsChanged(); setApiKey(value); }}
        groqApiKey={groqApiKey}
        onSaveGroqApiKey={(value) => { if (value !== groqApiKey) markSettingsChanged(); setGroqApiKey(value); }}
        transcriptionLanguage={transcriptionLanguage}
        onSaveTranscriptionLanguage={(value) => { if (value !== transcriptionLanguage) markSettingsChanged(); setTranscriptionLanguage(value); }}
      />
      {isVoiceNoteModalOpen && (
        <VoiceNoteModal
          isOpen={isVoiceNoteModalOpen}
          onClose={() => {
            setIsVoiceNoteModalOpen(false);
            if (!hasUnfinishedImport) importQueue.clear();
          }}
          state={voiceNotePipeline.state}
          actions={voiceNotePipeline.actions}
          microphoneDeviceId={voiceNotePipeline.microphoneDeviceId}
          queue={importQueue}
          onImportFiles={handleImportFiles}
          onImportText={(text) => importTranscript(parseTranscript(text, /-->/.test(text)))}
          canTranscribe={Boolean(groqApiKey)}
          onOpenSettings={() => askForKeys('record', () => latestActionsRef.current?.handleQuickRecord())}
          onOpenNote={(noteId) => { setIsVoiceNoteModalOpen(false); handleSelectNote(noteId); }}
        />
      )}
      {!isVoiceNoteModalOpen && (voiceStage !== 'idle' || importQueue.items.length > 0) && (
        <VoiceNoteStatusPill
          state={voiceNotePipeline.state}
          readLevel={voiceNotePipeline.actions.readLevel}
          onClick={() => setIsVoiceNoteModalOpen(true)}
          queue={{ isActive: importQueue.isActive, done: importQueue.doneCount, total: importQueue.items.length, unfinished: importQueue.unfinishedCount }}
        />
      )}
      {(actionMessage || storageError || cloudSync.mergedCopies > 0 || showDriveReminder) && (
        <div className="toast-stack fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-2rem)] max-w-md flex flex-col gap-2">
          {actionMessage && (
            <Toast
              message={actionMessage.text}
              variant={actionMessage.variant}
              action={canTakeOut ? { label: t('header.undo'), onClick: undo } : undefined}
              onDismiss={() => setActionMessage(null)}
            />
          )}
          {showDriveReminder && (
            <Toast
              message={t('drive.reminder', { count: driveAudio.unsavedCount })}
              action={{ label: t('drive.reconnect'), onClick: () => { void driveAudio.connect(); } }}
              onDismiss={() => setIsDriveReminderClosed(true)}
            />
          )}
          {storageError && <Toast message={storageError} onDismiss={dismissStorageError} />}
          {cloudSync.mergedCopies > 0 && (
            <Toast message={t('cloud.mergedCopies', { count: cloudSync.mergedCopies })} variant="warning" onDismiss={cloudSync.dismissMergedCopies} />
          )}
        </div>
      )}
    </div>
    )}

    {/* Rendered only under @media print (see index.css) — window.print()
        in handleExportPDF turns this into the entire page, giving a real,
        text-searchable "PDF" via the browser's own print-to-PDF instead of
        pulling in a client-side PDF library. Shows the active note by
        default, or a folder's combined document while folderPrintOverride
        is set (see handleExportFolderPDF). */}
    <div id="print-only-content" className={`hidden print:block${folderPrintOverride ? ' print-is-folder-export' : ''}`}>
      {folderPrintOverride && (
        <div className="print-title-page">
          <h1>{folderPrintOverride.title}</h1>
          <p>
            {new Date().toLocaleDateString(language === 'en' ? 'en-US' : 'zh-TW', {
              year: 'numeric', month: 'long', day: 'numeric',
            })}
          </p>
        </div>
      )}
      <Suspense fallback={null}>
        <MarkdownPreview markdown={folderPrintOverride ? folderPrintOverride.markdown : printSnapshot ?? debouncedMarkdown} images={images} />
      </Suspense>
    </div>
    </div>
  );
};

export default App;
