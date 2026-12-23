import { NextRequest } from 'next/server';
import { route, requireUser, db, HttpError, isAdmin, publicSupplier } from '@/lib/server';
import { loadProduct } from '@/lib/products';
import { waNumber } from '@/lib/phone';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// Карточка товара поставщика
export const GET = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  const { product: p, supplier, visible } = await loadProduct(id);
  const isOwner = Number(supplier.owner_id) === user.id;
  const admin = isAdmin(user.id);
  if (!visible && !isOwner && !admin) throw new HttpError(404, 'Товар снят с продажи');

  if (!isOwner) await db().rpc('inc_supplier_product', { p_id: id, p_field: 'views' });

  return {
    product: {
      id: p.id,
      category: p.category,
      subcategory: p.subcategory ?? null,
      brand: p.brand,
      model: p.model,
      title: p.title,
      description: p.description,
      price: p.price,
      unit: p.unit,
      min_order: p.min_order,
      in_stock: p.in_stock,
      photos: p.photos ?? [],
      status: p.status,
      views: p.views + (isOwner ? 0 : 1),
      contacts: p.contacts,
      created_at: p.created_at,
    },
    // whatsapp — у компании указан рабочий телефон (номер придёт по нажатию кнопки)
    supplier: { ...publicSupplier(supplier), status: supplier.status, whatsapp: !!waNumber(supplier.phone) },
    visible,
    isOwner,
    isAdmin: admin,
  };
});
