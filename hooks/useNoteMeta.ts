import { useMemo } from 'react';
import { computeTextStats } from '../utils/textStats';
import { useTranslation } from '../contexts/LanguageContext';

// "320 words · updated Dec 29", above a note's first line on phones.
export const useNoteMeta = (markdown: string, updatedAt: number | undefined): string | undefined => {
  const { t, language } = useTranslation();
  return useMemo(() => {
    if (updatedAt === undefined) return undefined;
    const date = new Date(updatedAt);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return t('editor.meta', {
      words: computeTextStats(markdown).words.toLocaleString(),
      date: date.toLocaleDateString(language === 'en' ? 'en-US' : 'zh-TW', { year: sameYear ? undefined : 'numeric', month: 'numeric', day: 'numeric' }),
    });
  }, [markdown, updatedAt, language, t]);
};
