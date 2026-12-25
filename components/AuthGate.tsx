import React, { useCallback, useEffect, useRef, useState } from 'react';
import App from '../App';
import { LogoIcon } from './icons';
import SignInForm from './SignInForm';
import Spinner from './Spinner';
import UpdateAvailablePill from './UpdateAvailablePill';
import { useTranslation } from '../contexts/LanguageContext';
import { deviceDataOwner } from '../hooks/useCloudSync';
import { usePwaUpdate } from '../hooks/usePwaUpdate';
import { useTheme } from '../hooks/useTheme';
import { CloudUser, getCurrentUser, hasSignedInBefore, signOut } from '../services/cloudSync';
import {
    clearDeviceData, followSignOutInOtherTabs, hasUnownedNotes, readDeviceUser, SignInNotice, takeSignInNotice, writeDeviceUser,
} from '../services/localData';

type GateState =
    | { step: 'app'; user: CloudUser }
    | { step: 'checking' }
    | { step: 'offline' }
    | { step: 'form' }
    // Signed in, but the notes on this device belong to another account.
    | { step: 'other-account'; user: CloudUser };

const initialState = (): GateState => {
    const user = readDeviceUser();
    if (user) return { step: 'app', user };
    // Back from Google, or signed in before the account was kept here.
    return hasSignedInBefore() ? { step: 'checking' } : { step: 'form' };
};

const primaryButton = 'w-full px-4 py-2.5 text-sm font-medium rounded-xl bg-accent text-white hover:opacity-90 disabled:opacity-50';
const secondaryButton = 'w-full px-4 py-2.5 text-sm font-medium rounded-xl bg-secondary text-text-main hover:bg-border-color/60 disabled:opacity-50';

