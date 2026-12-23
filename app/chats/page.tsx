'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChatsCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, UserAvatar } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, haptic, ago } from '@/lib/client';

type ChatItem = {
  id: string;
  other: { id: number; name: string; avatar: string | null; verified: boolean };
  about: { kind: string; id: string; title: string } | null;
  last_text: string | null;
  last_at: string;
  last_mine: boolean;
  unread: boolean;
};

/** Список чатов: собеседник, тема (по какому объявлению), последнее сообщение. Обновляется сам раз в 15 секунд. */
export default function ChatsPage() {
  const { t } = useT();
  const { reload } = useApp();
  const [chats, setChats] = useState<ChatItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ chats: ChatItem[] }>('/api/chats');
      setChats(r.chats);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 15_000);
    return () => clearInterval(id);
  }, [load]);

  // Открыли список — значок в меню обновится после возврата
  useEffect(() => {
    return () => {
      reload();
    };
  }, [reload]);

  return (
    <Page>
      <h1>{t('Чаты')}</h1>
      {err && <p className="muted">{err}</p>}
      {!chats && !err && <Loader />}
      {chats && !chats.length && (
        <Empty icon={ChatsCircleIcon} text={t('Пока нет переписок. Нажмите «Написать в чат» в объявлении или у товара поставщика — и диалог появится здесь.')} />
      )}
      {chats && chats.length > 0 && (
        <div className="chat-list">
          {chats.map((c) => (
            <Link key={c.id} href={`/chats/${c.id}`} className={`card chat-item ${c.unread ? 'unread' : ''}`} onClick={() => haptic()}>
              <UserAvatar name={c.other.name} src={c.other.avatar} size="md" />
              <div className="chat-body">
                <div className="chat-top">
                  <span className="chat-name">{c.other.name}</span>
                  <span className="chat-when">{ago(c.last_at)}</span>
                </div>
                {c.about && <div className="chat-about">{c.about.title}</div>}
                <div className="chat-last">
                  {c.last_mine ? `${t('Вы')}: ` : ''}
                  {c.last_text ?? t('Начните переписку')}
                </div>
              </div>
              {c.unread && <span className="chat-dot" />}
            </Link>
          ))}
        </div>
      )}
    </Page>
  );
}
