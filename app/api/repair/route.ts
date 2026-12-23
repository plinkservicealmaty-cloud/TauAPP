import { NextRequest, after } from 'next/server';
import { route, requireUser, db, dbErr, productCard, PRODUCT_CARD_COLS } from '@/lib/server';
import { CITIES, REPAIR_SECTIONS, normalizeQuery, repairSectionByKey } from '@/lib/catalog';
import { demandLabel, logSearch } from '@/lib/demand';

export const dynamic = 'force-dynamic';
const PAGE = 20;

/**
 * «Всё для ремонта»: новые товары поставщиков — оборудование, инструменты, расходники.
 * section, sub (подраздел), city (город поставщика), q (поиск), page.
 * Оборудование показываем только с фото — фото для него обязательно.
 */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const sec = repairSectionByKey(sp.get('section')) ?? REPAIR_SECTIONS[0];
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));

  let q = db()
    .from('supplier_products')
    .select(`${PRODUCT_CARD_COLS},subcategory,supplier:suppliers!inner(id,company,city,status,owner_id)`)
    .eq('status', 'active')
    .eq('category', sec.category)
    .eq('supplier.status', 'approved');

  const sub = sp.get('sub');
  if (sub && sec.subs.includes(sub)) q = q.eq('subcategory', sub);
  if (sec.key === 'equipment') q = q.neq('photos', '{}');
  const city = sp.get('city');
  if (city && CITIES.includes(city)) q = q.eq('supplier.city', city);
  for (const t of normalizeQuery(sp.get('q') || '')) q = q.ilike('search_text', `%${t}%`);

  const { data, error } = await q
    .order('in_stock', { ascending: false })
    .order('created_at', { ascending: false })
    .range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);

  // Не показываем товары заблокированных владельцев
  let rows = (data ?? []) as any[];
  const owners = [...new Set(rows.map((r) => Number(r.supplier?.owner_id)).filter(Boolean))];
  if (owners.length) {
    const { data: blockedUsers } = await db().from('users').select('id').in('id', owners).eq('blocked', true);
    const blocked = new Set((blockedUsers ?? []).map((u: any) => Number(u.id)));
    rows = rows.filter((r) => !blocked.has(Number(r.supplier?.owner_id)));
  }

  // «Что ищут, но не находят»: первая страница, выбран подраздел или есть текст поиска
  const text = (sp.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const subOk = sub && sec.subs.includes(sub) ? sub : null;
  if (page === 0 && (subOk || text.length >= 3)) {
    const label = demandLabel([sec.name, subOk, text]);
    const found = rows.length;
    after(() => logSearch({ userId: user.id, source: 'repair', label, city: city && CITIES.includes(city) ? city : user.city ?? null, found }));
  }

  return {
    items: rows.map((r) => ({
      ...productCard(r),
      subcategory: (r.subcategory as string | null) ?? null,
      supplier: { id: r.supplier.id, company: r.supplier.company, city: r.supplier.city },
    })),
    hasMore: (data ?? []).length === PAGE,
  };
});
