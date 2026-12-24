import React, { useEffect, useState } from 'react';
import { CloudIcon, GoogleIcon, HistoryIcon, XIcon } from './icons';
import Spinner from './Spinner';
import BackupSection from './BackupSection';
import UserAvatar from './UserAvatar';
import { useTranslation } from '../contexts/LanguageContext';
import {
    CloudHistoryEntry, CloudUser, authErrorKey, listCloudHistory, signInWithEmail, signInWithGoogle, signUpWithEmail,
} from '../services/cloudSync';
import { CloudStatus } from '../hooks/useCloudSync';

interface AccountModalProps {
    isOpen: boolean;
    onClose: () => void;
    user: CloudUser | null;
    status: CloudStatus;
    lastSyncedAt: string | null;
    errorMessage: string | null;
    onSignedIn: (user: CloudUser) => void;
    onSignOut: () => Promise<void>;
    onDeleteAccount: () => Promise<boolean>;
    onBackupNow: () => Promise<boolean>;
    onRestoreFromCloud: () => Promise<boolean>;
    onRestoreFromHistory: (id: number) => Promise<boolean>;
    onMessage: (text: string, variant: 'success' | 'warning') => void;
    onExportBackup: () => void;
    onImportBackup: (file: File) => void;
}

const inputClass = 'w-full px-3.5 py-2.5 text-sm rounded-xl bg-secondary border border-border-color/70 text-text-main placeholder:text-text-secondary/70 focus:outline-none focus:ring-2 focus:ring-accent/40';

