import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, isAdmin, HttpError, env, displayName, cleanText, ownPhotos, removePhotos } from '@/lib/server';
import { CITIES } from '@/lib/catalog';
import { botUsername } from '@/lib/referrals';
import { deleteAccount } from '@/lib/account';
import { googleEnabled, isWebUser, maskEmail } from '@/lib/google';
import { unreadCount } from '@/lib/chat';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const [{ data, error }, { data: sup, error: supErr }, bot, { data: ver }, { data: gid }, unreadChats] = await Promise.all([
    db().from('listings').select('status,expires_at,views,contacts').eq('seller_id', user.id),
    db().from('suppliers').select('id,status,company').eq('owner_id', user.id).maybeSingle(),
    botUsername(), // имя бота — для подтверждения телефона из приложения на экране телефона
    // последняя заявка на галочку (если таблицы ещё нет — просто null)
    db().from('verification_requests').select('status,reject_reason').eq('user_id', user.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    // привязанный Google (если таблицы ещё нет — просто null)
    db().from('auth_identities').select('email').eq('provider', 'google').eq('user_id', user.id).limit(1).maybeSingle(),
    // чаты с непрочитанным — значок на вкладке «Чаты» (0, если supabase/chats.sql ещё не выполнен)
    unreadCount(user.id),
  ]);
  dbErr(error);
  // Если таблица поставщиков ещё не создана (не запущен supabase/suppliers.sql) — приложение работает как раньше
  if (supErr) console.error('suppliers:', supErr.message);
  const now = Date.now();
  const rows = data ?? [];
  return {
    user: {
      id: user.id,
      name: displayName(user),
      // своё название сервиса и аватарка (пусто — имя из Telegram и буква)
      display_name: ((user as any).display_name as string | null) ?? null,
      tg_name: [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Мастер',
      avatar: ((user as any).avatar as string | null) ?? null,
      // одноразовые объявления, которые мастер уже видел
      seen_notices: ((user as any).seen_notices as string[] | undefined) ?? [],
      username: user.username,
      phone_verified: !!user.phone,
      // показывать покупателям кнопку WhatsApp (согласие мастера); undefined — колонки ещё нет
      show_phone: !!(user as any).show_phone,
      phone_hint: user.phone ? `+${String(user.phone).replace(/\D/g, '').replace(/^8(?=\d{10}$)/, '7').replace(/(\d)(\d{3})(\d{3})(\d{2})(\d{2})$/, '$1 $2 $3 $4 $5')}` : null,
      city: user.city,
      verified: user.verified,
      under_review: user.under_review,
      free_left: user.free_left,
      created_at: user.created_at,
      google: gid ? maskEmail((gid.email as string | null) ?? null) ?? 'привязан' : null,
      web_user: isWebUser(user.id),
      wanted_off: !!(user as any).wanted_off,
    },
    isAdmin: isAdmin(user.id),
    unread_chats: unreadChats,
    google_enabled: googleEnabled(),
    bot,
    channel: env.channelUrl() || null,
    verification: ver ? { status: ver.status as string, reject_reason: (ver.reject_reason as string | null) ?? null } : null,
    supplier: sup ? { id: sup.id as string, status: sup.status as string, company: sup.company as string } : null,
    stats: {
      active: rows.filter((r) => r.status === 'active' && new Date(r.expires_at).getTime() > now).length,
      total: rows.length,
      views: rows.reduce((s, r) => s + (r.views || 0), 0),
      contacts: rows.reduce((s, r) => s + (r.contacts || 0), 0),
    },
  };
});

export const PATCH = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await req.json().catch(() => ({}));
  if (body.city !== undefined) {
    if (!CITIES.includes(body.city)) throw new HttpError(400, 'Неизвестный город');
    const { error } = await db().from('users').update({ city: body.city }).eq('id', user.id);
    dbErr(error);
  }
  // Название сервиса или своё имя. Пусто — вернуть имя из Telegram.
  if (body.display_name !== undefined) {
    const name = cleanText(body.display_name, 40).replace(/[\u0000-\u001f<>]/g, '');
    if (name && name.length < 2) throw new HttpError(400, 'Название слишком короткое');
    if (/tau\s*app|админ|admin|модератор|поддержк|support/i.test(name)) throw new HttpError(400, 'Это название нельзя использовать');
    const { error } = await db().from('users').update({ display_name: name || null }).eq('id', user.id);
    dbErr(error);
  }
  // Аватарка: только своё загруженное фото (или null — убрать). Старое фото удаляем из хранилища.
  if (body.avatar !== undefined) {
    const avatar = body.avatar === null ? null : ownPhotos([body.avatar], user.id, 1)[0];
    if (body.avatar !== null && !avatar) throw new HttpError(400, 'Не удалось загрузить фото');
    const old = (user as any).avatar as string | null;
    const { error } = await db().from('users').update({ avatar }).eq('id', user.id);
    dbErr(error);
    if (old && old !== avatar) await removePhotos([old]);
  }
  // Отметить одноразовое объявление как прочитанное (например, «приложение можно установить на телефон»)
  if (typeof body.seen_notice === 'string' && /^[a-z0-9_]{2,40}$/.test(body.seen_notice)) {
    const cur: string[] = ((user as any).seen_notices as string[] | undefined) ?? [];
    if (!cur.includes(body.seen_notice)) {
      const { error } = await db().from('users').update({ seen_notices: [...cur, body.seen_notice].slice(-50) }).eq('id', user.id);
      dbErr(error);
    }
  }
  // Заявки «Ищу запчасть» от бота: true — не присылать
  if (typeof body.wanted_off === 'boolean') {
    const { error } = await db().from('users').update({ wanted_off: body.wanted_off }).eq('id', user.id);
    if (error) throw new HttpError(500, 'Настройка появится после обновления базы (supabase/growth.sql)');
  }
  // Кнопка WhatsApp: включить можно только с подтверждённым телефоном
  if (typeof body.show_phone === 'boolean') {
    if (body.show_phone && !user.phone) throw new HttpError(400, 'Сначала подтвердите телефон');
    const { error } = await db().from('users').update({ show_phone: body.show_phone }).eq('id', user.id);
    dbErr(error);
  }
  return { ok: true };
});

// Удалить аккаунт навсегда (Профиль → «Удалить аккаунт» или страница /delete-account).
// Нужно явное подтверждение в теле запроса — чтобы случайный запрос ничего не удалил.
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== 'DELETE') throw new HttpError(400, 'Подтвердите удаление');
  await deleteAccount(user.id);
  return { ok: true };
});
