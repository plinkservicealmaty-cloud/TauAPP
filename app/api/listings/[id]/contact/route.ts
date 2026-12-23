import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, notify, esc, env, displayName } from '@/lib/server';
import { buyerRef } from '@/lib/google';
import { listingTitle } from '@/lib/catalog';
import { showsPhone, waLink, waNumber } from '@/lib/phone';
import { recordContact } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// «Написать продавцу» (Telegram) или «WhatsApp»: считаем обращение, уведомляем продавца, отдаём ссылку на чат
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const buyer = await requireUser(req);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Объявление не найдено');
  const body = await req.json().catch(() => ({}));
  const viaWhatsApp = body?.via === 'whatsapp';

  const { data: row, error } = await db()
    .from('listings')
    .select('id,part,model,price,status,seller_id')
    .eq('id', id)
    .maybeSingle();
  dbErr(error);
  if (!row || row.status !== 'active') throw new HttpError(404, 'Объявление снято с публикации');

  const { data: seller, error: sErr } = await db()
    .from('users')
    .select('id,username,phone,blocked')
    .eq('id', row.seller_id)
    .single();
  dbErr(sErr);
  if (seller!.blocked) throw new HttpError(404, 'Продавец недоступен');

  // Номер показываем только если продавец сам разрешил (Кабинет → «Кнопка WhatsApp»)
  const phoneOk = (await showsPhone(Number(seller!.id))) && !!waNumber(seller!.phone);
  if (viaWhatsApp && !phoneOk) throw new HttpError(400, 'Продавец не принимает сообщения в WhatsApp');

  const title = listingTitle(row.part, row.model);
  const price = `${Number(row.price).toLocaleString('ru-RU')} ₸`;

  if (Number(seller!.id) !== buyer.id) {
    await db().rpc('inc_listing', { p_id: id, p_field: 'contacts' });
    const buyerName = esc(displayName(buyer));
    const buyerLink = buyerRef(buyer, buyerName);
    const app = env.appUrl();
    await notify(
      Number(seller!.id),
      `💬 <b>Покупатель интересуется вашим объявлением</b>${viaWhatsApp ? ' (пишет в WhatsApp)' : ''}\n\n${esc(title)} — ${price}\n\nПокупатель: ${buyerName} (${buyerLink})`,
      app ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть объявление', web_app: { url: `${app}/listing/${id}?back=/me` } }]] } } : {},
    );
    // Через сутки бот спросит покупателя, купил ли, и попросит оценить продавца
    await recordContact(buyer.id, { user: Number(seller!.id) }, 'listing', title);
  }

  const text = `Здравствуйте! Пишу по объявлению в TauAppAll: ${title} за ${price}. Ещё актуально?`;
  if (viaWhatsApp) return { url: waLink(waNumber(seller!.phone)!, text), phone: null, notified: true };
  return {
    url: seller!.username ? `https://t.me/${seller!.username}?text=${encodeURIComponent(text)}` : null,
    phone: !seller!.username && phoneOk ? `+${waNumber(seller!.phone)}` : null,
    notified: true,
  };
});
