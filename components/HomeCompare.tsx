import React from 'react';
import { useTranslation } from '../contexts/LanguageContext';

// The same minute of a lecture: as it was said, and as the note has it.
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
                    <p className="text-xl sm:text-2xl font-bold">{t('home.use.class.point1')}</p>
                    <ul className="mt-4 pl-5 list-disc marker:text-accent flex flex-col gap-2.5 text-base sm:text-lg">
                        <li>{t('home.compareNote1')}</li>
                        <li>{t('home.compareNote2')}</li>
                    </ul>
                </div>
            </div>
        </div>
    );
};

export default HomeCompare;
