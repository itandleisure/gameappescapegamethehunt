'use client';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/language';

/**
 * Iconen die bij het spel passen, per thema in een eigen rij: hunters en
 * gepakt worden, ontsnappen en geluk, tijd en spanning, berichten, en het spel
 * zelf. De spelleider kiest er een met één klik; een eigen emoji typen kan ook.
 */
export const GAME_ICON_GROUPS: readonly (readonly string[])[] = [
  // Hunters, gepakt
  ['🚨', '🚓', '👮', '🕵️', '🎯', '🔦', '👁️', '🐺', '🦅', '🪤', '⛓️', '🔒', '🚫', '💀'],
  // Ontsnapt, geluk
  ['🍀', '🏃', '💨', '😅', '😮‍💨', '🙌', '🎉', '🥳', '🛡️', '✨', '🌟', '🍾', '🎲', '🐇'],
  // Tijd en spanning
  ['⏳', '⌛', '⏰', '⏱️', '🔥', '⚡', '💣', '😱', '⚠️', '❗'],
  // Berichten
  ['📣', '📢', '📞', '📡', '📻', '📰', '💬', '❓', '💡', '👀'],
  // Het spel
  ['🗺️', '📍', '🧭', '🔑', '🗝️', '🧩', '🔐', '💰', '💎', '🏆', '🥇', '🏁', '🚁', '🎒', '🔋', '📸'],
];

export function IconPicker({ id, value, disabled, onChange }: { id: string; value: string; disabled: boolean; onChange: (icon: string) => void }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (icon: string) => {
    onChange(icon);
    setOpen(false);
  };

  return (
    <div className="icon-picker" ref={root}>
      <button
        id={id}
        type="button"
        className="icon-picker-toggle"
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        title={t('Kies een icoon')}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="icon-picker-current">{value || '·'}</span>
        <span className="icon-picker-caret" aria-hidden="true">
          ▾
        </span>
      </button>
      {open ? (
        <div className="icon-picker-menu" role="dialog" aria-label={t('Kies een icoon')}>
          {GAME_ICON_GROUPS.map((group, g) => (
            <div className="icon-picker-group" key={g}>
              {group.map((icon) => (
                <button key={icon} type="button" className={icon === value ? 'selected' : undefined} aria-label={icon} onClick={() => pick(icon)}>
                  {icon}
                </button>
              ))}
            </div>
          ))}
          <label htmlFor={`${id}-own`}>{t('Of typ of plak zelf een emoji')}</label>
          <input id={`${id}-own`} value={value} maxLength={16} onChange={(e) => onChange(e.target.value)} />
        </div>
      ) : null}
    </div>
  );
}
