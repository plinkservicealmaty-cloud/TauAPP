'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChatsCircleIcon, ProhibitIcon, TrashIcon, WarningIcon, CheckCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, Chips } from '@/components/ui';
import { useApp } from '@/components/AppProvider';
import { api, alertMsg, confirmMsg, haptic, ago } from '@/lib/client';

type Row = { id: string; a: { id: number; name: string }; b: { id: number; name: string }; about: string | null; last_text: string | null; last_at: string; flagged: boolean };
type Person = { id: number; name: string; username?: string | null; blocked: boolean; avatar?: string | null };
type Msg = { id: number; from: number; text: string | null; photo: string | null; deleted: boolean; created_at: string };
type Opened = {
  chat: { id: string; a: Person; b: Person; about: string | null; flagged: boolean; created_at: string; last_at: string };
  messages: Msg[];
  reports: { id: number; reporter_id: number; reason: string | null; status: string; created_at: string }[];
};

const FILTERS = ['Все', 'С жалобами'];

/**
 * Админка → Чаты мастеров. Админ видит все переписки (это сказано в политике конфиденциальности):
 * список, чтение, удаление сообщения у всех, блокировка человека, снятие отметки «жалоба».
 */
export default function AdminChatsPage() {
  const { me } = useApp();
  const [filter, setFilter] = useState<string>('Все');
  const [userId, setUserId] = useState('');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [openReports, setOpenReports] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (filter === 'С жалобами') q.set('flagged', '1');
      if (userId.trim()) q.set('user', userId.trim());
      const r = await api<{ chats: Row[]; open_reports: number }>(`/api/admin/chats?${q}`);
      setRows(r.chats);
      setOpenReports(r.open_reports);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [filter, userId]);

  const open = useCallback(async (id: string) => {
    try {
      setOpened(await api<Opened>(`/api/admin/chats?chat=${id}`));
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);
  // Пришли из уведомления о жалобе: /admin/chats?open=<id> (без useSearchParams — он требует Suspense при сборке)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('open');
    if (id) open(id);
  }, [open]);

  async function act(body: Record<string, unknown>, ask?: string) {
    if (ask && !(await confirmMsg(ask))) return;
    try {
      await api('/api/admin/chats', { body });
      haptic('success');
      if (opened) await open(opened.chat.id);
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (!me?.isAdmin) return <Page><Empty icon={ChatsCircleIcon} text="Только для администратора" /></Page>;

  if (opened) {
    const { chat, messages, reports } = opened;
    const who = (id: number) => (id === chat.a.id ? chat.a : chat.b);
    return (
      <Page>
        <button type="button" className="btn secondary small" style={{ width: 'auto' }} onClick={() => setOpened(null)}>← К списку чатов</button>
        <h2 style={{ marginTop: 12 }}>
          {chat.a.name} ↔ {chat.b.name}
          {chat.flagged && <span className="badge amber" style={{ marginLeft: 8 }}>жалоба</span>}
        </h2>
        {chat.about && <p className="muted small">{chat.about}</p>}
        <div className="card stack" style={{ marginBottom: 12 }}>
          {[chat.a, chat.b].map((p) => (
            <div key={p.id} className="row" style={{ alignItems: 'center' }}>
              <div>
                <Link href={`/seller/${p.id}`} style={{ fontWeight: 600 }}>{p.name}</Link>
                <div className="muted small">ID {p.id}{p.username ? ` · @${p.username}` : ''}{p.blocked ? ' · заблокирован' : ''}</div>
              </div>
              <button
                type="button"
                className={`btn small ${p.blocked ? 'secondary' : 'danger'}`}
                style={{ flex: 'none', width: 'auto' }}
                onClick={() => act({ action: 'block_user', user: p.id, on: !p.blocked }, p.blocked ? undefined : `Заблокировать ${p.name} во всём приложении?`)}
              >
                <Ico icon={ProhibitIcon} size={16} /> {p.blocked ? 'Разблокировать' : 'Заблокировать'}
              </button>
            </div>
          ))}
          {chat.flagged && (
            <button type="button" className="btn secondary small" onClick={() => act({ action: 'resolve', chat: chat.id })}>
              <Ico icon={CheckCircleIcon} size={16} /> Жалобу посмотрел — снять отметку
            </button>
          )}
        </div>
        {reports.length > 0 && (
          <div className="card" style={{ marginBottom: 12 }}>
            <div className="label">Жалобы</div>
            {reports.map((r) => (
              <div key={r.id} className="small" style={{ marginTop: 4 }}>
                <Ico icon={WarningIcon} size={14} /> от ID {r.reporter_id} · {ago(r.created_at)} · {r.status === 'open' ? 'открыта' : 'закрыта'}
                {r.reason ? <div className="muted">«{r.reason}»</div> : null}
              </div>
            ))}
          </div>
        )}
        <div className="chat-msgs">
          {!messages.length && <div className="chat-notice">Сообщений нет</div>}
          {messages.map((m) => (
            <div key={m.id} className={`bubble ${m.from === chat.a.id ? 'theirs' : 'mine'} ${m.deleted ? 'deleted' : ''}`} style={{ maxWidth: '92%' }}>
              <div className="muted" style={{ fontSize: 11, marginBottom: 2 }}>{who(m.from).name} · {new Date(m.created_at).toLocaleString('ru-RU')}</div>
              {m.deleted ? 'Сообщение удалено' : (
                <>
                  {m.photo && <a href={m.photo} target="_blank" rel="noopener"><img src={m.photo} alt="" loading="lazy" /></a>}
                  {m.text}
                </>
              )}
              {!m.deleted && (
                <button
                  type="button"
                  className="btn ghost danger-text small"
                  style={{ width: 'auto', padding: '2px 6px', marginTop: 4 }}
                  onClick={() => act({ action: 'delete_message', chat: chat.id, message: m.id }, 'Удалить это сообщение у обоих собеседников?')}
                >
                  <Ico icon={TrashIcon} size={14} /> Удалить
                </button>
              )}
            </div>
          ))}
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <h1>Чаты мастеров</h1>
      <p className="muted small">
        Все переписки внутри приложения. Открытых жалоб: <b>{openReports}</b>. Можно читать, удалять сообщения и блокировать людей.
      </p>
      <Chips options={FILTERS} value={filter} onChange={(v) => setFilter(v || 'Все')} />
      <input className="input" placeholder="ID пользователя — показать только его чаты" value={userId} onChange={(e) => setUserId(e.target.value.replace(/\D/g, ''))} style={{ marginBottom: 12 }} />
      {err && <p className="muted">{err}</p>}
      {!rows && !err && <Loader />}
      {rows && !rows.length && <Empty icon={ChatsCircleIcon} text="Чатов пока нет" />}
      {rows && rows.length > 0 && (
        <div className="chat-list">
          {rows.map((c) => (
            <button key={c.id} type="button" className={`card chat-item ${c.flagged ? 'unread' : ''}`} style={{ textAlign: 'left', font: 'inherit', cursor: 'pointer' }} onClick={() => open(c.id)}>
              <div className="chat-body">
                <div className="chat-top">
                  <span className="chat-name">{c.a.name} ↔ {c.b.name}</span>
                  <span className="chat-when">{ago(c.last_at)}</span>
                </div>
                {c.about && <div className="chat-about">{c.about}</div>}
                <div className="chat-last">{c.last_text ?? '—'}</div>
              </div>
              {c.flagged && <Ico icon={WarningIcon} size={20} className="warn" />}
            </button>
          ))}
        </div>
      )}
    </Page>
  );
}
