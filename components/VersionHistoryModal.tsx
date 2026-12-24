import React, { Suspense, lazy, useEffect, useState } from 'react';
import { XIcon } from './icons';
const MarkdownPreview = lazy(() => import('./MarkdownPreview'));
import { listNoteVersions, MAX_VERSIONS_PER_NOTE, NoteVersion } from '../services/noteVersionStorage';
import { useTranslation } from '../contexts/LanguageContext';
import { Images } from '../types';

interface VersionHistoryModalProps {
  noteId: string;
  noteName: string;
  images: Images;
  onRestore: (content: string) => void;
  onClose: () => void;
}

// Lists the earlier versions saved for a note (see noteVersionStorage) and
// restores the one picked. Restoring doesn't delete anything: the note's
// content before the restore is itself kept as a version first.
const VersionHistoryModal: React.FC<VersionHistoryModalProps> = ({ noteId, noteName, images, onRestore, onClose }) => {
  const { t, language } = useTranslation();
  // null while the versions are being read.
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    listNoteVersions(noteId)
      .then(list => {
        if (cancelled) return;
        setVersions(list);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch(error => {
        console.error('Failed to read note versions:', error);
        if (!cancelled) setVersions([]);
      });
    return () => { cancelled = true; };
  }, [noteId]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const locale = language === 'en' ? 'en-US' : 'zh-TW';
  const formatTime = (timestamp: number) => new Date(timestamp).toLocaleString(locale, {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const firstLine = (content: string) =>
    content.split('\n').map(line => line.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '';
  const selected = versions?.find(version => version.id === selectedId) ?? null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-content !max-w-4xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-history-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={onClose} className="absolute top-4 right-4 p-1.5 rounded-full text-text-secondary hover:bg-secondary hover:text-text-main transition-colors duration-150 ease-apple z-10" title={t('common.closeEsc')} aria-label={t('common.close')}>
          <XIcon className="w-5 h-5" />
        </button>
        <div className="modal-content-scroll flex flex-col gap-4">
          <div className="pr-8">
            <h2 id="version-history-title" className="text-xl font-semibold text-text-main tracking-tight">{t('versionHistory.title')}</h2>
            <p className="text-xs text-text-secondary mt-1 truncate">{noteName}</p>
          </div>

          {versions === null ? (
            <p className="text-sm text-text-secondary">{t('common.loading')}</p>
          ) : versions.length === 0 ? (
            <p className="text-sm text-text-secondary leading-relaxed">{t('versionHistory.empty')}</p>
          ) : (
            <div className="flex flex-col md:flex-row gap-4 min-h-0">
              <ul className="md:w-56 flex-shrink-0 space-y-1 md:max-h-[55vh] md:overflow-y-auto">
                {versions.map(version => (
                  <li key={version.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(version.id)}
                      className={`w-full text-left px-3 py-2 rounded-xl transition-colors duration-150 ease-apple ${version.id === selectedId ? 'bg-accent text-white' : 'hover:bg-secondary text-text-main'}`}
                      aria-pressed={version.id === selectedId}
                    >
                      <span className="block text-sm font-medium tabular-nums">{formatTime(version.savedAt)}</span>
                      <span className={`block text-xs truncate ${version.id === selectedId ? 'text-white/80' : 'text-text-secondary'}`}>
                        {firstLine(version.content) || t('versionHistory.emptyNote')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {selected && (
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  <div className="border border-border-color rounded-xl p-4 md:max-h-[55vh] overflow-y-auto">
                    <Suspense fallback={null}><MarkdownPreview markdown={selected.content} images={images} /></Suspense>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs text-text-secondary">{t('versionHistory.restoreHint', { max: MAX_VERSIONS_PER_NOTE })}</p>
                    <button
                      type="button"
                      onClick={() => onRestore(selected.content)}
                      className="flex-shrink-0 px-4 py-2 rounded-full bg-accent text-white text-sm font-medium hover:opacity-90 transition-opacity duration-150 ease-apple"
                    >
                      {t('versionHistory.restore')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default VersionHistoryModal;
