import React from 'react';
import { ArrowRightIcon, CheckIcon, CloudIcon, ComputerIcon, FileIcon, InsertIcon, MicIcon, PhoneIcon, PlayIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

// Small pieces of the app, each showing one thing it does. They stand in the
// cards under the home page's pictures; the card's own words say the same, so
// screen readers skip these.

const surface = 'home-surface rounded-xl bg-elevated border border-border-color';
type Icon = React.FC<{ className?: string }>;

const Row: React.FC<{ icon: Icon; name: string; children?: React.ReactNode }> = ({ icon: IconOf, name, children }) => (
    <div className={`${surface} flex items-center gap-2.5 h-11 px-3.5`}>
        <IconOf className="w-[1.125rem] h-[1.125rem] flex-shrink-0 text-accent" />
        <span className="min-w-0 truncate">{name}</span>
        {children && <span className="ml-auto flex flex-shrink-0 items-center gap-1 text-xs text-text-secondary">{children}</span>}
    </div>
);

const Bubble: React.FC<{ own?: boolean; children: React.ReactNode }> = ({ own, children }) => (
    <div className={`w-fit max-w-[92%] px-3.5 py-2 rounded-2xl leading-normal ${own ? 'ml-auto rounded-br-md bg-accent text-white' : 'home-surface rounded-bl-md bg-elevated border border-border-color'}`}>{children}</div>
);

const Done: React.FC = () => <CheckIcon className="w-4 h-4 text-accent [stroke-width:2.5]" />;

const PLAYED = [3, 6, 4, 8, 5, 9, 6, 3, 7, 10, 6, 4, 8, 5, 2, 6, 9, 7, 4, 8, 5, 3, 7, 10, 8, 5, 3, 6, 4, 7, 9, 5, 3, 6, 8, 4, 6, 3, 5, 2];
const Listen: React.FC = () => {
    const { t } = useTranslation();
    const lines: [string, TranslationKey][] = [['00:19', 'home.signalLine1'], ['00:31', 'home.showLine1'], ['00:38', 'home.showLine2'], ['00:52', 'home.showLine3'], ['01:06', 'home.showLine4']];
    return (
        <div className={`${surface} p-2 sm:p-3 text-[15px]`}>
            {lines.map(([time, words], index) => (
                <div key={time} className={`flex items-center gap-2 sm:gap-4 min-h-11 py-1 px-2 sm:px-3 rounded-lg ${index === 2 ? 'bg-accent/10' : 'text-text-secondary'}`}>
                    <span className={`w-11 flex-shrink-0 font-mono text-[13px] tabular-nums ${index === 2 ? 'text-accent' : ''}`}>{time}</span>
                    <span className="min-w-0">{t(words)}</span>
                </div>
            ))}
            <div className="flex items-center gap-4 mt-2 px-3 pt-3 pb-2 border-t border-border-color">
                <span className="flex flex-shrink-0 items-center justify-center w-10 h-10 rounded-full bg-accent text-white"><PlayIcon className="w-4 h-4 translate-x-px" /></span>
                <span className="flex flex-1 items-center justify-between h-9 min-w-0 overflow-hidden">
                    {PLAYED.map((level, index) => <span key={index} className={`w-[3px] rounded-full ${index < 15 ? 'bg-accent' : 'bg-text-secondary/35'}`} style={{ height: `${level * 10}%` }} />)}
                </span>
            </div>
        </div>
    );
};

const Files: React.FC = () => {
    const { t } = useTranslation();
    const files: [TranslationKey, string][] = [['home.showLecture', '.m4a'], ['home.showMeeting', '.mp4']];
    return (
        <div className="grid grid-cols-[1.25fr_auto_1fr] items-center gap-1.5 sm:gap-2">
            {files.map(([name, ending]) => (
                <React.Fragment key={name}>
                    <div className="flex items-center gap-1.5 h-11 px-2.5 min-w-0 rounded-xl border border-dashed border-text-secondary/40 text-text-secondary"><MicIcon className="w-4 h-4 flex-shrink-0" /><span className="truncate">{t(name)}{ending}</span></div>
                    <ArrowRightIcon className="w-4 h-4 text-text-secondary" />
                    <div className={`${surface} flex items-center gap-1.5 h-11 px-2.5 min-w-0`}><FileIcon className="w-4 h-4 flex-shrink-0 text-accent" /><span className="truncate">{t(name)}</span></div>
                </React.Fragment>
            ))}
        </div>
    );
};

const Paste: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div className={`${surface} p-3.5`}>
            <p className="line-clamp-2 text-text-secondary leading-relaxed">{t('home.showPasted')}<span className="inline-block w-0.5 h-4 ml-0.5 align-[-0.15em] bg-accent" /></p>
            <span className="flex items-center w-fit h-8 mt-2 ml-auto px-3.5 rounded-full bg-accent text-white text-[13px] font-medium">{t('import.pasteSubmit')}</span>
        </div>
    );
};

