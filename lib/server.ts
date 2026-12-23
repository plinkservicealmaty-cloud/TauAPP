import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { validateInitData, TgUser } from './telegram-auth';
import { verifySession } from './session';
import { listingTitle } from './catalog';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/**
 * Сравнение секретов за постоянное время (ключ вебхука, ключ настройки): по времени ответа нельзя подобрать значение.
 * Пустой ожидаемый секрет никогда не совпадает — без настроенного ключа доступ закрыт.
 */
export function safeEqual(got: string | null | undefined, want: string | null | undefined): boolean {
  if (!want || typeof got !== 'string') return false;
  const a = crypto.createHash('sha256').update(got).digest();
  const b = crypto.createHash('sha256').update(want).digest();
  return crypto.timingSafeEqual(a, b);
}

let _db: SupabaseClient | null = null;
export function db(): SupabaseClient {
  if (!_db) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new HttpError(500, 'Сервер не настроен: нет SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY');
    _db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  }
  return _db;
}

export function dbErr(error: unknown) {
  if (error) {
    console.error(error);
    const e = error as { code?: string; message?: string };
    const msg = e.message || '';
    // Таблица не создана или Supabase ещё не увидел её — подскажем, что делать
    // Нет уникального индекса для загрузки прайса (не выполнен supabase/import.sql)
    if (e.code === '42P10') {
      throw new HttpError(500, 'База не готова для загрузки прайса: выполните supabase/import.sql в Supabase (SQL Editor → Run)');
    }
    if (e.code === '42P01' || e.code === 'PGRST205' || /schema cache|does not exist/i.test(msg)) {
      if (/verification_requests|shop_address|shop_gis_url|seen_notices/.test(msg)) {
        throw new HttpError(500, 'База не готова для заявок на галочку: выполните supabase/verify_notices.sql в Supabase (SQL Editor → Run)');
      }
      if (/display_name|avatar/.test(msg)) {
        throw new HttpError(500, 'База не готова для имени и аватарки: выполните supabase/profile.sql в Supabase (SQL Editor → Run)');
      }
      if (/show_phone|search_alerts/.test(msg)) {
        throw new HttpError(500, 'База не готова для WhatsApp и подписок: выполните supabase/whatsapp_alerts.sql в Supabase (SQL Editor → Run)');
      }
      if (/broadcast_off/.test(msg)) {
        throw new HttpError(500, 'База не готова для рассылок: выполните supabase/broadcast.sql в Supabase (SQL Editor → Run)');
      }
      if (/search_log|search_demand/.test(msg)) {
        throw new HttpError(500, 'База не готова для «Что ищут, но не находят»: выполните supabase/demand.sql в Supabase (SQL Editor → Run)');
      }
      if (/panic_rules|panic_models|panic_imports|panic_reports|\bconsults\b|consult_msgs/.test(msg)) {
        throw new HttpError(500, 'База не готова для разбора panic: выполните supabase/panic.sql в Supabase (SQL Editor → Run)');
      }
      if (/warranty_days/.test(msg)) {
        throw new HttpError(500, 'База не готова для гарантии: выполните supabase/warranty.sql в Supabase (SQL Editor → Run)');
      }
      if (/wa_suppliers|wa_messages|wa_dispatches|wa_supplier_id/.test(msg)) {
        throw new HttpError(500, 'База не готова для WhatsApp-поставщиков: выполните supabase/whatsapp_suppliers.sql в Supabase (SQL Editor → Run)');
      }
      if (/wanted_requests|wanted_offers|inc_wanted/.test(msg)) {
        throw new HttpError(500, 'База не готова для «Ищу запчасть»: выполните supabase/wanted.sql в Supabase (SQL Editor → Run)');
      }
      if (/\breviews\b|rating_avg|rating_count/.test(msg)) {
        throw new HttpError(500, 'База не готова для отзывов: выполните supabase/reviews.sql в Supabase (SQL Editor → Run)');
      }
      if (/subcategory|used_equipment/.test(msg) && !/services/.test(msg)) {
        throw new HttpError(500, 'База не готова для раздела «Всё для ремонта»: выполните supabase/repair.sql в Supabase (SQL Editor → Run)');
      }
      if (/\bsku\b/.test(msg)) {
        throw new HttpError(500, 'База не готова для загрузки прайса: выполните supabase/import.sql в Supabase (SQL Editor → Run)');
      }
      if (/\bservices\b|inc_service/.test(msg)) {
        throw new HttpError(500, 'База не готова для Аутсорса: выполните supabase/outsource.sql в Supabase (SQL Editor → Run)');
      }
      if (/login_codes/.test(msg)) {
        throw new HttpError(500, 'База не готова для входа вне Telegram: выполните supabase/pwa.sql в Supabase (SQL Editor → Run)');
      }
      const table = msg.match(/(suppliers|supplier_products)/)?.[1];
      throw new HttpError(
        500,
        table
          ? 'База не готова для поставщиков: выполните supabase/suppliers.sql в Supabase (SQL Editor → Run)'
          : `Ошибка базы данных: ${msg.slice(0, 120)}`,
      );
    }
    throw new HttpError(500, `Ошибка базы данных${e.code ? ` (${e.code})` : ''}`);
  }
}

