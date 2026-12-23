'use client';

import { useEffect, useState } from 'react';
import { ChartBarIcon } from '@phosphor-icons/react';
import { api } from '@/lib/client';
import { useT } from './AppProvider';
import type { PriceSummary } from '@/lib/prices';

const money = (n: number) => `${n.toLocaleString('ru-RU')} ₸`;

/** «💡 Сейчас в TauAppAll 7 объявлений: от 22 000 до 65 000 ₸, обычно около 38 000 ₸» — по модели и детали. */
export default function PriceHint({ model, part, className = '' }: { model: string; part: string; className?: string }) {
  const { t } = useT();
  const [s, setS] = useState<PriceSummary | null>(null);

  useEffect(() => {
    setS(null);
    if (model.trim().length < 2 || !part) return;
    let alive = true;
    const tm = setTimeout(() => {
      api<{ summary: PriceSummary | null }>(`/api/prices?${new URLSearchParams({ model: model.trim(), part })}`)
        .then((r) => alive && setS(r.summary))
        .catch(() => {});
    }, 400);
    return () => {
      alive = false;
      clearTimeout(tm);
    };
  }, [model, part]);

  if (!s) return null;
  return (
    <p className={`small muted inline price-hint ${className}`} style={{ margin: className ? undefined : '6px 0 0', alignItems: 'flex-start' }}>
      <ChartBarIcon size={16} weight="fill" style={{ flexShrink: 0, marginTop: 2 }} />
      <span>
        {s.count === 1
          ? t('Сейчас в TauAppAll одно такое объявление — {price}.', { price: money(s.median) })
          : s.min === s.max
            ? t('Сейчас в TauAppAll объявлений: {n}, цена около {price}.', { n: s.count, price: money(s.median) })
            : t('Сейчас в TauAppAll объявлений: {n}, от {min} до {max}, чаще всего около {price}.', {
                n: s.count,
                min: money(s.min),
                max: money(s.max),
                price: money(s.median),
              })}
      </span>
    </p>
  );
}
