import React, { useEffect, useMemo, useRef, useState } from 'react';
import { languageLabel, normalizeLanguage, searchLanguages } from '../utils/codeHighlight';
import { useTranslation } from '../contexts/LanguageContext';

interface CodeLanguagePickerProps {
  language: string;
  disabled: boolean;
  onChange: (language: string | null) => void;
}

// A code block's language button: opens a short list with a search box
// (type "py", "js", "c#"…), arrow keys to move, Enter to pick, Esc to close.
const CodeLanguagePicker: React.FC<CodeLanguagePickerProps> = ({ language, disabled, onChange }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const current = normalizeLanguage(language) ?? '';
  const label = language ? languageLabel(language) : t('code.plainText');
  const options = useMemo(() => {
    const found = searchLanguages(query);
    const plain = { value: '', label: t('code.plainText') };
    if (!query.trim()) return [plain, ...found];
    return plain.label.toLowerCase().includes(query.trim().toLowerCase()) || 'plain text'.includes(query.trim().toLowerCase())
      ? [...found, plain] : found;
  }, [query, t]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    const index = Math.max(0, [{ value: '' }, ...searchLanguages('')].findIndex(o => o.value === current));
    setActive(index);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView({ block: 'center' });
    });
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [isOpen, current]);

  useEffect(() => { setActive(0); }, [query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (value: string) => {
    onChange(value || null);
    setIsOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(i => Math.min(options.length - 1, i + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(i => Math.max(0, i - 1)); }
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); if (options[active]) pick(options[active].value); }
    else if (event.key === 'Escape') { event.preventDefault(); setIsOpen(false); }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="code-block-language"
        disabled={disabled}
        onClick={() => setIsOpen(open => !open)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${t('code.language')}: ${label}`}
      >
        {label}
      </button>
      {isOpen && (
        <div className="code-language-menu" onKeyDown={onKeyDown}>
          <input
            ref={inputRef}
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={t('code.searchLanguage')}
            aria-label={t('code.searchLanguage')}
            className="code-language-search"
          />
          <ul ref={listRef} role="listbox" className="code-language-list">
            {options.length === 0 && <li className="code-language-empty">{t('code.noLanguage')}</li>}
            {options.map((option, index) => (
              <li
                key={option.value || 'plain'}
                role="option"
                aria-selected={option.value === current}
                data-index={index}
                onMouseMove={() => setActive(index)}
                onMouseDown={event => { event.preventDefault(); pick(option.value); }}
                className={`code-language-option${index === active ? ' is-active' : ''}${option.value === current ? ' is-current' : ''}`}
              >
                {option.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default CodeLanguagePicker;
