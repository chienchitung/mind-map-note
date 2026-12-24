import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { SearchIcon, XIcon, FileIcon } from './icons';
import { escapeRegExp } from '../utils/escapeRegExp';
import type { FileSystemTree, NotesContent } from '../types';
import { useTranslation } from '../contexts/LanguageContext';

interface SearchPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  tree: FileSystemTree;
  notes: NotesContent;
  activeNoteId: string | null;
  onSelect: (noteId: string) => void;
}

interface PaletteItem {
  id: string;
  name: string;
  path: string;
  snippet: string;
  updatedAt: number;
  titleMatch: boolean;
}

type DateGroup = 'today' | 'yesterday' | 'week' | 'month' | 'older';
const GROUP_ORDER: DateGroup[] = ['today', 'yesterday', 'week', 'month', 'older'];
const DAY_MS = 24 * 3600 * 1000;
// With nothing typed, the most recently edited notes.
const RECENT_LIMIT = 30;
const RESULT_LIMIT = 100;
const SNIPPET_BEFORE = 30;
const SNIPPET_AFTER = 110;

const getFolderPath = (tree: FileSystemTree, nodeId: string): string => {
  const segments: string[] = [];
  let currentId = tree[nodeId]?.parentId;
  while (currentId && currentId !== 'root') {
    const node = tree[currentId];
    if (!node) break;
    segments.unshift(node.name);
    currentId = node.parentId;
  }
  return segments.join(' / ');
};

