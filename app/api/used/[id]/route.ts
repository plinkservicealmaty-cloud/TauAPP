import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, isAdmin, publicUser, removePhotos } from '@/lib/server';
import { assertCanSellUsed, loadUsed, parseUsed } from '@/lib/used';
import { showsPhone, waNumber } from '@/lib/phone';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// Карточка б/у оборудования
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: u, visible } = await loadUsed(id);
  const isOwner = Number(u.user_id) === user.id;
  const admin = isAdmin(user.id);
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Объявление недоступно');

  if (!isOwner) await db().rpc('inc_used_equipment', { p_id: id, p_field: 'views' });
  const phoneOk = await showsPhone(Number(u.user_id));

  return {
    item: {
      id: u.id,
      subcategory: u.subcategory,
      title: u.title,
      description: u.description,
      price: u.price,
      city: u.city,
      photos: u.photos ?? [],
      status: u.status,
      views: u.views + (isOwner ? 0 : 1),
      contacts: u.contacts,
      created_at: u.created_at,
    },
    // номер не отдаём — только признак кнопки WhatsApp
    seller: { ...publicUser(u.seller), whatsapp: phoneOk && !!waNumber(u.seller.phone) },
    isOwner,
    isAdmin: admin,
  };
});

// Мастер: правка / скрыть / показать. Админ: заблокировать / вернуть.
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: u } = await loadUsed(id);
  const b = await req.json().catch(() => ({}));
  const isOwner = Number(u.user_id) === user.id;
  const admin = isAdmin(user.id);

  let update: Record<string, unknown>;
  if (b.action === 'block' || b.action === 'unblock') {
    if (!admin) throw new HttpError(403, 'Нет доступа');
    update = { status: b.action === 'block' ? 'blocked' : 'active' };
  } else {
    if (!isOwner) throw new HttpError(403, 'Это не ваше объявление');
    if (u.status === 'blocked') throw new HttpError(403, 'Объявление скрыто модератором');
    if (b.action === 'hide') update = { status: 'hidden' };
    else if (b.action === 'show') {
      assertCanSellUsed(user); // галочку могли снять
      update = { status: 'active' };
    } else if (b.action === 'edit') {
      assertCanSellUsed(user);
      const fields = parseUsed(b, user.id);
      const removed = (u.photos ?? []).filter((p: string) => !fields.photos.includes(p));
      if (removed.length) await removePhotos(removed);
      update = fields;
    } else throw new HttpError(400, 'Неизвестное действие');
  }
  const { error } = await db().from('used_equipment').update({ ...update, updated_at: new Date().toISOString() }).eq('id', id);
  dbErr(error);
  return { ok: true };
});

// Удалить объявление (мастер или админ)
export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { item: u } = await loadUsed(id);
  if (Number(u.user_id) !== user.id && !isAdmin(user.id)) throw new HttpError(403, 'Это не ваше объявление');
  const { error } = await db().from('used_equipment').delete().eq('id', id);
  dbErr(error);
  if (u.photos?.length) await removePhotos(u.photos);
  return { ok: true };
});
