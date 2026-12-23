import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr } from '@/lib/server';
import { PARTS } from '@/lib/catalog';
import { priceSummary } from '@/lib/prices';

export const dynamic = 'force-dynamic';

// Средние цены на деталь по активным объявлениям: /api/prices?model=iPhone 15&part=Дисплей
export const GET = route(async (req: NextRequest) => {
  await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const model = (sp.get('model') || '').trim().slice(0, 60);
  const part = sp.get('part') || '';
  if (model.length < 2 || !PARTS.some((p) => p.name === part)) return { summary: null };
  const { data, error } = await db()
    .from('listings')
    .select('price,seller:users!inner(blocked,under_review)')
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .eq('model', model)
    .eq('part', part)
    .eq('seller.blocked', false)
    .eq('seller.under_review', false)
    .limit(1000);
  dbErr(error);
  return { summary: priceSummary((data ?? []).map((r: any) => Number(r.price))) };
});
