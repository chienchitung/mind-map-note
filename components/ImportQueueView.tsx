import React from 'react';
import type { ImportItem, ImportQueue } from '../hooks/useImportQueue';
import Spinner from './Spinner';
import { CheckIcon, WarningIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';

interface ImportQueueViewProps {
  queue: ImportQueue;
  // What the pipeline is doing with the current file.
  progressLabel: string;
  onOpenNote: (noteId: string) => void;
  onDone: () => void;
}

const ImportQueueView: React.FC<ImportQueueViewProps> = ({ queue, progressLabel, onOpenNote, onDone }) => {
  const { t } = useTranslation();
  const { items, isRunning, doneCount, unfinishedCount } = queue;

  const detail = (item: ImportItem) => {
    if (item.status === 'active') return progressLabel;
    if (item.status === 'failed') return item.error;
    if (item.status === 'stopped') return t('import.stopped');
    return item.status === 'waiting' ? t('import.waiting') : t('import.openNote');
  };

  return (
    <div className="py-2">
      <p className="text-sm font-medium text-text-main" role="status">
        {t('import.progress', { done: doneCount, total: items.length })}
        {unfinishedCount > 0 && <span className="text-amber-600 dark:text-amber-400">{t('import.unfinished', { count: unfinishedCount })}</span>}
      </p>
      <div className="w-full h-1.5 mt-2 bg-secondary rounded-full overflow-hidden">
        <div className="h-full bg-accent transition-[width] duration-200 ease-apple" style={{ width: `${(doneCount / items.length) * 100}%` }} />
      </div>
      {isRunning && <p className="text-xs text-text-secondary mt-2 leading-relaxed">{t('import.keepOpen')}</p>}

      <ul className="mt-3 max-h-[45vh] overflow-y-auto -mx-2">
        {items.map(item => (
          <li key={item.id} data-import-status={item.status}>
            <button
              type="button"
              disabled={!item.noteId}
              onClick={() => { if (item.noteId) onOpenNote(item.noteId); }}
              className="w-full flex items-start gap-2.5 px-2 py-2 rounded-lg text-left enabled:hover:bg-secondary"
            >
              <span className="w-4 h-5 flex-shrink-0 flex items-center justify-center">
                {item.status === 'done' && <CheckIcon className="w-4 h-4 text-green-600 dark:text-green-400" />}
                {item.status === 'active' && <Spinner className="w-4 h-4 text-accent" />}
                {item.status === 'failed' && <WarningIcon className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
                {(item.status === 'waiting' || item.status === 'stopped') && <span className="w-1.5 h-1.5 rounded-full bg-text-secondary/50" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm text-text-main truncate">{item.file.name}</span>
                <span className={`block text-xs leading-relaxed ${item.status === 'done' ? 'text-accent' : 'text-text-secondary'}`}>{detail(item)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>

      <div className="flex justify-center gap-2 mt-4">
        {isRunning ? (
          <button type="button" onClick={queue.stop} className="px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary">{t('import.stop')}</button>
        ) : (
          <>
            {unfinishedCount > 0 && (
              <button type="button" onClick={() => { if (confirm(t('import.discardConfirm', { count: unfinishedCount }))) onDone(); }} className="px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary">{t('import.discard')}</button>
            )}
            <button type="button" onClick={unfinishedCount > 0 ? queue.retry : onDone} className="px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90">
              {unfinishedCount > 0 ? t('import.retry', { count: unfinishedCount }) : t('import.finished')}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default ImportQueueView;
