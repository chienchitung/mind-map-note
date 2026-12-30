import React, { useEffect, useId, useRef, useState } from 'react';
import {
    CloudIcon, ExportIcon, FolderIcon, HistoryIcon, ImageIcon, KeyIcon, LogoIcon, MicIcon, MindMapIcon, SearchIcon, ChevronDownIcon,
} from './icons';
import { AI_DETAILS, Details, Phrases, SYNC_DETAILS, VOICE_DETAILS, type Detail } from './HomeDetails';
import { WAVE_HEIGHT, WAVE_STEP, WaveBar } from './SoundWave';
import { useTranslation } from '../contexts/LanguageContext';
import SignalToMap from './SignalToMap';
import HomeUses from './HomeUses';
import HomeCompare from './HomeCompare';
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

// Whether `ref` has been on screen yet.
const useSeen = (ref: React.RefObject<HTMLElement | null>, threshold: number): boolean => {
    const [isSeen, setIsSeen] = useState(false);
    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setIsSeen(true); }, { threshold });
        observer.observe(ref.current!);
        return () => observer.disconnect();
    }, [ref, threshold]);
    return isSeen;
};

const Wordmark: React.FC = () => (
    <span className="flex items-center gap-2.5">
        <span className="w-8 h-8 logo-tile flex-shrink-0"><LogoIcon className="w-full h-full" /></span>
        <span translate="no" className="wordmark text-lg tracking-tight leading-none">
            <span className="text-text-main">MindMap</span><span className="text-accent">Note</span>
        </span>
    </span>
);

// A picture of the app in the reader's language, light like this page. Taken by
// `npm run screenshots`.
const Shot: React.FC<{ name: string; alt: string; phone?: boolean }> = ({ name, alt, phone }) => {
    const { language } = useTranslation();
    return (
        <img
            src={`/landing/${name}-${language}-light.webp`}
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
            <div className="sm:hidden">
                <div className="home-phone w-[15.5rem] mx-auto"><Frames names={names.map(name => `phone-${name}`)} alt={alt} step={step} phone /></div>
            </div>
        </div>
    );
};

