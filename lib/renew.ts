import { db, tgApi, notify, esc, env, kzDay } from './server';
import { listingTitle } from './catalog';
import { isWebUser } from './google';

/**
 * Продление объявления на 30 дней (1 бесплатная публикация) и напоминание «скоро снимется».
 * Напоминание — в ежедневном cron (/api/cron/daily): объявления, у которых срок кончается в ближайшие 36 часов.
 * Под сообщением — кнопка «🔄 Продлить» на каждое объявление (callback renew:<id>), продление сразу из бота.
 * Продлить заранее можно за 3 дня до конца — срок прибавляется к текущему, ничего не теряется.
 */

export const RENEW_DAYS = 30;
export const EARLY_RENEW_DAYS = 3;
const DAY = 86400_000;
const REMIND_WINDOW_MS = 36 * 3600_000;
const NO_FREE =
  'Бесплатные публикации закончились. Пригласите коллегу — за каждого мастера вы получите бесплатные публикации (Профиль → «Пригласить коллегу»).';

export type RenewResult =
  | { ok: true; expires: string; freeLeft: number; already: boolean }
  | { ok: false; status: number; error: string };

/** «19.10 15:40» по времени Казахстана */
export const kzShort = (iso: string) => {
  const d = new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString();
  return `${d.slice(8, 10)}.${d.slice(5, 7)} ${d.slice(11, 16)}`;
};
const kzDate = (iso: string) => {
  const d = kzDay(new Date(iso));
  return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
};

/**
 * Продлить: истёкшее — на 30 дней от сегодня, ещё активное (осталось ≤ 3 дней) — на 30 дней к текущему сроку.
 * Списывается 1 бесплатная публикация. Повторное нажатие (уже продлено) — без списания.
 */
export async function renewListing(userId: number, listingId: string): Promise<RenewResult> {
  if (!/^[0-9a-f-]{36}$/i.test(listingId)) return { ok: false, status: 404, error: 'Объявление не найдено' };
  const { data: row, error } = await db().from('listings').select('id,seller_id,status,expires_at').eq('id', listingId).maybeSingle();
  if (error || !row) return { ok: false, status: 404, error: 'Объявление не найдено' };
  if (Number(row.seller_id) !== userId) return { ok: false, status: 403, error: 'Это не ваше объявление' };
  if (row.status === 'hidden') return { ok: false, status: 403, error: 'Объявление скрыто модератором' };
  if (row.status === 'sold' && new Date(row.expires_at).getTime() > Date.now()) {
    return { ok: false, status: 400, error: 'Объявление отмечено «Продано». Вернуть в продажу можно в приложении.' };
  }

  const { data: user } = await db().from('users').select('free_left,blocked').eq('id', userId).maybeSingle();
  if (!user || user.blocked) return { ok: false, status: 403, error: 'Аккаунт заблокирован' };

  const now = Date.now();
  const exp = new Date(row.expires_at).getTime();
  if (exp - now > (RENEW_DAYS - EARLY_RENEW_DAYS) * DAY) {
    // Уже продлено (например, нажали кнопку второй раз) — ничего не списываем
    if (row.status !== 'active') await db().from('listings').update({ status: 'active' }).eq('id', listingId);
    return { ok: true, expires: row.expires_at, freeLeft: Number(user.free_left) || 0, already: true };
  }
  if (exp - now > EARLY_RENEW_DAYS * DAY && row.status === 'active') {
    return { ok: false, status: 400, error: `Продлить можно за ${EARLY_RENEW_DAYS} дня до конца срока — объявление активно до ${kzDate(row.expires_at)}.` };
  }
  if ((Number(user.free_left) || 0) <= 0) return { ok: false, status: 402, error: NO_FREE };

  const next = new Date(Math.max(exp, now) + RENEW_DAYS * DAY).toISOString();
  // Условие на старый срок: если нажали дважды одновременно, продлится и спишется только один раз
  const { data: upd, error: uErr } = await db()
    .from('listings')
    .update({ status: 'active', expires_at: next, expiry_reminded_for: null })
    .eq('id', listingId)
    .eq('expires_at', row.expires_at)
    .select('id');
  if (uErr) {
    // Колонки напоминаний ещё нет (не выполнен supabase/reminders.sql) — продлеваем без неё
    const { data: upd2, error: e2 } = await db().from('listings').update({ status: 'active', expires_at: next }).eq('id', listingId).eq('expires_at', row.expires_at).select('id');
    if (e2) return { ok: false, status: 500, error: 'Не получилось продлить. Попробуйте ещё раз.' };
    if (!upd2?.length) return { ok: true, expires: next, freeLeft: Number(user.free_left) || 0, already: true };
  } else if (!upd?.length) {
    return { ok: true, expires: next, freeLeft: Number(user.free_left) || 0, already: true };
  }
  const freeLeft = Math.max(0, (Number(user.free_left) || 0) - 1);
  await db().from('users').update({ free_left: freeLeft }).eq('id', userId);
  return { ok: true, expires: next, freeLeft, already: false };
}