export type DbUser = {
  id: number;
  first_name: string | null;
  last_name: string | null;
  username: string | null;
  phone: string | null;
  city: string | null;
  verified: boolean;
  blocked: boolean;
  under_review: boolean;
  free_left: number;
  created_at: string;
  last_seen?: string | null;
};

/** День по времени Казахстана (UTC+5): «2026-10-18». */
export const kzDay = (d: Date = new Date()) => new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10);

/**
 * Отметка активности для статистики: last_seen и день в user_days (supabase/growth.sql).
 * Пишем не чаще раза в 30 минут на человека (или при смене дня). Ошибки не мешают работе.
 */
async function touchActivity(user: DbUser, force = false) {
  const now = new Date();
  const last = user.last_seen ? new Date(user.last_seen) : null;
  if (!force && last && now.getTime() - last.getTime() < 30 * 60_000 && kzDay(last) === kzDay(now)) return;
  await Promise.all([
    db().from('users').update({ last_seen: now.toISOString() }).eq('id', user.id),
    db().from('user_days').upsert({ day: kzDay(now), user_id: user.id }, { onConflict: 'day,user_id', ignoreDuplicates: true }),
  ]).catch(() => null);
}

export const env = {
  freeListings: () => Number(process.env.FREE_LISTINGS ?? 10),
  complaintThreshold: () => Number(process.env.COMPLAINT_THRESHOLD ?? 3),
  appUrl: () => (process.env.APP_URL || '').replace(/\/$/, ''),
  /** Telegram-канал TauAppAll (CHANNEL_URL на Vercel, например https://t.me/tauappall). Пусто — кнопки канала скрыты. */
  channelUrl: () => {
    const u = (process.env.CHANNEL_URL || '').trim();
    return /^https:\/\/t\.me\/[A-Za-z0-9_+/-]{3,64}$/.test(u) ? u : '';
  },
};

