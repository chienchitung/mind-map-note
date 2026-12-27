import React, { useEffect, useRef, useState } from 'react';
import {
    CloudIcon, ExportIcon, FolderIcon, HistoryIcon, ImageIcon, KeyIcon, LogoIcon, MicIcon, MindMapIcon, SearchIcon, ChevronDownIcon,
} from './icons';
import { useTranslation } from '../contexts/LanguageContext';
import { useTheme } from '../hooks/useTheme';
import type { TranslationKey } from '../i18n/translations';

const ISSUES_URL = 'https://github.com/chienchitung/mind-map-note/issues';
// A picture sequence plays this many times each time it comes into view, then
// rests on its last picture.
const ROUNDS = 3;

// Steps through a sequence while `ref` is on screen, staying `durations[i]`
// at step i. Someone who asked for less motion gets the last step only.
const useSequence = (ref: React.RefObject<HTMLElement | null>, durations: readonly number[], isStopped = false): number => {
    const last = durations.length - 1;
    const [isStill] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const [isInView, setIsInView] = useState(false);
    const [count, setCount] = useState(0);
    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => {
            setIsInView(entry.isIntersecting);
            if (!entry.isIntersecting) setCount(0);
        }, { threshold: 0.35 });
        observer.observe(ref.current!);
        return () => observer.disconnect();
    }, [ref]);
    const isDone = count >= ROUNDS * durations.length - 1;
    useEffect(() => {
        if (isStill || isStopped || !isInView || isDone) return;
        const timer = setTimeout(() => setCount(value => value + 1), durations[count % durations.length]);
        return () => clearTimeout(timer);
    }, [count, durations, isDone, isInView, isStill, isStopped]);
    return isStill ? last : count % durations.length;
};

const Wordmark: React.FC = () => (
    <span className="flex items-center gap-2.5">
        <span className="w-8 h-8 logo-tile flex-shrink-0"><LogoIcon className="w-full h-full" /></span>
        <span className="wordmark text-lg tracking-tight leading-none">
            <span className="text-text-main">MindMap</span><span className="text-accent">Note</span>
        </span>
    </span>
);

// A picture of the app in the reader's language and theme. Taken by
// `npm run screenshots`.
const Shot: React.FC<{ name: string; alt: string; phone?: boolean }> = ({ name, alt, phone }) => {
    const { language } = useTranslation();
    const { theme } = useTheme();
    return (
        <img
            src={`/landing/${name}-${language}-${theme}.webp`}
            alt={alt}
            width={phone ? 1290 : 2240}
            height={phone ? 2796 : 1400}
            loading="lazy"
            decoding="async"
            className="block w-full h-auto"
        />
    );
};

const frame = 'rounded-xl overflow-hidden border border-border-color shadow-apple-md bg-primary';

// Pictures of one thing happening, laid over each other.
const Frames: React.FC<{ names: string[]; alt: string; step: number; phone?: boolean }> = ({ names, alt, step, phone }) => (
    <div className="relative">
        {names.map((name, index) => {
            const isLast = index === names.length - 1;
            return (
                <div key={name} className={`transition-opacity duration-300 ease-apple ${index > 0 ? 'absolute inset-0' : ''} ${index > step ? 'opacity-0' : ''}`} aria-hidden={!isLast}>
                    <Shot name={name} alt={isLast ? alt : ''} phone={phone} />
                </div>
            );
        })}
    </div>
);

const FRAME_TIMES = [1500, 1500, 4000] as const;
// A wide window is unreadable on a phone: there, the same thing on a phone.
const Screens: React.FC<{ names: string[]; alt: string }> = ({ names, alt }) => {
    const ref = useRef<HTMLDivElement>(null);
    const step = useSequence(ref, FRAME_TIMES);
    return (
        <div ref={ref}>
            <div className={`hidden sm:block ${frame}`}><Frames names={names} alt={alt} step={step} /></div>
            <div className="sm:hidden rounded-3xl bg-secondary py-8">
                <div className="home-phone w-[15.5rem] mx-auto"><Frames names={names.map(name => `phone-${name}`)} alt={alt} step={step} phone /></div>
            </div>
        </div>
    );
};

