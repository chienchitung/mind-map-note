import React, { useMemo } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { computeTextStats } from '../utils/textStats';
import { formatFullDate } from '../utils/fileSort';

interface NoteFactsProps {
  markdown: string;
  createdAt?: number;
  updatedAt?: number;
}

// Length and dates of a note, as the footer of a "more" menu.
const NoteFacts: React.FC<NoteFactsProps> = ({ markdown, createdAt, updatedAt }) => {
  const { t, language } = useTranslation();
  const locale = language === 'en' ? 'en-US' : 'zh-TW';
  const { characters, words } = useMemo(() => computeTextStats(markdown), [markdown]);
  return (
    <div className="px-3 py-2 space-y-1 text-xs text-text-secondary tabular-nums">
      <p>{t('editor.stats', { chars: characters.toLocaleString(), words: words.toLocaleString() })}</p>
      {createdAt !== undefined && <p>{t('noteTime.created')} {formatFullDate(createdAt, locale)}</p>}
      {updatedAt !== undefined && <p>{t('noteTime.updated')} {formatFullDate(updatedAt, locale)}</p>}
    </div>
  );
};

export default NoteFacts;
