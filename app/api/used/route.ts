import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { CITIES, EQUIPMENT, normalizeQuery } from '@/lib/catalog';
import { MAX_USED_PER_USER, USED_WITH_SELLER, assertCanSellUsed, parseUsed, usedCard } from '@/lib/used';

export const dynamic = 'force-dynamic';
const PAGE = 20;

// «Всё для ремонта» → Оборудование → Б/у: список (или «Мои» — mine=1)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));
  const mine = sp.get('mine') === '1';

  let q = db().from('used_equipment').select(USED_WITH_SELLER);
  if (mine) q = q.eq('user_id', user.id);
  else {
    q = q.eq('status', 'active').eq('seller.blocked', false).eq('seller.under_review', false);
    const sub = sp.get('sub');
    if (sub && EQUIPMENT.subs.includes(sub)) q = q.eq('subcategory', sub);
    const city = sp.get('city');
    if (city && CITIES.includes(city)) q = q.eq('city', city);
    for (const t of normalizeQuery(sp.get('q') || '')) q = q.ilike('search_text', `%${t}%`);
  }

  const { data, error } = await q.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);
  const items = (data ?? []).map(usedCard);
  return { items, hasMore: items.length === PAGE };
});

// Продать б/у оборудование — только проверенный мастер, фото обязательно
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'публиковать оборудование');
  assertCanSellUsed(user);
  const fields = parseUsed(await req.json().catch(() => ({})), user.id);

  const { count, error: cErr } = await db().from('used_equipment').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  dbErr(cErr);
  if ((count ?? 0) >= MAX_USED_PER_USER) throw new HttpError(400, `Не больше ${MAX_USED_PER_USER} объявлений. Удалите проданное.`);

  const { data, error } = await db().from('used_equipment').insert({ user_id: user.id, ...fields }).select('id').single();
  dbErr(error);
  return { id: data!.id };
});
