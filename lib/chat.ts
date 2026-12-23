// Чаты между мастерами внутри приложения (supabase/chats.sql). Только сервер.
//
// Диалог — между двумя людьми, один на пару (a_id < b_id). Сообщения: текст и/или фото.
// О новом сообщении собеседнику приходит уведомление в Telegram или push (не чаще раза в 2 минуты на чат,
// и только если он ещё не прочитал предыдущее — чтобы бот не спамил при живой переписке).
// Админ видит все чаты в Админке — это сказано в политике конфиденциальности.
import { db, dbErr, HttpError, notify, esc, env, displayName, publicUser, isAdmin, cleanText } from './server';

export type ChatAbout = { kind: 'listing' | 'product' | 'wanted' | 'panic' | 'service' | 'used'; id: string; title: string } | null;
export type ChatRow = {
  id: string;
  a_id: number;
  b_id: number;
  about_kind: string | null;
  about_id: string | null;
  about_title: string | null;
  last_text: string | null;
  last_at: string;
  last_from: number | null;
  a_read_at: string;
  b_read_at: string;
  a_deleted: boolean;
  b_deleted: boolean;
  flagged: boolean;
  created_at: string;
};

export const MAX_TEXT = 2000;
const PAGE = 60;
const NOTIFY_GAP_MS = 2 * 60_000;

const pair = (x: number, y: number): [number, number] => (x < y ? [x, y] : [y, x]);
const isWebUser = (id: number) => id >= 900_000_000_000_000;

/** Собеседник заблокировал меня (или я его). */
export async function blockedBetween(me: number, other: number): Promise<{ byMe: boolean; byThem: boolean }> {
  const { data, error } = await db()
    .from('chat_blocks')
    .select('user_id,blocked_id')
    .or(`and(user_id.eq.${me},blocked_id.eq.${other}),and(user_id.eq.${other},blocked_id.eq.${me})`);
  if (error) {
    if (/chat_blocks/.test(error.message)) throw new HttpError(500, 'Чаты ещё не подключены — выполните supabase/chats.sql');
    dbErr(error);
  }
  const rows = (data ?? []) as any[];
  return { byMe: rows.some((r) => Number(r.user_id) === me), byThem: rows.some((r) => Number(r.user_id) === other) };
}

/** Найти или создать чат с человеком. about — откуда начали (подпись «по объявлению …»). */
export async function openChat(me: number, other: number, about: ChatAbout): Promise<ChatRow> {
  if (!other || other === me) throw new HttpError(400, 'Нельзя написать самому себе');
  const { data: u, error: uErr } = await db().from('users').select('id,blocked').eq('id', other).maybeSingle();
  dbErr(uErr);
  if (!u || (u as any).blocked) throw new HttpError(404, 'Пользователь недоступен');
  const [a, b] = pair(me, other);
  const { data: found, error } = await db().from('chats').select('*').eq('a_id', a).eq('b_id', b).maybeSingle();
  if (error) {
    if (/relation .*chats/.test(error.message)) throw new HttpError(500, 'Чаты ещё не подключены — выполните supabase/chats.sql');
    dbErr(error);
  }
  if (found) {
    // Чат был «удалён у себя» — возвращаем в список; тему обновляем, если начали с другого объявления
    const patch: Record<string, unknown> = {};
    if (a === me && (found as any).a_deleted) patch.a_deleted = false;
    if (b === me && (found as any).b_deleted) patch.b_deleted = false;
    if (about && (found as any).about_id !== about.id) Object.assign(patch, { about_kind: about.kind, about_id: about.id, about_title: about.title.slice(0, 120) });
    if (Object.keys(patch).length) {
      const { data: upd, error: pErr } = await db().from('chats').update(patch).eq('id', (found as any).id).select('*').single();
      dbErr(pErr);
      return upd as ChatRow;
    }
    return found as ChatRow;
  }
  const { data: created, error: cErr } = await db()
    .from('chats')
    .insert({ a_id: a, b_id: b, about_kind: about?.kind ?? null, about_id: about?.id ?? null, about_title: about?.title.slice(0, 120) ?? null, last_from: null })
    .select('*')
    .single();
  if (cErr?.code === '23505') {
    // Создали одновременно с двух сторон — берём существующий
    const { data: again } = await db().from('chats').select('*').eq('a_id', a).eq('b_id', b).single();
    return again as ChatRow;
  }
  dbErr(cErr);
  return created as ChatRow;
}

