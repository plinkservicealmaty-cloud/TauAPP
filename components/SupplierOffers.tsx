'use client';

import { useEffect, useRef, useState } from 'react';
import { StorefrontIcon } from '@phosphor-icons/react';
import { Ico, ProductCard, ProductCardT } from './ui';
import { useApp, useT } from './AppProvider';
import { api } from '@/lib/client';

type Res = { items: ProductCardT[]; total: number; error?: string; note?: string };

/**
 * Главная → над объявлениями мастеров: предложения поставщиков по тому же запросу.
 * Сначала поставщики вашего города, потом в наличии и дешевле.
 * Админ видит причину, если поиск по поставщикам не сработал (остальным блок просто не показывается).
 */
export default function SupplierOffers({ q, brand, model, part, city }: { q: string; brand: string; model: string; part: string; city: string | null }) {
  const { t } = useT();
  const { me } = useApp();
  const [items, setItems] = useState<ProductCardT[]>([]);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState(false);
  const [debug, setDebug] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const id = ++reqId.current;
    setOpen(false);
    setDebug(null);
    if (!q.trim() && !brand && !part) {
      setItems([]);
      setTotal(0);
      return;
    }
    const tm = setTimeout(() => {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (brand) params.set('brand', brand);
      if (model) params.set('model', model);
      if (part) params.set('part', part);
      if (city) params.set('city', city);
      api<Res>(`/api/products/search?${params}`)
        .then((r) => {
          if (id !== reqId.current) return;
          setItems(r.items ?? []);
          setTotal(r.total ?? 0);
          setDebug(r.error ? `ошибка: ${r.error}` : r.note ? `сложный фильтр не прошёл, показан упрощённый: ${r.note}` : (r.items ?? []).length ? null : 'по этому запросу у поставщиков ничего не найдено');
        })
        .catch((e) => {
          if (id !== reqId.current) return;
          setItems([]);
          setDebug(`ошибка запроса: ${(e as Error).message}`);
        });
    }, q ? 400 : 0);
    return () => clearTimeout(tm);
  }, [q, brand, model, part, city]);

  if (!items.length) {
    // Подсказка только для админа — чтобы понять, почему блок пустой
    return me?.isAdmin && debug ? <p className="small muted" style={{ margin: '0 0 10px' }}>🛠 Поставщики: {debug}</p> : null;
  }
  const shown = open ? items : items.slice(0, 2);

  return (
    <div className="supplier-offers">
      <div className="section-title inline" style={{ gap: 6 }}>
        <Ico icon={StorefrontIcon} size={16} /> {t('У поставщиков')} · {total}
      </div>
      {shown.map((it) => (
        <ProductCard key={it.id} item={it} />
      ))}
      {items.length > shown.length && (
        <button type="button" className="btn small secondary" style={{ marginBottom: 12 }} onClick={() => setOpen(true)}>
          {t('Ещё предложения поставщиков ({n})', { n: items.length - shown.length })}
        </button>
      )}
      <div className="section-title">{t('Объявления мастеров')}</div>
    </div>
  );
}
