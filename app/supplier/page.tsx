'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowSquareOutIcon, ChartBarIcon, FileArrowUpIcon, HourglassMediumIcon, ListMagnifyingGlassIcon, PackageIcon, PencilSimpleIcon, PlusIcon, StorefrontIcon, XCircleIcon,
} from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon, ProductCard, ProductCardT, SupplierLogo } from '@/components/ui';
import { api } from '@/lib/client';
import { useT } from '@/components/AppProvider';
import CabinetSwitch from '@/components/CabinetSwitch';

type Supplier = {
  id: string; company: string; city: string; logo: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'blocked'; reject_reason: string | null;
};
type Stats = { active: number; total: number; views: number; contacts: number };

export default function WarehousePage() {
  const { t } = useT();
  const [supplier, setSupplier] = useState<Supplier | null | undefined>(undefined);
  const [stats, setStats] = useState<Stats | null>(null);
  const [items, setItems] = useState<ProductCardT[] | null>(null);
  const [tab, setTab] = useState<'active' | 'hidden'>('active');
  const [limit, setLimit] = useState(50);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<{ supplier: Supplier | null; stats?: Stats }>('/api/supplier/me')
      .then((r) => {
        setSupplier(r.supplier);
        setStats(r.stats ?? null);
        if (r.supplier?.status === 'approved') {
          api<{ items: ProductCardT[] }>('/api/supplier/products')
            .then((p) => setItems(p.items))
            .catch(() => setItems([]));
        }
      })
      .catch((e) => setErr(e.message));
  }, []);

  if (err) return <Page><Empty icon={XCircleIcon} text={err} /></Page>;
  if (supplier === undefined) return <Page><Loader /></Page>;

  if (!supplier) {
    return (
      <Page>
        <CabinetSwitch active="supplier" />
        <Empty icon={StorefrontIcon} text={t('Вы ещё не поставщик. Подайте заявку — после проверки сможете выставлять товары бесплатно.')}>
          <Link href="/supplier/apply" className="btn">{t('Стать поставщиком')}</Link>
        </Empty>
      </Page>
    );
  }

  if (supplier.status !== 'approved') {
    const st = {
      pending: { icon: HourglassMediumIcon, title: t('Заявка на проверке'), text: t('Администратор рассмотрит её в ближайшее время. Бот пришлёт сообщение с решением.'), tone: 'tint' as const },
      rejected: { icon: XCircleIcon, title: t('Заявка отклонена'), text: t('Причина: {r}', { r: supplier.reject_reason || t('не указана') }), tone: 'soft' as const },
      blocked: { icon: XCircleIcon, title: t('Компания заблокирована'), text: t('Товары скрыты из каталога. Напишите администратору, если это ошибка.'), tone: 'soft' as const },
    }[supplier.status];
    return (
      <Page>
        <CabinetSwitch active="supplier" />
        <h1>{supplier.company}</h1>
        <div className="card status-card">
          <AppIcon icon={st.icon} tone={st.tone} />
          <div>
            <b>{st.title}</b>
            <p className="muted small" style={{ marginTop: 4 }}>{st.text}</p>
          </div>
        </div>
        {supplier.status !== 'blocked' && (
          <Link href="/supplier/apply" className="btn secondary">
            <Ico icon={PencilSimpleIcon} size={18} /> {supplier.status === 'rejected' ? t('Исправить и отправить снова') : t('Изменить заявку')}
          </Link>
        )}
      </Page>
    );
  }

  const list = items ?? [];
  const active = list.filter((i) => i.status === 'active');
  const hidden = list.filter((i) => i.status !== 'active');
  const shown = tab === 'active' ? active : hidden;

  return (
    <Page>
      <CabinetSwitch active="supplier" />
      <div className="card profile-head">
        <SupplierLogo logo={supplier.logo} name={supplier.company} />
        <div style={{ minWidth: 0 }}>
          <h2 style={{ marginBottom: 4 }}>{supplier.company}</h2>
          <span className="badge gold">
            <Ico icon={StorefrontIcon} /> {t('Поставщик')}
          </span>
          <div className="muted small" style={{ marginTop: 4 }}>{t(supplier.city)}</div>
        </div>
      </div>

      {stats && (
        <div className="stats">
          <div className="stat"><b>{stats.active}</b><span className="muted small">{t('Товаров в продаже')}</span></div>
          <div className="stat"><b>{stats.total}</b><span className="muted small">{t('Всего товаров')}</span></div>
          <div className="stat"><b>{stats.views.toLocaleString('ru-RU')}</b><span className="muted small">{t('Просмотров')}</span></div>
          <div className="stat"><b>{stats.contacts.toLocaleString('ru-RU')}</b><span className="muted small">{t('Запросов')}</span></div>
        </div>
      )}

      <div className="btn-list">
        <Link href="/supplier/product/new" className="btn">
          <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Добавить товар')}
        </Link>
        <Link href="/supplier/import" className="btn secondary">
          <Ico icon={FileArrowUpIcon} size={18} /> {t('Загрузить прайс Kaspi (XML)')}
        </Link>
        <Link href="/wanted" className="btn secondary">
          <Ico icon={ListMagnifyingGlassIcon} size={18} /> {t('Запросы мастеров «Ищу» — предложить цену')}
        </Link>
        <Link href="/supplier/demand" className="btn secondary">
          <Ico icon={ChartBarIcon} size={18} /> {t('Что ищут, но не находят')}
        </Link>
        <div className="row">
          <Link href="/supplier/apply" className="btn secondary">
            <Ico icon={PencilSimpleIcon} size={18} /> {t('Профиль')}
          </Link>
          <Link href={`/suppliers/${supplier.id}`} className="btn secondary">
            <Ico icon={ArrowSquareOutIcon} size={18} /> {t('Моя витрина')}
          </Link>
        </div>
      </div>

      <div className="section-title">{t('Мои товары')}</div>
      <div className="tabs">
        <button className={`btn small ${tab === 'active' ? '' : 'secondary'}`} onClick={() => setTab('active')}>
          {t('В продаже ({n})', { n: active.length })}
        </button>
        <button className={`btn small ${tab === 'hidden' ? '' : 'secondary'}`} onClick={() => setTab('hidden')}>
          {t('Скрытые ({n})', { n: hidden.length })}
        </button>
      </div>

      {items === null ? (
        <Loader />
      ) : shown.length === 0 ? (
        <Empty icon={PackageIcon} text={tab === 'active' ? t('Товаров в продаже пока нет') : t('Скрытых товаров нет')}>
          {tab === 'active' && (
            <Link href="/supplier/product/new" className="btn">
              <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Добавить первый товар')}
            </Link>
          )}
        </Empty>
      ) : (
        <>
          {/* Склад может быть на 2000 товаров — показываем порциями, чтобы телефон не тормозил */}
          {shown.slice(0, limit).map((it) => (
            <ProductCard key={it.id} item={{ ...it, supplier: null }} href={`/supplier/product/${it.id}`} showStatus />
          ))}
          {shown.length > limit && (
            <button className="btn secondary" onClick={() => setLimit((n) => n + 50)}>
              {t('Показать ещё')} ({shown.length - limit})
            </button>
          )}
        </>
      )}
    </Page>
  );
}
