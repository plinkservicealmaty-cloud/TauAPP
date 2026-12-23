'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BellRingingIcon, BellSlashIcon, MagnifyingGlassIcon, MapPinIcon, MegaphoneIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { Page, ListingCard, Loader, Empty, Card, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import InstallHint from '@/components/InstallHint';
import { MarketSwitch } from '@/components/ServiceBits';
import SupplierOffers from '@/components/SupplierOffers';
import PriceHint from '@/components/PriceHint';
import { WantedEntry, wantedNewHref } from '@/components/WantedBits';
import { api, alertMsg, haptic } from '@/lib/client';
import { useScreenMemory } from '@/lib/useScreenMemory';
import { BRANDS, CITIES, CONDITIONS, PARTS, QUALITIES } from '@/lib/catalog';
import { Alert, alertTitle, sameAlert } from '@/lib/alerts-shared';

const SORTS = [
  { v: '', label: 'Сначала новые' },
  { v: 'price_asc', label: 'Сначала дешёвые' },
  { v: 'price_desc', label: 'Сначала дорогие' },
];

type Memory = {
  q: string;
  city: string | null;
  brand: string;
  model: string;
  part: string;
  condition: string;
  quality: string;
  warranty?: boolean;
  sort: string;
  items: Card[];
  page: number;
  hasMore: boolean;
};

