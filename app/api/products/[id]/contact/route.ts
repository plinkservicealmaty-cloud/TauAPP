import { NextRequest } from 'next/server';
import { route, requireUser, db, HttpError, notify, esc, appButton, displayName } from '@/lib/server';
import { buyerRef } from '@/lib/google';
import { unitLabel, unitPer } from '@/lib/catalog';
import { loadProduct } from '@/lib/products';
import { waLink, waNumber } from '@/lib/phone';
import { recordContact } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// «Написать поставщику»: считаем обращение, уведомляем поставщика, отдаём ссылку на чат
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const buyer = await requireUser(req);
  const { id } = await ctx.params;
  const { product: p, supplier, visible } = await loadProduct(id);
  if (!visible) throw new HttpError(404, 'Товар снят с продажи');

  const b = await req.json().catch(() => ({}));
  const viaWhatsApp = b?.via === 'whatsapp';
  const wa = waNumber(supplier.phone);
  if (viaWhatsApp && !wa) throw new HttpError(400, 'У поставщика не указан номер для WhatsApp');
  const qty = Math.max(p.min_order, Math.min(1_000_000, Math.round(Number(b.qty) || p.min_order)));
  const price = `${Number(p.price).toLocaleString('ru-RU')} ₸ ${unitPer(p.unit)}`;
  const qtyText = `${qty.toLocaleString('ru-RU')} ${unitLabel(p.unit)}`;

  if (Number(supplier.owner_id) !== buyer.id) {
    await db().rpc('inc_supplier_product', { p_id: id, p_field: 'contacts' });
    const buyerName = esc(displayName(buyer));
    const buyerLink = buyerRef(buyer, buyerName);
    await notify(
      Number(supplier.owner_id),
      `📦 <b>Запрос на товар</b>${viaWhatsApp ? ' (пишет в WhatsApp)' : ''}\n\n${esc(p.title)} — ${esc(price)}\nКоличество: ${esc(qtyText)}\n\nПокупатель: ${buyerName} (${buyerLink})`,
      appButton('Открыть товар', `/product/${id}?back=/supplier`),
    );
    await recordContact(buyer.id, { supplier: String(supplier.id) }, 'product', p.title);
  }

  const text = `Здравствуйте! Пишу из TauAppAll по товару «${p.title}» (${price}). Нужно ${qtyText}. Есть в наличии?`;
  if (viaWhatsApp) return { url: waLink(wa!, text), phone: null };
  const username = supplier.owner?.username as string | null;
  return {
    url: username ? `https://t.me/${username}?text=${encodeURIComponent(text)}` : null,
    phone: username ? null : supplier.phone,
  };
});
