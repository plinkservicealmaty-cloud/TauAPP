'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ChatCircleIcon, ChatsCircleIcon, EyeIcon, MinusIcon, PackageIcon, PencilSimpleIcon, PlusIcon, QuestionIcon, StorefrontIcon, WhatsappLogoIcon,
} from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon, StockBadge, SupplierLogo } from '@/components/ui';
import { api, alertMsg, haptic, openLink, price, ago, sinceText } from '@/lib/client';
import { unitLabel, unitPer } from '@/lib/catalog';
import { useApp, useT } from '@/components/AppProvider';
import { ShareButton } from '@/components/Share';

type Data = {
  product: {
    id: string; category: string; subcategory?: string | null; brand: string | null; model: string | null; title: string; description: string | null;
    price: number; unit: string; min_order: number; in_stock: boolean; photos: string[]; status: string;
    views: number; contacts: number; created_at: string;
  };
  supplier: { id: string; company: string; city: string; logo: string | null; since: string; status: string; whatsapp?: boolean };
  visible: boolean;
  isOwner: boolean;
  isAdmin: boolean;
};

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<Data>(`/api/products/${id}`);
      setData(r);
      setQty(r.product.min_order);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Открыли товар из сообщения бота: владельцу «Назад» — на склад, покупателю — к этому поставщику
  const { setBackTarget } = useApp();
  const supplierId = data?.supplier.id;
  const owner = data?.isOwner;
  useEffect(() => {
    setBackTarget(owner ? '/supplier' : supplierId ? `/suppliers/${supplierId}` : null);
    return () => setBackTarget(null);
  }, [owner, supplierId, setBackTarget]);

  async function contact(via: 'telegram' | 'whatsapp' = 'telegram') {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; phone: string | null }>(`/api/products/${id}/contact`, { body: { qty, via } });
      haptic('success');
      if (r.url) openLink(r.url);
      else alertMsg(t('У поставщика нет username в Telegram.\nТелефон: {phone}\n\nМы также отправили поставщику ваш запрос.', { phone: r.phone ?? '' }));
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Чат внутри приложения с поставщиком — по этому товару
  async function openChat() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>('/api/chats/open', { body: { product: id } });
      haptic('success');
      router.push(`/chats/${r.id}`);
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function adminHide(hide: boolean) {
    try {
      await api('/api/admin', { body: { action: hide ? 'hide_product' : 'unhide_product', product_id: id } });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/suppliers" className="btn">{t('К поставщикам')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const p = data.product;
  const s = data.supplier;
  const min = p.min_order;
  const setSafeQty = (n: number) => setQty(Math.max(min, Math.min(1_000_000, Math.round(n) || min)));
  const statusText =
    p.status === 'hidden' ? t('Скрыт вами — покупатели его не видят') : p.status === 'blocked' ? t('Скрыт администратором') : !data.visible ? t('Компания пока не видна покупателям') : null;

  return (
    <Page nav={false}>
      {p.photos.length ? (
        <div className="gallery">
          {p.photos.map((src) => (
            <img key={src} src={src} alt="" onClick={() => openLink(src)} />
          ))}
        </div>
      ) : (
        <div className="gallery-empty">
          <AppIcon icon={PackageIcon} size="xl" tone="soft" />
        </div>
      )}

      <div className="card">
        <h1>{p.title}</h1>
        <div className="price-big">
          {price(p.price)} <span className="per">{t(unitPer(p.unit))}</span>
        </div>
        <div className="tags">
          <StockBadge inStock={p.in_stock} />
          <span className="tag">{t(p.category)}</span>
          {p.subcategory && <span className="tag">{t(p.subcategory)}</span>}
          {p.brand && <span className="tag">{t(p.brand)}</span>}
          {p.model && <span className="tag">{p.model}</span>}
        </div>
        <div className="info-rows small">
          <div>
            <span>{t('Минимальный заказ')}</span>
            <span>
              {min.toLocaleString('ru-RU')} {t(unitLabel(p.unit))}
            </span>
          </div>
          <div>
            <span>{t('Добавлен')}</span>
            <span>{ago(p.created_at)}</span>
          </div>
        </div>
        {statusText && (
          <p className="warn small" style={{ marginTop: 10 }}>
            {statusText}
          </p>
        )}
        {p.description && <p style={{ marginTop: 12, whiteSpace: 'pre-wrap' }}>{p.description}</p>}
      </div>

      <Link href={`/suppliers/${s.id}`} className="card seller-card">
        <SupplierLogo logo={s.logo} name={s.company} />
        <div>
          <div style={{ fontWeight: 600 }}>{s.company}</div>
          <span className="badge gold">
            <Ico icon={StorefrontIcon} /> {t('Поставщик')}
          </span>
          <div className="muted small" style={{ marginTop: 4 }}>
            {t(s.city)} · {t('на площадке с {date}', { date: sinceText(s.since) })}
          </div>
        </div>
      </Link>

      {data.isOwner ? (
        <div className="btn-list">
          <div className="muted small meta-line">
            <span className="inline">
              <Ico icon={EyeIcon} size={14} /> {t('Просмотров: {n}', { n: p.views })}
            </span>
            <span className="inline">
              <Ico icon={ChatCircleIcon} size={14} /> {t('Запросов: {n}', { n: p.contacts })}
            </span>
          </div>
          <Link href={`/supplier/product/${p.id}`} className="btn secondary">
            <Ico icon={PencilSimpleIcon} size={18} /> {t('Редактировать')}
          </Link>
        </div>
      ) : (
        data.visible && (
          <div className="card">
            <div className="label">{t('Количество, {unit}', { unit: t(unitLabel(p.unit)) })}</div>
            <div className="qty" style={{ marginBottom: 12 }}>
              <button type="button" aria-label={t('Меньше')} onClick={() => setSafeQty(qty - 1)}>
                <Ico icon={MinusIcon} weight="bold" size={18} />
              </button>
              <input
                className="input"
                inputMode="numeric"
                value={qty}
                onChange={(e) => setQty(Number(e.target.value.replace(/\D/g, '').slice(0, 7)) || 0)}
                onBlur={() => setSafeQty(qty)}
              />
              <button type="button" aria-label={t('Больше')} onClick={() => setSafeQty(qty + 1)}>
                <Ico icon={PlusIcon} weight="bold" size={18} />
              </button>
            </div>
            <div className="muted small" style={{ marginBottom: 12 }}>
              {t('Итого примерно:')} <b style={{ color: 'var(--text)' }}>{price(p.price * Math.max(qty, min))}</b>
            </div>
            <div className="btn-list">
              <button className="btn" disabled={busy} onClick={openChat}>
                <Ico icon={ChatsCircleIcon} size={18} /> {t('Написать в чат')}
              </button>
              <button className="btn secondary" disabled={busy} onClick={() => contact('telegram')}>
                <Ico icon={ChatCircleIcon} size={18} /> {t('Написать в Telegram')}
              </button>
              {data.supplier.whatsapp && (
                <button className="btn wa" disabled={busy} onClick={() => contact('whatsapp')}>
                  <Ico icon={WhatsappLogoIcon} size={20} /> {t('Написать в WhatsApp')}
                </button>
              )}
            </div>
          </div>
        )
      )}

      {data.visible && (
        <div className="btn-list" style={{ marginTop: 12 }}>
          <ShareButton kind="product" id={p.id} title={p.title} priceText={`${price(p.price)} ${t(unitPer(p.unit))}`} />
        </div>
      )}

      {data.isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          {p.status === 'blocked' ? (
            <button className="btn secondary" onClick={() => adminHide(false)}>Вернуть товар</button>
          ) : (
            <button className="btn danger" onClick={() => adminHide(true)}>Скрыть товар</button>
          )}
        </div>
      )}
    </Page>
  );
}
