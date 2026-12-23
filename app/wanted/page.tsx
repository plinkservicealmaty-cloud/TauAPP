'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ListMagnifyingGlassIcon, MapPinIcon, MegaphoneIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { WantedCard, WantedT, wantedNewHref } from '@/components/WantedBits';
import { api } from '@/lib/client';
import { BRANDS, CITIES, PARTS } from '@/lib/catalog';

/**
 * «Ищут»: запросы мастеров, которым нужна запчасть. Продавец открывает запрос и жмёт «Есть у меня».
 * Вкладка «Мои запросы» — что ищу я и сколько пришло предложений.
 */
export default function WantedFeedPage() {
  const { me } = useApp();
  const { t } = useT();
  const [tab, setTab] = useState<'all' | 'mine'>('all');
  const [city, setCity] = useState<string | null>(null); // null — ещё не подставили город мастера
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [part, setPart] = useState('');
  const [items, setItems] = useState<WantedT[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const reqId = useRef(0);

  // ?tab=mine — из Кабинета («Мои запросы»). Читаем после загрузки, как в остальных экранах.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('tab') === 'mine') setTab('mine');
  }, []);

  useEffect(() => {
    if (me && city === null) setCity(me.user.city || '');
  }, [me, city]);

  useEffect(() => {
    if (city === null) return;
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, city, brand, model, part]);

  async function load(p: number) {
    const id = ++reqId.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (tab === 'mine') params.set('mine', '1');
    else {
      if (city) params.set('city', city);
      if (brand) params.set('brand', brand);
      if (model) params.set('model', model);
      if (part) params.set('part', part);
    }
    try {
      const r = await api<{ items: WantedT[]; hasMore: boolean }>(`/api/wanted?${params}`);
      if (id !== reqId.current) return;
      setErr(null);
      setItems((prev) => (p === 0 ? r.items : [...prev, ...r.items]));
      setHasMore(r.hasMore);
      setPage(p);
    } catch (e) {
      if (id === reqId.current && p === 0) {
        setItems([]);
        setErr((e as Error).message);
      }
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }

  const brandModels = BRANDS.find((b) => b.name === brand)?.models ?? [];

  return (
    <Page>
      <h1>{t('Ищут запчасти')}</h1>
      <p className="muted small">{t('Мастерам нужны эти детали. Есть в наличии — откройте запрос и предложите цену. Запрос живёт 3 дня.')}</p>

      <Link href={wantedNewHref({ brand, model, part, city })} className="btn accent">
        <Ico icon={MegaphoneIcon} size={18} /> {t('Ищу запчасть')}
      </Link>
      <div className="spacer" />

      <div className="tabs">
        <button className={`btn small ${tab === 'all' ? '' : 'secondary'}`} onClick={() => setTab('all')}>{t('Все запросы')}</button>
        <button className={`btn small ${tab === 'mine' ? '' : 'secondary'}`} onClick={() => setTab('mine')}>{t('Мои запросы')}</button>
      </div>

      {tab === 'all' && (
        <div className="filters" style={{ marginBottom: 12 }}>
          <label className={`pill-wrap ${city ? 'on' : ''}`}>
            <Ico icon={MapPinIcon} size={14} />
            <select value={city ?? ''} onChange={(e) => setCity(e.target.value)}>
              <option value="">{t('Весь Казахстан')}</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>{t(c)}</option>
              ))}
            </select>
          </label>
          <select
            className={`pill ${brand ? 'on' : ''}`}
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value);
              setModel('');
            }}
          >
            <option value="">{t('Все бренды')}</option>
            {BRANDS.map((b) => (
              <option key={b.name} value={b.name}>{t(b.name)}</option>
            ))}
          </select>
          {brandModels.length > 0 && (
            <select className={`pill ${model ? 'on' : ''}`} value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">{t('Все модели')}</option>
              {brandModels.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          )}
          <select className={`pill ${part ? 'on' : ''}`} value={part} onChange={(e) => setPart(e.target.value)}>
            <option value="">{t('Все детали')}</option>
            {PARTS.map((x) => (
              <option key={x.name} value={x.name}>{t(x.name)}</option>
            ))}
          </select>
        </div>
      )}

      {loading && items.length === 0 ? (
        <Loader />
      ) : err ? (
        <Empty icon={ListMagnifyingGlassIcon} text={err} />
      ) : items.length === 0 ? (
        <Empty
          icon={ListMagnifyingGlassIcon}
          text={
            tab === 'mine'
              ? t('Вы ещё ничего не искали. Опишите нужную запчасть — продавцы пришлют цены, бот сообщит.')
              : t('Сейчас никто ничего не ищет по этим фильтрам.')
          }
        />
      ) : (
        <>
          {items.map((w) => (
            <WantedCard key={w.id} w={w} showStatus={tab === 'mine'} />
          ))}
          {hasMore && (
            <button className="btn secondary" disabled={loading} onClick={() => load(page + 1)}>
              {loading ? t('Загрузка…') : t('Показать ещё')}
            </button>
          )}
        </>
      )}
    </Page>
  );
}
