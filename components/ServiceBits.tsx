'use client';

import Link from 'next/link';
import { CpuIcon, GlobeIcon, UsbIcon, WrenchIcon, ShieldCheckIcon, type Icon } from '@phosphor-icons/react';
import { AppIcon, CardFoot, Ico } from './ui';
import { useT } from './AppProvider';
import { ago, haptic, price } from '@/lib/client';
import { SERVICE_RULES } from '@/lib/catalog';
import type { Seller } from './ui';

/** Аутсорс: общие части экранов — переключатель, карточка услуги, правила. */

export const SECTION_ICON: Record<string, Icon> = { repair: WrenchIcon, software: CpuIcon, tools: UsbIcon };

export type ServiceCardT = {
  id: string;
  section: string;
  subcategory: string;
  title: string;
  price_from: number | null;
  city: string;
  remote: boolean;
  photo: string | null;
  status: string;
  created_at: string;
  views?: number;
  contacts?: number;
  provider: Seller | null;
};

/** Переключатель «Запчасти / Аутсорс» вверху главной. */
export function MarketSwitch({ active }: { active: 'parts' | 'outsource' | 'repair' }) {
  const { t } = useT();
  return (
    <div className="seg three" role="tablist">
      <Link href="/" replace className={active === 'parts' ? 'on' : ''} onClick={() => haptic()}>
        {t('Запчасти')}
      </Link>
      <Link href="/outsource" replace className={active === 'outsource' ? 'on' : ''} onClick={() => haptic()}>
        {t('Аутсорс')}
      </Link>
      <Link href="/repair" replace className={active === 'repair' ? 'on' : ''} onClick={() => haptic()}>
        {t('Всё для ремонта')}
      </Link>
    </div>
  );
}

export function servicePrice(p: number | null, t: (s: string, v?: Record<string, string | number>) => string) {
  return p === null ? t('Цена договорная') : t('от {price}', { price: price(p) });
}

export function ServiceCard({ item, showStatus }: { item: ServiceCardT; showStatus?: boolean }) {
  const { t } = useT();
  const status = item.status === 'hidden' ? t('Скрыта') : item.status === 'blocked' ? t('Скрыто модератором') : null;
  return (
    <Link href={`/service/${item.id}`} className="card listing-card v2" onClick={() => haptic()}>
      <div className="listing-main">
        <div className="thumb">
          {item.photo ? <img src={item.photo} alt="" loading="lazy" /> : <AppIcon icon={SECTION_ICON[item.section] ?? WrenchIcon} tone="tint" />}
        </div>
        <div className="listing-body">
          <div className="listing-title">{item.title}</div>
          <div className="listing-price" style={{ fontSize: 17 }}>{servicePrice(item.price_from, t)}</div>
          <div className="badges">
            <span className="bdg">{t(item.subcategory)}</span>
            {item.remote && (
              <span className="bdg teal">
                <Ico icon={GlobeIcon} size={12} /> {t('удалённо')}
              </span>
            )}
          </div>
        </div>
      </div>
      <CardFoot
        who={item.provider?.name}
        verified={item.provider?.verified}
        phone={item.provider?.phone_verified}
        rating={item.provider?.rating ?? null}
        where={`${t(item.city)} · ${ago(item.created_at)}`}
      />
      {showStatus && status && <b className="small warn status-line" style={{ display: 'block' }}>{status}</b>}
    </Link>
  );
}

/** Правила разделов «Программисты» и «Реселлеры». */
export function ServiceRules({ compact = false }: { compact?: boolean }) {
  const { t } = useT();
  return (
    <div className="card rules-card">
      <div className="inline" style={{ gap: 8, marginBottom: 6 }}>
        <Ico icon={ShieldCheckIcon} size={20} /> <b>{t('Правила раздела')}</b>
      </div>
      <ul className="small">
        {SERVICE_RULES.map((r) => (
          <li key={r}>{t(r)}</li>
        ))}
        {!compact && <li>{t('Нарушение — жалоба и блокировка аккаунта.')}</li>}
      </ul>
    </div>
  );
}
