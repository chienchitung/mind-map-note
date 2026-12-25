import React, { useState } from 'react';
import Spinner from './Spinner';
import { inputClass } from './AccountModal';
import { useTranslation } from '../contexts/LanguageContext';
import { CloudUser, describeAuthError, resetPassword, sendResetCode, signInWithEmail } from '../services/cloudSync';

interface PasswordResetProps {
    initialEmail: string;
    onSignedIn: (user: CloudUser) => void | Promise<void>;
    onBack: () => void;
}

// Forgotten password: a code sent by email, then a new password, then
// straight in. A code rather than a link, so it also works in the
// installed app, where a link would open in the browser instead.
const PasswordReset: React.FC<PasswordResetProps> = ({ initialEmail, onSignedIn, onBack }) => {
    const { t } = useTranslation();
    const [email, setEmail] = useState(initialEmail);
    const [codeSent, setCodeSent] = useState(false);
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [resent, setResent] = useState(false);
    const [busy, setBusy] = useState(false);

    const run = async (work: () => Promise<void>) => {
        setFormError(null);
        setResent(false);
        setBusy(true);
        try {
            await work();
        } catch (error) {
            setFormError(describeAuthError(error, 'cloud.errorReset'));
        } finally {
            setBusy(false);
        }
    };

    const handleSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        if (!codeSent) {
            void run(async () => {
                await sendResetCode(email.trim());
                setCodeSent(true);
            });
            return;
        }
        if (password.length < 8) {
            setFormError(t('cloud.errorWeakPassword'));
            return;
        }
        void run(async () => {
            await resetPassword(email.trim(), code.trim(), password);
            const user = await signInWithEmail(email.trim(), password);
            if (!user) throw new Error(t('cloud.errorNoSession'));
            await onSignedIn(user);
        });
    };

    const linkClass = 'text-accent font-medium hover:underline disabled:opacity-50';
    return (
        <>
            <h2 className="text-lg font-semibold text-text-main text-center">{t('reset.title')}</h2>
            <p className="text-sm text-text-secondary text-center leading-relaxed">
                {codeSent ? t('reset.codeSent', { email: email.trim() }) : t('reset.intro')}
            </p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                {/* Stays in the form for password managers, which save the new password under it. */}
                <input className={`${inputClass} ${codeSent ? 'hidden' : ''}`} type="email" required autoComplete="username" placeholder={t('cloud.emailPlaceholder')} value={email} onChange={e => setEmail(e.target.value)} aria-label={t('cloud.emailPlaceholder')} />
                {codeSent && (
                    <>
                        <input className={inputClass} type="text" inputMode="numeric" autoComplete="one-time-code" required autoFocus placeholder={t('reset.codePlaceholder')} value={code} onChange={e => setCode(e.target.value)} aria-label={t('reset.codePlaceholder')} />
                        <input className={inputClass} type="password" autoComplete="new-password" required placeholder={t('reset.newPassword')} value={password} onChange={e => setPassword(e.target.value)} aria-label={t('reset.newPassword')} />
                    </>
                )}
                {formError && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{formError}</p>}
                {resent && <p className="text-sm text-text-secondary" role="status">{t('reset.resent')}</p>}
                <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 transition-opacity duration-150 ease-apple disabled:opacity-50">
                    {busy && <Spinner className="w-4 h-4" />}
                    {codeSent ? t('reset.save') : t('reset.sendCode')}
                </button>
            </form>
            <p className="flex justify-center gap-5 text-sm">
                {codeSent && (
                    <button type="button" className={linkClass} disabled={busy} onClick={() => { void run(async () => { await sendResetCode(email.trim()); setCode(''); setResent(true); }); }}>
                        {t('reset.resend')}
                    </button>
                )}
                <button type="button" className={linkClass} disabled={busy} onClick={onBack}>{t('reset.back')}</button>
            </p>
        </>
    );
};

export default PasswordReset;
