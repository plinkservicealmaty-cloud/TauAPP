'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { MapPinIcon, PackageIcon, QuestionIcon, StorefrontIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, Chips, ProductCard, ProductCardT, SupplierLogo } from '@/components/ui';
import { api, sinceText } from '@/lib/client';
import { useScreenMemory } from '@/lib/useScreenMemory';
import { useT } from '@/components/AppProvider';
import { ReviewsBlock, ReviewsSummary } from '@/components/Reviews';

type Data = {
  supplier: {
    id: string; company: string; city: string; description: string | null; logo: string | null; since: string; status: string; products: number;
    rating?: { avg: number; count: number } | null;
  };
  categories: string[];
  items: ProductCardT[];
  hasMore: boolean;
  isOwner: boolean;
};
type Memory = { category: string; data: Data; items: ProductCardT[]; page: number };

export default function SupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useT();
  // Категория, товары и прокрутка переживают переход в товар и «Назад»
  const { saved, fresh, remember } = useScreenMemory<Memory>(`pp_mem_supplier_${id}`);
  const keep = fresh && saved ? saved : null;
  const [data, setData] = useState<Data | null>(keep?.data ?? null);
  const [items, setItems] = useState<ProductCardT[]>(keep?.items ?? []);
  const [category, setCategory] = useState(saved?.category ?? '');
  const [page, setPage] = useState(keep?.page ?? 0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const skipLoad = useRef(!!keep);

  useEffect(() => {
    if (data) remember({ category, data, items, page });
  }, [category, data, items, page, remember]);

  const load = useCallback(
    async (p: number, cat: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ page: String(p) });
        if (cat) params.set('category', cat);
        const r = await api<Data>(`/api/suppliers/${id}?${params}`);
        setData(r);
        setItems((prev) => (p === 0 ? r.items : [...prev, ...r.items]));
        setPage(p);
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    load(0, category);
  }, [load, category]);

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/suppliers" className="btn">{t('К поставщикам')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;
  const s = data.supplier;

  return (
    <Page nav={false}>
      <div className="card profile-head">
        <SupplierLogo logo={s.logo} name={s.company} />
        <div style={{ minWidth: 0 }}>
          <h2 style={{ marginBottom: 4 }}>{s.company}</h2>
          <span className="badge gold">
            <Ico icon={StorefrontIcon} /> {t('Поставщик')}
          </span>
          <ReviewsSummary rating={s.rating} />
          <div className="muted small meta-line" style={{ marginTop: 6 }}>
            <span className="inline">
              <Ico icon={MapPinIcon} size={14} /> {t(s.city)}
            </span>
            <span>{t('На площадке с {date}', { date: sinceText(s.since) })}</span>
          </div>
        </div>
      </div>

      {s.status !== 'approved' && (
        <div className="card">
          <span className="badge red">{t('Не виден покупателям: {x}', { x: t(s.status === 'pending' ? 'заявка на проверке' : s.status === 'blocked' ? 'заблокирован' : 'заявка отклонена') })}</span>
        </div>
      )}

      {s.description && (
        <div className="card">
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{s.description}</p>
        </div>
      )}

      {data.isOwner && (
        <Link href="/supplier" className="btn secondary" style={{ marginBottom: 12 }}>
          <Ico icon={PackageIcon} size={18} /> {t('Мой склад')}
        </Link>
      )}

      <div className="section-title">{t('Товары · {n}', { n: s.products })}</div>
      {data.categories.length > 1 && <Chips options={data.categories} value={category} onChange={setCategory} />}

      {loading && items.length === 0 ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={PackageIcon} text={t('Товаров пока нет')} />
      ) : (
        <>
          {items.map((it) => (
            <ProductCard key={it.id} item={{ ...it, supplier: null }} />
          ))}
          {data.hasMore && (
            <button className="btn secondary" disabled={loading} onClick={() => load(page + 1, category)}>
              {loading ? t('Загрузка…') : t('Показать ещё')}
            </button>
          )}
        </>
      )}

      {/* Отзывы о поставщике */}
      {s.status === 'approved' && <ReviewsBlock supplier={s.id} />}
    </Page>
  );
}
