import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, toCard, CARD_COLS } from '@/lib/server';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const { data, error } = await db()
    .from('listings')
    .select(CARD_COLS)
    .eq('seller_id', user.id)
    .order('created_at', { ascending: false })
    .limit(500);
  dbErr(error);
  return { items: (data ?? []).map((r: any) => ({ ...toCard(r), views: r.views, contacts: r.contacts })) };
});
