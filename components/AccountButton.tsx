import React, { useEffect, useRef, useState } from 'react';
import { CloudIcon, UserIcon, SettingsIcon, SunIcon, MoonIcon, HelpIcon, MoreIcon } from './icons';
import Spinner from './Spinner';
import { useTranslation } from '../contexts/LanguageContext';
import type { CloudUser } from '../services/cloudSync';
import type { CloudStatus } from '../hooks/useCloudSync';

interface AccountButtonProps {
  user: CloudUser | null;
  status: CloudStatus;
  onOpenAccount: () => void;
  onSignOut: () => Promise<void>;
  onOpenSettings: () => void;
  onShowHelp: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  compact: boolean;
}

// The header's account entry and app menu. Signed in: the account's avatar
// (with a sync-status dot). Signed out: a labelled "Sign in" button next to
// a "⋯" button (on phones, one person icon). Either opens the same menu:
// the account and its sync status (or a sign-in item), account & backup,
// settings, the theme, help, and sign-out.
const AccountButton: React.FC<AccountButtonProps> = ({
  user, status, onOpenAccount, onSignOut, onOpenSettings, onShowHelp, theme, onToggleTheme, compact,
}) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) setIsMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsMenuOpen(false); };
    document.addEventListener('mousedown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  const dotClass = status === 'synced' ? 'bg-green-500'
    : status === 'error' || status === 'conflict' ? 'bg-amber-500'
    : 'bg-accent animate-pulse';
  const statusText: Partial<Record<CloudStatus, string>> = {
    checking: t('cloud.statusChecking'),
    synced: t('cloud.statusSynced'),
    pending: t('cloud.statusPending'),
    syncing: t('cloud.statusSyncing'),
    conflict: t('cloud.statusConflict'),
    error: t('cloud.statusError'),
  };
  const menuItemClass = 'w-full flex items-center gap-3 px-3 py-2 text-sm text-left rounded-xl transition-colors duration-150 ease-apple text-text-secondary hover:bg-secondary hover:text-text-main';
  const iconButtonClass = 'p-2 rounded-full transition-all duration-150 ease-apple active:scale-90 hover:bg-secondary text-text-secondary';
  const run = (action: () => void) => () => { setIsMenuOpen(false); action(); };
  const toggleMenu = () => setIsMenuOpen(open => !open);

  let trigger: React.ReactNode;
  if (user) {
    trigger = (
      <button
        onClick={toggleMenu}
        className="relative ml-1 w-8 h-8 rounded-full bg-accent text-white text-sm font-semibold flex items-center justify-center transition-transform duration-150 ease-apple active:scale-90"
        title={user.email}
        aria-label={t('header.account')}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
      >
        {(user.name || user.email).slice(0, 1).toUpperCase()}
        <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-primary ${dotClass}`} />
      </button>
    );
  } else if (compact) {
    trigger = (
      <button onClick={toggleMenu} className={iconButtonClass} title={t('header.appMenu')} aria-label={t('header.appMenu')} aria-haspopup="menu" aria-expanded={isMenuOpen}>
        {status === 'checking' ? <Spinner className="w-5 h-5" /> : <UserIcon className="w-5 h-5" />}
      </button>
    );
  } else {
    trigger = (
      <div className="flex items-center gap-1">
        <button onClick={toggleMenu} className={iconButtonClass} title={t('header.appMenu')} aria-label={t('header.appMenu')} aria-haspopup="menu" aria-expanded={isMenuOpen}>
          <MoreIcon className="w-5 h-5" />
        </button>
        {status === 'checking' ? (
          // A session check at startup: a placeholder rather than flashing "Sign in".
          <span className="w-8 h-8 flex items-center justify-center text-text-secondary" aria-label={t('cloud.statusChecking')}>
            <Spinner className="w-4 h-4" />
          </span>
        ) : (
          <button onClick={onOpenAccount} className="flex items-center gap-1.5 pl-2.5 pr-3.5 py-1.5 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90 transition-all duration-150 ease-apple active:scale-95" title={t('cloud.signInHint')}>
            <UserIcon className="w-4 h-4" />
            {t('cloud.signIn')}
          </button>
        )}
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      {trigger}
      {isMenuOpen && (
        <div role="menu" className="absolute top-full right-0 mt-2 w-64 glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md z-40 p-1.5">
          {user ? (
            <div className="px-3 py-2">
              {user.name && <p className="text-sm font-medium text-text-main truncate">{user.name}</p>}
              <p className="text-xs text-text-secondary truncate">{user.email}</p>
              <p className="text-xs text-text-secondary mt-1.5 flex items-center gap-1.5">
                <span aria-hidden="true" className={`w-2 h-2 rounded-full flex-shrink-0 ${dotClass}`} />
                {statusText[status]}
              </p>
            </div>
          ) : (
            <button role="menuitem" className={`${menuItemClass} !text-accent font-medium`} onClick={run(onOpenAccount)}>
              <UserIcon className="w-5 h-5" />
              {t('cloud.signIn')}
            </button>
          )}
          <div className="h-px bg-border-color my-1" />
          <button role="menuitem" className={menuItemClass} onClick={run(onOpenAccount)}>
            <CloudIcon className="w-5 h-5" />
            {t('header.accountAndBackup')}
          </button>
          <button role="menuitem" className={menuItemClass} onClick={run(onOpenSettings)}>
            <SettingsIcon className="w-5 h-5" />
            {t('header.settings')}
          </button>
          <button role="menuitem" className={menuItemClass} onClick={run(onToggleTheme)}>
            {theme === 'dark' ? <SunIcon className="w-5 h-5" /> : <MoonIcon className="w-5 h-5" />}
            {theme === 'dark' ? t('header.lightMode') : t('header.darkMode')}
          </button>
          <button role="menuitem" className={menuItemClass} onClick={run(onShowHelp)}>
            <HelpIcon className="w-5 h-5" />
            <span className="flex-1">{t('header.helpAndShortcuts')}</span>
            <kbd className="text-xs text-text-secondary/70">?</kbd>
          </button>
          {user && (
            <>
              <div className="h-px bg-border-color my-1" />
              <button role="menuitem" className={`${menuItemClass} hover:!text-red-500`} onClick={run(() => { void onSignOut(); })}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
                </svg>
                {t('cloud.signOut')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default AccountButton;
