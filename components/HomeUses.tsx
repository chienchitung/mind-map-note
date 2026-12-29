import React, { useState } from 'react';
import { ArrowRightIcon, ChatbotIcon, FileIcon, MicIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

const USES = ['class', 'meeting', 'self'] as const;

// What goes in and what comes out, for three kinds of days.
const HomeUses: React.FC = () => {
    const { t } = useTranslation();
    const [use, setUse] = useState<typeof USES[number]>('class');
    const words = (part: string) => t(`home.use.${use}.${part}` as TranslationKey);
    const step = 'home-card rounded-[1.25rem] p-5 sm:p-6 min-w-0';
    const label = 'flex items-center gap-2 text-sm text-text-secondary';
    const arrow = <ArrowRightIcon className="w-5 h-5 mx-auto self-center text-accent rotate-90 lg:rotate-0" />;
    return (
        <div>
            <div className="relative grid grid-cols-3 w-full max-w-md mx-auto p-1 rounded-full border border-border-color bg-secondary" role="group" aria-label={t('home.usesLabel')}>
                <span className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-accent transition-transform duration-300 ease-apple motion-reduce:transition-none" style={{ transform: `translateX(${USES.indexOf(use) * 100}%)` }} />
                {USES.map(id => (
                    <button key={id} type="button" aria-pressed={use === id} onClick={() => setUse(id)} className={`relative h-11 rounded-full text-[15px] font-medium transition-colors duration-300 ease-apple ${use === id ? 'text-white' : 'text-text-secondary hover:text-text-main'}`}>
                        {t(`home.use.${id}.name` as TranslationKey)}
                    </button>
                ))}
            </div>
            <div key={use} className="home-uses mt-8 grid lg:grid-cols-[1fr_1.5rem_1.35fr_1.5rem_1fr] items-center lg:items-stretch gap-3 lg:gap-4" aria-live="polite">
                <div className={step}>
                    <p className={label}><MicIcon className="w-4 h-4 text-accent" />{t('home.useIn')}</p>
                    <p className="mt-3 text-lg font-semibold break-words">{words('file')}</p>
                </div>
                {arrow}
                <div className={step}>
                    <p className={label}><FileIcon className="w-4 h-4 text-accent" />{t('home.useOut')}</p>
                    <p className="mt-3 text-lg font-semibold">{words('title')}</p>
                    <ul className="mt-3 flex flex-col gap-2.5 text-[15px]">
                        {['point1', 'point2', 'point3'].map(part => <li key={part} className="pl-3.5 border-l-2 border-accent/60">{words(part)}</li>)}
                    </ul>
                </div>
                {arrow}
                <div className={step}>
                    <p className={label}><ChatbotIcon className="w-4 h-4 text-accent" />{t('home.useAsk')}</p>
                    <p className="mt-3 w-fit px-4 py-2.5 rounded-2xl rounded-bl-md bg-accent text-white">{words('ask')}</p>
                </div>
            </div>
        </div>
    );
};

export default HomeUses;
