import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, isAdmin, publicUser, notify, esc, displayName, appButton, cleanMultiline, type DbUser } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { hasContacted } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
const UUID = /^[0-9a-f-]{36}$/i;
const MAX_PER_DAY = 20; // защита от накрутки: не больше 20 отзывов в сутки от одного человека

type Target = { kind: 'user'; id: number; ownerId: number; name: string } | { kind: 'supplier'; id: string; ownerId: number; name: string };

/** Кого оцениваем: мастера (?user=ID) или поставщика (?supplier=UUID). */
async function loadTarget(user: unknown, supplier: unknown): Promise<Target & { avg: number | null; count: number }> {
  if (user != null && user !== '') {
    const id = Number(user);
    if (!Number.isFinite(id) || id <= 0) throw new HttpError(400, 'Неверный запрос');
    const { data, error } = await db().from('users').select('*').eq('id', id).maybeSingle();
    dbErr(error);
    if (!data || data.blocked) throw new HttpError(404, 'Мастер не найден');
    return { kind: 'user', id, ownerId: id, name: displayName(data), avg: data.rating_avg != null ? Number(data.rating_avg) : null, count: Number(data.rating_count) || 0 };
  }
  const sid = String(supplier ?? '');
  if (!UUID.test(sid)) throw new HttpError(400, 'Неверный запрос');
  const { data, error } = await db().from('suppliers').select('*').eq('id', sid).maybeSingle();
  dbErr(error);
  if (!data || data.status !== 'approved') throw new HttpError(404, 'Поставщик не найден');
  return { kind: 'supplier', id: sid, ownerId: Number(data.owner_id), name: data.company, avg: data.rating_avg != null ? Number(data.rating_avg) : null, count: Number(data.rating_count) || 0 };
}

const column = (t: Target) => (t.kind === 'user' ? 'target_user_id' : 'target_supplier_id');

/** Почему человек не может оставить отзыв (или null — может). Без телефона — можно, если писал этому продавцу через «Написать». */
async function cannotReview(user: DbUser, t: Target): Promise<string | null> {
  if (t.ownerId === user.id) return 'Нельзя оставить отзыв о себе';
  if (user.under_review) return 'Аккаунт на проверке из-за жалоб. Отзывы временно недоступны.';
  if (!user.phone && !(await hasContacted(user.id, t.kind === 'user' ? { user: t.id } : { supplier: t.id }))) {
    return 'Чтобы оставить отзыв, подтвердите телефон в Кабинете';
  }
  return null;
}

// Отзывы о мастере / поставщике: средняя оценка, список, мой отзыв
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const t = await loadTarget(sp.get('user'), sp.get('supplier'));

  const { data, error } = await db()
    .from('reviews')
    .select('id,rating,text,created_at,author_id,author:users!author_id(*)')
    .eq(column(t), t.id)
    .order('created_at', { ascending: false })
    .limit(100);
  dbErr(error);

  const admin = isAdmin(user.id);
  const items = (data ?? [])
    .filter((r: any) => r.author && !r.author.blocked)
    .map((r: any) => {
      const a = publicUser(r.author);
      return {
        id: r.id as string,
        rating: Number(r.rating),
        text: (r.text as string | null) ?? null,
        created_at: r.created_at as string,
        author: { id: a.id, name: a.name, avatar: a.avatar, verified: a.verified },
        mine: Number(r.author_id) === user.id,
      };
    });
  const mine = items.find((r) => r.mine) ?? null;

  return {
    avg: t.avg,
    count: t.count,
    items,
    mine: mine ? { rating: mine.rating, text: mine.text } : null,
    cannot: await cannotReview(user, t),
    canDelete: admin, // админ может удалить любой отзыв
  };
});

// Оставить или изменить свой отзыв
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'оставлять отзывы');
  const b = await req.json().catch(() => ({}));
  const t = await loadTarget(b.user, b.supplier);
  const why = await cannotReview(user, t);
  if (why) throw new HttpError(403, why);

  const rating = Math.round(Number(b.rating));
  if (!(rating >= 1 && rating <= 5)) throw new HttpError(400, 'Поставьте оценку от 1 до 5 звёзд');
  const text = cleanMultiline(b.text, 1000) || null;

  const { data: existing, error: eErr } = await db().from('reviews').select('id').eq('author_id', user.id).eq(column(t), t.id).maybeSingle();
  dbErr(eErr);

  const now = new Date().toISOString();
  if (existing) {
    const { error } = await db().from('reviews').update({ rating, text, updated_at: now }).eq('id', existing.id);
    dbErr(error);
    return { ok: true, updated: true };
  }

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: cErr } = await db().from('reviews').select('id', { count: 'exact', head: true }).eq('author_id', user.id).gte('created_at', since);
  dbErr(cErr);
  if ((count ?? 0) >= MAX_PER_DAY) throw new HttpError(429, 'Слишком много отзывов за сутки. Попробуйте завтра.');

  const { error } = await db().from('reviews').insert({ author_id: user.id, [column(t)]: t.id, rating, text });
  dbErr(error);

  // Бот сообщает мастеру / поставщику о новом отзыве
  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  const path = t.kind === 'user' ? `/seller/${t.id}` : `/suppliers/${t.id}`;
  await notify(
    t.ownerId,
    `⭐ <b>Новый отзыв${t.kind === 'supplier' ? ` о ${esc(t.name)}` : ''}</b>\n\n${stars} (${rating}/5)${text ? `\n«${esc(text.slice(0, 300))}»` : ''}\n\nОт: ${esc(displayName(user))}`,
    appButton('Открыть отзывы', path),
  ).catch(() => {});
  return { ok: true, updated: false };
});

// Удалить отзыв: автор — свой, админ — любой
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const id = req.nextUrl.searchParams.get('id') || '';
  if (!UUID.test(id)) throw new HttpError(400, 'Неверный запрос');
  const { data, error } = await db().from('reviews').select('id,author_id').eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Отзыв не найден');
  if (Number(data.author_id) !== user.id && !isAdmin(user.id)) throw new HttpError(403, 'Это не ваш отзыв');
  const { error: dErr } = await db().from('reviews').delete().eq('id', id);
  dbErr(dErr);
  return { ok: true };
});
