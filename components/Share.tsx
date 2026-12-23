'use client';

import { useState } from 'react';
import { CheckIcon, CopyIcon, ShareNetworkIcon, TelegramLogoIcon, WhatsappLogoIcon, XIcon } from '@phosphor-icons/react';
import { Ico } from './ui';
import { useT } from './AppProvider';
import { haptic, inTelegram, openLink } from '@/lib/client';

export type ShareKind = 'listing' | 'service' | 'product' | 'used';

/**
 * «Поделиться»: ссылка /p/<вид>/<id> открывается в браузере без входа.
 * Без регистрации там видно только фото, цену и город; имя мастера, название сервиса и контакты — после входа.
 */
export function ShareButton({ kind, id, title, priceText }: { kind: ShareKind; id: string; title: string; priceText: string }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = typeof window !== 'undefined' ? `${window.location.origin}/p/${kind}/${id}` : '';
  const text = `${title} — ${priceText}`;

  async function share() {
    haptic();
    // Телефон вне Telegram: системное меню «Поделиться» (WhatsApp, Instagram, SMS…)
    if (!inTelegram() && typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: text, text, url });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return; // передумал
      }
    }
    setOpen(true);
  }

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

  const enc = encodeURIComponent;
  return (
    <>
      <button type="button" className="btn secondary" onClick={share}>
        <Ico icon={ShareNetworkIcon} size={18} /> {t('Поделиться')}
      </button>
      {open && (
        <div className="sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="sheet share-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="sheet-close" aria-label={t('Закрыть')} onClick={() => setOpen(false)}>
              <XIcon size={18} weight="bold" />
            </button>
            <h2>{t('Поделиться объявлением')}</h2>
            <p className="muted small" style={{ margin: '0 0 6px' }}>
              {t('Ссылка откроется в браузере. Без регистрации видно только фото, цену и город — имя и контакты после входа.')}
            </p>
            <div className="sheet-link">
              <span>{url.replace(/^https?:\/\//, '')}</span>
              <button type="button" onClick={copy}>
                {copied ? <CheckIcon size={16} weight="bold" /> : <CopyIcon size={16} />} {copied ? t('Скопировано') : t('Копировать')}
              </button>
            </div>
            <button type="button" className="btn" onClick={() => openLink(`https://t.me/share/url?url=${enc(url)}&text=${enc(text)}`)}>
              <Ico icon={TelegramLogoIcon} size={20} /> {t('Отправить в Telegram')}
            </button>
            <button type="button" className="btn wa" onClick={() => openLink(`https://wa.me/?text=${enc(`${text}\n${url}`)}`)}>
              <Ico icon={WhatsappLogoIcon} size={20} /> {t('Отправить в WhatsApp')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
