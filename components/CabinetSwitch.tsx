'use client';

import Link from 'next/link';
import { useApp, useT } from './AppProvider';
import { haptic } from '@/lib/client';

/**
 * Вверху Кабинета: «Мастер / Поставщик» — переключение между кабинетом мастера и складом поставщика.
 * Показывается только тем, у кого есть компания-поставщик (иначе переключать не на что).
 * Так нижнее меню остаётся из 4 вкладок, без отдельной «Склад».
 */
export default function CabinetSwitch({ active }: { active: 'master' | 'supplier' }) {
  const { me } = useApp();
  const { t } = useT();
  if (!me?.supplier) return null;
  return (
    <div className="seg" role="tablist">
      <Link href="/me" replace className={active === 'master' ? 'on' : ''} onClick={() => haptic()}>
        {t('Кабинет мастера')}
      </Link>
      <Link href="/supplier" replace className={active === 'supplier' ? 'on' : ''} onClick={() => haptic()}>
        {t('Поставщик')}
      </Link>
    </div>
  );
}
