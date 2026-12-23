'use client';

import Link from 'next/link';
import { DropIcon, MicroscopeIcon, ScrewdriverIcon, CheckCircleIcon, EyeIcon, ChatCircleIcon, type Icon } from '@phosphor-icons/react';
import { AppIcon, CardFoot, Ico, Seller } from './ui';
import { useT } from './AppProvider';
import { haptic, price, ago } from '@/lib/client';

/** «Всё для ремонта»: значки разделов, карточка б/у оборудования. */

export const REPAIR_ICON: Record<string, Icon> = { equipment: MicroscopeIcon, tools: ScrewdriverIcon, consumables: DropIcon };

export type UsedCardT = {
  id: string;
  subcategory: string;
  title: string;
  price: number;
  city: string;
  photo: string | null;
  status: string;
  created_at: string;
  views?: number;
  contacts?: number;
  seller: Seller | null;
};

export function UsedCard({ item, showStatus }: { item: UsedCardT; showStatus?: boolean }) {
  const { t } = useT();
  const status = item.status === 'hidden' ? t('Скрыто') : item.status === 'blocked' ? t('Скрыто модератором') : null;
  return (
    <Link href={`/used/${item.id}`} className="card listing-card v2" onClick={() => haptic()}>
      <div className="listing-main">
        <div className="thumb">
          {item.photo ? <img src={item.photo} alt="" loading="lazy" /> : <AppIcon icon={MicroscopeIcon} tone="soft" />}
        </div>
        <div className="listing-body">
          <div className="listing-title">{item.title}</div>
          <div className="listing-price">{price(item.price)}</div>
          <div className="badges">
            <span className="bdg amber">{t('Б/у')}</span>
            <span className="bdg">{t(item.subcategory)}</span>
          </div>
        </div>
      </div>
      <CardFoot
        who={item.seller?.name}
        verified={item.seller?.verified}
        phone={item.seller?.phone_verified}
        rating={item.seller?.rating ?? null}
        where={`${t(item.city)} · ${ago(item.created_at)}`}
      />
      {showStatus && (
        <div className="small muted meta-line status-line">
          {status ? (
            <b className="warn">{status}</b>
          ) : (
            <span className="inline ok-text">
              <Ico icon={CheckCircleIcon} size={14} /> {t('Активно')}
            </span>
          )}
          <span className="inline">
            <Ico icon={EyeIcon} size={14} /> {item.views ?? 0}
          </span>
          <span className="inline">
            <Ico icon={ChatCircleIcon} size={14} /> {item.contacts ?? 0}
          </span>
        </div>
      )}
    </Link>
  );
}
