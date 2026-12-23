import { NextRequest, after } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { wantedRecipients, sendWantedToSellers } from '@/lib/wanted-notify';
import { dispatchWantedToWhatsApp, waRecipients } from '@/lib/wa-wanted';
import { requireTelegram } from '@/lib/google';
import { BRANDS, CITIES, PARTS } from '@/lib/catalog';
import { WANTED_COLS, WANTED_OWNER, WANTED_PER_DAY, assertCanPost, countLastDay, expiresIn, parseWanted, wantedCard } from '@/lib/wanted';

export const dynamic = 'force-dynamic';
const PAGE = 20;

/**
 * Лента «Ищут» (открытые запросы, срок не вышел), «Мои запросы» (mine=1)
 * или только число открытых запросов для кнопки на главной (count=1).
 */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));
  const now = new Date().toISOString();

  if (sp.get('mine') === '1') {
    const { data, error } = await db()
      .from('wanted_requests')
      .select(WANTED_COLS)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    dbErr(error);
    const items = (data ?? []).map(wantedCard);
    return { items, hasMore: items.length === PAGE };
  }

  const countOnly = sp.get('count') === '1';
  // Автор — явно через wanted_requests_user_id_fkey: после появления таблицы wanted_notified (у неё ссылки и на запрос,
  // и на пользователя) у Supabase стало два пути от запроса к users, и без подсказки запрос падал (PGRST201).
  let q = countOnly
    ? db().from('wanted_requests').select(`id,${WANTED_OWNER}(blocked,under_review)`, { count: 'exact', head: true })
    : db().from('wanted_requests').select(`${WANTED_COLS},${WANTED_OWNER}(blocked,under_review)`);
  q = q.eq('status', 'open').gt('expires_at', now).eq('owner.blocked', false).eq('owner.under_review', false);

  // Город: запросы этого города + «весь Казахстан»
  const city = sp.get('city');
  if (city && CITIES.includes(city)) q = q.or(`city.eq."${city}",city.is.null`);
  const brand = sp.get('brand');
  if (brand && BRANDS.some((b) => b.name === brand)) q = q.eq('brand', brand);
  const model = (sp.get('model') || '').trim().slice(0, 60);
  if (model) q = q.eq('model', model);
  const part = sp.get('part');
  if (part && PARTS.some((p) => p.name === part)) q = q.eq('part', part);

  if (countOnly) {
    const { count, error } = await q;
    dbErr(error);
    return { count: count ?? 0 };
  }

  const { data, error } = await q.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);
  const rows = (data ?? []) as any[];

  // Где я уже предложил цену, и мои собственные запросы — пометить в ленте
  const ids = rows.map((r) => r.id);
  const offered = new Set<string>();
  if (ids.length) {
    const { data: mine } = await db().from('wanted_offers').select('request_id').eq('seller_id', user.id).in('request_id', ids);
    for (const o of mine ?? []) offered.add((o as any).request_id);
  }
  const items = rows.map((r) => ({ ...wantedCard(r), mine: Number(r.user_id) === user.id, offered: offered.has(r.id) }));
  return { items, hasMore: items.length === PAGE };
});

// Новый запрос «Ищу запчасть» — бесплатно, до 5 в сутки, живёт 3 дня
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'создавать заявки «Ищу запчасть»');
  assertCanPost(user);
  const fields = parseWanted(await req.json().catch(() => ({})), user.id);

  if ((await countLastDay('wanted_requests', 'user_id', user.id)) >= WANTED_PER_DAY) {
    throw new HttpError(429, `Не больше ${WANTED_PER_DAY} запросов в сутки. Попробуйте завтра.`);
  }

  const { data, error } = await db()
    .from('wanted_requests')
    .insert({ user_id: user.id, ...fields, expires_at: expiresIn() })
    .select('id')
    .single();
  dbErr(error);
  if (!user.city && fields.city) await db().from('users').update({ city: fields.city }).eq('id', user.id);

  // Тем, у кого такая деталь есть (объявления и товары поставщиков), — сообщение в бот,
  // WhatsApp-поставщикам (lib/wa-wanted.ts) — сообщение в WhatsApp. after(): мастер не ждёт рассылку.
  const w = { id: data!.id as string, user_id: user.id, ...fields };
  const [list, waList] = await Promise.all([wantedRecipients(w).catch(() => []), waRecipients(w).catch(() => [])]);
  const send = async () => {
    await sendWantedToSellers(w, list).catch((e) => console.error('wanted notify', e));
    await dispatchWantedToWhatsApp(w, waList).catch((e) => console.error('wanted whatsapp', e));
  };
  if (typeof after === 'function') after(send);
  else await send();
  return { id: data!.id, notified: list.length + waList.length, whatsapp: waList.length };
});
