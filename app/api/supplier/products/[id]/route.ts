import { NextRequest, after } from 'next/server';
import { route, requireSupplier, db, dbErr, HttpError, removePhotos } from '@/lib/server';
import { parseProduct } from '@/lib/products';
import { EQUIPMENT } from '@/lib/catalog';
import { notifyAlertsForProduct } from '@/lib/alerts';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f-]{36}$/i;

async function loadOwn(req: NextRequest, ctx: Ctx) {
  const { user, supplier } = await requireSupplier(req);
  const { id } = await ctx.params;
  if (!UUID.test(id)) throw new HttpError(404, 'Товар не найден');
  const { data, error } = await db().from('supplier_products').select('*').eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Товар не найден');
  if (data.supplier_id !== supplier.id) throw new HttpError(403, 'Это не ваш товар');
  return { user, supplier, product: data as any, id };
}

// Товар целиком — для формы редактирования
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const { product } = await loadOwn(req, ctx);
  return { product };
});

// Изменить товар или скрыть/показать его
export const PATCH = route(async (req: NextRequest, ctx: Ctx) => {
  const { user, supplier, product, id } = await loadOwn(req, ctx);
  const b = await req.json().catch(() => ({}));

  if (b.action === 'hide' || b.action === 'show') {
    if (product.status === 'blocked') throw new HttpError(403, 'Товар скрыт администратором');
    // Оборудование без фото не публикуем (например, загружено из прайса Kaspi без картинок)
    if (b.action === 'show' && product.category === EQUIPMENT.category && !(product.photos ?? []).length) {
      throw new HttpError(400, 'Для оборудования фото обязательно — добавьте фото в товаре');
    }
    const { error } = await db()
      .from('supplier_products')
      .update({ status: b.action === 'hide' ? 'hidden' : 'active', updated_at: new Date().toISOString() })
      .eq('id', id);
    dbErr(error);
    return { ok: true };
  }

  const fields = parseProduct(b, user.id);
  // Удаляем из хранилища фото, которые поставщик убрал из товара
  const removed = (product.photos ?? []).filter((p: string) => !fields.photos.includes(p));
  const { error } = await db()
    .from('supplier_products')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id);
  dbErr(error);
  if (removed.length) await removePhotos(removed);

  // Было «под заказ», стало «в наличии» — сообщим подписчикам
  if (!product.in_stock && fields.in_stock && product.status === 'active') {
    const send = () =>
      notifyAlertsForProduct(
        {
          id, title: fields.title, brand: fields.brand, model: fields.model, category: fields.category,
          price: fields.price, unit: fields.unit, owner_id: user.id, company: supplier.company, city: supplier.city,
        },
        'back',
      );
    if (typeof after === 'function') after(send);
    else await send();
  }
  return { ok: true };
});

export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const { product, id } = await loadOwn(req, ctx);
  const { error } = await db().from('supplier_products').delete().eq('id', id);
  dbErr(error);
  await removePhotos(product.photos ?? []);
  return { ok: true };
});
