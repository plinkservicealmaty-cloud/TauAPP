import { NextRequest } from 'next/server';
import { WARRANTIES } from '@/lib/catalog';
import { route, requireUser, db, dbErr, toCard, CARD_COLS, SELLER_COLS, HttpError, isAdmin, publicUser } from '@/lib/server';
import { showsPhone, waNumber } from '@/lib/phone';
import { renewListing } from '@/lib/renew';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

async function load(id: string) {
  if (!UUID.test(id)) throw new HttpError(404, 'Объявление не найдено');
  const { data, error } = await db()
    .from('listings')
    .select(`${CARD_COLS},seller:users!inner(${SELLER_COLS})`)
    .eq('id', id)
    .maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Объявление не найдено');
  return data as any;
}

export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const row = await load(id);
  const isOwner = Number(row.seller_id) === user.id;
  const admin = isAdmin(user.id);
  const visible = row.status === 'active' && !row.seller.blocked && !row.seller.under_review;
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Объявление снято с публикации');

  if (!isOwner) await db().rpc('inc_listing', { p_id: id, p_field: 'views' });

  const [{ count }, phoneOk] = await Promise.all([
    db().from('listings').select('id', { count: 'exact', head: true }).eq('seller_id', row.seller_id).eq('status', 'active'),
    showsPhone(Number(row.seller_id)),
  ]);
  // Сам номер не отдаём — только признак, что есть кнопка WhatsApp (номер придёт по нажатию)
  const whatsapp = phoneOk && !!waNumber(row.seller.phone);

  return {
    listing: {
      ...toCard(row),
      description: row.description,
      photos: row.photos ?? [],
      views: row.views + (isOwner ? 0 : 1),
      contacts: row.contacts,
      expired: new Date(row.expires_at).getTime() < Date.now(),
    },
    seller: { ...publicUser(row.seller), activeListings: count ?? 0, whatsapp },
    isOwner,
    isAdmin: admin,
  };
});

// Действия владельца: продано / продлить / изменить цену
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const row = await load(id);
  if (Number(row.seller_id) !== user.id) throw new HttpError(403, 'Это не ваше объявление');
  if (row.status === 'hidden') throw new HttpError(403, 'Объявление скрыто модератором');
  const b = await req.json().catch(() => ({}));

  if (b.action === 'sold') {
    const { error } = await db().from('listings').update({ status: 'sold' }).eq('id', id);
    dbErr(error);
  } else if (b.action === 'renew') {
    const expired = new Date(row.expires_at).getTime() < Date.now();
    if (row.status === 'sold' && !expired) {
      // «Вернуть в продажу» — бесплатно, срок прежний
      const { error } = await db().from('listings').update({ status: 'active' }).eq('id', id);
      dbErr(error);
    } else {
      // Истёкшее или за 3 дня до конца — +30 дней, 1 бесплатная публикация (lib/renew.ts)
      const r = await renewListing(user.id, id);
      if (!r.ok) throw new HttpError(r.status, r.error);
    }
  } else if (b.action === 'price') {
    const price = Math.round(Number(b.price));
    if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw new HttpError(400, 'Неверная цена');
    const { error } = await db().from('listings').update({ price }).eq('id', id);
    dbErr(error);
  } else if (b.action === 'warranty') {
    const warranty = Math.round(Number(b.warranty) || 0);
    if (!WARRANTIES.includes(warranty)) throw new HttpError(400, 'Выберите гарантию');
    const { error } = await db().from('listings').update({ warranty_days: warranty }).eq('id', id);
    dbErr(error);
  } else {
    throw new HttpError(400, 'Неизвестное действие');
  }
  return { ok: true };
});

export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const row = await load(id);
  if (Number(row.seller_id) !== user.id && !isAdmin(user.id)) throw new HttpError(403, 'Это не ваше объявление');

  const paths = (row.photos ?? [])
    .map((url: string) => url.split('/storage/v1/object/public/photos/')[1])
    .filter(Boolean);
  if (paths.length) await db().storage.from('photos').remove(paths);

  const { error } = await db().from('listings').delete().eq('id', id);
  dbErr(error);
  return { ok: true };
});
