import React, { useState } from 'react';
import { CloudIcon } from './icons';
import Spinner from './Spinner';
import { useTranslation } from '../contexts/LanguageContext';
import { CloudMeta } from '../services/cloudSync';
import { CloudConflictReason } from '../hooks/useCloudSync';
import { useCloudTimeFormatter } from './AccountModal';

interface CloudConflictModalProps {
    reason: CloudConflictReason;
    meta: CloudMeta;
    localNoteCount: number;
    onUseCloud: () => Promise<boolean>;
    onUseLocal: () => Promise<boolean>;
    onLater: () => void;
}

// Shown when both this device and the account's cloud copy have notes and
// neither can simply win: on the first sign-in on a device that already
// has notes, or when another device saved since this one last synced.
// Auto-backup stays paused until the user picks.
const CloudConflictModal: React.FC<CloudConflictModalProps> = ({ reason, meta, localNoteCount, onUseCloud, onUseLocal, onLater }) => {
    const { t } = useTranslation();
    const formatTime = useCloudTimeFormatter();
    const [busy, setBusy] = useState<'cloud' | 'local' | null>(null);

    const run = async (which: 'cloud' | 'local') => {
        if (which === 'local' && !window.confirm(t('cloud.conflictUseLocalConfirm'))) return;
        setBusy(which);
        try {
            await (which === 'cloud' ? onUseCloud() : onUseLocal());
        } finally {
            setBusy(null);
        }
    };

    const cloudSummary = t('cloud.conflictCloudSummary', {
        count: meta.noteCount,
        time: formatTime(meta.updatedAt),
        device: meta.device || t('cloud.unknownDevice'),
    });

    const choiceClass = 'w-full text-left px-4 py-3 rounded-2xl border transition-colors duration-150 ease-apple disabled:opacity-50';

    return (
        <div className="modal-overlay">
            <div className="modal-content !max-w-md" role="alertdialog" aria-modal="true" aria-labelledby="cloud-conflict-title">
                <div className="modal-content-scroll flex flex-col gap-4">
                    <div className="flex items-center gap-2">
                        <CloudIcon className="w-5 h-5 text-accent" />
                        <h2 id="cloud-conflict-title" className="text-xl font-semibold text-text-main tracking-tight">
                            {reason === 'first-link' ? t('cloud.conflictFirstTitle') : t('cloud.conflictNewerTitle')}
                        </h2>
                    </div>
                    <p className="text-sm text-text-secondary leading-relaxed">
                        {reason === 'first-link' ? t('cloud.conflictFirstBody') : t('cloud.conflictNewerBody')}
                    </p>

                    <button type="button" disabled={busy !== null} onClick={() => run('cloud')} className={`${choiceClass} border-accent bg-accent/5 hover:bg-accent/10`}>
                        <span className="flex items-center gap-2 text-sm font-semibold text-text-main">
                            {busy === 'cloud' && <Spinner className="w-4 h-4" />}
                            {t('cloud.conflictUseCloud')}
                        </span>
                        <span className="block text-xs text-text-secondary mt-1">{cloudSummary}</span>
                    </button>

                    <button type="button" disabled={busy !== null} onClick={() => run('local')} className={`${choiceClass} border-border-color hover:bg-secondary`}>
                        <span className="flex items-center gap-2 text-sm font-semibold text-text-main">
                            {busy === 'local' && <Spinner className="w-4 h-4" />}
                            {t('cloud.conflictUseLocal')}
                        </span>
                        <span className="block text-xs text-text-secondary mt-1">{t('cloud.conflictLocalSummary', { count: localNoteCount })}</span>
                    </button>

                    <p className="text-xs text-text-secondary leading-relaxed">{t('cloud.conflictSafetyNote')}</p>

                    <button type="button" disabled={busy !== null} onClick={onLater} className="self-end px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary">
                        {t('cloud.conflictLater')}
                    </button>
                </div>
            </div>
        </div>
    );
};

export default CloudConflictModal;
