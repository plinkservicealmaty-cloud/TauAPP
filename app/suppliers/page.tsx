'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MagnifyingGlassIcon, MapPinIcon, StorefrontIcon, XIcon, HourglassMediumIcon, PackageIcon, XCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon, SupplierCard, SupplierCardT } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api } from '@/lib/client';
import { useScreenMemory } from '@/lib/useScreenMemory';
import { CITIES } from '@/lib/catalog';

type Memory = { q: string; city: string; items: SupplierCardT[]; page: number; hasMore: boolean };

export default function SuppliersPage() {
  const { me } = useApp();
  const { t } = useT();
  // Поиск, город и список переживают переход к поставщику и «Назад»
  const { saved, fresh, remember } = useScreenMemory<Memory>('pp_mem_suppliers');
  const keep = fresh && saved ? saved : null;
  const [q, setQ] = useState(saved?.q ?? '');
  const [city, setCity] = useState(saved?.city ?? '');
  const [items, setItems] = useState<SupplierCardT[]>(keep?.items ?? []);
  const [page, setPage] = useState(keep?.page ?? 0);
  const [hasMore, setHasMore] = useState(keep?.hasMore ?? false);
  const [loading, setLoading] = useState(!keep);
  const [err, setErr] = useState<string | null>(null);
  const reqId = useRef(0);
  const skipLoad = useRef(!!keep);

  useEffect(() => {
    remember({ q, city, items, page, hasMore });
  }, [q, city, items, page, hasMore, remember]);

  useEffect(() => {
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    const t = setTimeout(() => load(0), q ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, city]);

  async function load(p: number) {
    const id = ++reqId.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (q.trim()) params.set('q', q.trim());
    if (city) params.set('city', city);
    try {
      const res = await api<{ items: SupplierCardT[]; hasMore: boolean }>(`/api/suppliers?${params}`);
      if (id !== reqId.current) return;
      setItems((prev) => (p === 0 ? res.items : [...prev, ...res.items]));
      setHasMore(res.hasMore);
      setPage(p);
      setErr(null);
    } catch (e) {
      if (id === reqId.current && p === 0) {
        setItems([]);
        setErr((e as Error).message);
      }
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }

  const sup = me?.supplier;

  return (
    <Page>
      <div className="search-box">
        <div className="search-input">
          <Ico icon={MagnifyingGlassIcon} size={18} weight="bold" />
          <input
            type="search"
            placeholder={t('Название поставщика')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            enterKeyHint="search"
          />
          {q && (
            <button className="icon-btn" onClick={() => setQ('')} aria-label={t('Очистить')}>
              <Ico icon={XIcon} weight="bold" size={18} />
            </button>
          )}
        </div>
        <div className="filters">
          <label className={`pill-wrap ${city ? 'on' : ''}`}>
            <Ico icon={MapPinIcon} size={14} />
            <select value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">{t('Весь Казахстан')}</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>{t(c)}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Блок для поставщика: заявка / статус / склад */}
      {me && !sup && (
        <div className="card banner">
          <AppIcon icon={StorefrontIcon} tone="accent" />
          <div className="banner-text">
            <b>{t('Вы поставщик?')}</b>
            <span className="muted small">{t('Разместите товары для мастеров бесплатно')}</span>
          </div>
          <Link href="/supplier/apply" className="btn small">{t('Стать')}</Link>
        </div>
      )}
      {sup?.status === 'pending' && (
        <Link href="/supplier" className="card banner">
          <AppIcon icon={HourglassMediumIcon} tone="tint" />
          <div className="banner-text">
            <b>{t('Заявка на проверке')}</b>
            <span className="muted small">{sup.company}. {t('Бот напишет, когда администратор её рассмотрит.')}</span>
          </div>
        </Link>
      )}
      {sup?.status === 'rejected' && (
        <Link href="/supplier" className="card banner">
          <AppIcon icon={XCircleIcon} tone="soft" />
          <div className="banner-text">
            <b>{t('Заявка отклонена')}</b>
            <span className="muted small">{t('Посмотрите причину и отправьте снова')}</span>
          </div>
        </Link>
      )}
      {sup?.status === 'approved' && (
        <Link href="/supplier" className="card banner">
          <AppIcon icon={PackageIcon} tone="tint" />
          <div className="banner-text">
            <b>{sup.company}</b>
            <span className="muted small">{t('Перейти на склад')}</span>
          </div>
        </Link>
      )}

      <div className="section-title">{t('Поставщики')}</div>
      {loading && items.length === 0 ? (
        <Loader />
      ) : err ? (
        <Empty icon={XCircleIcon} text={err} />
      ) : items.length === 0 ? (
        <Empty icon={StorefrontIcon} text={q || city ? t('Никого не нашлось. Попробуйте изменить запрос или город.') : t('Поставщики скоро появятся.')} />
      ) : (
        <>
          {items.map((s) => (
            <SupplierCard key={s.id} s={s} />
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