export function adminIds(): number[] {
  return (process.env.ADMIN_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}
export const isAdmin = (id: number) => adminIds().includes(id);

/** Вход вне Telegram: проверяем подписанный токен сессии и берём пользователя из базы. */
async function userFromSession(token: string): Promise<DbUser> {
  const uid = verifySession(token);
  if (!uid) throw new HttpError(401, 'Войдите через Telegram');
  const { data, error } = await db().from('users').select('*').eq('id', uid).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(401, 'Войдите через Telegram');
  const user = data as DbUser;
  if (user.blocked && !isAdmin(user.id)) throw new HttpError(403, 'Ваш аккаунт заблокирован. Напишите администратору.');
  await touchActivity(user);
  return user;
}

/** Создаёт пользователя по данным Telegram (из бота), если его ещё нет; обновляет имя и username. */
export async function ensureTelegramUser(from: TgUser): Promise<{ id: number; blocked: boolean }> {
  const { data, error } = await db().from('users').select('id,blocked').eq('id', from.id).maybeSingle();
  dbErr(error);
  const names = { first_name: from.first_name ?? null, last_name: from.last_name ?? null, username: from.username ?? null };
  if (data) {
    await db().from('users').update(names).eq('id', from.id);
    return { id: Number(data.id), blocked: !!data.blocked };
  }
  const { error: insErr } = await db().from('users').insert({ id: from.id, ...names, free_left: env.freeListings() });
  // 23505 — пользователя только что создал параллельный запрос: это не ошибка
  if (insErr?.code !== '23505') dbErr(insErr);
  return { id: from.id, blocked: false };
}

/**
 * Возвращает пользователя из базы (создаёт при первом входе).
 * Внутри Telegram — по подписи initData, вне Telegram — по токену сессии (Authorization: Bearer …).
 */
export async function requireUser(req: NextRequest): Promise<DbUser> {
  const initData = req.headers.get('x-init-data') || '';
  if (!initData) {
    const auth = req.headers.get('authorization') || '';
    if (auth.startsWith('Bearer ')) return userFromSession(auth.slice(7).trim());
  }
  let tg: TgUser | null = null;
  if (initData) {
    tg = validateInitData(initData, process.env.BOT_TOKEN || '');
  } else if (process.env.ALLOW_DEV_LOGIN === 'true' && process.env.NODE_ENV !== 'production') {
    // Тестовый вход — только при локальной разработке (next dev). На Vercel (production и preview)
    // NODE_ENV всегда «production», поэтому даже ошибочно включённая переменная вход не откроет.
    tg = { id: 1, first_name: 'Тестовый', last_name: 'Мастер', username: 'test_master' };
  }
  if (!tg) throw new HttpError(401, 'Войдите через Telegram');

  const { data: existing, error } = await db().from('users').select('*').eq('id', tg.id).maybeSingle();
  dbErr(error);

  let user = existing as DbUser | null;
  if (!user) {
    const base = {
      id: tg.id,
      first_name: tg.first_name ?? null,
      last_name: tg.last_name ?? null,
      username: tg.username ?? null,
      free_left: env.freeListings(),
    };
    // Приглашение по прямой ссылке на мини-апп: start_param=ref_123 (подписан Telegram)
    const m = /^ref_(\d{1,15})$/.exec(new URLSearchParams(initData).get('start_param') || '');
    let referredBy: number | null = null;
    if (m && Number(m[1]) !== tg.id) {
      const { data: inv } = await db().from('users').select('id,blocked').eq('id', Number(m[1])).maybeSingle();
      if (inv && !inv.blocked) referredBy = Number(m[1]);
    }
    let { data, error: insErr } = await db()
      .from('users')
      .insert(referredBy ? { ...base, referred_by: referredBy } : base)
      .select('*')
      .single();
    // Если колонки referred_by ещё нет (не выполнен referrals.sql) — регистрируем без приглашения
    if (insErr && insErr.code !== '23505' && referredBy) ({ data, error: insErr } = await db().from('users').insert(base).select('*').single());
    // При первом входе приложение шлёт несколько запросов сразу — один создаёт пользователя,
    // остальные получают 23505 «уже существует». Тогда просто берём созданного.
    if (insErr?.code === '23505') ({ data, error: insErr } = await db().from('users').select('*').eq('id', tg.id).single());
    dbErr(insErr);
    user = data as DbUser;
    await touchActivity(user, true); // первый день — тоже активный
  } else if (
    user.username !== (tg.username ?? null) ||
    user.first_name !== (tg.first_name ?? null) ||
    user.last_name !== (tg.last_name ?? null)
  ) {
    await db()
      .from('users')
      .update({ username: tg.username ?? null, first_name: tg.first_name ?? null, last_name: tg.last_name ?? null })
      .eq('id', tg.id);
    user = { ...user, username: tg.username ?? null, first_name: tg.first_name ?? null, last_name: tg.last_name ?? null };
  }

  if (user.blocked && !isAdmin(user.id)) throw new HttpError(403, 'Ваш аккаунт заблокирован. Напишите администратору.');
  await touchActivity(user);
  return user;
}

export async function requireAdmin(req: NextRequest) {
  const user = await requireUser(req);
  if (!isAdmin(user.id)) throw new HttpError(403, 'Нет доступа');
  return user;
}

/** Обёртка для обработчиков API: превращает ошибки в понятный JSON. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  return async (...args: A): Promise<Response> => {
    try {
      const result = await fn(...args);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
      console.error(e);
      return NextResponse.json({ error: 'Ошибка сервера' }, { status: 500 });
    }
  };
}

// ---------- Формы ответа для клиента ----------

// Все поля мастера: наружу уходит только то, что отдаёт publicUser (телефон — нет).
// «*», чтобы новые поля (название сервиса, аватарка) не ломали запросы, пока не выполнен SQL.
export const SELLER_COLS = '*';

/** Как показывать мастера: название сервиса, если задано, иначе имя из Telegram. */
export function displayName(u: any): string {
  const own = typeof u?.display_name === 'string' ? u.display_name.trim() : '';
  return own || [u?.first_name, u?.last_name].filter(Boolean).join(' ') || 'Мастер';
}

export function publicUser(u: any) {
  return {
    id: Number(u.id),
    name: displayName(u),
    avatar: (u.avatar as string | null) ?? null,
    verified: !!u.verified,
    // адрес сервиса и карточка 2ГИС — только у проверенных и только если мастер разрешил
    shop: u.verified && u.shop_address ? { address: u.shop_address as string, gis: (u.shop_gis_url as string | null) ?? null } : null,
    phone_verified: !!u.phone,
    city: u.city ?? null,
    created_at: u.created_at,
    // Средняя оценка по отзывам (колонки появляются после supabase/reviews.sql)
    rating: Number(u.rating_count) > 0 ? { avg: Number(u.rating_avg), count: Number(u.rating_count) } : null,
  };
}

// «*» — новые поля (гарантия) не ломают поиск, пока не выполнен их SQL. Наружу уходит только то, что берёт toCard.
export const CARD_COLS = '*';

export function toCard(row: any) {
  return {
    id: row.id as string,
    title: listingTitle(row.part, row.model),
    brand: row.brand as string,
    model: row.model as string,
    part: row.part as string,
    condition: row.condition as string,
    quality: row.quality as string,
    tested: !!row.tested,
    warranty: Number(row.warranty_days) || 0, // дней гарантии (supabase/warranty.sql)
    price: row.price as number,
    city: row.city as string,
    photo: (row.photos?.[0] as string) ?? null,
    created_at: row.created_at as string,
    status: row.status as string,
    expires_at: row.expires_at as string,
    seller: row.seller ? publicUser(row.seller) : null,
  };
}

// ---------- Telegram Bot API ----------

export async function tgApi(method: string, payload: Record<string, unknown>) {
  const token = process.env.BOT_TOKEN;
  if (!token) throw new HttpError(500, 'Не задан BOT_TOKEN');
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

/**
 * Сообщение в Telegram без падения, если пользователь не запускал бота.
 * Если на телефоне или компьютере включены push-уведомления (lib/push.ts) — ещё и туда.
 * Веб-аккаунтам (вход через Google, номера от 900 000 000 000 000) — только push: Telegram у них нет.
 */
export async function notify(chatId: number, html: string, extra: Record<string, unknown> = {}) {
  if (chatId < 900_000_000_000_000) {
    try {
      await tgApi('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
    } catch (e) {
      console.error('notify failed', e);
    }
  }
  if (chatId > 0) {
    try {
      const { pushToUser, pushFromTelegram } = await import('./push');
      await pushToUser(chatId, pushFromTelegram(html, extra));
    } catch (e) {
      console.error('push failed', e);
    }
  }
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- Поставщики ----------

export type SupplierStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export type DbSupplier = {
  id: string;
  owner_id: number;
  company: string;
  contact_name: string;
  phone: string;
  city: string;
  description: string | null;
  logo: string | null;
  status: SupplierStatus;
  reject_reason: string | null;
  created_at: string;
  updated_at: string;
  approved_at: string | null;
};

export const SUPPLIER_PUBLIC_COLS = 'id,owner_id,company,city,description,logo,status,created_at,approved_at';

export function publicSupplier(s: any) {
  return {
    id: s.id as string,
    company: s.company as string,
    city: s.city as string,
    description: (s.description as string | null) ?? null,
    logo: (s.logo as string | null) ?? null,
    since: (s.approved_at || s.created_at) as string,
    // Средняя оценка по отзывам — есть, только если строку выбрали с этими колонками («*»)
    rating: Number(s.rating_count) > 0 ? { avg: Number(s.rating_avg), count: Number(s.rating_count) } : null,
  };
}

export const PRODUCT_CARD_COLS = 'id,supplier_id,category,brand,model,title,price,unit,min_order,in_stock,photos,status,created_at';

export function productCard(row: any) {
  return {
    id: row.id as string,
    supplier_id: row.supplier_id as string,
    category: row.category as string,
    brand: (row.brand as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    title: row.title as string,
    price: row.price as number,
    unit: row.unit as string,
    min_order: row.min_order as number,
    in_stock: !!row.in_stock,
    photo: (row.photos?.[0] as string) ?? null,
    status: row.status as string,
    created_at: row.created_at as string,
    supplier: row.supplier ? { id: row.supplier.id as string, company: row.supplier.company as string } : null,
    views: row.views as number | undefined,
    contacts: row.contacts as number | undefined,
  };
}

export async function getSupplierByOwner(ownerId: number): Promise<DbSupplier | null> {
  const { data, error } = await db().from('suppliers').select('*').eq('owner_id', ownerId).maybeSingle();
  dbErr(error);
  return (data as DbSupplier | null) ?? null;
}

/** Пользователь с одобренной компанией-поставщиком. */
export async function requireSupplier(req: NextRequest) {
  const user = await requireUser(req);
  const supplier = await getSupplierByOwner(user.id);
  if (!supplier) throw new HttpError(403, 'Сначала подайте заявку поставщика');
  if (supplier.status === 'pending') throw new HttpError(403, 'Заявка ещё на проверке');
  if (supplier.status === 'rejected') throw new HttpError(403, 'Заявка отклонена. Исправьте данные и отправьте снова.');
  if (supplier.status === 'blocked') throw new HttpError(403, 'Компания заблокирована администратором');
  return { user, supplier };
}

/** Оставляет только фото, загруженные этим пользователем через /api/upload. */
export function ownPhotos(list: unknown, userId: number, max = 5): string[] {
  const prefix = `${process.env.SUPABASE_URL}/storage/v1/object/public/photos/${userId}/`;
  return Array.isArray(list) ? list.filter((p): p is string => typeof p === 'string' && p.startsWith(prefix)).slice(0, max) : [];
}

export async function removePhotos(urls: string[]) {
  const paths = urls.map((u) => u.split('/storage/v1/object/public/photos/')[1]).filter(Boolean);
  if (paths.length) await db().storage.from('photos').remove(paths);
}

/** Сообщение всем администраторам. */
export async function notifyAdmins(html: string, extra: Record<string, unknown> = {}) {
  await Promise.all(adminIds().map((id) => notify(id, html, extra)));
}

/** Кнопка «открыть приложение на странице …» для сообщений бота. */
export function appButton(text: string, path: string) {
  const app = env.appUrl();
  return app ? { reply_markup: { inline_keyboard: [[{ text, web_app: { url: `${app}${path}` } }]] } } : {};
}

export const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '');
export const cleanMultiline = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