/** Кнопка «🔄 Продлить» под напоминанием. */
export async function onRenewCallback(cb: any) {
  const id = String(cb.data || '').slice(6);
  const r = await renewListing(Number(cb.from.id), id);
  if (!r.ok) {
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id, show_alert: true, text: r.error.slice(0, 190) });
    return;
  }
  await tgApi('answerCallbackQuery', {
    callback_query_id: cb.id,
    show_alert: true,
    text: r.already
      ? `Уже продлено — объявление активно до ${kzDate(r.expires)}.`
      : `✅ Продлено до ${kzDate(r.expires)}.\nБесплатных публикаций осталось: ${r.freeLeft}.`,
  });
  // Убираем нажатую кнопку из сообщения
  const kb = cb.message?.reply_markup?.inline_keyboard;
  if (cb.message?.chat?.id && Array.isArray(kb)) {
    const rows = kb.map((row: any[]) => row.filter((b) => b.callback_data !== cb.data)).filter((row: any[]) => row.length);
    await tgApi('editMessageReplyMarkup', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, reply_markup: { inline_keyboard: rows } }).catch(() => null);
  }
}

/** Ежедневно: «скоро снимутся» — одно сообщение продавцу со всеми его объявлениями на исходе. */
export async function runExpiryReminders() {
  const now = Date.now();
  const { data, error } = await db()
    .from('listings')
    .select('id,seller_id,part,model,price,expires_at,expiry_reminded_for')
    .eq('status', 'active')
    .gt('expires_at', new Date(now).toISOString())
    .lte('expires_at', new Date(now + REMIND_WINDOW_MS).toISOString())
    .order('expires_at', { ascending: true })
    .limit(1000);
  if (error) return { ok: false, error: error.message }; // нет колонки — не выполнен supabase/reminders.sql

  const due = ((data ?? []) as any[]).filter(
    (r) => !r.expiry_reminded_for || new Date(r.expiry_reminded_for).getTime() !== new Date(r.expires_at).getTime(),
  );
  const bySeller = new Map<number, any[]>();
  for (const r of due) {
    const uid = Number(r.seller_id);
    if (isWebUser(uid)) continue;
    bySeller.set(uid, [...(bySeller.get(uid) ?? []), r]);
  }
  if (!bySeller.size) return { ok: true, sellers: 0, listings: 0 };

  const { data: users } = await db().from('users').select('id,blocked,free_left').in('id', [...bySeller.keys()]);
  const info = new Map(((users ?? []) as any[]).map((u) => [Number(u.id), u]));
  const app = env.appUrl();
  let sellers = 0;
  let listings = 0;
  for (const [uid, rows] of bySeller) {
    const u = info.get(uid);
    if (!u || u.blocked) continue;
    const free = Number(u.free_left) || 0;
    const shown = rows.slice(0, 8);
    const lines = shown.map((r) => `• ${esc(listingTitle(r.part, r.model))} — ${Number(r.price).toLocaleString('ru-RU')} ₸ (до ${kzShort(r.expires_at)})`);
    const keyboard: any[][] = [];
    if (free > 0) {
      for (const r of shown) keyboard.push([{ text: `🔄 Продлить: ${listingTitle(r.part, r.model)}`.slice(0, 60), callback_data: `renew:${r.id}` }]);
    }
    if (app) keyboard.push([{ text: free > 0 ? 'Открыть Кабинет' : '🎁 Пригласить коллегу', web_app: { url: `${app}${free > 0 ? '/me' : '/me/profile'}` } }]);
    await notify(
      uid,
      `⏰ <b>${rows.length > 1 ? 'Скоро снимутся с публикации' : 'Скоро снимется с публикации'}</b>\n\n${lines.join('\n')}` +
        (rows.length > shown.length ? `\n…и ещё ${rows.length - shown.length}` : '') +
        '\n\n' +
        (free > 0
          ? `Продлить на ${RENEW_DAYS} дней — 1 бесплатная публикация за объявление (у вас ${free}). Если уже продали — ничего не делайте, объявление снимется само.`
          : 'Бесплатные публикации закончились — пригласите коллегу, чтобы получить новые и продлить объявления.'),
      { reply_markup: { inline_keyboard: keyboard } },
    );
    sellers++;
    listings += rows.length;
    for (const r of rows) await db().from('listings').update({ expiry_reminded_for: r.expires_at }).eq('id', r.id);
    await new Promise((res) => setTimeout(res, 40));
  }
  return { ok: true, sellers, listings };
}