/** Чат по id — только для участника (или админа). */
export async function chatFor(chatId: string, userId: number, admin = false): Promise<ChatRow> {
  if (!/^[0-9a-f-]{36}$/i.test(chatId)) throw new HttpError(404, 'Чат не найден');
  const { data, error } = await db().from('chats').select('*').eq('id', chatId).maybeSingle();
  dbErr(error);
  const c = data as ChatRow | null;
  if (!c || (!admin && c.a_id !== userId && c.b_id !== userId)) throw new HttpError(404, 'Чат не найден');
  return c;
}

export const otherOf = (c: ChatRow, me: number) => (c.a_id === me ? c.b_id : c.a_id);
const readAtOf = (c: ChatRow, me: number) => (c.a_id === me ? c.a_read_at : c.b_read_at);

/** Что отдаём в приложение о чате: собеседник, тема, последнее сообщение, непрочитано ли. */
export function chatCard(c: ChatRow, me: number, users: Map<number, any>) {
  const otherId = otherOf(c, me);
  const u = users.get(otherId);
  const unread = !!c.last_from && c.last_from !== me && new Date(c.last_at) > new Date(readAtOf(c, me));
  return {
    id: c.id,
    other: u ? publicUser(u) : { id: otherId, name: 'Мастер', avatar: null, verified: false, shop: null, phone_verified: false, city: null, created_at: c.created_at, rating: null },
    about: c.about_kind && c.about_id ? { kind: c.about_kind, id: c.about_id, title: c.about_title ?? '' } : null,
    last_text: c.last_text,
    last_at: c.last_at,
    last_mine: !!c.last_from && c.last_from === me,
    unread,
    flagged: c.flagged,
  };
}

export async function usersMap(ids: number[]): Promise<Map<number, any>> {
  const uniq = [...new Set(ids)].filter(Boolean);
  if (!uniq.length) return new Map();
  const { data, error } = await db().from('users').select('*').in('id', uniq);
  dbErr(error);
  return new Map((data ?? []).map((u: any) => [Number(u.id), u]));
}

/** Мои чаты, свежие сверху (без «удалённых у себя»). */
export async function listChats(me: number, limit = 100) {
  const { data, error } = await db()
    .from('chats')
    .select('*')
    .or(`a_id.eq.${me},b_id.eq.${me}`)
    .order('last_at', { ascending: false })
    .limit(limit);
  if (error) {
    if (/relation .*chats/.test(error.message)) return [];
    dbErr(error);
  }
  const rows = ((data ?? []) as ChatRow[]).filter((c) => !(c.a_id === me ? c.a_deleted : c.b_deleted));
  const users = await usersMap(rows.map((c) => otherOf(c, me)));
  return rows.map((c) => chatCard(c, me, users));
}

/** Сколько чатов с непрочитанным — значок в меню. 0, если таблиц ещё нет. */
export async function unreadCount(me: number): Promise<number> {
  const { data, error } = await db().rpc('chat_unread', { p_user: me });
  if (error) return 0;
  return Number(data) || 0;
}

export type MessageOut = { id: number; from: number; text: string | null; photo: string | null; deleted: boolean; created_at: string };

const msgOut = (m: any): MessageOut => ({
  id: Number(m.id),
  from: Number(m.from_id),
  text: m.deleted_by ? null : (m.text as string | null),
  photo: m.deleted_by ? null : (m.photo as string | null),
  deleted: !!m.deleted_by,
  created_at: m.created_at as string,
});