// Shows the app only to someone signed in. A device that has signed in goes
// straight to its notes, offline too; the app itself then confirms the
// session and comes back here if it has ended.
const AuthGate: React.FC = () => {
    const { t } = useTranslation();
    const { theme } = useTheme();
    const [state, setState] = useState<GateState>(initialState);
    const [notice] = useState<SignInNotice | null>(takeSignInNotice);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const pwaUpdate = usePwaUpdate();

    useEffect(() => followSignOutInOtherTabs(), []);

    const enter = useCallback((user: CloudUser) => {
        const owner = deviceDataOwner();
        if (owner && owner !== user.id) {
            setState({ step: 'other-account', user });
            return;
        }
        writeDeviceUser(user);
        setState({ step: 'app', user });
    }, []);

    const check = useCallback(async () => {
        setState({ step: 'checking' });
        try {
            const user = await getCurrentUser();
            if (user) enter(user);
            else setState({ step: 'form' });
        } catch (error) {
            console.error('Failed to read the session:', error);
            setState({ step: 'offline' });
        }
    }, [enter]);

    const startedRef = useRef(false);
    useEffect(() => {
        if (startedRef.current) return;
        startedRef.current = true;
        if (state.step === 'checking') void check();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        if (state.step !== 'offline') return;
        const retry = () => { void check(); };
        window.addEventListener('online', retry);
        return () => window.removeEventListener('online', retry);
    }, [state.step, check]);

    // The app sets its own theme class; this page has to do it itself.
    useEffect(() => {
        if (state.step === 'app') return;
        document.body.classList.remove('light', 'dark');
        document.body.classList.add(theme);
    }, [state.step, theme]);

    // A new version is applied right away while the sign-in page is untouched:
    // there is nothing to lose, and someone who never signs in would otherwise
    // stay on the old one. Once they've begun, it's offered as in the app.
    const touchedRef = useRef(false);
    useEffect(() => {
        const touch = () => { touchedRef.current = true; };
        const events = ['pointerdown', 'keydown', 'input'];
        events.forEach(name => window.addEventListener(name, touch, { capture: true }));
        return () => events.forEach(name => window.removeEventListener(name, touch, { capture: true }));
    }, []);
    const { updateAvailable, updating, applyUpdate } = pwaUpdate;
    useEffect(() => {
        const untouched = state.step === 'form' && !notice && !touchedRef.current;
        if (updateAvailable && !updating && untouched) applyUpdate();
    }, [updateAvailable, updating, applyUpdate, state.step, notice]);

    if (state.step === 'app') return <App signedInUser={state.user} pwaUpdate={pwaUpdate} />;

    const replaceOtherAccount = async (user: CloudUser) => {
        setBusy(true);
        try {
            await clearDeviceData();
            writeDeviceUser(user);
        } catch (error) {
            console.error('Clearing this device failed:', error);
        }
        // Starts afresh; if clearing failed, this page asks again.
        window.location.reload();
    };
    const useAnotherAccount = async () => {
        setBusy(true);
        setFailed(false);
        try {
            await signOut();
            setState({ step: 'form' });
        } catch (error) {
            console.error('Sign-out failed:', error);
            setFailed(true);
        } finally {
            setBusy(false);
        }
    };

    return (
        <main className="min-h-screen flex items-center justify-center bg-primary px-5 py-10 font-sans">
            <div className="w-full max-w-sm flex flex-col gap-4">
                <div className="flex flex-col items-center gap-3 text-center mb-2">
                    <div className="w-12 h-12 logo-tile">
                        <LogoIcon className="w-full h-full" />
                    </div>
                    <h1 className="wordmark text-2xl tracking-tight">
                        <span className="text-text-main">MindMap</span><span className="text-accent">Note</span>
                    </h1>
                    {state.step === 'form' && <p className="text-sm text-text-secondary leading-relaxed">{t('gate.intro')}</p>}
                </div>

                {state.step === 'checking' && (
                    <p className="flex items-center justify-center gap-2 text-sm text-text-secondary" role="status">
                        <Spinner className="w-4 h-4" />{t('gate.checking')}
                    </p>
                )}
                {state.step === 'offline' && (
                    <>
                        <p className="text-sm text-text-main text-center leading-relaxed" role="alert">{t('gate.offline')}</p>
                        <button type="button" className={primaryButton} onClick={() => { void check(); }}>{t('gate.retry')}</button>
                    </>
                )}
                {state.step === 'form' && (
                    <>
                        {notice && <p className="text-sm text-text-main text-center px-4 py-2.5 rounded-xl bg-secondary" role="status">{t(`gate.${notice}`)}</p>}
                        {!notice && hasUnownedNotes() && <p className="text-sm text-text-main text-center px-4 py-2.5 rounded-xl bg-secondary">{t('gate.existingNotes')}</p>}
                        <SignInForm onSignedIn={enter} />
                        <p className="text-xs text-text-secondary text-center leading-relaxed">
                            {t('gate.agree')}<br />
                            <a href="/terms.html" className="underline hover:text-text-main">{t('gate.terms')}</a>
                            {' · '}
                            <a href="/privacy.html" className="underline hover:text-text-main">{t('gate.privacy')}</a>
                        </p>
                    </>
                )}
                {state.step === 'other-account' && (
                    <>
                        <h2 className="text-lg font-semibold text-text-main">{t('gate.otherAccountTitle')}</h2>
                        <p className="text-sm text-text-secondary leading-relaxed">{t('gate.otherAccountBody', { email: state.user.email })}</p>
                        {failed && <p className="text-sm text-amber-600 dark:text-amber-400" role="alert">{t('cloud.signOutFailed')}</p>}
                        <button type="button" className={primaryButton} disabled={busy} onClick={() => { void useAnotherAccount(); }}>{t('gate.useAnotherAccount')}</button>
                        <button type="button" className={`${secondaryButton} !text-red-600 dark:!text-red-400`} disabled={busy} onClick={() => { void replaceOtherAccount(state.user); }}>{t('gate.clearAndContinue')}</button>
                    </>
                )}
            </div>
            {updateAvailable && state.step !== 'checking' && <UpdateAvailablePill updating={updating} onClick={applyUpdate} />}
        </main>
    );
};

export default AuthGate;
