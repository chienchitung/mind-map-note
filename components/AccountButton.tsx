import React, { useEffect, useRef, useState } from 'react';
import { CloudIcon, SettingsIcon, SunIcon, MoonIcon, HelpIcon } from './icons';
import UserAvatar from './UserAvatar';
import { useTranslation } from '../contexts/LanguageContext';
import type { CloudUser } from '../services/cloudSync';
import type { CloudStatus } from '../hooks/useCloudSync';

interface AccountButtonProps {
  user: CloudUser;
  status: CloudStatus;
  onOpenAccount: () => void;
  onSignOut: () => void;
  onOpenSettings: () => void;
  onShowHelp: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

// The header's account entry and app menu: the account's avatar (with a
// sync-status dot) opens the account and its sync status, account & backup,
// settings, the theme, help, and sign-out.
const AccountButton: React.FC<AccountButtonProps> = ({
  user, status, onOpenAccount, onSignOut, onOpenSettings, onShowHelp, theme, onToggleTheme,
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
  const statusText: Record<CloudStatus, string> = {
    checking: t('cloud.statusChecking'),
    synced: t('cloud.statusSynced'),
    pending: t('cloud.statusPending'),
    syncing: t('cloud.statusSyncing'),
    conflict: t('cloud.statusConflict'),
    error: t('cloud.statusError'),
  };
  const menuItemClass = 'w-full flex items-center gap-3 px-3 py-2 text-sm text-left rounded-xl transition-colors duration-150 ease-apple text-text-secondary hover:bg-secondary hover:text-text-main';
  const run = (action: () => void) => () => { setIsMenuOpen(false); action(); };
  const toggleMenu = () => setIsMenuOpen(open => !open);

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={toggleMenu}
        className="ml-1 max-md:ml-0 w-8 h-8 max-md:w-11 max-md:h-11 flex items-center justify-center rounded-full text-sm transition-transform duration-150 ease-apple active:scale-90"
        title={user.email}
        aria-label={t('header.account')}
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
      >
        <span className="relative w-8 h-8">
          <UserAvatar user={user} className="w-8 h-8" />
          <span aria-hidden="true" className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-primary ${dotClass}`} />
        </span>
      </button>
      {isMenuOpen && (
        <div role="menu" className="absolute top-full right-0 mt-2 w-64 glass-surface-solid border border-border-color/70 rounded-2xl shadow-apple-md z-40 p-1.5">
          <div className="px-3 py-2">
            {user.name && <p className="text-sm font-medium text-text-main truncate">{user.name}</p>}
            <p className="text-xs text-text-secondary truncate">{user.email}</p>
            <p className="text-xs text-text-secondary mt-1.5 flex items-center gap-1.5">
              <span aria-hidden="true" className={`w-2 h-2 rounded-full flex-shrink-0 ${dotClass}`} />
              {statusText[status]}
            </p>
          </div>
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
          <div className="h-px bg-border-color my-1" />
          <button role="menuitem" className={`${menuItemClass} hover:!text-red-500`} onClick={run(() => { onSignOut(); })}>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
            </svg>
            {t('cloud.signOut')}
          </button>
        </div>
      )}
    </div>
  );
};

export default AccountButton;
