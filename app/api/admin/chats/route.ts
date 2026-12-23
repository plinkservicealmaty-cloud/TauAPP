import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, publicUser } from '@/lib/server';
import { adminListChats, chatFor, listMessages, usersMap, adminDeleteMessage, adminResolveChat } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/**
 * Админ видит все чаты мастеров (об этом сказано в политике конфиденциальности).
 *  GET                         → список чатов (?flagged=1 — только с жалобами, ?user=<id> — чаты одного человека)
 *  GET ?chat=<id>&before=<msg> → переписка одного чата
 *  POST { action: 'delete_message', chat, message }  → скрыть сообщение у всех
 *  POST { action: 'resolve', chat }                  → снять отметку «жалоба»
 *  POST { action: 'block_user', user, on: true|false } → заблокировать человека во всём приложении (как в карточке мастера)
 */
export const GET = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const sp = req.nextUrl.searchParams;
  const chatId = sp.get('chat');
  if (chatId) {
    const c = await chatFor(chatId, admin.id, true);
    const before = Number(sp.get('before')) || 0;
    const users = await usersMap([c.a_id, c.b_id]);
    const messages = await listMessages(c.id, before ? { before } : {});
    const { data: reports } = await db().from('chat_reports').select('id,reporter_id,reason,status,created_at').eq('chat_id', c.id).order('id', { ascending: false }).limit(20);
    const pub = (id: number) => (users.get(id) ? { ...publicUser(users.get(id)), username: users.get(id).username ?? null, blocked: !!users.get(id).blocked } : { id, name: 'Удалён', blocked: false });
    return {
      chat: { id: c.id, a: pub(c.a_id), b: pub(c.b_id), about: c.about_title, flagged: c.flagged, created_at: c.created_at, last_at: c.last_at },
      messages,
      reports: reports ?? [],
    };
  }
  const { chats, users } = await adminListChats({ flagged: sp.get('flagged') === '1', user: Number(sp.get('user')) || null, limit: 150 });
  const name = (id: number) => (users.get(id) ? publicUser(users.get(id)).name : `ID ${id}`);
  const { count: openReports } = await db().from('chat_reports').select('id', { count: 'exact', head: true }).eq('status', 'open');
  return {
    chats: chats.map((c) => ({
      id: c.id,
      a: { id: c.a_id, name: name(c.a_id) },
      b: { id: c.b_id, name: name(c.b_id) },
      about: c.about_title,
      last_text: c.last_text,
      last_at: c.last_at,
      flagged: c.flagged,
    })),
    open_reports: openReports ?? 0,
  };
});

export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'delete_message') {
    const c = await chatFor(String(b.chat ?? ''), admin.id, true);
    await adminDeleteMessage(c.id, Number(b.message), admin.id);
    return { ok: true };
  }
  if (b.action === 'resolve') {
    const c = await chatFor(String(b.chat ?? ''), admin.id, true);
    await adminResolveChat(c.id);
    return { ok: true };
  }
  if (b.action === 'block_user') {
    const id = Number(b.user);
    if (!id || id === admin.id) throw new HttpError(400, 'Неверный пользователь');
    const { error } = await db().from('users').update({ blocked: b.on !== false }).eq('id', id);
    dbErr(error);
    return { ok: true };
  }
  throw new HttpError(400, 'Неверный запрос');
});
