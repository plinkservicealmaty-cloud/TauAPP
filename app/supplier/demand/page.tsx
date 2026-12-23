'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChartBarIcon, MagnifyingGlassIcon, MapPinIcon, PaperPlaneTiltIcon, PlusIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon } from '@/components/ui';
import { useT } from '@/components/AppProvider';
import { api, alertMsg, confirmMsg, haptic } from '@/lib/client';
import { CITIES, REPAIR_SECTIONS } from '@/lib/catalog';

type Item = { source: 'parts' | 'repair'; key: string; label: string; users: number; cities: string[]; last_day: string };

/** Ссылка «Добавить товар» с подсказкой: для «Всё для ремонта» — раздел и подраздел, для запчастей — название. */
function addHref(it: Item) {
  const parts = it.label.split(' · ');
  if (it.source === 'repair') {
    const sec = REPAIR_SECTIONS.find((s) => s.name === parts[0]);
    if (sec) {
      const sub = parts[1] && sec.subs.includes(parts[1]) ? parts[1] : '';
      const rest = parts.slice(sub ? 2 : 1).join(' ');
      const p = new URLSearchParams({ section: sec.key });
      if (sub) p.set('sub', sub);
      if (rest) p.set('title', rest);
      return `/supplier/product/new?${p}`;
    }
  }
  // «iPhone 14 Pro Max · Задняя крышка» → «Задняя крышка iPhone 14 Pro Max»
  const title = parts.length >= 2 ? [...parts.slice(1), parts[0]].join(' ') : it.label;
  return `/supplier/product/new?${new URLSearchParams({ title })}`;
}

/**
 * Склад → «Что ищут, но не находят»: запросы мастеров, по которым у поставщиков ничего не нашлось.
 * Сколько разных мастеров искали и в каких городах. Добавьте товар — и в следующий раз мастер его найдёт.
 */
export default function DemandPage() {
  const { t } = useT();
  const [days, setDays] = useState(7);
  const [city, setCity] = useState('');
  const [source, setSource] = useState<'' | 'parts' | 'repair'>('');
  const [items, setItems] = useState<Item[] | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setItems(null);
    const p = new URLSearchParams({ days: String(days) });
    if (city) p.set('city', city);
    if (source) p.set('source', source);
    api<{ items: Item[]; isAdmin: boolean }>(`/api/demand?${p}`)
      .then((r) => {
        setItems(r.items);
        setIsAdmin(r.isAdmin);
        setErr(null);
      })
      .catch((e) => setErr((e as Error).message));
  }, [days, city, source]);

  async function send(test: boolean) {
    if (!test && !(await confirmMsg('Разослать сводку всем одобренным поставщикам сейчас?'))) return;
    setBusy(true);
    try {
      const r = await api<{ items: number; sent: number; blocked: number }>('/api/demand', { body: { test } });
      haptic('success');
      alertMsg(r.items ? `Готово: отправлено ${r.sent}${r.blocked ? `, не доставлено ${r.blocked} (бот заблокирован)` : ''}.` : 'Пока нечего отправлять: нет запросов, которые искали хотя бы 2 мастера.');
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (err) return <Page nav={false}><Empty icon={ChartBarIcon} text={err} /></Page>;

  const max = Math.max(1, ...(items ?? []).map((i) => i.users));

  return (
    <Page nav={false}>
      <h1>{t('Что ищут, но не находят')}</h1>
      <p className="muted small" style={{ marginTop: -4 }}>
        {t('Запросы мастеров, по которым у поставщиков ничего не нашлось. Добавьте эти товары — их уже ищут.')}
      </p>

      <div className="filters" style={{ paddingTop: 0, marginBottom: 12 }}>
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" className={`pill ${days === d ? 'on' : ''}`} onClick={() => setDays(d)}>
            {t('{n} дней', { n: d })}
          </button>
        ))}
        <label className={`pill-wrap ${city ? 'on' : ''}`}>
          <Ico icon={MapPinIcon} size={14} />
          <select value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t('Весь Казахстан')}</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>{t(c)}</option>
            ))}
          </select>
        </label>
        <select className={`pill ${source ? 'on' : ''}`} value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
          <option value="">{t('Все разделы')}</option>
          <option value="parts">{t('Запчасти')}</option>
          <option value="repair">{t('Всё для ремонта')}</option>
        </select>
      </div>

      {items === null ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty
          icon={MagnifyingGlassIcon}
          text={t('Пока пусто: всё, что искали мастера, нашлось у поставщиков. Статистика копится с момента обновления — загляните позже.')}
        />
      ) : (
        items.map((it, i) => (
          <div key={`${it.source}:${it.key}`} className="card demand-row">
            <span className="demand-rank">{i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="demand-label">{it.label.split(' · ').map((p) => t(p)).join(' · ')}</div>
              <div className="demand-bar"><span style={{ width: `${Math.round((it.users / max) * 100)}%` }} /></div>
              <div className="muted small">
                {t('Искали мастеров: {n}', { n: it.users })}
                {it.cities.length > 0 && ` · ${it.cities.slice(0, 3).map((c) => t(c)).join(', ')}${it.cities.length > 3 ? '…' : ''}`}
              </div>
            </div>
            <Link href={addHref(it)} className="icon-btn demand-add" aria-label={t('Добавить товар')} onClick={() => haptic()}>
              <Ico icon={PlusIcon} weight="bold" size={20} />
            </Link>
          </div>
        ))
      )}

      {isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          <p className="small muted" style={{ margin: '0 0 10px' }}>
            Каждый понедельник в 9:00 бот сам присылает поставщикам топ-10 запросов за неделю (если задан CRON_SECRET на Vercel). Можно отправить и сейчас.
          </p>
          <div className="row">
            <button type="button" className="btn secondary" disabled={busy} onClick={() => send(true)}>
              <Ico icon={PaperPlaneTiltIcon} size={18} /> Прислать мне
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => send(false)}>
              Разослать поставщикам
            </button>
          </div>
        </div>
      )}

      <div className="guest-foot small muted">
        <AppIcon icon={ChartBarIcon} size="sm" tone="tint" />
        <span>{t('Считаем каждого мастера один раз в день — повторные поиски не накручивают цифры. Имена мастеров не показываем.')}</span>
      </div>
    </Page>
  );
}
