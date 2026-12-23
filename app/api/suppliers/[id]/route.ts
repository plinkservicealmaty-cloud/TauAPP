import { NextRequest } from 'next/server';
import {
  route, requireUser, db, dbErr, HttpError, isAdmin, publicSupplier, productCard, PRODUCT_CARD_COLS,
} from '@/lib/server';
import { SUPPLIER_CATEGORIES } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const PAGE = 20;

// Страница поставщика и его активные товары
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Поставщик не найден');

  const { data: s, error } = await db()
    .from('suppliers')
    // «*» — чтобы средняя оценка (supabase/reviews.sql) пришла, когда колонки появятся, и не ломала запрос до этого
    .select('*,owner:users!inner(blocked)')
    .eq('id', id)
    .maybeSingle();
  dbErr(error);
  if (!s) throw new HttpError(404, 'Поставщик не найден');

  const isOwner = Number((s as any).owner_id) === user.id;
  const admin = isAdmin(user.id);
  const visible = (s as any).status === 'approved' && !(s as any).owner?.blocked;
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Поставщик недоступен');

  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));
  const category = sp.get('category');

  let q = db().from('supplier_products').select(PRODUCT_CARD_COLS).eq('supplier_id', id).eq('status', 'active');
  if (category && SUPPLIER_CATEGORIES.some((c) => c.name === category)) q = q.eq('category', category);
  const { data: prods, error: pErr } = await q
    .order('created_at', { ascending: false })
    .range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(pErr);

  // Категории, в которых у поставщика есть товары — для фильтра
  const { data: cats, error: cErr } = await db()
    .from('supplier_products')
    .select('category')
    .eq('supplier_id', id)
    .eq('status', 'active')
    .limit(5000);
  dbErr(cErr);
  const present = new Set((cats ?? []).map((c: any) => c.category));

  return {
    supplier: { ...publicSupplier(s), status: (s as any).status, products: (cats ?? []).length },
    categories: SUPPLIER_CATEGORIES.map((c) => c.name).filter((c) => present.has(c)),
    items: (prods ?? []).map(productCard),
    hasMore: (prods ?? []).length === PAGE,
    isOwner,
  };
});
