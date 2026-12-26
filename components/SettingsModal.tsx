import React, { useState, useEffect } from 'react';
import { XIcon, KeyIcon, SettingsIcon } from './icons';
import { useTranslation } from '../contexts/LanguageContext';
import type { ThemeChoice } from '../hooks/useTheme';
import type { TranscriptionLanguage } from '../utils/transcriptionLanguage';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  themeChoice: ThemeChoice;
  onThemeChange: (choice: ThemeChoice) => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  groqApiKey: string;
  onSaveGroqApiKey: (key: string) => void;
  transcriptionLanguage: TranscriptionLanguage;
  onSaveTranscriptionLanguage: (language: TranscriptionLanguage) => void;
}

interface SegmentedChoiceProps<T extends string> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: [T, string][];
}

const SegmentedChoice = <T extends string>({ label, value, onChange, options }: SegmentedChoiceProps<T>) => (
  <div role="group" aria-label={label} className="flex rounded-full bg-secondary p-1 w-fit">
    {options.map(([option, text]) => (
      <button
        key={option}
        type="button"
        onClick={() => onChange(option)}
        aria-pressed={value === option}
        className={`px-4 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
          value === option ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
        }`}
      >
        {text}
      </button>
    ))}
  </div>
);

// What's shown of a saved key: enough to tell which one it is, not to use it.
const maskedKey = (key: string): string => '•'.repeat(12) + (key.length >= 12 ? key.slice(-4) : '');

interface ApiKeyFieldProps {
  id: string;
  label: string;
  savedKey: string;
  // The new key being typed; null while the saved one is kept.
  draft: string | null;
  onDraftChange: (draft: string | null) => void;
  onClear: () => void;
  getKeyUrl: string;
  getKeyLabel: string;
}