const DEMO_VIEWS = ['record', 'note', 'map'] as const;
type DemoView = typeof DEMO_VIEWS[number];
const DEMO_TIMES = [2600, 4200, 5200] as const;
// What the app is for, in three pictures: a recording, the note written from
// it, and the note unfolding into its mind map. Covers in the app's own
// background colours slide off the last two (.home-cover-*).
const RecordingToMap: React.FC = () => {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement>(null);
    const [picked, setPicked] = useState<DemoView | null>(null);
    const step = useSequence(ref, DEMO_TIMES, picked !== null);
    const view = picked ?? DEMO_VIEWS[step];
    const labels: Record<DemoView, string> = { record: t('home.demoRecord'), note: t('home.demoNote'), map: t('home.demoMap') };
    const layer = (id: DemoView) => `transition-opacity duration-300 ease-apple ${DEMO_VIEWS.indexOf(view) >= DEMO_VIEWS.indexOf(id) ? '' : 'opacity-0'}`;
    const pictures = (phone: boolean) => (
        <>
            <div aria-hidden={view !== 'record'}><Shot name={phone ? 'phone-record' : 'record'} alt={t('home.altRecord')} phone={phone} /></div>
            <div className={`absolute inset-0 overflow-hidden ${layer('note')}`} aria-hidden={view !== 'note'}>
                <Shot name={phone ? 'phone' : 'write'} alt={t('home.altWrite')} phone={phone} />
                <span className="home-cover home-cover-note" />
            </div>
            <div className={`absolute inset-0 ${layer('map')}`} aria-hidden={view !== 'map'}>
                <Shot name={phone ? 'phone-map' : 'map'} alt={t('home.altMap')} phone={phone} />
                <span className="home-cover home-cover-left" />
                <span className="home-cover home-cover-right" />
            </div>
        </>
    );
    return (
        <div ref={ref} data-view={view} className="home-demo home-fold rounded-[1.25rem] md:rounded-[2rem] px-3 pt-4 pb-3 sm:px-8 sm:pt-6 sm:pb-8 lg:px-14 lg:pb-14">
            <div className="flex w-fit mx-auto mb-4 sm:mb-6 p-1 rounded-full bg-[#0052ad]/60" role="group" aria-label={t('home.demoLabel')}>
                {DEMO_VIEWS.map(id => (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={view === id}
                        onClick={() => setPicked(id)}
                        className={`px-4 sm:px-5 h-9 rounded-full text-sm font-medium transition-colors duration-150 ease-apple ${view === id ? 'bg-white text-[#0058b9]' : 'text-white hover:bg-white/15'}`}
                    >
                        {labels[id]}
                    </button>
                ))}
            </div>
            <div className="hidden sm:block relative rounded-xl overflow-hidden shadow-apple-lg bg-primary">{pictures(false)}</div>
            <div className="sm:hidden relative w-[16rem] mx-auto mb-3 home-phone home-demo-phone">{pictures(true)}</div>
        </div>
    );
};

// The note on a computer; a phone with the same note then slides in.
const TwoDevices: React.FC = () => {
    const { t } = useTranslation();
    const ref = useRef<HTMLDivElement>(null);
    const [isSeen, setIsSeen] = useState(false);
    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setIsSeen(true); }, { threshold: 0.5 });
        observer.observe(ref.current!);
        return () => observer.disconnect();
    }, []);
    return (
        <div ref={ref} className="relative pb-10 sm:pb-14 pr-6 sm:pr-10">
            <div className={frame}><Shot name="write" alt={t('home.altWrite')} /></div>
            <div className={`absolute right-0 bottom-0 w-[27%] home-phone transition duration-700 ease-apple motion-reduce:transition-none ${isSeen ? '' : 'translate-y-10 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100'}`}>
                <Shot name="phone" alt={t('home.altPhone')} phone />
            </div>
        </div>
    );
};

