import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, publicUser, SELLER_COLS } from '@/lib/server';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const me = await requireUser(req);
  const id = Number((await ctx.params).id);
  if (!id) throw new HttpError(404, 'Мастер не найден');
  const { data, error } = await db().from('users').select(SELLER_COLS).eq('id', id).maybeSingle();
  dbErr(error);
  if (!data || (data as any).blocked) throw new HttpError(404, 'Мастер не найден');

  const [{ count: active }, { count: sold }] = await Promise.all([
    db().from('listings').select('id', { count: 'exact', head: true }).eq('seller_id', id).eq('status', 'active'),
    db().from('listings').select('id', { count: 'exact', head: true }).eq('seller_id', id).eq('status', 'sold'),
  ]);

  return {
    user: { ...publicUser(data), under_review: !!(data as any).under_review, activeListings: active ?? 0, sold: sold ?? 0 },
    isMe: me.id === id,
  };
});