// Markdown as plain text for a preview: no images, link targets, heading
// marks, emphasis or list bullets.
const plainText = (markdown: string): string => markdown
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
  .replace(/(\*\*|__|~~|`)/g, '')
  .replace(/\s+/g, ' ')
  .trim();

// The first lines of a note, for a note found by its title.
const leadText = (content: string): string => plainText(content.slice(0, 600)).slice(0, SNIPPET_BEFORE + SNIPPET_AFTER);

const dateGroup = (timestamp: number, now: Date): DateGroup => {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (timestamp >= startOfToday) return 'today';
  if (timestamp >= startOfToday - DAY_MS) return 'yesterday';
  if (timestamp >= startOfToday - 6 * DAY_MS) return 'week';
  if (timestamp >= startOfToday - 29 * DAY_MS) return 'month';
  return 'older';
};

const Highlight: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  if (!query) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, 'gi'));
  return (
    <>
      {parts.map((part, index) =>
        part.toLowerCase() === query.toLowerCase()
          ? <mark key={index} className="bg-accent/15 text-accent rounded px-0.5 font-medium">{part}</mark>
          : <span key={index}>{part}</span>,
      )}
    </>
  );
};

// A centered search panel over the app, like a command palette: search
// every note's title and text, results grouped by when each note was last
// edited, each with its folder, a passage around the match, and its date.
// With nothing typed it lists the recently edited notes. Arrow keys move,
// Enter opens, Esc closes.
const SearchPalette: React.FC<SearchPaletteProps> = ({ isOpen, onClose, tree, notes, activeNoteId, onSelect }) => {
  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en-US' : 'zh-TW';
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim());
  const [selected, setSelected] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelected(0);
    // After the panel is on screen, so the keyboard opens on phones.
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [isOpen]);

  const items = useMemo<PaletteItem[]>(() => {
    if (!isOpen) return [];
    const live = Object.values(tree).filter(node => node.type === 'file' && !node.deletedAt);
    const toItem = (id: string, snippet: string, titleMatch: boolean): PaletteItem => ({
      id, name: tree[id].name, path: getFolderPath(tree, id), snippet, titleMatch,
      updatedAt: tree[id].updatedAt ?? tree[id].createdAt ?? 0,
    });
    if (!deferredQuery) {
      return live
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
        .slice(0, RECENT_LIMIT)
        .map(node => toItem(node.id, leadText(notes[node.id] ?? ''), false));
    }
    const needle = deferredQuery.toLowerCase();
    const found: PaletteItem[] = [];
    for (const node of live) {
      const content = notes[node.id] ?? '';
      const titleMatch = node.name.toLowerCase().includes(needle);
      const index = content.toLowerCase().indexOf(needle);
      if (!titleMatch && index < 0) continue;
      let snippet: string;
      if (index >= 0) {
        const start = Math.max(0, index - SNIPPET_BEFORE);
        const end = Math.min(content.length, index + needle.length + SNIPPET_AFTER);
        snippet = (start > 0 ? '… ' : '') + plainText(content.slice(start, end)) + (end < content.length ? ' …' : '');
      } else {
        snippet = leadText(content);
      }
      found.push(toItem(node.id, snippet, titleMatch));
    }
    // Newest first within each date group; a title match leads its group.
    const now = new Date();
    return found
      .sort((a, b) => {
        const groupDiff = GROUP_ORDER.indexOf(dateGroup(a.updatedAt, now)) - GROUP_ORDER.indexOf(dateGroup(b.updatedAt, now));
        if (groupDiff) return groupDiff;
        if (a.titleMatch !== b.titleMatch) return a.titleMatch ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      })
      .slice(0, RESULT_LIMIT);
  }, [isOpen, deferredQuery, tree, notes]);

  useEffect(() => { setSelected(0); }, [deferredQuery]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  if (!isOpen) return null;

  const open = (id: string) => { onSelect(id); onClose(); };
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    else if (event.key === 'ArrowDown') { event.preventDefault(); setSelected(i => Math.min(items.length - 1, i + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setSelected(i => Math.max(0, i - 1)); }
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing && items[selected]) { event.preventDefault(); open(items[selected].id); }
  };

  const now = new Date();
  const formatDate = (timestamp: number) => {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    const group = dateGroup(timestamp, now);
    if (group === 'today' || group === 'yesterday') return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(locale, { month: 'numeric', day: 'numeric' });
    return date.toLocaleDateString(locale, { year: 'numeric', month: 'numeric', day: 'numeric' });
  };
  const groupLabel: Record<DateGroup, string> = {
    today: t('search.groupToday'), yesterday: t('search.groupYesterday'), week: t('search.groupWeek'),
    month: t('search.groupMonth'), older: t('search.groupOlder'),
  };

  let lastGroup: DateGroup | null = null;

  return (
    <div className="fixed inset-0 z-[55] bg-black/30 backdrop-blur-[2px] flex items-start justify-center md:pt-[12vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('search.ariaLabel')}
        onMouseDown={event => event.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="w-full h-full md:h-auto md:max-h-[70vh] md:max-w-2xl md:mx-4 bg-primary md:rounded-2xl md:border md:border-border-color/70 shadow-apple-md flex flex-col overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-border-color/70 flex-shrink-0">
          <SearchIcon className="w-5 h-5 text-text-secondary flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('search.mobilePlaceholder')}
            aria-label={t('search.ariaLabel')}
            aria-controls="search-palette-results"
            aria-activedescendant={items[selected] ? `search-result-${items[selected].id}` : undefined}
            autoComplete="off"
            className="flex-grow min-w-0 bg-transparent focus:outline-none text-base text-text-main placeholder:text-text-secondary"
          />
          {query && (
            <button onClick={() => { setQuery(''); inputRef.current?.focus(); }} className="p-1 rounded-full hover:bg-secondary" title={t('search.clear')} aria-label={t('search.clear')}>
              <XIcon className="w-4 h-4 text-text-secondary" />
            </button>
          )}
          <button onClick={onClose} className="md:hidden flex-shrink-0 whitespace-nowrap text-sm font-medium text-accent px-1">{t('search.cancel')}</button>
          <kbd className="hidden md:inline text-[11px] text-text-secondary border border-border-color rounded px-1.5 py-0.5">Esc</kbd>
        </div>

        <div ref={listRef} id="search-palette-results" role="listbox" className="flex-grow overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-10 text-center text-sm text-text-secondary">
              {deferredQuery ? t('search.noResultsFor', { query: deferredQuery }) : t('search.typeToSearch')}
            </p>
          ) : (
            <>
              {!deferredQuery && <p className="px-3 pt-1 pb-2 text-xs font-medium text-text-secondary">{t('search.recent')}</p>}
              {items.map((item, index) => {
                const group = dateGroup(item.updatedAt, now);
                const header = deferredQuery && group !== lastGroup ? groupLabel[group] : null;
                lastGroup = group;
                const isSelected = index === selected;
                return (
                  <React.Fragment key={item.id}>
                    {header && <p className="px-3 pt-3 pb-1.5 text-xs font-medium text-text-secondary first:pt-1">{header}</p>}
                    <button
                      id={`search-result-${item.id}`}
                      role="option"
                      aria-selected={isSelected}
                      data-index={index}
                      onMouseMove={() => setSelected(index)}
                      onClick={() => open(item.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-xl flex items-start gap-3 transition-colors duration-100 ${isSelected ? 'bg-secondary' : ''}`}
                    >
                      <FileIcon className={`w-4 h-4 mt-1 flex-shrink-0 ${item.id === activeNoteId ? 'text-accent' : 'text-text-secondary'}`} />
                      <div className="flex-grow min-w-0">
                        <div className="flex items-baseline gap-3">
                          <p className="flex-grow min-w-0 truncate text-sm font-medium text-text-main">
                            <Highlight text={item.name} query={deferredQuery} />
                          </p>
                          <span className="flex-shrink-0 text-xs text-text-secondary tabular-nums">{formatDate(item.updatedAt)}</span>
                        </div>
                        {item.path && <p className="text-[11px] text-text-secondary/80 truncate">{item.path}</p>}
                        {item.snippet && (
                          <p className="mt-0.5 text-[13px] leading-relaxed text-text-secondary line-clamp-2 break-words">
                            <Highlight text={item.snippet} query={deferredQuery} />
                          </p>
                        )}
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </>
          )}
        </div>

        <div className="hidden md:flex items-center gap-4 px-4 py-2 border-t border-border-color/70 text-[11px] text-text-secondary flex-shrink-0">
          <span><kbd className="font-sans">↑↓</kbd> {t('search.hintMove')}</span>
          <span><kbd className="font-sans">Enter</kbd> {t('search.hintOpen')}</span>
          {deferredQuery && <span className="ml-auto">{t('search.resultCount', { count: items.length })}</span>}
        </div>
      </div>
    </div>
  );
};

export default SearchPalette;