// Breaks a Chinese heading at its comma rather than inside a word.
const Phrases: React.FC<{ text: string }> = ({ text }) => (
    <>{text.split(/(?<=，)/).map(phrase => <span key={phrase} className="inline-block">{phrase}</span>)}</>
);

const Feature: React.FC<{ title: string; body: string; points?: string[]; imageFirst?: boolean; children: React.ReactNode }> = ({ title, body, points, imageFirst, children }) => (
    <div className="grid lg:grid-cols-12 gap-8 lg:gap-14 items-center">
        <div className={`lg:col-span-5 ${imageFirst ? 'lg:order-2' : ''}`}>
            <h2 className="home-h2"><Phrases text={title} /></h2>
            <p className="mt-4 text-base sm:text-lg text-text-secondary leading-relaxed">{body}</p>
            {points && (
                <ul className="mt-6 flex flex-col gap-3">
                    {points.map(point => (
                        <li key={point} className="pl-4 border-l-2 border-accent/50 text-[15px] leading-relaxed text-text-main">{point}</li>
                    ))}
                </ul>
            )}
        </div>
        <div className="lg:col-span-7 min-w-0">{children}</div>
    </div>
);

const primaryButton = 'inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap transition-opacity duration-150 ease-apple hover:opacity-90';

// What someone who isn't signed in sees first. Its links to #signin and
// #signup are followed in AuthGate.
const HomePage: React.FC = () => {
    const { t, language, setLanguageChoice } = useTranslation();
    const extras: [React.FC<{ className?: string }>, TranslationKey, TranslationKey][] = [
        [SearchIcon, 'home.searchTitle', 'home.searchBody'],
        [FolderIcon, 'home.foldersTitle', 'home.foldersBody'],
        [ImageIcon, 'home.contentTitle', 'home.contentBody'],
        [MindMapIcon, 'home.layoutsTitle', 'home.layoutsBody'],
        [HistoryIcon, 'home.historyTitle', 'home.historyBody'],
        [ExportIcon, 'home.exportTitle', 'home.exportBody'],
    ];
    const others: [TranslationKey, TranslationKey, TranslationKey][] = [
        ['home.vsMapsTitle', 'home.vsMapsThem', 'home.vsMapsHere'],
        ['home.vsNotesTitle', 'home.vsNotesThem', 'home.vsNotesHere'],
        ['home.vsTranscriptsTitle', 'home.vsTranscriptsThem', 'home.vsTranscriptsHere'],
    ];
    const data: [React.FC<{ className?: string }>, TranslationKey, TranslationKey][] = [
        [CloudIcon, 'home.dataNotesTitle', 'home.dataNotesBody'],
        [MicIcon, 'home.dataAudioTitle', 'home.dataAudioBody'],
        [KeyIcon, 'home.dataAiTitle', 'home.dataAiBody'],
    ];
    const questions: [TranslationKey, TranslationKey][] = [
        ['home.faqPriceQ', 'home.faqPriceA'],
        ['home.faqMarkdownQ', 'home.faqMarkdownA'],
        ['home.faqLeaveQ', 'home.faqLeaveA'],
        ['home.faqInstallQ', 'home.faqInstallA'],
    ];
    const footerLink = 'text-sm text-text-secondary hover:text-text-main';
    return (
        <div className="home min-h-screen bg-primary text-text-main font-sans">
            <header className="glass-surface sticky top-0 z-30 border-b border-border-color/60">
                <div className="home-width h-16 flex items-center gap-2 sm:gap-6">
                    <a href="#top" className="mr-auto" aria-label="MindMapNote"><Wordmark /></a>
                    <nav className="hidden md:flex items-center gap-6 text-sm text-text-secondary" aria-label={t('home.navLabel')}>
                        <a href="#features" className="hover:text-text-main">{t('home.navFeatures')}</a>
                        <a href="#compare" className="hover:text-text-main">{t('home.navCompare')}</a>
                        <a href="#data" className="hover:text-text-main">{t('home.navData')}</a>
                        <a href="#faq" className="hover:text-text-main">{t('home.navFaq')}</a>
                    </nav>
                    <button
                        type="button"
                        lang={language === 'zh' ? 'en' : 'zh-Hant'}
                        onClick={() => setLanguageChoice(language === 'zh' ? 'en' : 'zh')}
                        className="px-3 h-9 rounded-full text-sm text-text-secondary hover:bg-secondary hover:text-text-main"
                    >
                        {language === 'zh' ? 'EN' : '中文'}
                    </button>
                    <a href="#signin" className={`${primaryButton} h-9 px-5 text-sm bg-accent text-white`}>{t('cloud.signIn')}</a>
                </div>
            </header>

            <main id="top">
                <section className="home-width pt-14 sm:pt-20">
                    <h1 className="home-h1 text-center">
                        <span className="inline-block whitespace-pre-wrap">{t('home.title1')}</span>
                        <span className="inline-block">{t('home.title2')}</span>
                    </h1>
                    <p className="mt-5 sm:mt-7 mb-10 sm:mb-14 mx-auto max-w-[40rem] text-center text-base sm:text-xl text-text-secondary leading-relaxed [text-wrap:balance]">{t('home.intro')}</p>
                    <RecordingToMap />
                </section>

                <section className="home-width pt-24 sm:pt-32 text-center">
                    <h2 className="home-h2"><Phrases text={t('home.whyTitle')} /></h2>
                    <p className="mt-5 mx-auto max-w-[38rem] text-base sm:text-lg text-text-secondary leading-relaxed [text-wrap:pretty]">{t('home.whyBody')}</p>
                </section>

                <section id="features" className="home-width scroll-mt-16 pt-24 sm:pt-32 flex flex-col gap-24 sm:gap-32">
                    <Feature title={t('home.voiceTitle')} body={t('home.voiceBody')} points={[t('home.voicePoint1'), t('home.voicePoint2'), t('home.voicePoint3')]}>
                        <Screens names={['voice-1', 'voice-2', 'voice']} alt={t('home.altVoice')} />
                    </Feature>
                    <Feature title={t('home.aiTitle')} body={t('home.aiBody')} imageFirst>
                        <Screens names={['ai-1', 'ai-2', 'ai']} alt={t('home.altAi')} />
                    </Feature>
                    <Feature title={t('home.syncTitle')} body={t('home.syncBody')} points={[t('home.syncPoint1'), t('home.syncPoint2')]}>
                        <TwoDevices />
                    </Feature>
                </section>

                <section id="compare" className="home-width scroll-mt-16 pt-24 sm:pt-32">
                    <h2 className="home-h2">{t('home.vsTitle')}</h2>
                    <div className="mt-10 border-t border-border-color">
                        {others.map(([title, them, here]) => (
                            <div key={title} className="grid md:grid-cols-12 gap-x-10 gap-y-3 py-7 border-b border-border-color leading-relaxed">
                                <h3 className="md:col-span-3 text-base sm:text-lg font-semibold">{t(title)}</h3>
                                <p className="md:col-span-4 text-[15px] sm:text-base text-text-secondary">{t(them)}</p>
                                <p className="md:col-span-5 text-[15px] sm:text-base">
                                    <span className="wordmark block mb-1 text-[13px] text-accent">MindMapNote</span>
                                    {t(here)}
                                </p>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="home-width pt-24 sm:pt-32">
                    <h2 className="home-h2">{t('home.moreTitle')}</h2>
                    <dl className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-x-10 gap-y-9">
                        {extras.map(([Icon, title, body]) => (
                            <div key={title}>
                                <dt className="flex items-center gap-2.5 font-semibold"><Icon className="w-5 h-5 text-accent flex-shrink-0" />{t(title)}</dt>
                                <dd className="mt-2 text-[15px] text-text-secondary leading-relaxed">{t(body)}</dd>
                            </div>
                        ))}
                    </dl>
                </section>

                <section id="data" className="scroll-mt-16 mt-24 sm:mt-32 bg-secondary">
                    <div className="home-width py-16 sm:py-24">
                        <h2 className="home-h2">{t('home.dataTitle')}</h2>
                        <dl className="mt-10 border-t border-border-color">
                            {data.map(([Icon, title, body]) => (
                                <div key={title} className="grid md:grid-cols-12 gap-x-10 gap-y-2 py-6 border-b border-border-color">
                                    <dt className="md:col-span-4 flex items-center gap-2.5 font-semibold"><Icon className="w-5 h-5 text-accent flex-shrink-0" />{t(title)}</dt>
                                    <dd className="md:col-span-8 text-[15px] sm:text-base text-text-secondary leading-relaxed">{t(body)}</dd>
                                </div>
                            ))}
                        </dl>
                        <a href="/privacy.html" className="inline-block mt-6 text-[15px] font-medium text-accent hover:underline">{t('home.dataLink')}</a>
                    </div>
                </section>

                <section id="faq" className="home-width scroll-mt-16 py-24 sm:py-32 grid lg:grid-cols-12 gap-8">
                    <h2 className="home-h2 lg:col-span-4">{t('home.navFaq')}</h2>
                    <div className="lg:col-span-8 border-t border-border-color">
                        {questions.map(([question, answer]) => (
                            <details key={question} className="group border-b border-border-color">
                                <summary className="flex items-center justify-between gap-4 py-5 cursor-pointer list-none [&::-webkit-details-marker]:hidden text-base sm:text-lg font-medium">
                                    {t(question)}
                                    <ChevronDownIcon className="w-5 h-5 flex-shrink-0 text-text-secondary transition-transform duration-200 ease-apple group-open:rotate-180" />
                                </summary>
                                <p className="pb-6 pr-9 text-[15px] sm:text-base text-text-secondary leading-relaxed">{t(answer)}</p>
                            </details>
                        ))}
                    </div>
                </section>

                <section className="home-width pb-16 sm:pb-24">
                    <div className="home-fold rounded-[1.25rem] md:rounded-[2rem] px-6 sm:px-14 py-14 sm:py-20 flex flex-col md:flex-row md:items-center justify-between gap-8">
                        <h2 className="home-h2 !text-white">{t('home.endTitle')}</h2>
                        <a href="#signup" className={`${primaryButton} h-12 px-7 text-base bg-white text-[#0058b9] self-start md:self-auto flex-shrink-0`}>{t('home.start')}</a>
                    </div>
                </section>
            </main>

            <footer className="border-t border-border-color">
                <div className="home-width py-12 grid sm:grid-cols-12 gap-10">
                    <div className="sm:col-span-6">
                        <Wordmark />
                        <p className="mt-4 max-w-xs text-sm text-text-secondary leading-relaxed">{t('home.footerLine')}</p>
                    </div>
                    <nav className="sm:col-span-3 flex flex-col items-start gap-3" aria-label={t('home.footerProduct')}>
                        <p className="text-sm font-semibold">{t('home.footerProduct')}</p>
                        <a href="#features" className={footerLink}>{t('home.navFeatures')}</a>
                        <a href="#faq" className={footerLink}>{t('home.navFaq')}</a>
                        <a href="#signin" className={footerLink}>{t('cloud.signIn')}</a>
                    </nav>
                    <nav className="sm:col-span-3 flex flex-col items-start gap-3" aria-label={t('home.footerAbout')}>
                        <p className="text-sm font-semibold">{t('home.footerAbout')}</p>
                        <a href="/privacy.html" className={footerLink}>{t('gate.privacy')}</a>
                        <a href="/terms.html" className={footerLink}>{t('gate.terms')}</a>
                        <a href={ISSUES_URL} target="_blank" rel="noreferrer" className={footerLink}>{t('home.footerIssues')}</a>
                    </nav>
                </div>
                <p className="home-width pb-10 text-xs text-text-secondary">© {new Date().getFullYear()} MindMapNote</p>
            </footer>
        </div>
    );
};

export default HomePage;
