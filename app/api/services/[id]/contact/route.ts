import { NextRequest } from 'next/server';
import { route, requireUser, db, HttpError, notify, esc, appButton, displayName } from '@/lib/server';
import { buyerRef } from '@/lib/google';
import { loadService } from '@/lib/services';
import { showsPhone, waLink, waNumber } from '@/lib/phone';
import { recordContact } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// «Написать мастеру» (Telegram) или «WhatsApp»: считаем обращение, уведомляем исполнителя, отдаём ссылку
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const buyer = await requireUser(req);
  const { id } = await ctx.params;
  const { service: s, visible } = await loadService(id);
  if (!visible) throw new HttpError(404, 'Услуга недоступна');
  const b = await req.json().catch(() => ({}));
  const viaWhatsApp = b?.via === 'whatsapp';

  const provider = s.provider;
  const { data: owner } = await db().from('users').select('username').eq('id', s.user_id).maybeSingle();
  const phoneOk = (await showsPhone(Number(s.user_id))) && !!waNumber(provider.phone);
  if (viaWhatsApp && !phoneOk) throw new HttpError(400, 'Мастер не принимает сообщения в WhatsApp');

  if (Number(s.user_id) !== buyer.id) {
    await db().rpc('inc_service', { p_id: id, p_field: 'contacts' });
    const buyerName = esc(displayName(buyer));
    const buyerLink = buyerRef(buyer, buyerName);
    await notify(
      Number(s.user_id),
      `🛠 <b>Заказ услуги</b>${viaWhatsApp ? ' (пишет в WhatsApp)' : ''}\n\n${esc(s.title)}\n${esc(s.subcategory)}\n\nЗаказчик: ${buyerName} (${buyerLink})`,
      appButton('Открыть услугу', `/service/${id}?back=/outsource`),
    );
    await recordContact(buyer.id, { user: Number(s.user_id) }, 'service', s.title);
  }

  const text = `Здравствуйте! Пишу из TauAppAll по услуге «${s.title}». Подскажите условия и сроки?`;
  if (viaWhatsApp) return { url: waLink(waNumber(provider.phone)!, text), phone: null };
  const username = owner?.username as string | null;
  return {
    url: username ? `https://t.me/${username}?text=${encodeURIComponent(text)}` : null,
    phone: !username && phoneOk ? `+${waNumber(provider.phone)}` : null,
  };
});