export default function SearchPage() {
  const { me, mode } = useApp();
  const { t } = useT();
  // Фильтры, список и прокрутка переживают переход в объявление и «Назад»
  const { saved, fresh, remember } = useScreenMemory<Memory>('pp_mem_search');
  const keep = fresh && saved ? saved : null; // список берём из памяти, только если он свежий
  const [q, setQ] = useState(saved?.q ?? '');
  const [city, setCity] = useState<string | null>(saved?.city ?? null); // null = ещё не подставили город пользователя
  const [brand, setBrand] = useState(saved?.brand ?? '');
  const [model, setModel] = useState(saved?.model ?? '');
  const [part, setPart] = useState(saved?.part ?? '');
  const [condition, setCondition] = useState(saved?.condition ?? '');
  const [quality, setQuality] = useState(saved?.quality ?? '');
  const [warranty, setWarranty] = useState(saved?.warranty ?? false); // только с гарантией
  const [sort, setSort] = useState(saved?.sort ?? '');
  const [items, setItems] = useState<Card[]>(keep?.items ?? []);
  const [page, setPage] = useState(keep?.page ?? 0);
  const [hasMore, setHasMore] = useState(keep?.hasMore ?? false);
  const [loading, setLoading] = useState(!keep);
  const reqId = useRef(0);
  const skipLoad = useRef(!!keep && keep.city !== null);

  useEffect(() => {
    remember({ q, city, brand, model, part, condition, quality, warranty, sort, items, page, hasMore });
  }, [q, city, brand, model, part, condition, quality, warranty, sort, items, page, hasMore, remember]);

  // Подписки на поиск: «сообщать о новых объявлениях» по выбранным бренду / модели / детали / городу
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [alertBusy, setAlertBusy] = useState(false);
  useEffect(() => {
    api<{ items: Alert[] }>('/api/alerts')
      .then((r) => setAlerts(r.items))
      .catch(() => setAlerts(null)); // таблицы ещё нет — кнопку просто не показываем
  }, []);
  const current = { brand: brand || null, model: model || null, part: part || null, city: city || null };
  const currentAlert = alerts?.find((a) => sameAlert(a, current)) ?? null;
  const canSubscribe = alerts !== null && !!(brand || part);

  async function toggleAlert() {
    setAlertBusy(true);
    try {
      if (currentAlert) {
        await api(`/api/alerts?id=${currentAlert.id}`, { method: 'DELETE' });
        setAlerts((a) => (a ?? []).filter((x) => x.id !== currentAlert.id));
        haptic();
      } else {
        const r = await api<{ item: Alert }>('/api/alerts', { body: current });
        setAlerts((a) => [r.item, ...(a ?? []).filter((x) => x.id !== r.item.id)]);
        haptic('success');
        alertMsg(t('Готово! Бот напишет, когда появится новое объявление или поступление у поставщика: {what}', { what: alertTitle(r.item, t) }));
      }
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setAlertBusy(false);
    }
  }

  const brandModels = BRANDS.find((b) => b.name === brand)?.models ?? [];

  // Открыли по кнопке из бота («🔎 Искать в TauAppAll» после разбора panic): ?brand=&model=&part= или ?q=
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const b = BRANDS.find((x) => x.name === sp.get('brand'));
    const p = PARTS.find((x) => x.name === sp.get('part'))?.name ?? '';
    const q0 = (sp.get('q') || '').trim().slice(0, 100);
    if (!b && !p && !q0) return;
    skipLoad.current = false;
    setQ(q0);
    setBrand(b?.name ?? '');
    const m = sp.get('model') || '';
    setModel(b && b.models.includes(m) ? m : '');
    setPart(p);
    setCondition('');
    setQuality('');
  }, []);

  // По умолчанию ищем в городе мастера (только при первом открытии — выбранный город не перезаписываем)
  useEffect(() => {
    if (me && city === null) setCity(me.user.city || '');
  }, [me, city]);

  useEffect(() => {
    if (city === null) return;
    // Вернулись «Назад» — список уже на экране, заново не грузим
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    const t = setTimeout(() => load(0), q ? 350 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, city, brand, model, part, condition, quality, warranty, sort]);

  async function load(p: number) {
    const id = ++reqId.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (q.trim()) params.set('q', q.trim());
    if (city) params.set('city', city);
    if (brand) params.set('brand', brand);
    if (model) params.set('model', model);
    if (part) params.set('part', part);
    if (condition) params.set('condition', condition);
    if (quality) params.set('quality', quality);
    if (warranty) params.set('warranty', '1');
    if (sort) params.set('sort', sort);
    try {
      const res = await api<{ items: Card[]; hasMore: boolean }>(`/api/listings?${params}`);
      if (id !== reqId.current) return;
      setItems((prev) => (p === 0 ? res.items : [...prev, ...res.items]));
      setHasMore(res.hasMore);
      setPage(p);
    } catch {
      if (id === reqId.current && p === 0) setItems([]);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }

  const filtersOn = !!(brand || model || part || condition || quality || city || warranty);
  const activeCount = [brand, model, part, condition, quality, city, warranty].filter(Boolean).length;
  function resetFilters() {
    haptic();
    setCity('');
    setBrand('');
    setModel('');
    setPart('');
    setCondition('');
    setQuality('');
    setWarranty(false);
  }

  return (
    <Page>
      <div className="search-box">
        <MarketSwitch active="parts" />
        <div className="search-input">
          <Ico icon={MagnifyingGlassIcon} size={18} weight="bold" />
          <input
            type="search"
            placeholder={t('Например: iPhone 13 дисплей')}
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
          {/* «✕ 3» — сколько фильтров включено; нажатие сбрасывает все */}
          {filtersOn && (
            <button type="button" className="pill reset" onClick={resetFilters} aria-label={t('Сбросить фильтры')}>
              <Ico icon={XIcon} weight="bold" size={14} /> {activeCount}
            </button>
          )}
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
              setModel(''); // модели другого бренда не подходят
            }}
          >
            <option value="">{t('Все бренды')}</option>
            {BRANDS.map((b) => (
              <option key={b.name} value={b.name}>{t(b.name)}</option>
            ))}
          </select>
          {/* Модель — появляется после выбора бренда */}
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
          <select className={`pill ${quality ? 'on' : ''}`} value={quality} onChange={(e) => setQuality(e.target.value)}>
            <option value="">{t('Любое качество')}</option>
            {QUALITIES.map((x) => (
              <option key={x} value={x}>{t(x)}</option>
            ))}
          </select>
          <select className={`pill ${condition ? 'on' : ''}`} value={condition} onChange={(e) => setCondition(e.target.value)}>
            <option value="">{t('Любое состояние')}</option>
            {CONDITIONS.map((x) => (
              <option key={x} value={x}>{t(x)}</option>
            ))}
          </select>
          <button type="button" className={`pill ${warranty ? 'on' : ''}`} onClick={() => { haptic(); setWarranty((w) => !w); }}>
            {t('С гарантией')}
          </button>
          <select className="pill" value={sort} onChange={(e) => setSort(e.target.value)}>
            {SORTS.map((s) => (
              <option key={s.v} value={s.v}>{t(s.label)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Подписка на поиск: бот напишет о новых объявлениях по этим фильтрам */}
      {canSubscribe && (
        <button type="button" className={`card alert-bar ${currentAlert ? 'on' : ''}`} disabled={alertBusy} onClick={toggleAlert}>
          <Ico icon={currentAlert ? BellSlashIcon : BellRingingIcon} size={20} />
          <span className="alert-text">
            <b>{currentAlert ? t('Вы подписаны на новые поступления') : t('Сообщать о новых поступлениях')}</b>
            <span className="muted small">{alertTitle(current, t)}</span>
          </span>
          <span className="small alert-action">{currentAlert ? t('Отключить') : t('Включить')}</span>
        </button>
      )}

      {/* Средние цены на выбранную деталь и модель */}
      {model && part && <PriceHint model={model} part={part} className="price-hint-search" />}

      {/* «Ищу запчасть» и лента «Ищут» (запросы мастеров с ценами от продавцов) */}
      <WantedEntry brand={brand} model={model} part={part} city={city} />

      {/* Вне Telegram: подсказка установить на экран телефона (сама скрывается, если уже установлено) */}
      {mode === 'web' && <InstallHint t={t} />}

      {/* Предложения поставщиков по тому же запросу: сначала свой город, с ценами */}
      <SupplierOffers q={q} brand={brand} model={model} part={part} city={city} />

      {loading && items.length === 0 ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={MagnifyingGlassIcon} text={q || filtersOn ? t('Ничего не нашлось. Попробуйте убрать фильтры или изменить запрос.') : t('Пока нет объявлений. Будьте первым!')}>
          {filtersOn && (
            <button className="btn secondary" onClick={resetFilters}>
              {t('Сбросить фильтры')}
            </button>
          )}
          {/* Не нашли — попросить продавцов: «Ищу запчасть» с уже выбранными фильтрами */}
          {(q.trim() || brand || part) && (
            <>
              <div className="spacer" />
              <Link href={wantedNewHref({ brand, model, part, city, note: q.trim() })} className="btn accent">
                <Ico icon={MegaphoneIcon} size={18} /> {t('Разместить запрос «Ищу»')}
              </Link>
              <p className="muted small" style={{ marginTop: 6 }}>{t('Продавцы пришлют цены — бот сообщит.')}</p>
            </>
          )}
          <div className="spacer" />
          <Link href="/new" className={`btn ${q.trim() || brand || part ? 'secondary' : 'accent'}`}>
            <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Добавить запчасть')}
          </Link>
        </Empty>
      ) : (
        <>
          {items.map((it) => (
            <ListingCard key={it.id} item={it} />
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