// The app's own sound wave (SoundWave.tsx), moving over the picture of a
// recording, which was taken without it. It goes as someone talking does:
// phrases of uneven length, each made of syllables that start loud and fade,
// trailing off into a pause for breath. One number is 90 ms of sound.
const SPEECH = [
    4, 9, 5, 2, 7, 10, 6, 2, 5, 8, 3, 6, 4, 1, 0, 0, 0, 0,
    6, 10, 7, 3, 5, 2, 0, 0, 0,
    3, 7, 4, 1, 8, 5, 2, 9, 10, 6, 2, 5, 3, 7, 4, 1, 4, 2, 1, 0, 0, 0, 0, 0, 0, 0,
    5, 3, 9, 8, 4, 1, 6, 3, 1, 0, 0,
    7, 4, 10, 8, 5, 2, 6, 9, 5, 2, 3, 7, 4, 2, 5, 3, 1, 1, 0, 0, 0, 0, 0,
    8, 5, 2, 4, 1, 0, 0, 0, 0,
    2, 6, 4, 8, 10, 7, 3, 1, 5, 8, 4, 2, 6, 3, 4, 2, 1, 0, 0, 0, 0, 0, 0,
];
const WAVE_BARS = 40;
const SPEECH_STYLE = {
    '--speech-width': `${-SPEECH.length * WAVE_STEP}px`,
    animationDuration: `${SPEECH.length * 90}ms`,
    animationTimingFunction: `steps(${SPEECH.length})`,
} as React.CSSProperties;
// The start is drawn again at the end, to go round.
const MovingWave: React.FC = () => (
    <svg viewBox={`0 0 ${WAVE_BARS * WAVE_STEP} ${WAVE_HEIGHT}`} fill="currentColor" className="home-wave text-red-500" aria-hidden>
        <g style={SPEECH_STYLE}>{[...SPEECH, ...SPEECH.slice(0, WAVE_BARS)].map((level, index) => <WaveBar key={index} index={index} level={level / 10} />)}</g>
    </svg>
);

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
            <div aria-hidden={view !== 'record'}><Shot name={phone ? 'phone-record' : 'record'} alt={t('home.altRecord')} phone={phone} /><MovingWave /></div>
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
        <div ref={ref} data-view={view} className="home-demo home-sky rounded-[1.25rem] md:rounded-[2rem] px-3 pt-4 pb-3 sm:px-8 sm:pt-6 sm:pb-8 lg:px-14 lg:pb-14">
            <div className="relative grid grid-cols-3 w-fit mx-auto mb-4 sm:mb-6 p-1 rounded-full bg-white/70" role="group" aria-label={t('home.demoLabel')}>
                <span
                    className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-accent transition-transform duration-300 ease-apple motion-reduce:transition-none"
                    style={{ transform: `translateX(${DEMO_VIEWS.indexOf(view) * 100}%)` }}
                />
                {DEMO_VIEWS.map(id => (
                    <button
                        key={id}
                        type="button"
                        aria-pressed={view === id}
                        onClick={() => setPicked(id)}
                        className={`relative px-3 max-[359px]:px-1.5 sm:px-5 h-11 md:h-9 rounded-full text-sm max-[359px]:text-[13px] whitespace-nowrap font-medium transition-colors duration-300 ease-apple ${view === id ? 'text-white' : 'text-text-main hover:bg-white/60'}`}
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
    const isSeen = useSeen(ref, 0.5);
    return (
        <div ref={ref} className="relative pb-8 sm:pb-6 pr-6 sm:pr-12">
            <div className={frame}><Shot name="write" alt={t('home.altWrite')} /></div>
            <div className={`absolute right-0 bottom-0 w-[27%] home-phone transition duration-700 ease-apple motion-reduce:transition-none ${isSeen ? '' : 'translate-y-10 opacity-0 motion-reduce:translate-y-0 motion-reduce:opacity-100'}`}>
                <Shot name="phone" alt={t('home.altPhone')} phone />
            </div>
        </div>
    );
};

// What it does, a large picture of it, and three details of it below.
const Feature: React.FC<{ title: string; body: string; details: Detail[]; children: React.ReactNode }> = ({ title, body, details, children }) => (
    <div>
        <h2 className="home-h2 text-center"><Phrases text={title} twoTone /></h2>
        <p className="mt-4 mx-auto max-w-[40rem] text-center text-base sm:text-lg text-text-secondary leading-relaxed [text-wrap:balance]">{body}</p>
        <div className="home-panel mt-8 sm:mt-12 rounded-[1.25rem] md:rounded-[2rem] px-4 py-8 sm:px-10 sm:py-10 lg:px-24 lg:py-16">{children}</div>
        <Details details={details} />
    </div>
);

const Question: React.FC<{ question: string; answer: string }> = ({ question, answer }) => {
    const id = useId();
    const [isOpen, setIsOpen] = useState(false);
    return (
        <div className="border-b border-border-color">
            <h3>
                <button type="button" aria-expanded={isOpen} aria-controls={id} onClick={() => setIsOpen(open => !open)} className="w-full flex items-center justify-between gap-4 py-5 text-left text-base sm:text-lg font-medium">
                    {question}
                    <ChevronDownIcon className={`w-5 h-5 flex-shrink-0 text-text-secondary transition-transform duration-300 ease-apple motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`} />
                </button>
            </h3>
            <div id={id} className={`grid transition-all duration-300 ease-apple motion-reduce:transition-none ${isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0 invisible'}`}>
                <p className="overflow-hidden text-[15px] sm:text-base text-text-secondary leading-relaxed"><span className="block pb-6 pr-9">{answer}</span></p>
            </div>
        </div>
    );
};

const primaryButton = 'inline-flex items-center justify-center rounded-full font-medium whitespace-nowrap transition-opacity duration-150 ease-apple hover:opacity-90';

const HomePage: React.FC<{ signedIn?: boolean }> = ({ signedIn = false }) => {
    const { t, language, setLanguageChoice } = useTranslation();
    // The browser's own bars take the page's colour while it shows.
    useEffect(() => {
        const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]');
        if (!meta) return;
        const before = meta.content;
        meta.content = '#ffffff';
        return () => { meta.content = before; };
    }, []);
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
        ['home.faqNotebookQ', 'home.faqNotebookA'],
        ['home.faqInstallQ', 'home.faqInstallA'],
    ];
    const footerLink = 'py-1.5 -my-1.5 text-sm text-text-secondary hover:text-text-main';
    return (
        <div id="top" className="home light min-h-screen bg-primary text-text-main font-sans">
            <a href="#home-content" className="sr-only focus:not-sr-only focus:fixed focus:z-40 focus:top-3 focus:left-3 focus:px-4 focus:py-2 focus:rounded-full focus:bg-accent focus:text-white">{t('home.skip')}</a>
            <header className="glass-surface sticky top-0 z-30 border-b border-border-color/60">
                <div className="home-width h-16 flex items-center gap-1 sm:gap-6">
                    <a href="#top" className="mr-auto rounded-lg transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-accent" aria-label="MindMapNote"><Wordmark /></a>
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
                        className="px-2 sm:px-3 min-w-11 h-11 md:h-9 rounded-full text-sm text-text-secondary hover:bg-secondary hover:text-text-main"
                    >
                        {language === 'zh' ? 'EN' : '中文'}
                    </button>
                    <a href={signedIn ? '/' : '#signin'} className={`${primaryButton} h-11 md:h-9 px-4 sm:px-5 text-sm bg-accent text-white`}>{t(signedIn ? 'home.openNotes' : 'cloud.signIn')}</a>
                </div>
            </header>

            <main id="home-content" tabIndex={-1} className="outline-none">
                <section className="home-hero home-width pt-12 sm:pt-20 text-center">
                    {/* Two lines on a phone, one from 768px: never wherever it happens to break. */}
                    <h1 className="home-h1">
                        <span className="block md:inline whitespace-pre-wrap home-quiet">{t('home.title1')}</span>
                        <span className="block md:inline">{t('home.title2')}</span>
                    </h1>
                    <p className="mt-4 sm:mt-5 mx-auto max-w-[42rem] text-base sm:text-xl text-text-secondary leading-relaxed [text-wrap:pretty]"><Phrases text={t('home.intro')} /></p>
                    <a href={signedIn ? '/' : '#signup'} className={`${primaryButton} mt-6 sm:mt-8 h-12 px-7 text-base bg-accent text-white`}>{t(signedIn ? 'home.openNotes' : 'home.start')}</a>
                    <p className="mt-4 mb-8 sm:mb-10 text-sm text-text-secondary leading-relaxed [text-wrap:balance]">{t(signedIn ? 'home.keysNote' : 'home.startNote')}</p>
                    <SignalToMap />
                    <RecordingToMap />
                </section>

                <section className="home-width pt-24 sm:pt-32">
                    <h2 className="home-h2 text-center mb-8 sm:mb-10">{t('home.usesTitle')}</h2>
                    <HomeUses />
                </section>

                <section className="home-width pt-20 sm:pt-28 text-center">
                    <h2 className="home-h2"><Phrases text={t('home.whyTitle')} twoTone /></h2>
                    <p className="mt-4 mx-auto max-w-[40rem] text-base sm:text-lg text-text-secondary leading-relaxed [text-wrap:balance]">{t('home.whyBody')}</p>
                    <HomeCompare />
                </section>

                <section id="features" className="home-width scroll-mt-16 pt-20 sm:pt-28 flex flex-col gap-24 sm:gap-32">
                    <Feature title={t('home.voiceTitle')} body={t('home.voiceBody')} details={VOICE_DETAILS}>
                        <Screens names={['voice-1', 'voice-2', 'voice']} alt={t('home.altVoice')} />
                    </Feature>
                    <section id="compare" className="scroll-mt-16">
                        <h2 className="home-h2 text-center">{t('home.vsTitle')}</h2>
                        <div className="mt-10 border-t border-border-color">
                            {others.map(([title, them, here]) => (
                                <div key={title} className="grid md:grid-cols-12 gap-x-10 gap-y-3 py-7 border-b border-border-color leading-relaxed">
                                    <h3 className="md:col-span-4 text-base sm:text-lg font-semibold">{t(title)}</h3>
                                    <p className="md:col-span-4 text-[15px] sm:text-base text-text-secondary">{t(them)}</p>
                                    <p className="md:col-span-4 text-[15px] sm:text-base">
                                        <span className="wordmark block mb-1 text-[13px] text-accent">MindMapNote</span>
                                        {t(here)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </section>
                    <Feature title={t('home.aiTitle')} body={t('home.aiBody')} details={AI_DETAILS}>
                        <Screens names={['ai-1', 'ai-2', 'ai']} alt={t('home.altAi')} />
                    </Feature>
                    <Feature title={t('home.syncTitle')} body={t('home.syncBody')} details={SYNC_DETAILS}>
                        <TwoDevices />
                    </Feature>
                </section>

                <section className="home-width pt-24 sm:pt-32">
                    <h2 className="home-h2 text-center">{t('home.moreTitle')}</h2>
                    <dl className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                        {extras.map(([Icon, title, body]) => (
                            <div key={title} className="home-card rounded-2xl px-6 py-5 sm:py-7">
                                <dt className="flex items-center gap-2.5 font-semibold"><Icon className="w-5 h-5 text-accent flex-shrink-0" />{t(title)}</dt>
                                <dd className="mt-2 text-[15px] text-text-secondary leading-relaxed">{t(body)}</dd>
                            </div>
                        ))}
                    </dl>
                </section>

                <section id="data" className="scroll-mt-16 pt-24 sm:pt-32">
                    <div className="home-width">
                        <h2 className="home-h2 text-center">{t('home.dataTitle')}</h2>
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

                <section id="faq" className="home-width scroll-mt-16 py-24 sm:py-32">
                    <h2 className="home-h2 text-center">{t('home.navFaq')}</h2>
                    <div className="mt-10 mx-auto max-w-[50rem] border-t border-border-color">
                        {questions.map(([question, answer]) => <Question key={question} question={t(question)} answer={t(answer)} />)}
                    </div>
                </section>

                <section className="home-width pb-16 sm:pb-24">
                    <div className="home-fold rounded-[1.25rem] md:rounded-[2rem] px-6 sm:px-14 py-14 sm:py-20 flex flex-col items-center text-center gap-7">
                        <h2 className="home-h2 !text-white">{t('home.endTitle')}</h2>
                        <a href={signedIn ? '/' : '#signup'} className={`${primaryButton} h-12 px-7 text-base bg-white text-[#0058b9]`}>{t(signedIn ? 'home.openNotes' : 'home.start')}</a>
                    </div>
                </section>
            </main>

            <footer className="border-t border-border-color">
                <div className="home-width py-12 grid grid-cols-2 sm:grid-cols-12 gap-10">
                    <div className="col-span-2 sm:col-span-6">
                        <Wordmark />
                        <p className="mt-4 max-w-xs text-sm text-text-secondary leading-relaxed">{t('home.footerLine')}</p>
                    </div>
                    <nav className="sm:col-span-3 flex flex-col items-start gap-3" aria-label={t('home.footerProduct')}>
                        <p className="text-sm font-semibold">{t('home.footerProduct')}</p>
                        <a href="#features" className={footerLink}>{t('home.navFeatures')}</a>
                        <a href="#faq" className={footerLink}>{t('home.navFaq')}</a>
                        <a href={signedIn ? '/' : '#signin'} className={footerLink}>{t(signedIn ? 'home.openNotes' : 'cloud.signIn')}</a>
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
