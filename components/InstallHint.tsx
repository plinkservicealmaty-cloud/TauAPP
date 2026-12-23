'use client';

import { useEffect, useState } from 'react';
import { DownloadSimpleIcon, ExportIcon, PlusSquareIcon, XIcon } from '@phosphor-icons/react';
import { haptic, inTelegram, isIOS, isStandalone } from '@/lib/client';

type TFn = (s: string, vars?: Record<string, string | number>) => string;
const DISMISS_KEY = 'pp_install_hidden';

/** Событие установки от Chrome/Android ловим заранее (AppProvider) и храним здесь. */
type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
export function rememberInstallPrompt(e: Event) {
  e.preventDefault();
  (window as any).__ppInstall = e;
  window.dispatchEvent(new Event('pp-install-ready'));
}

/**
 * Подсказка «Установите на экран телефона». Видна только в браузере, если приложение ещё не установлено.
 * compact — без кнопки «скрыть» (для экрана входа).
 */
export default function InstallHint({ t, compact = false }: { t: TFn; compact?: boolean }) {
  const [show, setShow] = useState(false);
  const [prompt, setPrompt] = useState<PromptEvent | null>(null);
  const [ios, setIos] = useState(false);

  useEffect(() => {
    if (inTelegram() || isStandalone()) return;
    let hidden = false;
    try {
      hidden = !compact && localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      /* приватный режим */
    }
    setIos(isIOS());
    setShow(!hidden);
    const pick = () => setPrompt(((window as any).__ppInstall as PromptEvent) || null);
    pick();
    window.addEventListener('pp-install-ready', pick);
    const installed = () => setShow(false);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('pp-install-ready', pick);
      window.removeEventListener('appinstalled', installed);
    };
  }, [compact]);

  if (!show) return null;

  function hide() {
    haptic();
    setShow(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* приватный режим */
    }
  }

  async function install() {
    if (!prompt) return;
    haptic();
    await prompt.prompt();
    const r = await prompt.userChoice.catch(() => null);
    if (r?.outcome === 'accepted') setShow(false);
    (window as any).__ppInstall = null;
    setPrompt(null);
  }

  return (
    <div className="card install-hint">
      {!compact && (
        <button type="button" className="install-close" onClick={hide} aria-label={t('Скрыть')}>
          <XIcon size={16} weight="bold" />
        </button>
      )}
      <div className="install-head">
        <span className="app-icon sm tint">
          <DownloadSimpleIcon size={22} weight="fill" />
        </span>
        <b>{t('Установите TauAppAll на телефон')}</b>
      </div>
      {ios ? (
        <ol className="install-steps small">
          <li>
            {t('Нажмите')} <ExportIcon size={16} weight="bold" className="inline-ico" /> {t('«Поделиться» внизу Safari')}
          </li>
          <li>
            {t('Выберите')} <PlusSquareIcon size={16} weight="bold" className="inline-ico" /> {t('«На экран „Домой“»')}
          </li>
          <li>{t('Откройте TauAppAll с экрана и войдите через Telegram')}</li>
        </ol>
      ) : prompt ? (
        <button type="button" className="btn small" onClick={install}>
          <DownloadSimpleIcon size={18} weight="bold" /> {t('Установить')}
        </button>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          {t('Откройте меню браузера ⋮ и выберите «Установить приложение» или «Добавить на главный экран».')}
        </p>
      )}
      <p className="small muted" style={{ margin: '8px 0 0' }}>
        {t('Иконка появится рядом с другими приложениями и откроется на весь экран.')}
      </p>
    </div>
  );
}
