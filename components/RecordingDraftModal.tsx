import React, { useEffect, useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import { extensionForDownload } from '../hooks/useVoiceNotePipeline';
import { deleteDraft, readDraftAudio, type RecordingDraft } from '../services/recordingDraftStorage';
import { downloadBlob } from '../utils/downloadBlob';

// Shown when a recording was cut off before it became a note.
const RecordingDraftModal: React.FC<{
    draft: RecordingDraft;
    onResume: () => Promise<void>;
    onClose: () => void;
}> = ({ draft, onResume, onClose }) => {
    const { t, language } = useTranslation();
    const [isBusy, setIsBusy] = useState(false);
    const [isDeleting, setIsDeleting] = useState(false);
    const [hasFailed, setHasFailed] = useState(false);
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    const run = (work: () => Promise<void>) => async () => {
        setIsBusy(true);
        setHasFailed(false);
        try {
            await work();
        } catch (error) {
            console.error('Unfinished recording:', error);
            setHasFailed(true);
        }
        setIsBusy(false);
    };
    const download = async () => {
        downloadBlob(await readDraftAudio(draft), `recording-${draft.startedAt}.${extensionForDownload(draft.mimeType)}`);
    };

    const date = new Date(draft.startedAt).toLocaleString(language === 'en' ? 'en-US' : 'zh-TW', {
        month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit',
    });
    const length = draft.seconds < 60
        ? t('draft.seconds', { count: draft.seconds })
        : t('draft.minutes', { count: Math.round(draft.seconds / 60) });
    const secondary = 'flex-1 px-4 py-2.5 text-sm font-medium rounded-xl bg-secondary hover:bg-border-color/60 disabled:opacity-50';

    return (
        <div className="modal-overlay">
            <div className="modal-content !max-w-md" role="dialog" aria-modal="true" aria-labelledby="draft-title">
                <div className="modal-content-scroll flex flex-col gap-4">
                    <h2 id="draft-title" className="text-xl font-semibold text-text-main tracking-tight">{t('draft.title')}</h2>
                    <p className="text-sm text-text-secondary leading-relaxed">{t('draft.body', { date, length })}</p>
                    {hasFailed && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{t('draft.readError')}</p>}
                    <button
                        type="button"
                        disabled={isBusy}
                        className="w-full px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 disabled:opacity-50"
                        onClick={run(onResume)}
                    >
                        {t('draft.resume')}
                    </button>
                    <div className="flex gap-2">
                        {!isDeleting && (
                            <button type="button" disabled={isBusy} className={`${secondary} text-text-main`} onClick={run(download)}>{t('draft.download')}</button>
                        )}
                        <button
                            type="button"
                            disabled={isBusy}
                            className={`${secondary} text-red-500`}
                            onClick={isDeleting ? run(() => deleteDraft(draft.id)) : () => setIsDeleting(true)}
                        >
                            {t(isDeleting ? 'draft.confirmDelete' : 'draft.delete')}
                        </button>
                    </div>
                    <button type="button" className="self-center text-sm text-text-secondary hover:text-text-main" onClick={onClose}>{t('draft.later')}</button>
                </div>
            </div>
        </div>
    );
};

export default RecordingDraftModal;
