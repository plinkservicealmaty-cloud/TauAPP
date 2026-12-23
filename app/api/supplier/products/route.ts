import { NextRequest, after } from 'next/server';
import { route, requireSupplier, db, dbErr, HttpError, productCard, PRODUCT_CARD_COLS } from '@/lib/server';
import { parseProduct, MAX_PRODUCTS_PER_SUPPLIER } from '@/lib/products';
import { notifyAlertsForProduct } from '@/lib/alerts';

export const dynamic = 'force-dynamic';

// Все мои товары (активные, скрытые, скрытые админом)
export const GET = route(async (req: NextRequest) => {
  const { supplier } = await requireSupplier(req);
  const { data, error } = await db()
    .from('supplier_products')
    .select(`${PRODUCT_CARD_COLS},views,contacts`)
    .eq('supplier_id', supplier.id)
    .order('created_at', { ascending: false })
    .limit(MAX_PRODUCTS_PER_SUPPLIER);
  dbErr(error);
  return { items: (data ?? []).map(productCard) };
});

// Новый товар
export const POST = route(async (req: NextRequest) => {
  const { user, supplier } = await requireSupplier(req);
  const b = await req.json().catch(() => ({}));
  const fields = parseProduct(b, user.id);

  const { count, error: cErr } = await db()
    .from('supplier_products')
    .select('id', { count: 'exact', head: true })
    .eq('supplier_id', supplier.id);
  dbErr(cErr);
  if ((count ?? 0) >= MAX_PRODUCTS_PER_SUPPLIER) {
    throw new HttpError(400, `Достигнут лимит ${MAX_PRODUCTS_PER_SUPPLIER} товаров. Удалите неактуальные или напишите администратору.`);
  }

  const { data, error } = await db()
    .from('supplier_products')
    .insert({ supplier_id: supplier.id, ...fields })
    .select('id')
    .single();
  dbErr(error);

  // Подписчикам на такую запчасть — «Новое поступление у поставщика». after(): поставщик не ждёт рассылку.
  const send = () =>
    notifyAlertsForProduct({
      id: data!.id as string, title: fields.title, brand: fields.brand, model: fields.model, category: fields.category,
      price: fields.price, unit: fields.unit, owner_id: user.id, company: supplier.company, city: supplier.city,
    });
  if (typeof after === 'function') after(send);
  else await send();

  return { id: data!.id };
});
