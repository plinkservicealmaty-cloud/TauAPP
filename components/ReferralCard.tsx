'use client';

import { useEffect, useState } from 'react';
import { CopyIcon, GiftIcon, ShareFatIcon } from '@phosphor-icons/react';
import { AppIcon, Ico } from './ui';
import { useT } from './AppProvider';
import { api, alertMsg, haptic, openLink } from '@/lib/client';

type Data = {
  enabled: boolean;
  visible: boolean;
  ready?: boolean;
  link?: string | null;
  invited?: number;
  rewarded?: number;
  earned?: number;
  bonuses?: { inviter: number; invitee: number; supplier: number };
  limit?: number;
};

/** Блок «Пригласить коллегу» в кабинете. Скрыт, пока реферальная система выключена (кроме админов). */
export default function ReferralCard() {
  const [d, setD] = useState<Data | null>(null);
  const { t } = useT();

  useEffect(() => {
    api<Data>('/api/referral').then(setD).catch(() => setD(null));
  }, []);

  if (!d?.visible) return null;

  if (!d.ready) {
    return (
      <div className="card">
        <span className="badge red">Реферальная система: выполните supabase/referrals.sql в Supabase</span>
      </div>
    );
  }

  const b = d.bonuses!;
  const text = t('Присоединяйся к TauAppAll — запчасти между мастерами Казахстана. По моей ссылке получишь +{n} бесплатных публикаций:', { n: b.invitee });

  function share() {
    if (!d?.link) return alertMsg('Не удалось получить ссылку бота. Проверьте BOT_TOKEN на Vercel.');
    haptic();
    openLink(`https://t.me/share/url?url=${encodeURIComponent(d.link)}&text=${encodeURIComponent(text)}`);
  }

  async function copy() {
    if (!d?.link) return;
    try {
      await navigator.clipboard.writeText(d.link);
      haptic('success');
      alertMsg(t('Ссылка скопирована'));
    } catch {
      alertMsg(d.link);
    }
  }

  return (
    <>
      <div className="section-title">{t('Пригласить коллегу')}</div>
      <div className="card">
        {!d.enabled && (
          <p className="badge" style={{ marginBottom: 10 }}>
            Выключено — видят только админы. Включение: REFERRALS_ENABLED=true на Vercel
          </p>
        )}
        <div className="banner" style={{ marginBottom: 12 }}>
          <AppIcon icon={GiftIcon} tone="accent" />
          <div className="banner-text">
            <b>{t('+{n} публикаций за каждого мастера', { n: b.inviter })}</b>
            <span className="muted small">
              {t('Когда коллега подтвердит телефон и выставит первое объявление. Ему тоже +{a}. За поставщика — +{b}.', { a: b.invitee, b: b.supplier })}
            </span>
          </div>
        </div>

        <div className="stats" style={{ marginBottom: 12 }}>
          <div className="stat"><b>{d.invited}</b><span className="muted small">{t('Пришли по ссылке')}</span></div>
          <div className="stat"><b>+{d.earned}</b><span className="muted small">{t('Получено публикаций')}</span></div>
        </div>

        <div className="row">
          <button className="btn" onClick={share}>
            <Ico icon={ShareFatIcon} size={18} /> {t('Поделиться')}
          </button>
          <button className="btn secondary" style={{ flex: 'none', width: 56 }} onClick={copy} aria-label={t('Скопировать ссылку')}>
            <Ico icon={CopyIcon} size={18} />
          </button>
        </div>
        <p className="muted small" style={{ marginTop: 8, marginBottom: 0 }}>
          {t('Не больше {n} наград за 30 дней.', { n: d.limit ?? 0 })}
        </p>
      </div>
    </>
  );
}
