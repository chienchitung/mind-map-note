import React, { useState } from 'react';
import Spinner from './Spinner';
import { inputClass } from './AccountModal';
import { useTranslation } from '../contexts/LanguageContext';
import { CloudUser, describeAuthError, sendVerifyCode, verifyEmail } from '../services/cloudSync';

interface VerifyEmailProps {
    email: string;
    password: string;
    onSignedIn: (user: CloudUser) => void | Promise<void>;
    onBack: () => void;
}

// After signing up: the code from the email confirms the address, and signs in.
const VerifyEmail: React.FC<VerifyEmailProps> = ({ email, password, onSignedIn, onBack }) => {
    const { t } = useTranslation();
    const [code, setCode] = useState('');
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
            setFormError(describeAuthError(error, 'cloud.errorVerify'));
        } finally {
            setBusy(false);
        }
    };
    const handleSubmit = (event: React.FormEvent) => {
        event.preventDefault();
        void run(async () => {
            const user = await verifyEmail(email, code.trim(), password);
            if (!user) throw new Error(t('cloud.errorNoSession'));
            await onSignedIn(user);
        });
    };

    const linkClass = 'text-accent font-medium hover:underline disabled:opacity-50';
    return (
        <>
            <h2 className="text-lg font-semibold text-text-main text-center">{t('verify.title')}</h2>
            <p className="text-sm text-text-secondary text-center leading-relaxed">{t('verify.codeSent', { email })}</p>
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                <input className={inputClass} type="text" inputMode="numeric" autoComplete="one-time-code" required autoFocus placeholder={t('reset.codePlaceholder')} value={code} onChange={e => setCode(e.target.value)} aria-label={t('reset.codePlaceholder')} />
                {formError && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{formError}</p>}
                {resent && <p className="text-sm text-text-secondary" role="status">{t('reset.resent')}</p>}
                <button type="submit" disabled={busy} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 transition-opacity duration-150 ease-apple disabled:opacity-50">
                    {busy && <Spinner className="w-4 h-4" />}
                    {t('verify.confirm')}
                </button>
            </form>
            <p className="flex justify-center gap-5 text-sm">
                <button type="button" className={linkClass} disabled={busy} onClick={() => { void run(async () => { await sendVerifyCode(email); setCode(''); setResent(true); }); }}>{t('reset.resend')}</button>
                <button type="button" className={linkClass} disabled={busy} onClick={onBack}>{t('reset.back')}</button>
            </p>
        </>
    );
};

export default VerifyEmail;
