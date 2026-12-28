import type { TranslationKey } from '../i18n/translations';

// "40 秒" or "5 分鐘".
export const formatLength = (t: (key: TranslationKey, params?: Record<string, string | number>) => string, seconds: number): string =>
    seconds < 60 ? t('draft.seconds', { count: seconds }) : t('draft.minutes', { count: Math.round(seconds / 60) });