/** Сообщения чата: последние PAGE, или всё новее after (для обновления без перезагрузки), или старее before. */
export async function listMessages(chatId: string, opts: { after?: number; before?: number } = {}): Promise<MessageOut[]> {
  let q = db().from('chat_messages').select('id,from_id,text,photo,deleted_by,created_at').eq('chat_id', chatId);
  if (opts.after) q = q.gt('id', opts.after).order('id', { ascending: true }).limit(200);
  else if (opts.before) q = q.lt('id', opts.before).order('id', { ascending: false }).limit(PAGE);
  else q = q.order('id', { ascending: false }).limit(PAGE);
  const { data, error } = await q;
  dbErr(error);
  const rows = (data ?? []).map(msgOut);
  return opts.after ? rows : rows.reverse();
}

/** Отметить «прочитал до сейчас». */
export async function markRead(c: ChatRow, me: number) {
  const field = c.a_id === me ? 'a_read_at' : 'b_read_at';
  await db().from('chats').update({ [field]: new Date().toISOString() }).eq('id', c.id);
}

/** Отправить сообщение: текст и/или фото (уже загруженное в наше хранилище). */
export async function sendMessage(c: ChatRow, me: number, text: string, photo: string | null, meUser: any): Promise<MessageOut> {
  const other = otherOf(c, me);
  const bl = await blockedBetween(me, other);
  if (bl.byThem) throw new HttpError(403, 'Собеседник ограничил сообщения от вас');
  if (bl.byMe) throw new HttpError(403, 'Вы заблокировали этого собеседника. Разблокируйте, чтобы написать.');
  const body = cleanMessage(text);
  if (!body && !photo) throw new HttpError(400, 'Напишите сообщение или прикрепите фото');

  // Не чаще 20 сообщений в минуту от одного человека — от флуда
  const minuteAgo = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db().from('chat_messages').select('id', { count: 'exact', head: true }).eq('from_id', me).gt('created_at', minuteAgo);
  if ((count ?? 0) >= 20) throw new HttpError(429, 'Слишком много сообщений подряд. Подождите минуту.');

  const { data, error } = await db()
    .from('chat_messages')
    .insert({ chat_id: c.id, from_id: me, text: body || null, photo })
    .select('id,from_id,text,photo,deleted_by,created_at')
    .single();
  dbErr(error);
  const m = data as any;
  const preview = body ? body.slice(0, 120) : '📷 Фото';
  const now = m.created_at as string;
  // Отправитель всё прочитал; у собеседника чат снова виден, даже если он «удалял у себя»
  const patch: Record<string, unknown> = { last_text: preview, last_at: now, last_from: me };
  if (c.a_id === me) Object.assign(patch, { a_read_at: now, b_deleted: false });
  else Object.assign(patch, { b_read_at: now, a_deleted: false });
  const { error: uErr } = await db().from('chats').update(patch).eq('id', c.id);
  dbErr(uErr);

  await notifyOther(c, me, other, preview, meUser).catch((e) => console.error('chat notify', e));
  return msgOut(m);
}

/** Текст: без лишних пробелов, не длиннее MAX_TEXT, без управляющих символов. */
export function cleanMessage(v: unknown): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT);
}

/**
 * Уведомление собеседнику: только если предыдущее он ещё не прочитал и прошло больше 2 минут с прошлого уведомления
 * (прошлое уведомление ≈ last_at до этого сообщения). Так при живой переписке бот пишет один раз, а не на каждое сообщение.
 */
