import React, { useState } from 'react';
import { CheckIcon, XIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';

// What was pressed when a key turned out to be missing.
export type KeyPurpose = 'record' | 'import' | 'files' | 'ai';

interface KeyGuideProps {
  purpose: KeyPurpose;
  geminiKey: string;
  groqKey: string;
  // The new keys; undefined for one that was there already.
  onDone: (keys: { gemini?: string; groq?: string }) => void;
  // Saves without closing: a phone may reload this page while the person
  // is away getting the other key.
  onKeep: (keys: { gemini?: string; groq?: string }) => void;
  // Recording needs both keys; a ready transcript only Gemini.
  onUseTranscript: (gemini?: string) => void;
  onClose: () => void;
}

const KeyGuide: React.FC<KeyGuideProps> = ({ purpose, geminiKey, groqKey, onDone, onKeep, onUseTranscript, onClose }) => {
  const { t } = useTranslation();
  const [gemini, setGemini] = useState('');
  const [groq, setGroq] = useState('');
  const needsGroq = purpose === 'record' || purpose === 'files';
  const services = [
    ...(needsGroq ? [{
      id: 'groq', name: 'Groq', job: t('keyGuide.groqJob'), saved: groqKey, value: groq, onChange: setGroq,
      url: 'https://console.groq.com/keys', link: t('keyGuide.getGroq'), label: t('settings.groqApiKeyLabel'),
    }] : []),
    {
      id: 'gemini', name: 'Gemini', job: t(purpose === 'ai' ? 'keyGuide.geminiAskJob' : 'keyGuide.geminiJob'), saved: geminiKey, value: gemini, onChange: setGemini,
      url: 'https://aistudio.google.com/apikey', link: t('keyGuide.getGemini'), label: t('settings.geminiApiKeyLabel'),
    },
  ];
  const isReady = services.every(service => service.saved || service.value.trim());
  const title = t(({ record: 'keyGuide.titleRecord', files: 'keyGuide.titleFiles', import: 'keyGuide.titleImport', ai: 'keyGuide.titleAi' } as const)[purpose]);
  const done = t(({ record: 'keyGuide.doneRecord', files: 'keyGuide.doneImport', import: 'keyGuide.doneImport', ai: 'keyGuide.doneAi' } as const)[purpose]);

  const typed = { gemini: gemini.trim() || undefined, groq: groq.trim() || undefined };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (isReady) onDone(typed);
  };

  return (
    <div className="modal-overlay is-sheet" onClick={onClose}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="key-guide-title" onClick={event => event.stopPropagation()}>
        <button type="button" onClick={onClose} className="absolute top-3 right-3 w-11 h-11 flex items-center justify-center rounded-full text-text-secondary hover:bg-secondary hover:text-text-main z-10" aria-label={t('common.close')}>
          <XIcon className="w-5 h-5" />
        </button>
        <form onSubmit={submit} className="modal-content-scroll">
          <h2 id="key-guide-title" className="pr-10 text-xl font-semibold text-text-main">{title}</h2>
          <p className="mt-1.5 text-sm text-text-secondary leading-relaxed">{t(needsGroq ? 'keyGuide.introBoth' : 'keyGuide.introOne')}</p>
          <ol className="mt-5 flex flex-col gap-3">
            {services.map(({ id, name, job, saved, value, onChange, url, link, label }, index) => {
              const isDone = Boolean(saved || value.trim());
              return (
                <li key={id} className={`flex gap-3 p-4 rounded-2xl border ${isDone ? 'border-border-color' : 'border-accent/70'}`}>
                  <span aria-hidden="true" className={`w-7 h-7 flex-shrink-0 flex items-center justify-center rounded-full text-sm font-semibold text-white ${isDone ? 'bg-green-600' : 'bg-accent'}`}>
                    {isDone ? <CheckIcon className="w-4 h-4" /> : index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[15px] font-semibold text-text-main leading-7">{name}</h3>
                    <p className="text-sm text-text-secondary">{job}</p>
                    {saved ? (
                      <p className="mt-0.5 text-sm text-green-700 dark:text-green-400">{t('keyGuide.connected')}</p>
                    ) : (
                      <>
                        <a href={url} onClick={() => { if (typed.gemini || typed.groq) onKeep(typed); }} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-[15px] font-medium text-accent hover:underline">{link}</a>
                        <input
                          type="password"
                          value={value}
                          onChange={event => onChange(event.target.value)}
                          placeholder={t('keyGuide.paste')}
                          aria-label={label}
                          autoComplete="off"
                          spellCheck={false}
                          className="block w-full h-11 px-3.5 bg-secondary border border-transparent rounded-xl text-sm text-text-main focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent"
                        />
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <button type="submit" disabled={!isReady} className="mt-5 w-full h-12 rounded-full bg-accent text-white text-[15px] font-semibold hover:opacity-90 disabled:opacity-40">{done}</button>
          {purpose === 'record' && (
            <button type="button" onClick={() => onUseTranscript(typed.gemini)} className="mt-1 w-full min-h-[44px] text-sm font-medium text-accent hover:underline">{t('keyGuide.haveTranscript')}</button>
          )}
        </form>
      </div>
    </div>
  );
};

export default KeyGuide;
