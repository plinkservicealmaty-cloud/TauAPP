import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, publicSupplier, SUPPLIER_PUBLIC_COLS } from '@/lib/server';
import { CITIES } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
const PAGE = 30;

// Список одобренных поставщиков: поиск по названию и фильтр по городу
export const GET = route(async (req: NextRequest) => {
  await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));
  const search = (sp.get('q') || '').replace(/[%_,()\\]/g, ' ').trim().slice(0, 60);
  const city = sp.get('city');

  let q = db()
    .from('suppliers')
    .select(`${SUPPLIER_PUBLIC_COLS},owner:users!inner(blocked)`)
    .eq('status', 'approved')
    .eq('owner.blocked', false);
  if (search) q = q.ilike('company', `%${search}%`);
  if (city && CITIES.includes(city)) q = q.eq('city', city);

  const { data, error } = await q.order('company', { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);
  const rows = data ?? [];

  // Сколько активных товаров у каждого
  const counts: Record<string, number> = {};
  if (rows.length) {
    const { data: prods, error: pErr } = await db()
      .from('supplier_products')
      .select('supplier_id')
      .eq('status', 'active')
      .in('supplier_id', rows.map((r: any) => r.id))
      .limit(20000);
    dbErr(pErr);
    for (const p of prods ?? []) counts[p.supplier_id] = (counts[p.supplier_id] || 0) + 1;
  }

  return {
    items: rows.map((r: any) => ({ ...publicSupplier(r), products: counts[r.id] || 0 })),
    hasMore: rows.length === PAGE,
  };
});
