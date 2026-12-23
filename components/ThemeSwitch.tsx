'use client';

import { DeviceMobileIcon, MoonIcon, PaperPlaneTiltIcon, SunIcon, type Icon } from '@phosphor-icons/react';
import { useApp, useT, type ThemePref } from './AppProvider';
import { haptic } from '@/lib/client';

/** «Мой профиль» → «Оформление»: как в Telegram (вне Telegram — как в телефоне) / светлая / тёмная. */
export function ThemeSwitch() {
  const { theme, setTheme, mode } = useApp();
  const { t } = useT();
  const opts: [ThemePref, string, Icon][] = [
    ['auto', mode === 'tg' ? t('Как в Telegram') : t('Как в телефоне'), mode === 'tg' ? PaperPlaneTiltIcon : DeviceMobileIcon],
    ['light', t('Светлая'), SunIcon],
    ['dark', t('Тёмная'), MoonIcon],
  ];
  return (
    <div className="seg sub theme-seg" role="radiogroup" aria-label={t('Оформление')}>
      {opts.map(([value, label, Glyph]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          className={theme === value ? 'on' : ''}
          onClick={() => {
            haptic();
            setTheme(value);
          }}
        >
          <Glyph size={20} weight="fill" /> {label}
        </button>
      ))}
    </div>
  );
}

/** Быстрая смена день / ночь — как луна в профиле Telegram. */
export function ThemeQuickToggle() {
  const { scheme, setTheme } = useApp();
  const { t } = useT();
  const next = scheme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon-btn theme-quick"
      aria-label={next === 'dark' ? t('Тёмная тема') : t('Светлая тема')}
      title={next === 'dark' ? t('Тёмная тема') : t('Светлая тема')}
      onClick={() => {
        haptic();
        setTheme(next);
      }}
    >
      {scheme === 'dark' ? <SunIcon size={20} weight="fill" /> : <MoonIcon size={20} weight="fill" />}
    </button>
  );
}
