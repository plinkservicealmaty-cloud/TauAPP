'use client';

import { useEffect, useState } from 'react';
import { ArrowSquareOutIcon, CheckIcon, CopyIcon, XIcon } from '@phosphor-icons/react';
import { api, haptic, openLink } from '@/lib/client';
import type { Me } from './AppProvider';

type TFn = (s: string, vars?: Record<string, string | number>) => string;

/** Номер объявления: чтобы показать новое объявление ещё раз всем — поменяйте id. */
const NOTICE_ID = 'pwa_install_1';
const LS_KEY = `pp_notice_${NOTICE_ID}`;

/**
 * Одноразовое окно в мини-приложении: «TauAppAll теперь можно установить на телефон».
 * Показывается ОДИН раз: отметка сохраняется и на устройстве, и в базе (на других устройствах тоже не повторится).
 */
export default function PwaNotice({ me, t }: { me: Me | null; t: TFn }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!me) return;
    let seenHere = false;
    try {
      seenHere = localStorage.getItem(LS_KEY) === '1';
    } catch {
      /* приватный режим */
    }
    if (seenHere || me.user.seen_notices?.includes(NOTICE_ID)) return;
    const tm = setTimeout(() => {
      setOpen(true);
      // Отмечаем сразу при показе — даже если человек просто закроет приложение, окно больше не появится
      try {
        localStorage.setItem(LS_KEY, '1');
      } catch {
        /* приватный режим */
      }
      api('/api/me', { method: 'PATCH', body: { seen_notice: NOTICE_ID } }).catch(() => {});
    }, 1200);
    return () => clearTimeout(tm);
  }, [me]);

  if (!open) return null;
  const url = typeof window !== 'undefined' ? window.location.origin : '';
  const host = url.replace(/^https?:\/\//, '');

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      haptic('success');
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt(t('Скопируйте ссылку'), url);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={() => setOpen(false)}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="sheet-close" aria-label={t('Закрыть')} onClick={() => setOpen(false)}>
          <XIcon size={18} weight="bold" />
        </button>
        <img className="sheet-img" src="/promo/pwa_banner.jpg" alt="" />
        <h2 style={{ margin: '14px 0 6px' }}>{t('TauAppAll теперь можно установить на телефон')} 📲</h2>
        <p className="muted small" style={{ marginBottom: 10 }}>
          {t('Иконка на экране, как у обычного приложения: открывается на весь экран, без поиска бота. Бесплатно, без App Store и Play Market.')}
        </p>
        <div className="sheet-steps small">
          <div><b>iPhone:</b> {t('откройте ссылку в Safari → «Поделиться» → «На экран „Домой“»')}</div>
          <div><b>Android:</b> {t('откройте ссылку в Chrome → меню ⋮ → «Установить приложение»')}</div>
        </div>
        <div className="sheet-link">
          <span>{host}</span>
          <button type="button" onClick={copy}>
            {copied ? <CheckIcon size={16} weight="bold" /> : <CopyIcon size={16} />} {copied ? t('Скопировано') : t('Копировать')}
          </button>
        </div>
        <button type="button" className="btn" onClick={() => openLink(url)}>
          <ArrowSquareOutIcon size={18} /> {t('Открыть в браузере')}
        </button>
        <button type="button" className="btn ghost" onClick={() => setOpen(false)}>{t('Понятно')}</button>
      </div>
    </div>
  );
}
