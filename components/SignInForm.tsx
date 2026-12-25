import React, { useState } from 'react';
import { GoogleIcon } from './icons';
import PasswordReset from './PasswordReset';
import Spinner from './Spinner';
import VerifyEmail from './VerifyEmail';
import { inputClass } from './AccountModal';
import { useTranslation } from '../contexts/LanguageContext';
import { CloudUser, describeAuthError, isUnverifiedEmail, sendVerifyCode, signInWithEmail, signInWithGoogle, signUpWithEmail } from '../services/cloudSync';

// Sign in or create an account, with Google or an email and password.
const SignInForm: React.FC<{ onSignedIn: (user: CloudUser) => void | Promise<void> }> = ({ onSignedIn }) => {
    const { t } = useTranslation();
    const [mode, setMode] = useState<'sign-in' | 'sign-up' | 'reset' | 'verify'>('sign-in');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [name, setName] = useState('');
    const [formError, setFormError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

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
            if (!signedIn && mode === 'sign-up') {
                setMode('verify');
                return;
            }
            if (!signedIn) throw new Error(t('cloud.errorNoSession'));
            setPassword('');
            await onSignedIn(signedIn);
        } catch (error) {
            if (isUnverifiedEmail(error)) {
                // Signed up earlier without entering the code.
                sendVerifyCode(email.trim()).catch(reason => console.warn('Sending the code failed:', reason));
                setMode('verify');
            } else {
                setFormError(describeAuthError(error));
            }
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

    if (mode === 'verify') {
        return <VerifyEmail email={email.trim()} password={password} onSignedIn={onSignedIn} onBack={() => setMode('sign-in')} />;
    }
    if (mode === 'reset') {
        return <PasswordReset initialEmail={email} onSignedIn={onSignedIn} onBack={() => { setMode('sign-in'); setFormError(null); }} />;
    }

    return (
        <>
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
                {mode === 'sign-in' && (
                    <button type="button" className="self-end -my-1 py-1 text-sm text-accent hover:underline" onClick={() => setMode('reset')}>{t('reset.link')}</button>
                )}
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
    );
};

export default SignInForm;
