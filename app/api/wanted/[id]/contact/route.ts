import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, notify, esc, appButton, displayName, SELLER_COLS } from '@/lib/server';
import { buyerRef } from '@/lib/google';
import { listingTitle } from '@/lib/catalog';
import { showsPhone, waLink, waNumber } from '@/lib/phone';
import { loadWanted, offerLine } from '@/lib/wanted';
import { recordContact } from '@/lib/review-ask';
import { notifyOfferChosen, type WaSupplier } from '@/lib/wa-wanted';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// Автор запроса выбрал предложение → «Написать продавцу» (Telegram) или WhatsApp.
// Продавцу бот присылает контакт покупателя, покупателю — ссылку на чат.
// Предложение WhatsApp-поставщика (lib/wa-wanted.ts) — всегда ссылка в WhatsApp на его номер.
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const buyer = await requireUser(req);
  const { id } = await ctx.params;
  const { item: r } = await loadWanted(id);
  if (Number(r.user_id) !== buyer.id) throw new HttpError(403, 'Это не ваш запрос');
  const b = await req.json().catch(() => ({}));
  const offerId = String(b?.offerId || '');
  if (!/^[0-9a-f-]{36}$/i.test(offerId)) throw new HttpError(404, 'Предложение не найдено');
  const viaWhatsApp = b?.via === 'whatsapp';

  const title = listingTitle(r.part, r.model);
  const { data: raw, error: rawErr } = await db()
    .from('wanted_offers')
    .select('id,price,quality,condition,seller_id,wa_supplier_id')
    .eq('id', offerId)
    .eq('request_id', id)
    .maybeSingle();
  dbErr(rawErr);
  if (!raw) throw new HttpError(404, 'Предложение отозвано');
  const priceText = `${Number(raw.price).toLocaleString('ru-RU')} ₸`;

  // --- Предложение пришло из WhatsApp: открываем чат с поставщиком ---
  if (raw.wa_supplier_id) {
    const { data: sup, error } = await db().from('wa_suppliers').select('*').eq('id', raw.wa_supplier_id).maybeSingle();
    dbErr(error);
    if (!sup || (sup as WaSupplier).status === 'blocked') throw new HttpError(404, 'Поставщик недоступен');
    const s = sup as WaSupplier;
    await db().rpc('inc_wanted', { p_id: offerId, p_field: 'contacts' });
    if (s.supplier_id) await recordContact(buyer.id, { supplier: s.supplier_id }, 'offer', title);
    await notifyOfferChosen(s, r, raw as any, displayName(buyer)).catch((e) => console.error('wa chosen', e));
    const text = `Здравствуйте! Вы ответили боту TauAppAll на запрос «${title}»: ${offerLine(raw as any)}. Ещё актуально?`;
    return { url: waLink(s.phone, text), phone: null };
  }

  const { data: o, error } = await db()
    .from('wanted_offers')
    .select(`id,price,quality,condition,seller_id,seller:users!inner(${SELLER_COLS})`)
    .eq('id', offerId)
    .eq('request_id', id)
    .maybeSingle();
  dbErr(error);
  if (!o) throw new HttpError(404, 'Предложение отозвано');
  const offer = o as any;
  const seller = offer.seller;
  if (seller.blocked) throw new HttpError(404, 'Продавец недоступен');

  const phoneOk = (await showsPhone(Number(seller.id))) && !!waNumber(seller.phone);
  if (viaWhatsApp && !phoneOk) throw new HttpError(400, 'Продавец не принимает сообщения в WhatsApp');

  await db().rpc('inc_wanted', { p_id: offerId, p_field: 'contacts' });
  const buyerName = esc(displayName(buyer));
  const buyerLink = buyerRef(buyer, buyerName);
  await notify(
    Number(seller.id),
    `🙋 <b>Ваше предложение выбрали</b>${viaWhatsApp ? ' (пишет в WhatsApp)' : ''}\n\n` +
      `Ищут: ${esc(title)}\nВаша цена: ${esc(offerLine(offer))}\n\nПокупатель: ${buyerName} (${buyerLink})`,
    appButton('Открыть запрос', `/wanted/${id}?back=/wanted`),
  );
  await recordContact(buyer.id, { user: Number(seller.id) }, 'offer', title);

  const text = `Здравствуйте! Вы предложили в TauAppAll: ${title} за ${priceText}. Ещё актуально?`;
  if (viaWhatsApp) return { url: waLink(waNumber(seller.phone)!, text), phone: null };
  const username = seller.username as string | null;
  return {
    url: username ? `https://t.me/${username}?text=${encodeURIComponent(text)}` : null,
    phone: !username && phoneOk ? `+${waNumber(seller.phone)}` : null,
  };
});
