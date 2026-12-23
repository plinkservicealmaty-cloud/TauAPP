'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BriefcaseIcon, MagnifyingGlassIcon, MapPinIcon, PlusIcon, RecycleIcon, SealCheckIcon, SparkleIcon, StorefrontIcon, XIcon,
} from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon, ProductCard, ProductCardT } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { MarketSwitch } from '@/components/ServiceBits';
import { REPAIR_ICON, UsedCard, UsedCardT } from '@/components/RepairBits';
import { api, haptic } from '@/lib/client';
import { useScreenMemory } from '@/lib/useScreenMemory';
import { CITIES, REPAIR_SECTIONS, repairSectionByKey } from '@/lib/catalog';

type Cond = 'new' | 'used';
type Item = ProductCardT | UsedCardT;
type Memory = {
  section: string;
  sub: string;
  q: string;
  city: string;
  cond: Cond | null;
  mine: boolean;
  items: Item[];
  page: number;
  hasMore: boolean;
};

// Открыли карточку из списка → при возврате «Назад» не спрашиваем снова «новое или б/у».
// Ушли добавлять товар / объявление → тоже не спрашиваем, но список загружаем заново (чтобы было видно новое).
const KEEP_FLAG = 'pp_repair_keep';
const RELOAD_FLAG = 'pp_repair_reload';
function readFlag(key: string) {
  try {
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}
function setFlag(key: string, on: boolean) {
  try {
    if (on) sessionStorage.setItem(key, '1');
    else sessionStorage.removeItem(key);
  } catch {
    /* приватный режим */
  }
}
const readKeepFlag = () => readFlag(KEEP_FLAG);
const setKeepFlag = (on: boolean) => setFlag(KEEP_FLAG, on);

/**
 * «Всё для ремонта»: Оборудование · Инструменты · Расходники.
 * Новые товары выкладывают поставщики. В «Оборудовании» сначала спрашиваем «новое или б/у» —
 * вопрос появляется снова, когда мастер ушёл из списка и вернулся. Б/у выкладывают только проверенные мастера.
 */
export default function RepairPage() {
  const { me } = useApp();
  const { t } = useT();
  const { saved, fresh, remember } = useScreenMemory<Memory>('pp_mem_repair');
  const [returning] = useState(readKeepFlag);
  const [reload] = useState(() => readFlag(RELOAD_FLAG));
  const keep = fresh && returning && saved ? saved : null;
  const keepList = keep && !reload ? keep : null; // загруженный список возвращаем, только если не нужно обновить

  const [section, setSection] = useState<string>(repairSectionByKey(saved?.section)?.key ?? 'equipment');
  const [sub, setSub] = useState(saved?.sub ?? '');
  const [q, setQ] = useState(saved?.q ?? '');
  const [city, setCity] = useState(saved?.city ?? '');
  const [cond, setCond] = useState<Cond | null>(keep?.cond ?? null);
  const [mine, setMine] = useState(keep?.mine ?? false);
  const [items, setItems] = useState<Item[]>(keepList?.items ?? []);
  const [page, setPage] = useState(keepList?.page ?? 0);
  const [hasMore, setHasMore] = useState(keepList?.hasMore ?? false);
  const [loading, setLoading] = useState(!keepList); // сразу «загрузка», а не «пусто» на долю секунды
  const [err, setErr] = useState<string | null>(null);
  const reqId = useRef(0);
  const skipLoad = useRef(!!keepList);

  useEffect(() => {
    setKeepFlag(false);
    setFlag(RELOAD_FLAG, false);
  }, []);

  useEffect(() => {
    remember({ section, sub, q, city, cond, mine, items, page, hasMore });
  }, [section, sub, q, city, cond, mine, items, page, hasMore, remember]);

  const sec = repairSectionByKey(section) ?? REPAIR_SECTIONS[0];
  const isEquipment = sec.key === 'equipment';
  const asking = isEquipment && cond === null; // показываем вопрос «новое или б/у» вместо списка
  const used = isEquipment && cond === 'used';

  useEffect(() => {
    if (skipLoad.current) {
      skipLoad.current = false;
      return;
    }
    if (asking) {
      reqId.current++;
      setItems([]);
      setLoading(false);
      return;
    }
    const tm = setTimeout(() => load(0), q ? 350 : 0);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, sub, q, city, cond, mine]);

  async function load(p: number) {
    const id = ++reqId.current;
    setLoading(true);
    const params = new URLSearchParams({ page: String(p) });
    let url: string;
    if (used) {
      if (mine) params.set('mine', '1');
      else {
        if (sub) params.set('sub', sub);
        if (city) params.set('city', city);
        if (q.trim()) params.set('q', q.trim());
      }
      url = `/api/used?${params}`;
    } else {
      params.set('section', sec.key);
      if (sub) params.set('sub', sub);
      if (city) params.set('city', city);
      if (q.trim()) params.set('q', q.trim());
      url = `/api/repair?${params}`;
    }
    try {
      const res = await api<{ items: Item[]; hasMore: boolean }>(url);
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

  function pickSection(key: string) {
    if (key === section) return;
    haptic();
    setSection(key);
    setSub('');
    setMine(false);
    setCond(null); // ушли из «Оборудования» — при возврате спросим снова
    setItems([]);
  }

  function choose(c: Cond) {
    haptic();
    setCond(c);
    setMine(false);
    setSub('');
    setItems([]);
  }

  // Ушли добавлять: вернётся — тот же список без вопроса «новое или б/у», но с новым товаром
  function leaveToAdd() {
    setKeepFlag(true);
    setFlag(RELOAD_FLAG, true);
  }

  function newUsed() {
    leaveToAdd();
    try {
      sessionStorage.setItem('pp_used_sub', sub);
    } catch {
      /* приватный режим */
    }
  }

  const isSupplier = me?.supplier?.status === 'approved';
  const verified = !!me?.user.verified;
  const addProductHref = `/supplier/product/new?section=${sec.key}${sub ? `&sub=${encodeURIComponent(sub)}` : ''}`;
  const filtersOn = !!(sub || city || q);

  return (
    <Page>
      <div className="search-box">
        <MarketSwitch active="repair" />

        <div className="seg sub" role="tablist">
          {REPAIR_SECTIONS.map((s) => {
            const Glyph = REPAIR_ICON[s.key];
            return (
              <button key={s.key} type="button" className={section === s.key ? 'on' : ''} onClick={() => pickSection(s.key)}>
                <Glyph size={18} weight="fill" /> {t(s.name)}
              </button>
            );
          })}
        </div>

        {!asking && !mine && (
          <>
            <div className="search-input" style={{ marginTop: 10 }}>
              <Ico icon={MagnifyingGlassIcon} size={18} weight="bold" />
              <input
                type="search"
                placeholder={isEquipment ? t('Например: паяльная станция, микроскоп') : sec.key === 'tools' ? t('Например: отвертка, пинцет') : t('Например: флюс, клей B-7000')}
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
              {isEquipment && (
                <>
                  <button type="button" className={`pill ${cond === 'new' ? 'on' : ''}`} onClick={() => choose('new')}>
                    <Ico icon={SparkleIcon} size={14} /> {t('Новое')}
                  </button>
                  <button type="button" className={`pill ${cond === 'used' ? 'on' : ''}`} onClick={() => choose('used')}>
                    <Ico icon={RecycleIcon} size={14} /> {t('Б/у')}
                  </button>
                </>
              )}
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
            {/* Подраздел — выпадающим списком, как модели в «Запчастях» */}
            <div className="filters">
              <select className={`pill sub-pick ${sub ? 'on' : ''}`} value={sub} onChange={(e) => setSub(e.target.value)}>
                <option value="">{t('Все подразделы')}</option>
                {sec.subs.map((s) => (
                  <option key={s} value={s}>{t(s)}</option>
                ))}
              </select>
            </div>
          </>
        )}
      </div>

      {asking ? (
        // Вопрос «новое или б/у» — исчезает после выбора, пока мастер не уйдёт из списка
        <div className="card cond-ask">
          <AppIcon icon={REPAIR_ICON.equipment} size="lg" tone="tint" />
          <h2 style={{ margin: '10px 0 4px' }}>{t('Вы ищете новое или б/у?')}</h2>
          <p className="muted small" style={{ margin: 0 }}>{t('Новое — от поставщиков. Б/у — от проверенных мастеров.')}</p>
          <div className="row">
            <button type="button" className="btn secondary" onClick={() => choose('new')}>
              <Ico icon={SparkleIcon} size={26} /> {t('Новое')}
            </button>
            <button type="button" className="btn secondary" onClick={() => choose('used')}>
              <Ico icon={RecycleIcon} size={26} /> {t('Б/у')}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Кто может выкладывать */}
          {used ? (
            verified ? (
              <div className="row" style={{ marginBottom: 12 }}>
                <Link href="/used/new" className="btn" onClick={newUsed}>
                  <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Продать б/у')}
                </Link>
                <button type="button" className={`btn ${mine ? '' : 'secondary'}`} style={{ flex: 'none', width: 'auto' }} onClick={() => setMine(!mine)}>
                  <Ico icon={BriefcaseIcon} size={18} /> {mine ? t('Все') : t('Мои')}
                </button>
              </div>
            ) : (
              <div className="card small muted inline" style={{ gap: 8, marginBottom: 12, display: 'flex' }}>
                <Ico icon={SealCheckIcon} size={18} />
                <span style={{ flex: 1 }}>{t('Б/у оборудование выкладывают только проверенные мастера — так меньше риска нарваться на мошенника.')}</span>
                <Link href="/verify" className="btn small secondary" style={{ width: 'auto', flex: 'none' }}>{t('Получить галочку')}</Link>
              </div>
            )
          ) : isSupplier ? (
            <Link href={addProductHref} className="btn secondary" style={{ marginBottom: 12 }} onClick={leaveToAdd}>
              <Ico icon={PlusIcon} weight="bold" size={18} /> {t('Добавить товар')}
            </Link>
          ) : (
            <div className="card small muted inline" style={{ gap: 8, marginBottom: 12, display: 'flex' }}>
              <Ico icon={StorefrontIcon} size={18} />
              <span style={{ flex: 1 }}>{t('Новые товары здесь выкладывают поставщики.')}</span>
              <Link href="/supplier" className="btn small secondary" style={{ width: 'auto', flex: 'none' }}>{t('Стать поставщиком')}</Link>
            </div>
          )}

          {loading && items.length === 0 ? (
            <Loader />
          ) : err ? (
            <Empty icon={REPAIR_ICON[sec.key]} text={err} />
          ) : items.length === 0 ? (
            <Empty
              icon={REPAIR_ICON[sec.key]}
              text={
                used
                  ? mine
                    ? t('Вы ещё не выставили б/у оборудование.')
                    : filtersOn
                      ? t('Ничего не нашлось. Попробуйте другой город или подраздел.')
                      : t('Б/у оборудования пока нет.')
                  : filtersOn
                    ? t('Ничего не нашлось. Попробуйте другой город или подраздел.')
                    : t('В этом разделе пока нет товаров — поставщики скоро добавят.')
              }
            />
          ) : (
            <>
              <div onClickCapture={() => setKeepFlag(true)}>
                {items.map((it) =>
                  used ? (
                    <UsedCard key={it.id} item={it as UsedCardT} showStatus={mine} />
                  ) : (
                    <ProductCard key={it.id} item={it as ProductCardT} />
                  ),
                )}
              </div>
              {hasMore && (
                <button className="btn secondary" disabled={loading} onClick={() => load(page + 1)}>
                  {loading ? t('Загрузка…') : t('Показать ещё')}
                </button>
              )}
            </>
          )}
        </>
      )}
    </Page>
  );
}
