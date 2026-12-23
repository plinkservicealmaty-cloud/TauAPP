'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { GlobeIcon, MagnifyingGlassIcon, MapPinIcon, PlusIcon, BriefcaseIcon, XIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { MarketSwitch, ServiceCard, ServiceCardT, ServiceRules, SECTION_ICON } from '@/components/ServiceBits';
import { api } from '@/lib/client';
import { useScreenMemory } from '@/lib/useScreenMemory';
import { CITIES, SERVICE_SECTIONS } from '@/lib/catalog';

type Memory = {
  q: string;
  city: string | null;
  section: string;
  sub: string;
  remote: boolean;
  mine: boolean;
  items: ServiceCardT[];
  page: number;
  hasMore: boolean;
};

export default function OutsourcePage() {
  const { me } = useApp();
  const { t } = useT();
  const { saved, fresh, remember } = useScreenMemory<Memory>('pp_mem_outsource');
  const keep = fresh && saved ? saved : null;
  const [q, setQ] = useState(saved?.q ?? '');
  const [city, setCity] = useState<string | null>(saved?.city ?? null);
  const [section, setSection] = useState(saved?.section ?? '');
  const [sub, setSub] = useState(saved?.sub ?? '');
  const [remote, setRemote] = useState(saved?.remote ?? false);
  const [mine, setMine] = useState(saved?.mine ?? false);
  const [items, setItems] = useState<ServiceCardT[]>(keep?.items ?? []);
  const [page, setPage] = useState(keep?.page ?? 0);
  const [hasMore, setHasMore] = useState(keep?.hasMore ?? false);
  const [loading, setLoading] = useState(!keep);
  const [err, setErr] = useState<string | null>(null);
  const reqId = useRef(0);
  const skipLoad = useRef(!!keep && keep.city !== null);

  useEffect(() => {
    remember({ q, city, section, sub, remote, mine, items, page, hasMore });
  }, [q, city, section, sub, remote, mine, items, page, hasMore, remember]);

  // Открыли по кнопке из бота («🛠 Мастера по ремонту плат»): ?section=repair&sub=…
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const s = SERVICE_SECTIONS.find((x) => x.key === sp.get('section'));
    if (!s) return;
    const sb = sp.get('sub') || '';
    skipLoad.current = false;
    setMine(false);
    setQ('');
    setSection(s.key);
    setSub(s.subs.includes(sb) ? sb : '');
  }, []);

  // По умолчанию — город мастера
  useEffect(() => {
    if (me && city === null) setCity(me.user.city || '');
  }, [me, city]);

  useEffect(() => {
    if (city === null) return;
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    const tm = setTimeout(() => load(0), q ? 350 : 0);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, city, section, sub, remote, mine]);

  async function load(p: number) {
    const id = ++reqId.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    if (mine) params.set('mine', '1');
    else {
      if (q.trim()) params.set('q', q.trim());
      if (city) params.set('city', city);
      if (section) params.set('section', section);
      if (section && sub) params.set('sub', sub);
      if (remote) params.set('remote', '1');
    }
    try {
      const res = await api<{ items: ServiceCardT[]; hasMore: boolean }>(`/api/services?${params}`);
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

  const sec = SERVICE_SECTIONS.find((s) => s.key === section) ?? null;
  const filtersOn = !!(section || remote || city || q);

  function newService() {
    try {
      sessionStorage.setItem('pp_service_section', section);
    } catch {
      /* приватный режим */
    }
  }

  return (
    <Page>
      <div className="search-box">
        <MarketSwitch active="outsource" />
        {!mine && (
          <>
            <div className="search-input">
              <Ico icon={MagnifyingGlassIcon} size={18} weight="bold" />
              <input
                type="search"
                placeholder={t('Например: замена стекла 14 Pro')}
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
                <select value={city ?? ''} onChange={(e) => setCity(e.target.value)}>
                  <option value="">{t('Весь Казахстан')}</option>
                  {CITIES.map((c) => (
                    <option key={c} value={c}>{t(c)}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={`pill ${remote ? 'on' : ''}`}
                onClick={() => {
                  // Удалённая работа — по всему Казахстану, поэтому город сбрасываем (можно выбрать снова)
                  if (!remote) setCity('');
                  setRemote(!remote);
                }}
              >
                <Ico icon={GlobeIcon} size={14} /> {t('Удалённо')}
              </button>
            </div>
          </>
        )}
      </div>

      {/* Разделы */}
      {!mine && (
        <div className="section-tiles">
          {SERVICE_SECTIONS.map((s) => {
            const Glyph = SECTION_ICON[s.key];
            const on = section === s.key;
            return (
              <button
                key={s.key}
                type="button"
                className={`card section-tile ${on ? 'on' : ''}`}
                onClick={() => {
                  setSection(on ? '' : s.key);
                  setSub('');
                }}
              >
                <span className={`app-icon ${on ? 'accent' : 'tint'}`}>
                  <Glyph size={26} weight="fill" />
                </span>
                <span className="small">{t(s.name)}</span>
              </button>
            );
          })}
        </div>
      )}

      {!mine && sec && (
        <div className="chips">
          {sec.subs.map((s) => (
            <button key={s} type="button" className={`chip ${sub === s ? 'active' : ''}`} onClick={() => setSub(sub === s ? '' : s)}>
              {t(s)}
            </button>
          ))}
        </div>
      )}

      {!mine && sec?.rules && <ServiceRules />}

      <div className="row" style={{ marginBottom: 12 }}>
        <Link href="/service/new" className="btn" onClick={newService}>
          <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Разместить услугу')}
        </Link>
        <button type="button" className={`btn ${mine ? '' : 'secondary'}`} style={{ flex: 'none', width: 'auto' }} onClick={() => setMine(!mine)}>
          <Ico icon={BriefcaseIcon} size={18} /> {mine ? t('Все услуги') : t('Мои')}
        </button>
      </div>

      {loading && items.length === 0 ? (
        <Loader />
      ) : err ? (
        <Empty icon={BriefcaseIcon} text={err} />
      ) : items.length === 0 ? (
        <Empty
          icon={BriefcaseIcon}
          text={mine ? t('Вы ещё не разместили ни одной услуги.') : filtersOn ? t('Ничего не нашлось. Попробуйте другой город или раздел.') : t('Услуг пока нет. Разместите свою первой!')}
        />
      ) : (
        <>
          {items.map((it) => (
            <ServiceCard key={it.id} item={it} showStatus={mine} />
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
