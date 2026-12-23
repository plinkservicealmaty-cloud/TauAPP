import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, isAdmin, publicUser, removePhotos, SELLER_COLS } from '@/lib/server';
import { waNumber } from '@/lib/phone';
import { OFFER_COLS, expiresIn, isActive, loadWanted, suppliersOf, wantedCard } from '@/lib/wanted';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

/**
 * Запрос «Ищу».
 * Автор видит все предложения (дешёвые сверху) с профилями продавцов.
 * Остальные — сам запрос (без имени автора), число предложений и своё предложение.
 */
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: r, visible } = await loadWanted(id);
  const isOwner = Number(r.user_id) === user.id;
  const admin = isAdmin(user.id);
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Запрос недоступен');

  if (!isOwner) await db().rpc('inc_wanted', { p_id: id, p_field: 'views' });
  const request = { ...wantedCard(r), photos: (r.photos ?? []) as string[], views: Number(r.views) + (isOwner ? 0 : 1) };

  if (isOwner || admin) {
    const { data, error } = await db()
      .from('wanted_offers')
      .select(`${OFFER_COLS},seller:users!inner(${SELLER_COLS})`)
      .eq('request_id', id)
      .eq('seller.blocked', false)
      .order('price', { ascending: true });
    dbErr(error);
    const rows = (data ?? []) as any[];
    const sellerIds = rows.map((o) => Number(o.seller_id));
    const companies = await suppliersOf(sellerIds);
    // show_phone уже пришёл вместе с продавцом (users.*): кнопка WhatsApp — только с согласия
    const wa = rows.map((o) => !!o.seller?.show_phone && !!waNumber(o.seller.phone));
    const offerBase = (o: any) => ({
      id: o.id as string,
      price: o.price as number,
      quality: (o.quality as string | null) ?? null,
      condition: (o.condition as string | null) ?? null,
      note: (o.note as string | null) ?? null,
      photos: (o.photos ?? []) as string[],
      created_at: o.created_at as string,
      updated_at: o.updated_at as string,
      contacts: Number(o.contacts) || 0,
    });
    const offers: any[] = rows.map((o, i) => ({
      ...offerBase(o),
      // номер не отдаём — только признак кнопки WhatsApp
      seller: { ...publicUser(o.seller), whatsapp: wa[i] },
      supplier: companies.get(Number(o.seller_id)) ?? null,
      wa: null,
    }));
    // Предложения WhatsApp-поставщиков (supabase/whatsapp_suppliers.sql). Нет таблицы — просто без них.
    const { data: waRows } = await db()
      .from('wanted_offers')
      .select(`${OFFER_COLS},wa:wa_suppliers!inner(id,company,city,supplier_id,status)`)
      .eq('request_id', id)
      .not('wa_supplier_id', 'is', null)
      .neq('wa.status', 'blocked');
    for (const o of (waRows ?? []) as any[]) {
      offers.push({
        ...offerBase(o),
        seller: null,
        supplier: o.wa?.supplier_id ? { id: o.wa.supplier_id as string, company: o.wa.company as string } : null,
        // номер поставщика не отдаём — ссылка на WhatsApp приходит из /contact
        wa: { company: o.wa.company as string, city: (o.wa.city as string | null) ?? null },
      });
    }
    offers.sort((a, b) => a.price - b.price || new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    return {
      request,
      offers,
      isOwner,
      isAdmin: admin,
      // админу — кто автор (для модерации)
      owner: admin && !isOwner ? publicUser(r.owner) : null,
    };
  }

  const { data: mine, error } = await db()
    .from('wanted_offers')
    .select(OFFER_COLS)
    .eq('request_id', id)
    .eq('seller_id', user.id)
    .maybeSingle();
  dbErr(error);
  return { request, myOffer: mine ?? null, isOwner: false, isAdmin: false };
});

// Автор: «Нашёл», «Продлить на 3 дня» / «Снова ищу». Админ: скрыть / вернуть.
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: r } = await loadWanted(id);
  const b = await req.json().catch(() => ({}));
  const isOwner = Number(r.user_id) === user.id;
  const admin = isAdmin(user.id);

  let update: Record<string, unknown>;
  if (b.action === 'block' || b.action === 'unblock') {
    if (!admin) throw new HttpError(403, 'Нет доступа');
    update = { status: b.action === 'block' ? 'blocked' : 'open' };
  } else {
    if (!isOwner) throw new HttpError(403, 'Это не ваш запрос');
    if (r.status === 'blocked') throw new HttpError(403, 'Запрос скрыт модератором');
    if (b.action === 'found') update = { status: 'found' };
    else if (b.action === 'extend') {
      if (user.under_review) throw new HttpError(403, 'Аккаунт на проверке из-за жалоб. Публикация временно недоступна.');
      // Продлить можно, когда осталось меньше суток (или срок уже вышел), — чтобы запрос не висел вечно
      if (isActive(r) && new Date(r.expires_at).getTime() - Date.now() > 24 * 3600 * 1000) {
        throw new HttpError(400, 'Продлить можно в последние сутки');
      }
      update = { status: 'open', expires_at: expiresIn() };
    } else throw new HttpError(400, 'Неизвестное действие');
  }
  const { error } = await db().from('wanted_requests').update({ ...update, updated_at: new Date().toISOString() }).eq('id', id);
  dbErr(error);
  return { ok: true };
});

// Удалить запрос вместе с предложениями (автор или админ)
export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: r } = await loadWanted(id);
  if (Number(r.user_id) !== user.id && !isAdmin(user.id)) throw new HttpError(403, 'Это не ваш запрос');
  const { data: offers } = await db().from('wanted_offers').select('photos').eq('request_id', id);
  const { error } = await db().from('wanted_requests').delete().eq('id', id);
  dbErr(error);
  const photos = [...(r.photos ?? []), ...(offers ?? []).flatMap((o: any) => o.photos ?? [])];
  if (photos.length) await removePhotos(photos);
  return { ok: true };
});
