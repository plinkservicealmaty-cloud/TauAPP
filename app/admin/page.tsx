'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChatsCircleIcon, CheckCircleIcon, HourglassMediumIcon, LockIcon, MagnifyingGlassIcon, ProhibitIcon, SealCheckIcon, StethoscopeIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from '@/components/ui';
import AdminSuppliers from '@/components/AdminSuppliers';
import AdminBroadcast from '@/components/AdminBroadcast';
import AdminVerification from '@/components/AdminVerification';
import AdminGrowth from '@/components/AdminGrowth';
import AdminWhatsApp from '@/components/AdminWhatsApp';
import { useApp } from '@/components/AppProvider';
import { api, alertMsg, confirmMsg, haptic, ago } from '@/lib/client';

type Stats = Record<'users' | 'verified' | 'phones' | 'listings' | 'active' | 'today' | 'complaints' | 'review' | 'views' | 'contacts' | 'suppliers' | 'supplierRequests' | 'products', number>;
type U = {
  id: number; first_name: string | null; last_name: string | null; username: string | null; phone: string | null;
  city: string | null; verified: boolean; blocked: boolean; under_review: boolean; free_left: number; created_at: string;
};
type Complaint = {
  id: string; reason: string; comment: string | null; created_at: string; listing_id: string | null;
  reporter: { id: number; first_name: string | null; username: string | null };
  target: { id: number; first_name: string | null; last_name: string | null; username: string | null; under_review: boolean; blocked: boolean; verified: boolean };
};

const name = (u: { first_name: string | null; last_name?: string | null }) =>
  [u.first_name, u.last_name].filter(Boolean).join(' ') || 'Без имени';

