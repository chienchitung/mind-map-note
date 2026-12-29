import React from 'react';
import { ArrowRightIcon, CheckIcon, CloudIcon, ComputerIcon, FileIcon, InsertIcon, MicIcon, PhoneIcon, PlayIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';
import type { TranslationKey } from '../i18n/translations';

// Small pieces of the app, each showing one thing it does. They stand in the
// cards under the home page's pictures; the card's own words say the same, so
// screen readers skip these.

const surface = 'rounded-xl bg-elevated shadow-apple-sm';
type Icon = React.FC<{ className?: string }>;

const Row: React.FC<{ icon: Icon; name: string; children?: React.ReactNode }> = ({ icon: IconOf, name, children }) => (
    <div className={`${surface} flex items-center gap-2.5 h-11 px-3.5`}>
        <IconOf className="w-[1.125rem] h-[1.125rem] flex-shrink-0 text-accent" />
        <span className="min-w-0 truncate">{name}</span>
        {children && <span className="ml-auto flex flex-shrink-0 items-center gap-1 text-xs text-text-secondary">{children}</span>}
    </div>
);

const Bubble: React.FC<{ own?: boolean; children: React.ReactNode }> = ({ own, children }) => (
    <div className={`w-fit max-w-[92%] px-3.5 py-2 rounded-2xl leading-normal ${own ? 'ml-auto rounded-br-md bg-accent text-white' : 'rounded-bl-md bg-elevated shadow-apple-sm'}`}>{children}</div>
);

const Done: React.FC = () => <CheckIcon className="w-4 h-4 text-accent [stroke-width:2.5]" />;

const Listen: React.FC = () => {
    const { t } = useTranslation();
    return (
        <div className={`${surface} p-1.5`}>
            <div className="flex items-center gap-3 h-9 px-2 text-text-secondary"><span className="w-10 flex-shrink-0 text-xs tabular-nums">00:31</span><span className="truncate">{t('home.showLine1')}</span></div>
            <div className="flex items-center gap-3 h-11 px-2 rounded-lg bg-accent/10">
                <span className="w-10 flex-shrink-0 text-xs font-semibold tabular-nums text-accent">00:38</span>
                <span className="min-w-0 truncate font-medium">{t('home.showLine2')}</span>
                <span className="ml-auto flex flex-shrink-0 items-center justify-center w-7 h-7 rounded-full bg-accent text-white"><PlayIcon className="w-3 h-3 translate-x-px" /></span>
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
    return <div className="flex flex-col gap-2"><Bubble own>{t('home.showQuizAsk')}</Bubble><Bubble>{t('home.showQuizAnswer')}</Bubble></div>;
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
    return (
        <div className="flex flex-col gap-2">
            <Row icon={PhoneIcon} name={t('home.showOffline')}><Done /></Row>
            <Row icon={CloudIcon} name={t('home.showOnline')}><Done /></Row>
        </div>
    );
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
export const Phrases: React.FC<{ text: string }> = ({ text }) => (
    <>{text.split(/(?<=[，。])/).map(phrase => <span key={phrase} className="inline-block">{phrase}</span>)}</>
);

export type Detail = [React.FC, TranslationKey];
export const VOICE_DETAILS: Detail[] = [[Listen, 'home.voicePoint1'], [Files, 'home.voicePoint2'], [Paste, 'home.voicePoint3']];
export const AI_DETAILS: Detail[] = [[Quiz, 'home.aiPoint1'], [Tasks, 'home.aiPoint2'], [Insert, 'home.aiPoint3']];
export const SYNC_DETAILS: Detail[] = [[Offline, 'home.syncPoint1'], [Merge, 'home.syncPoint2'], [Both, 'home.syncPoint3']];

// The words, and what they look like in the app: below them, or beside them
// on a tablet, where three cards in a row would be too narrow.
export const Details: React.FC<{ details: Detail[] }> = ({ details }) => {
    const { t } = useTranslation();
    return (
        <ul className="mt-3 sm:mt-4 grid grid-cols-1 lg:grid-cols-3 gap-3 sm:gap-4">
            {details.map(([Show, words]) => (
                <li key={words} className="min-w-0 rounded-[1.25rem] md:rounded-3xl bg-secondary p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 sm:items-center lg:grid-cols-1 lg:grid-rows-[1fr_auto] lg:items-start gap-x-8 gap-y-4 lg:gap-y-6">
                    <h3 className="text-[17px] sm:text-lg font-semibold leading-snug [text-wrap:balance]"><Phrases text={t(words)} /></h3>
                    <div className="min-w-0 text-sm lg:min-h-[6.75rem] lg:self-end flex flex-col justify-center" aria-hidden><Show /></div>
                </li>
            ))}
        </ul>
    );
};
