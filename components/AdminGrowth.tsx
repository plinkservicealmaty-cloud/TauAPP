'use client';

import { useEffect, useState } from 'react';
import { Loader } from './ui';
import { api } from '@/lib/client';

type Day = { day: string; new_users: number; active: number; listings: number; wanted: number; offers: number; panics: number; searches: number; found: number };
type Growth = {
  days: Day[];
  totals: Record<
    'users' | 'dau' | 'wau' | 'mau' | 'returning' | 'new_7' | 'sellers_30' | 'with_city' | 'with_phone' | 'referred' | 'web_users' | 'push_users' | 'wanted_sent_30' | 'onboard_active',
    number
  > & { tracked_since: string | null };
  cities: { city: string; n: number }[];
};

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
const short = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

/** Столбики по дням: высота — значение, подпись — каждые 7 дней и последний день. */
function Bars({ title, days, pick, hint }: { title: string; days: Day[]; pick: (d: Day) => number; hint?: string }) {
  const vals = days.map(pick);
  const max = Math.max(1, ...vals);
  const sum = vals.reduce((s, v) => s + v, 0);
  const last7 = vals.slice(-7).reduce((s, v) => s + v, 0);
  return (
    <div className="card mini-chart">
      <div className="mini-chart-head small">
        <b>{title}</b>
        <span className="muted">за 7 дн.: {last7} · за {days.length} дн.: {sum}</span>
      </div>
      <div className="mini-bars" role="img" aria-label={`${title}: ${vals.join(', ')}`}>
        {days.map((d, i) => (
          <div key={d.day} className="mini-bar" title={`${short(d.day)}: ${vals[i]}`}>
            <span style={{ height: `${Math.round((vals[i] / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mini-axis small muted">
        <span>{short(days[0].day)}</span>
        <span>{short(days[Math.floor(days.length / 2)].day)}</span>
        <span>{short(days[days.length - 1].day)}</span>
      </div>
      {hint && <p className="small muted" style={{ margin: '4px 0 0' }}>{hint}</p>}
    </div>
  );
}

/** Админка → Сводка: активность мастеров, рост и графики за 30 дней. */
export default function AdminGrowth() {
  const [g, setG] = useState<Growth | null | undefined>(undefined);
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    api<{ growth: Growth | null; hint?: string }>('/api/admin?section=growth')
      .then((r) => {
        setG(r.growth);
        setHint(r.hint ?? null);
      })
      .catch((e) => {
        setG(null);
        setHint((e as Error).message);
      });
  }, []);

  if (g === undefined) return <Loader />;
  if (!g) return <div className="card small muted">{hint || 'Нет данных'}</div>;
  const T = g.totals;

  return (
    <>
      <div className="section-title">Активность мастеров</div>
      <div className="stats">
        {[
          ['Сегодня', T.dau],
          ['За 7 дней', T.wau],
          ['За 30 дней', T.mau],
          ['Возвращались (2+ дня)', T.returning],
          ['Новых за 7 дней', T.new_7],
          ['Выставляли за 30 дней', T.sellers_30],
          ['Указали город', `${T.with_city} (${pct(T.with_city, T.users)})`],
          ['С телефоном', `${T.with_phone} (${pct(T.with_phone, T.users)})`],
          ['По приглашению', `${T.referred} (${pct(T.referred, T.users)})`],
          ['Вход через Google', T.web_users],
          ['Push включён', T.push_users],
          ['Заявок разослано (30 дн.)', T.wanted_sent_30],
        ].map(([label, value]) => (
          <div className="stat" key={String(label)}>
            <b>{typeof value === 'number' ? value.toLocaleString('ru-RU') : value}</b>
            <span className="muted small">{label}</span>
          </div>
        ))}
      </div>
      {T.tracked_since && (
        <p className="small muted" style={{ margin: '6px 2px 0' }}>
          Активность считается с {short(T.tracked_since)} — до этого дня приложение её не записывало.
        </p>
      )}

      <div className="section-title">По дням</div>
      <Bars title="Новые мастера" days={g.days} pick={(d) => d.new_users} />
      <Bars title="Активные мастера" days={g.days} pick={(d) => d.active} hint="Сколько разных мастеров открывали приложение в этот день." />
      <Bars title="Новые объявления" days={g.days} pick={(d) => d.listings} />
      <Bars title="Заявки «Ищу запчасть»" days={g.days} pick={(d) => d.wanted} />
      <Bars title="Отклики на заявки" days={g.days} pick={(d) => d.offers} />
      <Bars title="Разборы panic" days={g.days} pick={(d) => d.panics} />
      <Bars title="Поиски" days={g.days} pick={(d) => d.searches} hint={`Нашли хоть что-то: ${pct(g.days.reduce((s, d) => s + d.found, 0), g.days.reduce((s, d) => s + d.searches, 0))}`} />

      {g.cities.length > 0 && (
        <>
          <div className="section-title">Города</div>
          <div className="card stack">
            {g.cities.map((c) => (
              <div key={c.city} className="trust-row">
                <span className="trust-label">{c.city}</span>
                <b className="trust-value">{c.n}</b>
              </div>
            ))}
            <div className="trust-row">
              <span className="trust-label muted">Не указан</span>
              <b className="trust-value muted">{T.users - T.with_city}</b>
            </div>
          </div>
        </>
      )}
    </>
  );
}