async function notifyOther(c: ChatRow, me: number, other: number, preview: string, meUser: any) {
  const prevLastFromMe = c.last_from === me;
  const prevAt = new Date(c.last_at).getTime();
  const otherReadAt = new Date(readAtOf(c, other)).getTime();
  const otherUnreadBefore = prevLastFromMe && prevAt > otherReadAt;
  if (otherUnreadBefore && Date.now() - prevAt < NOTIFY_GAP_MS) return;
  if (isWebUser(other)) {
    // Веб-аккаунт: только push (его шлёт notify по id ≥ 9e14)
  }
  const app = env.appUrl();
  const name = esc(displayName(meUser));
  const about = c.about_title ? `\n<i>${esc(c.about_title)}</i>` : '';
  await notify(
    other,
    `💬 <b>${name}</b>${about}\n${esc(preview)}`,
    app ? { reply_markup: { inline_keyboard: [[{ text: '✍️ Ответить в TauAppAll', web_app: { url: `${app}/chats/${c.id}` } }]] } } : {},
  );
}

/** «Удалить у себя»: чат пропадает из списка, пока собеседник не напишет снова. */
export async function hideForMe(c: ChatRow, me: number) {
  const field = c.a_id === me ? 'a_deleted' : 'b_deleted';
  await db().from('chats').update({ [field]: true }).eq('id', c.id);
}

export async function setBlock(me: number, other: number, on: boolean) {
  if (on) {
    const { error } = await db().from('chat_blocks').upsert({ user_id: me, blocked_id: other });
    dbErr(error);
  } else {
    const { error } = await db().from('chat_blocks').delete().eq('user_id', me).eq('blocked_id', other);
    dbErr(error);
  }
}

/** Жалоба на чат → отметка flagged + админам в Telegram. */
export async function reportChat(c: ChatRow, me: number, reason: string, meUser: any) {
  const { error } = await db().from('chat_reports').insert({ chat_id: c.id, reporter_id: me, reason: cleanText(reason, 300) || null });
  dbErr(error);
  await db().from('chats').update({ flagged: true }).eq('id', c.id);
  const app = env.appUrl();
  const { notifyAdmins } = await import('./server');
  await notifyAdmins(
    `⚠️ <b>Жалоба на чат</b>\nОт: ${esc(displayName(meUser))} (ID ${me})${reason ? `\n«${esc(cleanText(reason, 300))}»` : ''}`,
    app ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть в админке', web_app: { url: `${app}/admin/chats?open=${c.id}` } }]] } } : {},
  ).catch(() => {});
}

// ---------- Админ ----------

/** Все чаты (свежие сверху), с жалобами — первыми, если flagged=true. */
export async function adminListChats(opts: { flagged?: boolean; user?: number | null; limit?: number }) {
  let q = db().from('chats').select('*').order('last_at', { ascending: false }).limit(opts.limit ?? 100);
  if (opts.flagged) q = q.eq('flagged', true);
  if (opts.user) q = q.or(`a_id.eq.${opts.user},b_id.eq.${opts.user}`);
  const { data, error } = await q;
  if (error) {
    if (/relation .*chats/.test(error.message)) return { chats: [], users: new Map<number, any>() };
    dbErr(error);
  }
  const rows = (data ?? []) as ChatRow[];
  const users = await usersMap(rows.flatMap((c) => [c.a_id, c.b_id]));
  return { chats: rows, users };
}

/** Админ удаляет сообщение: текст и фото скрываются у всех, остаётся «сообщение удалено». */
export async function adminDeleteMessage(chatId: string, msgId: number, adminId: number) {
  if (!isAdmin(adminId)) throw new HttpError(403, 'Только админ');
  const { data, error } = await db()
    .from('chat_messages')
    .update({ deleted_by: adminId })
    .eq('chat_id', chatId)
    .eq('id', msgId)
    .select('id,chat_id')
    .maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Сообщение не найдено');
  // Если это было последнее — поправим превью в списке
  const { data: c } = await db().from('chats').select('last_text').eq('id', chatId).maybeSingle();
  if (c) await db().from('chats').update({ last_text: '🚫 Сообщение удалено' }).eq('id', chatId);
}

/** Закрыть жалобы на чат (админ посмотрел). */
export async function adminResolveChat(chatId: string) {
  await db().from('chat_reports').update({ status: 'closed' }).eq('chat_id', chatId).eq('status', 'open');
  await db().from('chats').update({ flagged: false }).eq('id', chatId);
}
