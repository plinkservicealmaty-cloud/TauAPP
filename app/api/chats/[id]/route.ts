import { NextRequest } from 'next/server';
import { route, requireUser, HttpError, ownPhotos, publicUser, isAdmin } from '@/lib/server';
import { chatFor, otherOf, usersMap, chatCard, listMessages, markRead, sendMessage, hideForMe, setBlock, reportChat, blockedBetween, cleanMessage } from '@/lib/chat';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/**
 * Один чат.
 *  GET ?after=<id>  → чат, собеседник и сообщения (все последние, или только новее after — для автообновления)
 *  GET ?before=<id> → более старые сообщения (подгрузка вверх)
 *  POST { text?, photo? }                       → отправить
 *  POST { action: 'read' | 'hide' | 'block' | 'unblock' | 'report', reason? }
 */
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const me = await requireUser(req);
  const { id } = await ctx.params;
  const c = await chatFor(id, me.id);
  const sp = req.nextUrl.searchParams;
  const after = Number(sp.get('after')) || 0;
  const before = Number(sp.get('before')) || 0;
  const messages = await listMessages(c.id, after ? { after } : before ? { before } : {});
  // Открыли чат (или получили новое) — прочитано
  if (!before) await markRead(c, me.id);
  if (after) return { messages };
  const other = otherOf(c, me.id);
  const users = await usersMap([other]);
  const bl = await blockedBetween(me.id, other);
  return {
    chat: chatCard(c, me.id, users),
    other: users.get(other) ? publicUser(users.get(other)) : null,
    blocked_by_me: bl.byMe,
    blocked_by_them: bl.byThem,
    messages,
    me: me.id,
  };
});

export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const me = await requireUser(req);
  const { id } = await ctx.params;
  const c = await chatFor(id, me.id);
  const b = await req.json().catch(() => ({}));
  const other = otherOf(c, me.id);

  if (b.action === 'read') {
    await markRead(c, me.id);
    return { ok: true };
  }
  if (b.action === 'hide') {
    await hideForMe(c, me.id);
    return { ok: true };
  }
  if (b.action === 'block' || b.action === 'unblock') {
    await setBlock(me.id, other, b.action === 'block');
    return { ok: true, blocked_by_me: b.action === 'block' };
  }
  if (b.action === 'report') {
    await reportChat(c, me.id, typeof b.reason === 'string' ? b.reason : '', me);
    return { ok: true };
  }
  if (b.action) throw new HttpError(400, 'Неверный запрос');

  // Фото — только своё, загруженное через /api/upload (ссылка на наше хранилище и папку пользователя)
  const photo = typeof b.photo === 'string' && b.photo ? ownPhotos([b.photo], me.id, 1)[0] ?? null : null;
  if (typeof b.photo === 'string' && b.photo && !photo) throw new HttpError(400, 'Не удалось прикрепить фото');
  const text = cleanMessage(b.text);
  if (me.blocked) throw new HttpError(403, 'Аккаунт заблокирован');
  const m = await sendMessage(c, me.id, text, photo, me);
  return { message: m, admin: isAdmin(me.id) };
});
