import React, { useEffect, useState } from 'react';
import { useTranslation } from '../contexts/LanguageContext';
import type { DriveAudioControls } from '../hooks/useDriveAudio';

// Asked once, when this device first has a recording: keep the audio in the
// user's own Google Drive, or in this browser only.
const DrivePromptModal: React.FC<{ drive: DriveAudioControls; onClose: () => void }> = ({ drive, onClose }) => {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const { prepare } = drive;
    useEffect(() => { prepare().catch(() => { /* tried again on the click */ }); }, [prepare]);
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [onClose]);

    return (
        <div className="modal-overlay">
            <div className="modal-content !max-w-md" role="dialog" aria-modal="true" aria-labelledby="drive-title">
                <div className="modal-content-scroll flex flex-col gap-4">
                    <h2 id="drive-title" className="text-xl font-semibold text-text-main tracking-tight">{t('drive.promptTitle')}</h2>
                    <p className="text-sm text-text-secondary leading-relaxed">{t('drive.promptBody')}</p>
                    <p className="text-sm text-text-secondary leading-relaxed">{t('drive.promptPermission')}</p>
                    {drive.error && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{t(`drive.error.${drive.error}`)}</p>}
                    <button
                        type="button"
                        disabled={busy}
                        className="w-full px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 disabled:opacity-50"
                        onClick={async () => { setBusy(true); await drive.connect(); setBusy(false); }}
                    >
                        {t('drive.connect')}
                    </button>
                    <button
                        type="button"
                        className="w-full px-4 py-2.5 text-sm font-medium rounded-xl bg-secondary text-text-main hover:bg-border-color/60"
                        onClick={drive.keepInBrowser}
                    >
                        {t('drive.browserOnly')}
                    </button>
                    <p className="text-xs text-text-secondary leading-relaxed">{t('drive.browserOnlyNote')}</p>
                </div>
            </div>
        </div>
    );
};

export default DrivePromptModal;
