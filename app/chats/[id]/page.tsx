'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { CameraIcon, DotsThreeVerticalIcon, PaperPlaneRightIcon } from '@phosphor-icons/react';
import { Page, Loader, UserAvatar, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, confirmMsg, haptic, compressImage } from '@/lib/client';

type Msg = { id: number; from: number; text: string | null; photo: string | null; deleted: boolean; created_at: string };
type Data = {
  chat: { id: string; other: { id: number; name: string; avatar: string | null; verified: boolean }; about: { kind: string; id: string; title: string } | null };
  other: { id: number; name: string; avatar: string | null } | null;
  blocked_by_me: boolean;
  blocked_by_them: boolean;
  messages: Msg[];
  me: number;
};

const POLL_MS = 5000;

const dayKey = (iso: string) => new Date(iso).toDateString();
function dayLabel(iso: string, t: (s: string) => string) {
  const d = new Date(iso);
  const today = new Date();
  const yest = new Date(Date.now() - 86400_000);
  if (d.toDateString() === today.toDateString()) return t('Сегодня');
  if (d.toDateString() === yest.toDateString()) return t('Вчера');
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Ссылка на то, по чему начали чат: объявление, товар, заявка «Ищу»… */
function aboutHref(a: { kind: string; id: string }): string | null {
  switch (a.kind) {
    case 'listing': return `/listing/${a.id}`;
    case 'product': return `/product/${a.id}`;
    case 'wanted': return `/wanted/${a.id}`;
    case 'service': return `/service/${a.id}`;
    case 'used': return `/used/${a.id}`;
    default: return null;
  }
}

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { t } = useT();
  const { reload, setBackTarget } = useApp();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<{ url: string; preview: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastIdRef = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);

  // Открыли чат из сообщения бота — «Назад» ведёт в список чатов
  useEffect(() => {
    setBackTarget('/chats');
    return () => setBackTarget(null);
  }, [setBackTarget]);

  const scrollDown = useCallback((smooth = false) => {
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ block: 'end', behavior: smooth ? 'smooth' : 'auto' }));
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await api<Data>(`/api/chats/${id}`);
      setData(r);
      lastIdRef.current = r.messages.length ? r.messages[r.messages.length - 1].id : 0;
      setErr(null);
      scrollDown();
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id, scrollDown]);

  // Только новые сообщения — раз в 5 секунд, пока экран открыт
  const poll = useCallback(async () => {
    if (document.visibilityState !== 'visible' || !lastIdRef.current) return;
    try {
      const r = await api<{ messages: Msg[] }>(`/api/chats/${id}?after=${lastIdRef.current}`);
      if (r.messages.length) {
        setData((d) => (d ? { ...d, messages: [...d.messages, ...r.messages.filter((m) => !d.messages.some((x) => x.id === m.id))] } : d));
        lastIdRef.current = r.messages[r.messages.length - 1].id;
        scrollDown(true);
      }
    } catch {
      /* сеть моргнула — попробуем в следующий раз */
    }
  }, [id, scrollDown]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const iv = setInterval(poll, POLL_MS);
    return () => clearInterval(iv);
  }, [poll]);
  // Значок непрочитанных в меню — обновить при уходе
  useEffect(() => () => { reload(); }, [reload]);

  async function pickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const blob = await compressImage(f);
      const form = new FormData();
      form.append('file', blob, 'photo.jpg');
      const r = await api<{ url: string }>('/api/upload', { form });
      setPhoto({ url: r.url, preview: URL.createObjectURL(blob) });
    } catch (er) {
      alertMsg((er as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    const body = text.trim();
    if (!body && !photo) return;
    setBusy(true);
    try {
      const r = await api<{ message: Msg }>(`/api/chats/${id}`, { body: { text: body, photo: photo?.url ?? null } });
      haptic('light');
      setText('');
      setPhoto(null);
      setData((d) => (d ? { ...d, messages: [...d.messages, r.message] } : d));
      lastIdRef.current = r.message.id;
      scrollDown(true);
    } catch (er) {
      haptic('error');
      alertMsg((er as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function action(a: 'block' | 'unblock' | 'report' | 'hide') {
    setMenu(false);
    if (a === 'hide' && !(await confirmMsg(t('Удалить чат у себя? Собеседник его увидит, а у вас он появится снова, если он напишет.')))) return;
    if (a === 'block' && !(await confirmMsg(t('Заблокировать собеседника? Он не сможет вам писать.')))) return;
    let reason = '';
    if (a === 'report') {
      reason = window.prompt(t('Что не так? (необязательно)')) ?? '';
    }
    try {
      await api(`/api/chats/${id}`, { body: { action: a, reason } });
      haptic('success');
      if (a === 'hide') {
        router.replace('/chats');
        return;
      }
      if (a === 'report') alertMsg(t('Жалоба отправлена. Администратор посмотрит переписку.'));
      await load();
    } catch (er) {
      alertMsg((er as Error).message);
    }
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    // На компьютере Enter отправляет, Shift+Enter — новая строка. На телефоне Enter — просто перенос.
    if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
      e.preventDefault();
      send();
    }
  }

  if (err) return <Page nav={false}><p className="muted" style={{ marginTop: 40 }}>{err}</p><Link href="/chats" className="btn secondary">{t('К списку чатов')}</Link></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const other = data.chat.other;
  const href = data.chat.about ? aboutHref(data.chat.about) : null;
  const canWrite = !data.blocked_by_me && !data.blocked_by_them;
  let lastDay = '';

  return (
    <Page nav={false}>
      <div className="chat-screen">
        <div className="chat-head">
          <Link href={`/seller/${other.id}`} onClick={() => haptic()} style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0, flex: 1, color: 'inherit', textDecoration: 'none' }}>
            <UserAvatar name={other.name} src={other.avatar} size="md" />
            <div style={{ minWidth: 0 }}>
              <div className="chat-head-name">{other.name}</div>
              {data.chat.about && <div className="chat-head-about">{data.chat.about.title}</div>}
            </div>
          </Link>
          {href && <Link href={href} className="btn small secondary" style={{ flex: 'none', width: 'auto' }} onClick={() => haptic()}>{t('Открыть')}</Link>}
          <button type="button" className="icon-btn" onClick={() => setMenu((v) => !v)} aria-label="Меню">
            <DotsThreeVerticalIcon size={22} weight="bold" />
          </button>
          {menu && (
            <div className="chat-menu" onMouseLeave={() => setMenu(false)}>
              <button type="button" onClick={() => { setMenu(false); router.push(`/seller/${other.id}`); }}>{t('Профиль мастера')}</button>
              {data.blocked_by_me ? (
                <button type="button" onClick={() => action('unblock')}>{t('Разблокировать')}</button>
              ) : (
                <button type="button" onClick={() => action('block')}>{t('Заблокировать')}</button>
              )}
              <button type="button" onClick={() => action('report')}>{t('Пожаловаться')}</button>
              <button type="button" className="danger" onClick={() => action('hide')}>{t('Удалить чат у себя')}</button>
            </div>
          )}
        </div>

        <div className="chat-msgs" onClick={() => setMenu(false)}>
          {!data.messages.length && <div className="chat-notice">{t('Напишите первое сообщение — собеседник получит уведомление.')}</div>}
          {data.messages.map((m) => {
            const dk = dayKey(m.created_at);
            const showDay = dk !== lastDay;
            lastDay = dk;
            const mine = m.from === data.me;
            return (
              <div key={m.id} style={{ display: 'contents' }}>
                {showDay && <div className="chat-day">{dayLabel(m.created_at, t)}</div>}
                <div className={`bubble ${mine ? 'mine' : 'theirs'} ${m.deleted ? 'deleted' : ''}`}>
                  {m.deleted ? (
                    t('Сообщение удалено')
                  ) : (
                    <>
                      {m.photo && <a href={m.photo} target="_blank" rel="noopener"><img src={m.photo} alt="" loading="lazy" /></a>}
                      {m.text}
                    </>
                  )}
                  <span className="bubble-time">{timeOf(m.created_at)}</span>
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>

        {data.blocked_by_them && <div className="chat-notice">{t('Собеседник ограничил сообщения от вас.')}</div>}
        {data.blocked_by_me && (
          <div className="chat-notice">
            {t('Вы заблокировали этого собеседника.')} <button type="button" className="btn small secondary" style={{ width: 'auto', display: 'inline-flex', marginLeft: 8 }} onClick={() => action('unblock')}>{t('Разблокировать')}</button>
          </div>
        )}

        {canWrite && (
          <div className="chat-compose">
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
            <button type="button" className="icon-btn" disabled={busy} onClick={() => fileRef.current?.click()} aria-label={t('Фото')}>
              <CameraIcon size={22} />
            </button>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              {photo && (
                <div className="chat-attach">
                  <img src={photo.preview} alt="" />
                  <button type="button" onClick={() => setPhoto(null)} aria-label="Убрать">✕</button>
                </div>
              )}
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value.slice(0, 2000))}
                onKeyDown={onKey}
                placeholder={t('Сообщение…')}
                rows={1}
                onInput={(e) => {
                  const el = e.currentTarget;
                  el.style.height = 'auto';
                  el.style.height = Math.min(140, el.scrollHeight) + 'px';
                }}
              />
            </div>
            <button type="button" className="icon-btn send" disabled={busy || (!text.trim() && !photo)} onClick={send} aria-label={t('Отправить')}>
              <Ico icon={PaperPlaneRightIcon} size={20} weight="fill" />
            </button>
          </div>
        )}
      </div>
    </Page>
  );
}