export default function AdminPage() {
  const { me } = useApp();
  const [tab, setTab] = useState<'stats' | 'complaints' | 'users' | 'suppliers' | 'verify' | 'broadcast' | 'whatsapp'>('stats');
  const [stats, setStats] = useState<Stats | null>(null);
  const [complaints, setComplaints] = useState<Complaint[] | null>(null);
  const [users, setUsers] = useState<U[] | null>(null);
  const [q, setQ] = useState('');
  const [onlyReview, setOnlyReview] = useState(false);

  const loadStats = useCallback(() => api<{ stats: Stats }>('/api/admin?section=stats').then((r) => setStats(r.stats)), []);
  const loadComplaints = useCallback(() => api<{ items: Complaint[] }>('/api/admin?section=complaints').then((r) => setComplaints(r.items)), []);
  const loadUsers = useCallback(() => {
    const params = new URLSearchParams({ section: 'users', q });
    if (onlyReview) params.set('filter', 'review');
    return api<{ items: U[] }>(`/api/admin?${params}`).then((r) => setUsers(r.items));
  }, [q, onlyReview]);

  // Ссылка из бота ведёт сразу на заявки поставщиков: /admin?tab=suppliers
  useEffect(() => {
    if (window.location.search.includes('tab=suppliers')) setTab('suppliers');
    if (window.location.search.includes('tab=verify')) setTab('verify');
    if (window.location.search.includes('tab=whatsapp')) setTab('whatsapp');
  }, []);

  useEffect(() => {
    if (!me?.isAdmin || tab === 'suppliers' || tab === 'verify' || tab === 'broadcast' || tab === 'whatsapp') return;
    const run = tab === 'stats' ? loadStats : tab === 'complaints' ? loadComplaints : loadUsers;
    const t = setTimeout(() => run().catch((e) => alertMsg(e.message)), tab === 'users' ? 300 : 0);
    return () => clearTimeout(t);
  }, [tab, me, loadStats, loadComplaints, loadUsers]);

  async function act(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !(await confirmMsg(confirmText))) return;
    try {
      await api('/api/admin', { body });
      haptic('success');
      if (tab === 'complaints') loadComplaints();
      if (tab === 'users') loadUsers();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (!me) return <Page nav={false}><Loader /></Page>;
  if (!me.isAdmin) return <Page nav={false}><Empty icon={LockIcon} text="Нет доступа" /></Page>;

  return (
    <Page nav={false}>
      <h1>Админ-панель</h1>
      <div className="tabs">
        {(['stats', 'complaints', 'users', 'suppliers', 'whatsapp', 'verify', 'broadcast'] as const).map((t) => (
          <button key={t} className={`btn small ${tab === t ? '' : 'secondary'}`} onClick={() => setTab(t)}>
            {t === 'stats' ? 'Сводка' : t === 'complaints' ? 'Жалобы' : t === 'users' ? 'Мастера' : t === 'suppliers' ? 'Поставщики' : t === 'whatsapp' ? 'WhatsApp' : t === 'verify' ? 'Галочки' : 'Рассылка'}
          </button>
        ))}
      </div>

      {tab === 'stats' &&
        (!stats ? (
          <Loader />
        ) : (
          <div className="stats">
            {[
              ['Пользователи', stats.users],
              ['Проверенные мастера', stats.verified],
              ['С телефоном', stats.phones],
              ['Объявлений всего', stats.listings],
              ['Активных', stats.active],
              ['Новых за 24 ч', stats.today],
              ['Просмотров', stats.views],
              ['Обращений', stats.contacts],
              ['Открытых жалоб', stats.complaints],
              ['На проверке', stats.review],
              ['Поставщиков', stats.suppliers],
              ['Заявок поставщиков', stats.supplierRequests],
              ['Товаров поставщиков', stats.products],
            ].map(([label, value]) => (
              <div className="stat" key={label}>
                <b>{Number(value).toLocaleString('ru-RU')}</b>
                <span className="muted small">{label}</span>
              </div>
            ))}
          </div>
        ))}
      {tab === 'stats' && stats && <AdminGrowth />}
      {tab === 'stats' && (
        <div className="btn-list" style={{ marginTop: 12 }}>
          <Link href="/supplier/demand" className="btn secondary">
            <Ico icon={MagnifyingGlassIcon} size={18} /> Что ищут, но не находят
          </Link>
          <Link href="/admin/panic" className="btn secondary">
            <Ico icon={StethoscopeIcon} size={18} /> Panic-full: база, проверка архива, статистика
          </Link>
          <Link href="/admin/chats" className="btn secondary">
            <Ico icon={ChatsCircleIcon} size={18} /> Чаты мастеров: просмотр и жалобы
          </Link>
        </div>
      )}

      {tab === 'complaints' &&
        (!complaints ? (
          <Loader />
        ) : complaints.length === 0 ? (
          <Empty icon={CheckCircleIcon} text="Открытых жалоб нет" />
        ) : (
          complaints.map((c) => (
            <div className="card" key={c.id}>
              <div style={{ fontWeight: 600 }}>{c.reason}</div>
              {c.comment && <p className="small">«{c.comment}»</p>}
              <div className="small muted">
                На: <Link href={`/seller/${c.target.id}`} style={{ color: 'var(--link)' }}>{name(c.target)}</Link>
                {c.target.username ? ` (@${c.target.username})` : ''} · ID {c.target.id}
                {c.target.under_review && (
                  <span className="inline warn"> · <Ico icon={HourglassMediumIcon} size={12} /> на проверке</span>
                )}
                {c.target.blocked && (
                  <span className="inline danger-text"> · <Ico icon={ProhibitIcon} size={12} /> заблокирован</span>
                )}
              </div>
              <div className="small muted">
                От: {name(c.reporter)}
                {c.reporter.username ? ` (@${c.reporter.username})` : ''} · {ago(c.created_at)}
              </div>
              {c.listing_id && (
                <Link href={`/listing/${c.listing_id}`} className="small" style={{ color: 'var(--link)' }}>
                  Открыть объявление →
                </Link>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn small secondary" onClick={() => act({ action: 'close_complaint', complaint_id: c.id })}>
                  Закрыть
                </button>
                {c.target.under_review && (
                  <button className="btn small secondary" onClick={() => act({ action: 'clear_review', user_id: c.target.id }, 'Снять проверку и закрыть все жалобы на этого мастера?')}>
                    Снять проверку
                  </button>
                )}
                {!c.target.blocked && (
                  <button className="btn small danger" onClick={() => act({ action: 'block', user_id: c.target.id }, 'Заблокировать продавца?')}>
                    Блок
                  </button>
                )}
              </div>
            </div>
          ))
        ))}

      {tab === 'users' && (
        <>
          <input className="input" placeholder="Имя, @username, телефон или ID" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="toggle" style={{ margin: '10px 2px' }}>
            <span className="small">Только на проверке</span>
            <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} />
          </label>
          {!users ? (
            <Loader />
          ) : users.length === 0 ? (
            <Empty icon={MagnifyingGlassIcon} text="Никого не нашли" />
          ) : (
            users.map((u) => (
              <div className="card" key={u.id}>
                <Link href={`/seller/${u.id}`} style={{ fontWeight: 600 }}>{name(u)}</Link>
                <div className="small muted">
                  {u.username ? `@${u.username} · ` : ''}ID {u.id}
                  {u.phone ? ` · ${u.phone}` : ''}
                  {u.city ? ` · ${u.city}` : ''}
                </div>
                <div className="small meta-line" style={{ margin: '6px 0 10px' }}>
                  {u.verified && (
                    <span className="badge teal"><Ico icon={SealCheckIcon} size={12} weight="fill" /> Проверен</span>
                  )}
                  {u.under_review && (
                    <span className="badge amber"><Ico icon={HourglassMediumIcon} size={12} /> На проверке</span>
                  )}
                  {u.blocked && (
                    <span className="badge red"><Ico icon={ProhibitIcon} size={12} /> Заблокирован</span>
                  )}
                  <span className="muted">Бесплатных публикаций: {u.free_left}</span>
                </div>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                  <button className="btn small secondary" onClick={() => act({ action: u.verified ? 'unverify' : 'verify', user_id: u.id })}>
                    {u.verified ? 'Снять «Проверен»' : <><Ico icon={SealCheckIcon} size={14} /> Проверен</>}
                  </button>
                  <button className="btn small secondary" onClick={() => act({ action: 'add_free', user_id: u.id, amount: 10 })}>
                    +10 публикаций
                  </button>
                  {u.under_review && (
                    <button className="btn small secondary" onClick={() => act({ action: 'clear_review', user_id: u.id })}>
                      Снять проверку
                    </button>
                  )}
                  <button
                    className={`btn small ${u.blocked ? 'secondary' : 'danger'}`}
                    onClick={() => act({ action: u.blocked ? 'unblock' : 'block', user_id: u.id }, u.blocked ? undefined : 'Заблокировать мастера?')}
                  >
                    {u.blocked ? 'Разблокировать' : 'Блок'}
                  </button>
                </div>
              </div>
            ))
          )}
        </>
      )}
      {tab === 'suppliers' && <AdminSuppliers />}
      {tab === 'verify' && <AdminVerification />}
      {tab === 'broadcast' && <AdminBroadcast />}
      {tab === 'whatsapp' && <AdminWhatsApp />}
    </Page>
  );
}
