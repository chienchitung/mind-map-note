import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../contexts/LanguageContext';
import type { NoteSlide } from '../utils/foldSlides';
import { ChevronRightIcon, XIcon } from './icons';

const round = 'flex-shrink-0 p-2 rounded-full bg-secondary hover:bg-border-color/60 text-text-main disabled:opacity-30';

// The slides of one part of the mind map, one at a time.
const SlideViewer: React.FC<{
    title: string;
    slides: NoteSlide[];
    sourceOf: (imageUrl: string) => string | undefined;
    onClose: () => void;
}> = ({ title, slides, sourceOf, onClose }) => {
    const { t } = useTranslation();
    const [index, setIndex] = useState(0);
    const last = slides.length - 1;
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
            else if (event.key === 'ArrowLeft') setIndex(i => Math.max(0, i - 1));
            else if (event.key === 'ArrowRight') setIndex(i => Math.min(last, i + 1));
            else return;
            // The mind map behind would move its selection.
            event.preventDefault();
            event.stopPropagation();
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [last, onClose]);
    const slide = slides[Math.min(index, last)];

    return createPortal(
        <div className="modal-overlay" onClick={onClose}>
            <div
                className="modal-content !max-w-4xl"
                role="dialog"
                aria-modal="true"
                aria-label={t('mindMap.slidesOf', { title })}
                onClick={event => event.stopPropagation()}
            >
                <div className="modal-content-scroll flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-4">
                        <h2 className="text-lg font-semibold text-text-main truncate">{title}</h2>
                        <button type="button" className={round} onClick={onClose} aria-label={t('common.close')}>
                            <XIcon className="w-5 h-5" />
                        </button>
                    </div>
                    <img
                        src={sourceOf(slide.imageUrl)}
                        alt={t('voiceNote.screenshotAlt')}
                        className="w-full max-h-[65vh] object-contain rounded-lg border border-border-color"
                    />
                    <div className="flex items-center justify-between gap-3 text-sm text-text-secondary tabular-nums">
                        <button type="button" className={round} disabled={index === 0} onClick={() => setIndex(index - 1)} aria-label={t('mindMap.previousSlide')}>
                            <ChevronRightIcon className="w-5 h-5 rotate-180" />
                        </button>
                        <span className="text-center">{[slides.length > 1 && `${index + 1} / ${slides.length}`, slide.times].filter(Boolean).join('　')}</span>
                        <button type="button" className={round} disabled={index === last} onClick={() => setIndex(index + 1)} aria-label={t('mindMap.nextSlide')}>
                            <ChevronRightIcon className="w-5 h-5" />
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body,
    );
};

export default SlideViewer;
