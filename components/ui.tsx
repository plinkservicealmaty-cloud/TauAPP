'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import {
  CameraIcon,
  CaretLeftIcon,
  ChatCircleIcon,
  ChatsCircleIcon,
  CheckCircleIcon,
  CircleNotchIcon,
  DeviceMobileIcon,
  EyeIcon,
  MagnifyingGlassIcon,
  MapPinIcon,
  PaperPlaneTiltIcon,
  PackageIcon,
  PlusCircleIcon,
  SealCheckIcon,
  ShieldCheckIcon,
  StarIcon,
  StorefrontIcon,
  UserIcon,
  WarningIcon,
  type Icon,
  type IconWeight,
} from '@phosphor-icons/react';
import { useApp, useT, ROOT_TABS } from './AppProvider';
import BrandMark from './BrandMark';
import { api, alertMsg, haptic, price, ago } from '@/lib/client';
import { unitLabel, unitPer, PHONE_FOR_PARTS } from '@/lib/catalog';
import { COMPLAINT_REASONS } from '@/lib/catalog';

export type Seller = {
  id: number;
  name: string;
  avatar?: string | null;
  verified: boolean;
  phone_verified: boolean;
  city: string | null;
  created_at: string;
  shop?: { address: string; gis: string | null } | null; // проверенный сервис: адрес и 2ГИС
  rating?: { avg: number; count: number } | null; // отзывы (supabase/reviews.sql)
};

/** Аватарка мастера: своё фото/логотип сервиса или первая буква имени. */
export function UserAvatar({ name, src, size = 'lg', tone = 'tint' }: { name: string; src?: string | null; size?: IconSize; tone?: IconTone }) {
  if (src) {
    return (
      <span className={['app-icon', 'avatar-img', size !== 'md' ? size : ''].filter(Boolean).join(' ')}>
        <img src={src} alt="" loading="lazy" />
      </span>
    );
  }
  return <AppIcon letter={name.trim()[0]?.toUpperCase() || '?'} size={size} tone={tone} />;
}
export type Card = {
  id: string;
  title: string;
  brand: string;
  model: string;
  part: string;
  condition: string;
  quality: string;
  tested: boolean;
  warranty?: number; // дней гарантии, 0 — без гарантии
  price: number;
  city: string;
  photo: string | null;
  created_at: string;
  status: string;
  expires_at: string;
  seller: Seller | null;
  views?: number;
  contacts?: number;
};

/** «Гарантия 14 дн» */
export const warrantyText = (days: number | undefined, t: (s: string, v?: Record<string, string | number>) => string) =>
  days ? t('Гарантия {n} дн', { n: days }) : t('Без гарантии');

/** Название объявления на языке интерфейса: «Дисплей iPhone 13» / «iPhone 11 на разбор» */
export function titleOf(part: string, model: string, t: (s: string) => string) {
  return part === PHONE_FOR_PARTS ? `${model} ${t('на разбор')}` : `${t(part)} ${model}`;
}

/* ---------- Логотип TauAppAll ---------- */
export { BrandMark };

/* ---------- Значок на скруглённой плашке ---------- */

type IconSize = 'sm' | 'md' | 'lg' | 'xl';
type IconTone = 'soft' | 'tint' | 'accent';
const GLYPH: Record<IconSize, number> = { sm: 22, md: 26, lg: 32, xl: 46 };

export function AppIcon({
  icon: Glyph,
  letter,
  size = 'md',
  tone = 'soft',
  weight = 'fill',
  pressable,
  className = '',
}: {
  icon?: Icon;
  letter?: string;
  size?: IconSize;
  tone?: IconTone;
  weight?: IconWeight;
  pressable?: boolean;
  className?: string;
}) {
  const cls = ['app-icon', size !== 'md' ? size : '', tone, pressable ? 'pressable' : '', className].filter(Boolean).join(' ');
  return (
    <span className={cls} aria-hidden="true">
      {Glyph ? <Glyph size={GLYPH[size]} weight={weight} /> : <span className="app-letter">{letter}</span>}
    </span>
  );
}