const Quiz: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-3 text-[15px]">
            <Bubble own>{t('home.showQuizAsk')}</Bubble><Bubble>{t('home.showQuizAnswer')}</Bubble>
            <Bubble own>{t('home.showQuizReply')}</Bubble><Bubble>{t('home.showQuizCheck')}</Bubble>
        </div>
    );
};

const Tasks: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div className={`${surface} px-4 py-3`}>
            <p className="font-semibold">{t('home.showTasks')}</p>
            <ul className="mt-1.5 pl-4 list-disc marker:text-accent leading-relaxed"><li>{t('home.showTask1')}</li><li>{t('home.showTask2')}</li></ul>
        </div>
    );
};

const Insert: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div>
            <Bubble>{t('home.showReply')}</Bubble>
            <span className="flex items-center gap-1.5 w-fit h-8 mt-2.5 px-3 rounded-full bg-accent text-white text-[13px] font-medium"><InsertIcon className="w-4 h-4" />{t('aiPanel.insertIntoNote')}</span>
        </div>
    );
};

const Offline: React.FC = () => {
    const { t } = useTranslation();
    const stop = (IconOf: Icon, name: TranslationKey, isMiddle = false) => (
        <span className="flex flex-col items-center gap-2 text-text-secondary">
            <span className="flex items-center h-16 sm:h-20">
            <span className={`flex items-center justify-center rounded-2xl ${isMiddle ? 'w-16 h-16 sm:w-20 sm:h-20 home-glow' : `w-14 h-14 sm:w-16 sm:h-16 ${surface} text-text-main`}`}><IconOf className="w-7 h-7" /></span></span>
            {t(name)}
        </span>
    );
    const line = (order: number) => (
        <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="flex-1 mx-3 h-1 -mt-7"><path d="M0 2H100" className="signal-line" /><path d="M0 2H100" pathLength={100} className="signal-light" style={{ animationDelay: `${order * 700}ms` }} /></svg>
    );
    return <div className="flex items-center py-4 sm:py-8">{stop(PhoneIcon, 'home.devicePhone')}{line(0)}{stop(CloudIcon, 'home.deviceCloud', true)}{line(1)}{stop(ComputerIcon, 'home.deviceComputer')}</div>;
};

const Merge: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div className="flex flex-col gap-2">
            <Row icon={ComputerIcon} name={t('home.showNote1')}>{t('home.showMerged')}<Done /></Row>
            <Row icon={PhoneIcon} name={t('home.showNote2')}>{t('home.showMerged')}<Done /></Row>
        </div>
    );
};

const Both: React.FC = () => {
    const { t } = useTranslation();
    const name = t('home.showNote1');
    return (
        <div className="flex flex-col gap-2">
            <Row icon={FileIcon} name={name} />
            <Row icon={FileIcon} name={t('cloud.mergedCopyName', { name })} />
        </div>
    );
};

// Breaks Chinese at its commas and full stops rather than inside a word.
export const Phrases: React.FC<{ text: string; twoTone?: boolean }> = ({ text, twoTone }) => (
    <>{text.split(/(?<=[，。])|(?<=[,?] )/).map((phrase, index, all) => (
        <span key={phrase} className={`${/[，。]/.test(text) ? 'inline-block' : ''} ${twoTone && index < all.length - 1 ? 'home-quiet' : ''}`}>{phrase}</span>
    ))}</>
);

export type Detail = [React.FC, TranslationKey];
export const VOICE_DETAILS: Detail[] = [[Listen, 'home.voicePoint1'], [Files, 'home.voicePoint2'], [Paste, 'home.voicePoint3']];
export const AI_DETAILS: Detail[] = [[Quiz, 'home.aiPoint1'], [Tasks, 'home.aiPoint2'], [Insert, 'home.aiPoint3']];
export const SYNC_DETAILS: Detail[] = [[Offline, 'home.syncPoint1'], [Merge, 'home.syncPoint2'], [Both, 'home.syncPoint3']];

// The words, and what they look like in the app. The first is the one to
// remember, and gets the room.
export const Details: React.FC<{ details: Detail[] }> = ({ details }) => {
    const { t } = useTranslation();
    return (
        <ul className="mt-3 sm:mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            {details.map(([Show, words], index) => (
                <li key={words} className={`min-w-0 home-card rounded-[1.25rem] md:rounded-3xl p-5 sm:p-6 flex flex-col gap-5 ${index === 0 ? 'home-card-main sm:col-span-2 lg:col-span-3 lg:row-span-2 lg:p-9' : 'lg:col-span-2'}`}>
                    <h3 className={`font-semibold leading-snug [text-wrap:balance] ${index === 0 ? 'text-xl sm:text-2xl' : 'text-[17px] sm:text-lg'}`}><Phrases text={t(words)} /></h3>
                    <div className="min-w-0 text-sm flex-1 flex flex-col justify-center" aria-hidden><Show /></div>
                </li>
            ))}
        </ul>
    );
};