export const useCloudTimeFormatter = () => {
    const { language } = useTranslation();
    const locale = language === 'en' ? 'en-US' : 'zh-TW';
    return (iso: string) => new Date(iso).toLocaleString(locale, {
        year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
};

const AccountModal: React.FC<AccountModalProps> = ({
    isOpen, onClose, user, status, lastSyncedAt, errorMessage,
    onSignedIn, onSignOut, onDeleteAccount, onBackupNow, onRestoreFromCloud, onRestoreFromHistory, onMessage, onExportBackup, onImportBackup,
}) => {
    const { t } = useTranslation();
    const formatTime = useCloudTimeFormatter();
    const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [name, setName] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [history, setHistory] = useState<CloudHistoryEntry[] | null>(null);
    const [isHistoryOpen, setIsHistoryOpen] = useState(false);
    const [isDeleteOpen, setIsDeleteOpen] = useState(false);
    const [deleteConfirm, setDeleteConfirm] = useState('');
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    useEffect(() => {
        if (!isOpen) {
            setIsHistoryOpen(false);
            setHistory(null);
            setFormError(null);
            setPassword('');
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const describeAuthError = (error: unknown) => {
        const key = authErrorKey(error);
        if (key) return t(key as Parameters<typeof t>[0]);
        const message = error instanceof Error ? error.message : String(error);
        return t('cloud.errorGeneric', { message });
    };

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        setFormError(null);
        if (mode === 'sign-up' && password.length < 8) {
            setFormError(t('cloud.errorWeakPassword'));
            return;
        }
        setBusy(true);
        try {
            const signedIn = mode === 'sign-up'
                ? await signUpWithEmail(email.trim(), password, name.trim() || email.split('@')[0])
                : await signInWithEmail(email.trim(), password);
            if (!signedIn) throw new Error(t('cloud.errorNoSession'));
            setPassword('');
            onSignedIn(signedIn);
        } catch (error) {
            setFormError(describeAuthError(error));
        } finally {
            setBusy(false);
        }
    };

    const handleGoogle = async () => {
        setFormError(null);
        setBusy(true);
        try {
            await signInWithGoogle();
        } catch (error) {
            setFormError(describeAuthError(error));
            setBusy(false);
        }
    };

    const handleBackupNow = async () => {
        const ok = await onBackupNow();
        if (ok) onMessage(t('cloud.backupDone'), 'success');
    };

    const handleRestore = async () => {
        if (!window.confirm(t('cloud.restoreConfirm'))) return;
        const ok = await onRestoreFromCloud();
        if (ok) {
            onMessage(t('cloud.restoreDone'), 'success');
            onClose();
        }
    };

    const toggleHistory = async () => {
        const next = !isHistoryOpen;
        setIsHistoryOpen(next);
        if (next && history === null) {
            try {
                setHistory(await listCloudHistory());
            } catch (error) {
                console.error('Failed to list cloud history:', error);
                setHistory([]);
                onMessage(t('cloud.historyLoadFailed'), 'warning');
            }
        }
    };

    const handleRestoreHistory = async (entry: CloudHistoryEntry) => {
        if (!window.confirm(t('cloud.historyRestoreConfirm', { time: formatTime(entry.savedAt) }))) return;
        const ok = await onRestoreFromHistory(entry.id);
        if (ok) {
            onMessage(t('cloud.restoreDone'), 'success');
            onClose();
        }
    };

    const working = status === 'syncing' || status === 'checking';
    const statusText: Record<CloudStatus, string> = {
        'signed-out': '',
        checking: t('cloud.statusChecking'),
        synced: t('cloud.statusSynced'),
        pending: t('cloud.statusPending'),
        syncing: t('cloud.statusSyncing'),
        conflict: t('cloud.statusConflict'),
        error: t('cloud.statusError'),
    };
    const statusColor = status === 'error' || status === 'conflict' ? 'text-amber-500' : status === 'synced' ? 'text-green-600 dark:text-green-400' : 'text-text-secondary';
    const secondaryButton = 'flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl bg-secondary hover:bg-border-color/60 text-text-main transition-colors duration-150 ease-apple disabled:opacity-50 disabled:cursor-not-allowed';

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-content !max-w-md" role="dialog" aria-modal="true" aria-labelledby="account-title" onClick={(e) => e.stopPropagation()}>
                <button onClick={onClose} className="absolute top-4 right-4 p-1.5 rounded-full text-text-secondary hover:bg-secondary hover:text-text-main transition-colors duration-150 ease-apple z-10" title={t('common.closeEsc')} aria-label={t('common.close')}>
                    <XIcon className="w-5 h-5" />
                </button>
                <div className="modal-content-scroll flex flex-col gap-4">
                    <div className="pr-8 flex items-center gap-2">
                        <CloudIcon className="w-5 h-5 text-accent" />
                        <h2 id="account-title" className="text-xl font-semibold text-text-main tracking-tight">
                            {user ? t('cloud.accountTitle') : mode === 'sign-up' ? t('cloud.signUpTitle') : t('cloud.signInTitle')}
                        </h2>
                    </div>

                    {!user ? (
                        <>
                            <p className="text-sm text-text-secondary leading-relaxed">{t('cloud.signInIntro')}</p>
                            <button
                                type="button"
                                onClick={handleGoogle}
                                disabled={busy}
                                className="w-full flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium rounded-xl border border-border-color bg-primary hover:bg-secondary text-text-main transition-colors duration-150 ease-apple disabled:opacity-50"
                            >
                                <GoogleIcon className="w-5 h-5" />
                                {t('cloud.continueWithGoogle')}
                            </button>
                            <div className="flex items-center gap-3 text-xs text-text-secondary">
                                <span className="h-px flex-1 bg-border-color" />{t('cloud.or')}<span className="h-px flex-1 bg-border-color" />
                            </div>
                            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                                {mode === 'sign-up' && (
                                    <input className={inputClass} type="text" autoComplete="name" placeholder={t('cloud.namePlaceholder')} value={name} onChange={e => setName(e.target.value)} aria-label={t('cloud.namePlaceholder')} />
                                )}
                                <input className={inputClass} type="email" required autoComplete="email" placeholder={t('cloud.emailPlaceholder')} value={email} onChange={e => setEmail(e.target.value)} aria-label={t('cloud.emailPlaceholder')} />
                                <input className={inputClass} type="password" required autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'} placeholder={mode === 'sign-up' ? t('cloud.newPasswordPlaceholder') : t('cloud.passwordPlaceholder')} value={password} onChange={e => setPassword(e.target.value)} aria-label={t('cloud.passwordPlaceholder')} />
                                {formError && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{formError}</p>}
                                <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 transition-opacity duration-150 ease-apple disabled:opacity-50">
                                    {busy && <Spinner className="w-4 h-4" />}
                                    {mode === 'sign-up' ? t('cloud.signUp') : t('cloud.signIn')}
                                </button>
                            </form>
                            <p className="text-sm text-text-secondary text-center">
                                {mode === 'sign-up' ? t('cloud.haveAccount') : t('cloud.noAccount')}{' '}
                                <button type="button" className="text-accent font-medium hover:underline" onClick={() => { setMode(mode === 'sign-up' ? 'sign-in' : 'sign-up'); setFormError(null); }}>
                                    {mode === 'sign-up' ? t('cloud.signIn') : t('cloud.signUp')}
                                </button>
                            </p>
                        </>
                    ) : (
                        <>
                            <div className="flex items-center gap-3 p-3 rounded-2xl bg-secondary">
                                <UserAvatar user={user} className="w-10 h-10 text-base flex-shrink-0" />
                                <div className="min-w-0">
                                    {user.name && <p className="text-sm font-medium text-text-main truncate">{user.name}</p>}
                                    <p className="text-xs text-text-secondary truncate">{user.email}</p>
                                </div>
                            </div>

                            <div className="text-sm space-y-1">
                                <p className={`flex items-center gap-2 font-medium ${statusColor}`}>
                                    {working && <Spinner className="w-3.5 h-3.5" />}
                                    {statusText[status]}
                                </p>
                                {lastSyncedAt && <p className="text-xs text-text-secondary">{t('cloud.lastBackup', { time: formatTime(lastSyncedAt) })}</p>}
                                {status === 'error' && errorMessage && <p className="text-xs text-text-secondary break-words">{errorMessage}</p>}
                                <p className="text-xs text-text-secondary leading-relaxed pt-1">{t('cloud.autoBackupNote')}</p>
                            </div>

                            <div className="flex gap-2">
                                <button type="button" className={secondaryButton} onClick={handleBackupNow} disabled={working || status === 'conflict'}>
                                    {t('cloud.backupNow')}
                                </button>
                                <button type="button" className={secondaryButton} onClick={handleRestore} disabled={working}>
                                    {t('cloud.restoreFromCloud')}
                                </button>
                            </div>

                            <div>
                                <button type="button" onClick={toggleHistory} className="flex items-center gap-2 text-sm font-medium text-text-secondary hover:text-text-main" aria-expanded={isHistoryOpen}>
                                    <HistoryIcon className="w-4 h-4" />
                                    {t('cloud.historyTitle')}
                                </button>
                                {isHistoryOpen && (
                                    <div className="mt-2">
                                        {history === null ? (
                                            <p className="text-xs text-text-secondary">{t('common.loading')}</p>
                                        ) : history.length === 0 ? (
                                            <p className="text-xs text-text-secondary leading-relaxed">{t('cloud.historyEmpty')}</p>
                                        ) : (
                                            <ul className="space-y-1 max-h-60 overflow-y-auto">
                                                {history.map(entry => (
                                                    <li key={entry.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl hover:bg-secondary">
                                                        <div className="min-w-0">
                                                            <p className="text-sm text-text-main tabular-nums">{formatTime(entry.savedAt)}</p>
                                                            <p className="text-xs text-text-secondary truncate">
                                                                {t('cloud.noteCount', { count: entry.noteCount })}{entry.device ? ` · ${entry.device}` : ''}
                                                            </p>
                                                        </div>
                                                        <button type="button" onClick={() => handleRestoreHistory(entry)} disabled={working} className="flex-shrink-0 px-3 py-1 text-xs font-medium rounded-full bg-accent/10 text-accent hover:bg-accent/20 disabled:opacity-50">
                                                            {t('cloud.restore')}
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                        )}
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center justify-between gap-3">
                                <button type="button" onClick={() => { void onSignOut(); }} className="text-sm font-medium text-text-secondary hover:text-text-main">
                                    {t('cloud.signOut')}
                                </button>
                                {!isDeleteOpen && (
                                    <button type="button" onClick={() => { setIsDeleteOpen(true); setDeleteConfirm(''); }} className="text-sm font-medium text-text-secondary hover:text-red-500">
                                        {t('cloud.deleteAccount')}
                                    </button>
                                )}
                            </div>

                            {isDeleteOpen && (
                                <form
                                    className="space-y-3 p-4 rounded-2xl border border-red-500/40 bg-red-500/5"
                                    onSubmit={async (event) => {
                                        event.preventDefault();
                                        if (deleteConfirm.trim().toLowerCase() !== user.email.toLowerCase() || deleting) return;
                                        setDeleting(true);
                                        const ok = await onDeleteAccount();
                                        setDeleting(false);
                                        if (ok) {
                                            setIsDeleteOpen(false);
                                            onMessage(t('cloud.deleteAccountDone'), 'success');
                                        } else {
                                            onMessage(t('cloud.deleteAccountFailed'), 'warning');
                                        }
                                    }}
                                >
                                    <p className="text-sm font-semibold text-red-600 dark:text-red-400">{t('cloud.deleteAccountTitle')}</p>
                                    <p className="text-xs text-text-secondary leading-relaxed">{t('cloud.deleteAccountBody')}</p>
                                    <label className="block text-xs text-text-secondary">
                                        {t('cloud.deleteAccountTypeEmail', { email: user.email })}
                                        <input
                                            type="text"
                                            value={deleteConfirm}
                                            onChange={(event) => setDeleteConfirm(event.target.value)}
                                            className={`${inputClass} mt-1.5`}
                                            autoComplete="off"
                                            spellCheck={false}
                                            aria-label={t('cloud.deleteAccountTypeEmail', { email: user.email })}
                                        />
                                    </label>
                                    <div className="flex gap-2 justify-end">
                                        <button type="button" onClick={() => setIsDeleteOpen(false)} className="px-3.5 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary" disabled={deleting}>
                                            {t('common.cancel')}
                                        </button>
                                        <button
                                            type="submit"
                                            disabled={deleting || deleteConfirm.trim().toLowerCase() !== user.email.toLowerCase()}
                                            className="px-3.5 py-2 text-sm font-medium rounded-full bg-red-600 text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            {deleting ? t('cloud.deleteAccountWorking') : t('cloud.deleteAccountConfirm')}
                                        </button>
                                    </div>
                                </form>
                            )}
                        </>
                    )}

                    <div className="h-px bg-border-color" />
                    <BackupSection onExportBackup={onExportBackup} onImportBackup={onImportBackup} />
                </div>
            </div>
        </div>
    );
};

export default AccountModal;