/** Маленький значок в строке текста */
export function Ico({
  icon: Glyph,
  size = 15,
  weight = 'fill',
  className = '',
}: {
  icon: Icon;
  size?: number;
  weight?: IconWeight;
  className?: string;
}) {
  return <Glyph size={size} weight={weight} className={`ico ${className}`.trim()} aria-hidden="true" />;
}

export function TrustBadge({ verified, phone }: { verified: boolean; phone: boolean }) {
  const { t } = useT();
  if (verified)
    return (
      <span className="badge teal">
        <Ico icon={SealCheckIcon} weight="fill" /> {t('Проверенный мастер')}
      </span>
    );
  if (phone)
    return (
      <span className="badge blue">
        <Ico icon={DeviceMobileIcon} /> {t('Телефон подтверждён')}
      </span>
    );
  return (
    <span className="badge">
      <Ico icon={PaperPlaneTiltIcon} /> Telegram
    </span>
  );
}

export function ListingCard({ item, showStatus }: { item: Card; showStatus?: boolean }) {
  const { t } = useT();
  const expired = new Date(item.expires_at).getTime() < Date.now();
  const status =
    item.status === 'sold' ? t('Продано') : item.status === 'hidden' ? t('Скрыто модератором') : expired ? t('Срок истёк') : null;
  return (
    <Link href={`/listing/${item.id}`} className="card listing-card v2" onClick={() => haptic()}>
      <div className="listing-main">
        <div className="thumb">
          {item.photo ? <img src={item.photo} alt="" loading="lazy" /> : <AppIcon icon={CameraIcon} tone="soft" />}
        </div>
        <div className="listing-body">
          <div className="listing-title">{titleOf(item.part, item.model, t)}</div>
          <div className="listing-price">{price(item.price)}</div>
          <div className="badges">
            <span className="bdg">{t(item.quality)}</span>
            <span className="bdg">{t(item.condition)}</span>
            {item.tested && (
              <span className="bdg teal">
                <Ico icon={CheckCircleIcon} size={12} weight="fill" /> {t('Проверен')}
              </span>
            )}
            {!!item.warranty && (
              <span className="bdg lime">
                <Ico icon={ShieldCheckIcon} size={12} weight="fill" /> {warrantyText(item.warranty, t)}
              </span>
            )}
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

/**
 * Подвал карточки: слева продавец (галочка — проверенный, телефон — подтверждён, звезда — рейтинг), справа город и время.
 * Длинное имя обрезается многоточием, город не переносится.
 */
export function CardFoot({
  who,
  verified,
  phone,
  rating,
  where,
  icon,
}: {
  who?: string | null;
  verified?: boolean;
  phone?: boolean;
  rating?: { avg: number; count: number } | null;
  where: string;
  icon?: Icon;
}) {
  const Lead = icon ?? (verified ? SealCheckIcon : phone ? DeviceMobileIcon : null);
  return (
    <div className="listing-foot">
      <span className="who">
        {who ? (
          <>
            {Lead && <Ico icon={Lead} size={14} weight={verified ? 'fill' : 'regular'} className={verified ? 'ok' : ''} />}
            <b>{who}</b>
            {rating && rating.count > 0 && (
              <span className="star">
                <StarIcon size={12} weight="fill" /> {rating.avg.toFixed(1).replace('.', ',')}
              </span>
            )}
          </>
        ) : null}
      </span>
      <span className="where">
        <Ico icon={MapPinIcon} size={13} /> <span className="txt">{where}</span>
      </span>
    </div>
  );
}

/* ---------- Поставщики ---------- */

export type ProductCardT = {
  id: string;
  supplier_id: string;
  category: string;
  brand: string | null;
  model: string | null;
  title: string;
  price: number;
  unit: string;
  min_order: number;
  in_stock: boolean;
  photo: string | null;
  status: string;
  created_at: string;
  supplier: { id: string; company: string; city?: string } | null;
  views?: number;
  contacts?: number;
};

export type SupplierCardT = {
  id: string;
  company: string;
  city: string;
  description: string | null;
  logo: string | null;
  since: string;
  products?: number;
};

export function SupplierLogo({ logo, name, size = 'lg' }: { logo: string | null; name: string; size?: 'md' | 'lg' }) {
  if (logo) return <img className={`supplier-logo ${size}`} src={logo} alt="" loading="lazy" />;
  return <AppIcon letter={name.trim()[0]?.toUpperCase() || '?'} size={size} tone="tint" />;
}

export function StockBadge({ inStock }: { inStock: boolean }) {
  const { t } = useT();
  return inStock ? <span className="badge teal">{t('В наличии')}</span> : <span className="badge amber">{t('Под заказ')}</span>;
}

export function ProductCard({ item, href, showStatus }: { item: ProductCardT; href?: string; showStatus?: boolean }) {
  const { t } = useT();
  const status = item.status === 'hidden' ? t('Скрыт') : item.status === 'blocked' ? t('Скрыт администратором') : null;
  return (
    <Link href={href ?? `/product/${item.id}`} className="card listing-card v2" onClick={() => haptic()}>
      <div className="listing-main">
        <div className="thumb">
          {item.photo ? <img src={item.photo} alt="" loading="lazy" /> : <AppIcon icon={PackageIcon} tone="soft" />}
        </div>
        <div className="listing-body">
          <div className="listing-title">{item.title}</div>
          <div className="listing-price">
            {price(item.price)} <span className="per">{t(unitPer(item.unit))}</span>
          </div>
          <div className="badges">
            <span className={`bdg ${item.in_stock ? 'teal' : 'amber'}`}>{item.in_stock ? t('В наличии') : t('Под заказ')}</span>
            <span className="bdg">{item.model ? item.model : t(item.category)}</span>
            {item.min_order > 1 && <span className="bdg">{t('от {n} {unit}', { n: item.min_order, unit: t(unitLabel(item.unit)) })}</span>}
          </div>
        </div>
      </div>
      {(item.supplier || showStatus) && (
        <CardFoot
          who={item.supplier?.company}
          icon={StorefrontIcon}
          where={item.supplier?.city ? `${t(item.supplier.city)} · ${ago(item.created_at)}` : ago(item.created_at)}
        />
      )}
      {showStatus && (
        <div className="small muted meta-line status-line">
          {status ? (
            <b className="warn">{status}</b>
          ) : (
            <span className="inline ok-text">
              <Ico icon={CheckCircleIcon} size={14} /> {t('Активен')}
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

export function SupplierCard({ s }: { s: SupplierCardT }) {
  const { t } = useT();
  return (
    <Link href={`/suppliers/${s.id}`} className="card supplier-card" onClick={() => haptic()}>
      <SupplierLogo logo={s.logo} name={s.company} />
      <div className="listing-body">
        <div className="listing-title">{s.company}</div>
        <div className="muted small inline">
          <Ico icon={MapPinIcon} size={14} /> {t(s.city)}
          {s.products !== undefined && <> · {t('товаров: {n}', { n: s.products })}</>}
        </div>
        {s.description && <div className="small clamp2">{s.description}</div>}
      </div>
    </Link>
  );
}

export function BottomNav() {
  const path = usePathname();
  const { me } = useApp();
  const { t } = useT();
  const unread = me?.unread_chats ?? 0;
  const tabs: { href: string; icon: Icon; label: string; badge?: number }[] = [
    { href: '/', icon: MagnifyingGlassIcon, label: 'Поиск' },
    { href: '/suppliers', icon: StorefrontIcon, label: 'Поставщики' },
    { href: '/new', icon: PlusCircleIcon, label: 'Добавить' },
    { href: '/chats', icon: ChatsCircleIcon, label: 'Чаты', badge: unread },
    { href: '/me', icon: UserIcon, label: 'Кабинет' },
  ];
  // «Склад» поставщика — не отдельная вкладка, а переключатель вверху Кабинета (CabinetSwitch)
  return (
    <nav className="bottom-nav">
      {tabs.map((tab) => {
        // «Поиск» подсвечен и на Аутсорсе, и во «Всё для ремонта» — это вкладки главного экрана
        const active =
          path === tab.href ||
          (tab.href !== '/' && path.startsWith(tab.href + '/')) ||
          (tab.href === '/' && (path === '/outsource' || path === '/repair' || path === '/wanted' || path.startsWith('/wanted/'))) ||
          (tab.href === '/me' && (path === '/supplier' || path.startsWith('/supplier/') || path === '/panic' || path.startsWith('/panic/')));
        const Glyph = tab.icon;
        return (
          <Link key={tab.href} href={tab.href} className={active ? 'active' : ''} onClick={() => haptic()}>
            <span className="nav-ico">
              <Glyph size={28} weight={active ? 'fill' : 'regular'} />
              {!!tab.badge && <span className="nav-badge">{tab.badge > 9 ? '9+' : tab.badge}</span>}
            </span>
            <span>{t(tab.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Кнопка «Назад» вне Telegram (в Telegram есть своя системная кнопка). */
function WebBackBar() {
  const { t } = useT();
  const { goBack } = useApp();
  function back() {
    haptic();
    goBack();
  }
  return (
    <div className="web-topbar">
      <button type="button" className="back-btn" onClick={back}>
        <CaretLeftIcon size={20} weight="bold" /> {t('Назад')}
      </button>
    </div>
  );
}

export function Page({ children, nav = true }: { children: ReactNode; nav?: boolean }) {
  const { error, me, mode, guest } = useApp();
  const path = usePathname();
  // Гостю по ссылке «Поделиться» вести «Назад» некуда — кнопку не показываем
  const showBack = mode === 'web' && !ROOT_TABS.includes(path) && !guest;
  if (error && !me) {
    return (
      <main className="page center-screen">
        <BrandMark size={96} />
        <h2 style={{ marginTop: 12 }}>TauAppAll</h2>
        <p className="muted">{error}</p>
      </main>
    );
  }
  return (
    <>
      <main className={`page ${nav ? 'with-nav' : ''}`}>
        {showBack && <WebBackBar />}
        {children}
      </main>
      {nav && <BottomNav />}
    </>
  );
}

export function Loader() {
  const { t } = useT();
  return (
    <div className="loader">
      <Ico icon={CircleNotchIcon} size={20} weight="bold" className="spin" /> {t('Загрузка…')}
    </div>
  );
}

export function Empty({ icon, text, children }: { icon: Icon; text: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="big-emoji">
        <AppIcon icon={icon} size="lg" tone="tint" />
      </div>
      <p className="muted">{text}</p>
      {children}
    </div>
  );
}

export function Chips({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  const { t } = useT();
  return (
    <div className="chips">
      {options.map((o) => (
        <button
          type="button"
          key={o}
          className={`chip ${value === o ? 'active' : ''}`}
          onClick={() => {
            haptic();
            onChange(value === o ? '' : o);
          }}
        >
          {t(o)}
        </button>
      ))}
    </div>
  );
}

export function ComplaintButton({ targetUserId, listingId }: { targetUserId: number; listingId?: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const { t } = useT();

  async function send() {
    if (!reason) return alertMsg(t('Выберите причину'));
    setBusy(true);
    try {
      await api('/api/complaints', { body: { target_user_id: targetUserId, listing_id: listingId, reason, comment } });
      haptic('success');
      setOpen(false);
      alertMsg(t('Жалоба отправлена. Администратор её рассмотрит.'));
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button className="btn ghost danger-text" onClick={() => setOpen(true)}>
        <Ico icon={WarningIcon} size={18} /> {t('Пожаловаться')}
      </button>
    );
  }
  return (
    <div className="card">
      <div className="label">{t('Причина жалобы')}</div>
      <Chips options={COMPLAINT_REASONS} value={reason} onChange={setReason} />
      <textarea
        className="input"
        rows={3}
        maxLength={500}
        placeholder={t('Опишите, что произошло (необязательно)')}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
      />
      <div className="row">
        <button className="btn secondary" onClick={() => setOpen(false)}>
          {t('Отмена')}
        </button>
        <button className="btn danger" disabled={busy} onClick={send}>
          {busy ? t('Отправка…') : t('Отправить')}
        </button>
      </div>
    </div>
  );
}
