import { NextRequest } from 'next/server';
import { route, requireUser, db, HttpError, notify, esc, appButton, displayName } from '@/lib/server';
import { buyerRef } from '@/lib/google';
import { loadUsed } from '@/lib/used';
import { showsPhone, waLink, waNumber } from '@/lib/phone';
import { recordContact } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// «Написать продавцу» (Telegram) или «WhatsApp»: считаем обращение, уведомляем мастера, отдаём ссылку
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const buyer = await requireUser(req);
  const { id } = await ctx.params;
  const { item: u, visible } = await loadUsed(id);
  if (!visible) throw new HttpError(404, 'Объявление недоступно');
  const b = await req.json().catch(() => ({}));
  const viaWhatsApp = b?.via === 'whatsapp';

  const seller = u.seller;
  const phoneOk = (await showsPhone(Number(u.user_id))) && !!waNumber(seller.phone);
  if (viaWhatsApp && !phoneOk) throw new HttpError(400, 'Продавец не принимает сообщения в WhatsApp');

  if (Number(u.user_id) !== buyer.id) {
    await db().rpc('inc_used_equipment', { p_id: id, p_field: 'contacts' });
    const buyerName = esc(displayName(buyer));
    const buyerLink = buyerRef(buyer, buyerName);
    await notify(
      Number(u.user_id),
      `🔧 <b>Интересуются вашим б/у оборудованием</b>${viaWhatsApp ? ' (пишет в WhatsApp)' : ''}\n\n${esc(u.title)} — ${Number(u.price).toLocaleString('ru-RU')} ₸\n\nПокупатель: ${buyerName} (${buyerLink})`,
      appButton('Открыть объявление', `/used/${id}?back=/repair`),
    );
    await recordContact(buyer.id, { user: Number(u.user_id) }, 'used', u.title);
  }

  const text = `Здравствуйте! Пишу из TauAppAll по объявлению «${u.title}». Ещё актуально?`;
  if (viaWhatsApp) return { url: waLink(waNumber(seller.phone)!, text), phone: null };
  const username = seller.username as string | null;
  return {
    url: username ? `https://t.me/${username}?text=${encodeURIComponent(text)}` : null,
    phone: !username && phoneOk ? `+${waNumber(seller.phone)}` : null,
  };
});
