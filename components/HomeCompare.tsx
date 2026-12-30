import React from 'react';
import { useTranslation } from '../contexts/LanguageContext';

// The same minute of a meeting: as it was said, and as the note has it.
const HomeCompare: React.FC = () => {
    const { t } = useTranslation();
    // {…} marks what the note leaves out.
    const said = t('home.compareSaid').split(/(\{[^}]*\})/);
    return (
        <div className="mt-10 sm:mt-14 grid md:grid-cols-[2fr_3fr] gap-3 sm:gap-4 text-left">
            <div className="rounded-[1.25rem] md:rounded-3xl bg-[#e9ecf1] p-5 sm:p-8">
                <h3 className="text-sm font-semibold text-text-secondary">{t('home.compareBefore')}</h3>
                <p className="mt-4 text-[15px] sm:text-base text-text-secondary leading-loose">
                    {said.map((part, index) => part.startsWith('{') ? <s key={index} className="opacity-60">{part.slice(1, -1)}</s> : part)}
                </p>
            </div>
            <div className="home-sky rounded-[1.25rem] md:rounded-3xl p-5 sm:p-8">
                <h3 className="text-sm font-semibold text-accent">{t('home.compareAfter')}</h3>
                <div className="mt-4 rounded-2xl bg-white p-5 sm:p-7 shadow-apple-md">
                    <p className="text-xl sm:text-2xl font-bold">{t('home.signalBranch2')}</p>
                    <ul className="mt-4 flex flex-col gap-2.5 text-base sm:text-lg">
                        {[t('home.compareNote1'), t('home.compareNote2'), t('home.compareNote3')].map(task => (
                            <li key={task} className="flex gap-3">
                                <span className="mt-[0.3em] w-[1.1em] h-[1.1em] flex-shrink-0 rounded-[0.3em] border-[1.5px] border-text-secondary" aria-hidden />
                                {task}
                            </li>
                        ))}
                    </ul>
                </div>
            </div>
        </div>
    );
};

export default HomeCompare;