const ApiKeyField: React.FC<ApiKeyFieldProps> = ({ id, label, savedKey, draft, onDraftChange, onClear, getKeyUrl, getKeyLabel }) => {
  const { t } = useTranslation();
  const isKept = Boolean(savedKey) && draft === null;
  const fieldClass = 'min-w-0 flex-grow px-3.5 py-2.5 bg-secondary border border-transparent rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-accent/50 focus:border-accent transition-colors duration-150 ease-apple';
  return (
    <>
      <label htmlFor={id} className="block text-sm font-medium text-text-main mb-1.5">{label}</label>
      <div className="flex items-center gap-2 mb-2">
        {isKept ? (
          <input key="saved" id={id} type="text" readOnly value={maskedKey(savedKey)} className={`${fieldClass} text-text-secondary`} />
        ) : (
          <input
            key="new"
            id={id}
            type="password"
            value={draft ?? ''}
            onChange={(e) => onDraftChange(e.target.value)}
            placeholder={t('settings.apiKeyPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            autoFocus={Boolean(savedKey)}
            className={`${fieldClass} text-text-main`}
          />
        )}
        {savedKey && (
          <button
            type="button"
            onClick={() => onDraftChange(isKept ? '' : null)}
            className="px-3 py-2.5 text-xs font-medium rounded-xl bg-secondary hover:bg-border-color/60 text-text-secondary transition-colors duration-150 ease-apple flex-shrink-0"
          >
            {isKept ? t('settings.replaceKey') : t('settings.keepKey')}
          </button>
        )}
      </div>

      <a href={getKeyUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-accent hover:underline">
        {getKeyLabel}
      </a>

      <div className="mt-3">
        <button
          type="button"
          onClick={onClear}
          disabled={!savedKey}
          className="text-sm text-red-500 hover:text-red-400 disabled:text-text-secondary/40 disabled:cursor-not-allowed transition-colors duration-150 ease-apple"
        >
          {t('settings.clearKey')}
        </button>
      </div>
    </>
  );
};

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  themeChoice,
  onThemeChange,
  apiKey,
  onSaveApiKey,
  groqApiKey,
  onSaveGroqApiKey,
  transcriptionLanguage,
  onSaveTranscriptionLanguage,
}) => {
  const { languageChoice, setLanguageChoice, t } = useTranslation();
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [draftGroqKey, setDraftGroqKey] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraftKey(null);
      setDraftGroqKey(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    // Left empty: the saved key stays. Only the clear button removes one.
    if (draftKey?.trim()) onSaveApiKey(draftKey.trim());
    if (draftGroqKey?.trim()) onSaveGroqApiKey(draftGroqKey.trim());
    onClose();
  };

  const handleClear = () => {
    setDraftKey(null);
    onSaveApiKey('');
  };

  const handleClearGroq = () => {
    setDraftGroqKey(null);
    onSaveGroqApiKey('');
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" role="dialog" aria-modal="true" aria-labelledby="settings-modal-title" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute top-4 right-4 p-1.5 rounded-full text-text-secondary hover:bg-secondary hover:text-text-main transition-colors duration-150 ease-apple z-10" title={t('common.closeEsc')} aria-label={t('common.close')}>
          <XIcon className="w-5 h-5" />
        </button>

        <div className="modal-content-scroll">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-full bg-accent/10 text-accent flex items-center justify-center flex-shrink-0">
            <SettingsIcon className="w-5 h-5" />
          </div>
          <h2 id="settings-modal-title" className="text-xl font-semibold text-text-main">{t('settings.title')}</h2>
        </div>

        <section>
          <h3 className="text-sm font-semibold text-text-main mb-2">{t('settings.language')}</h3>
          <p className="text-sm text-text-secondary mb-3 leading-relaxed">{t('settings.languageDescription')}</p>
          <SegmentedChoice
            label={t('settings.language')}
            value={languageChoice}
            onChange={setLanguageChoice}
            options={[['auto', t('settings.auto')], ['zh', t('settings.languageZh')], ['en', t('settings.languageEn')]]}
          />
        </section>

        <div className="h-px bg-border-color my-6"></div>

        <section>
          <h3 className="text-sm font-semibold text-text-main mb-2">{t('settings.theme')}</h3>
          <p className="text-sm text-text-secondary mb-3 leading-relaxed">{t('settings.themeDescription')}</p>
          <SegmentedChoice
            label={t('settings.theme')}
            value={themeChoice}
            onChange={onThemeChange}
            options={[['auto', t('settings.auto')], ['light', t('settings.themeLight')], ['dark', t('settings.themeDark')]]}
          />
        </section>

        <div className="h-px bg-border-color my-6"></div>

        <section>
          <div className="flex items-center gap-2 mb-2">
            <KeyIcon className="w-4 h-4 text-accent" />
            <h3 className="text-sm font-semibold text-text-main">{t('settings.aiPartnerSectionTitle')}</h3>
          </div>

          <p className="text-sm text-text-secondary mb-4 leading-relaxed">{t('settings.aiPartnerDescription')}</p>

          <ApiKeyField
            id="gemini-api-key"
            label={t('settings.geminiApiKeyLabel')}
            savedKey={apiKey}
            draft={draftKey}
            onDraftChange={setDraftKey}
            onClear={handleClear}
            getKeyUrl="https://aistudio.google.com/apikey"
            getKeyLabel={t('settings.getGeminiKey')}
          />
        </section>

        <div className="h-px bg-border-color my-6"></div>

        <section>
          <div className="flex items-center gap-2 mb-2">
            <KeyIcon className="w-4 h-4 text-accent" />
            <h3 className="text-sm font-semibold text-text-main">{t('settings.voiceNoteSectionTitle')}</h3>
          </div>

          <p className="text-sm text-text-secondary mb-4 leading-relaxed">{t('settings.voiceNoteDescription')}</p>

          <ApiKeyField
            id="groq-api-key"
            label={t('settings.groqApiKeyLabel')}
            savedKey={groqApiKey}
            draft={draftGroqKey}
            onDraftChange={setDraftGroqKey}
            onClear={handleClearGroq}
            getKeyUrl="https://console.groq.com/keys"
            getKeyLabel={t('settings.getGroqKey')}
          />

          <div className="mt-5">
            <h4 className="text-sm font-medium text-text-main mb-1.5">{t('settings.transcriptionLanguage')}</h4>
            <p className="text-sm text-text-secondary mb-3 leading-relaxed">{t('settings.transcriptionLanguageDescription')}</p>
            <div className="flex rounded-full bg-secondary p-1 w-fit">
              {(['auto', 'zh', 'en'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => onSaveTranscriptionLanguage(option)}
                  aria-pressed={transcriptionLanguage === option}
                  className={`px-4 py-1.5 text-sm font-medium rounded-full transition-all duration-150 ease-apple ${
                    transcriptionLanguage === option ? 'bg-accent text-white shadow-apple-xs' : 'text-text-secondary hover:text-text-main'
                  }`}
                >
                  {option === 'auto' ? t('settings.transcriptionLanguageAuto') : option === 'zh' ? t('settings.languageZh') : t('settings.languageEn')}
                </button>
              ))}
            </div>
          </div>
        </section>

        <div className="flex items-center justify-end gap-2 mt-6">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-full text-text-secondary hover:bg-secondary transition-all duration-150 ease-apple active:scale-95"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-4 py-2 text-sm font-medium rounded-full bg-accent text-white hover:opacity-90 transition-all duration-150 ease-apple active:scale-95"
          >
            {t('common.save')}
          </button>
        </div>
        </div>
      </div>
    </div>
  );
};

export default SettingsModal;
