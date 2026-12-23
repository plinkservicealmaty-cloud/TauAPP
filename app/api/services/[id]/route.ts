import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, isAdmin, publicUser, removePhotos } from '@/lib/server';
import { loadService, parseService } from '@/lib/services';
import { showsPhone, waNumber } from '@/lib/phone';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// Карточка услуги
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { service: s, visible } = await loadService(id);
  const isOwner = Number(s.user_id) === user.id;
  const admin = isAdmin(user.id);
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Услуга недоступна');

  if (!isOwner) await db().rpc('inc_service', { p_id: id, p_field: 'views' });
  const [{ count }, phoneOk] = await Promise.all([
    db().from('services').select('id', { count: 'exact', head: true }).eq('user_id', s.user_id).eq('status', 'active'),
    showsPhone(Number(s.user_id)),
  ]);

  return {
    service: {
      id: s.id,
      section: s.section,
      subcategory: s.subcategory,
      title: s.title,
      description: s.description,
      price_from: s.price_from,
      city: s.city,
      remote: !!s.remote,
      photos: s.photos ?? [],
      status: s.status,
      views: s.views + (isOwner ? 0 : 1),
      contacts: s.contacts,
      created_at: s.created_at,
    },
    // номер не отдаём — только признак кнопки WhatsApp
    provider: { ...publicUser(s.provider), services: count ?? 0, whatsapp: phoneOk && !!waNumber(s.provider.phone) },
    isOwner,
    isAdmin: admin,
  };
});

// Мастер: правка / скрыть / показать. Админ: заблокировать / вернуть.
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { service: s } = await loadService(id);
  const b = await req.json().catch(() => ({}));
  const isOwner = Number(s.user_id) === user.id;
  const admin = isAdmin(user.id);

  let update: Record<string, unknown>;
  if (b.action === 'block' || b.action === 'unblock') {
    if (!admin) throw new HttpError(403, 'Нет доступа');
    update = { status: b.action === 'block' ? 'blocked' : 'active' };
  } else {
    if (!isOwner) throw new HttpError(403, 'Это не ваша услуга');
    if (s.status === 'blocked') throw new HttpError(403, 'Услуга скрыта модератором');
    if (b.action === 'hide' || b.action === 'show') update = { status: b.action === 'hide' ? 'hidden' : 'active' };
    else if (b.action === 'edit') {
      const fields = parseService(b, user.id);
      const removed = (s.photos ?? []).filter((p: string) => !fields.photos.includes(p));
      if (removed.length) await removePhotos(removed);
      update = fields;
    } else throw new HttpError(400, 'Неизвестное действие');
  }
  const { error } = await db().from('services').update({ ...update, updated_at: new Date().toISOString() }).eq('id', id);
  dbErr(error);
  return { ok: true };
});

// Удалить услугу (мастер или админ)
export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { service: s } = await loadService(id);
  if (Number(s.user_id) !== user.id && !isAdmin(user.id)) throw new HttpError(403, 'Это не ваша услуга');
  const { error } = await db().from('services').delete().eq('id', id);
  dbErr(error);
  if (s.photos?.length) await removePhotos(s.photos);
  return { ok: true };
});
