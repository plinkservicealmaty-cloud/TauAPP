import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, cleanText } from '@/lib/server';
import { listingTitle } from '@/lib/catalog';
import { openChat, type ChatAbout } from '@/lib/chat';
import { recordContact } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f-]{36}$/i;

/**
 * «Написать в чат» из объявления, товара поставщика, заявки «Ищу», профиля мастера или разбора panic.
 * Тело: { user: id собеседника } или { listing: id } / { product: id } / { wanted: id } / { service: id } / { used: id }.
 * Возвращает id чата — приложение открывает /chats/[id].
 */
export const POST = route(async (req: NextRequest) => {
  const me = await requireUser(req);
  const b = await req.json().catch(() => ({}));
  let other = 0;
  let about: ChatAbout = null;

  if (typeof b.listing === 'string' && UUID.test(b.listing)) {
    const { data, error } = await db().from('listings').select('id,seller_id,part,model,price,status').eq('id', b.listing).maybeSingle();
    dbErr(error);
    if (!data) throw new HttpError(404, 'Объявление не найдено');
    other = Number((data as any).seller_id);
    about = { kind: 'listing', id: (data as any).id, title: `${listingTitle((data as any).part, (data as any).model)} — ${Number((data as any).price).toLocaleString('ru-RU')} ₸` };
  } else if (typeof b.product === 'string' && UUID.test(b.product)) {
    const { data, error } = await db().from('supplier_products').select('id,title,price,supplier:suppliers!inner(owner_id,company)').eq('id', b.product).maybeSingle();
    dbErr(error);
    if (!data) throw new HttpError(404, 'Товар не найден');
    other = Number((data as any).supplier?.owner_id);
    about = { kind: 'product', id: (data as any).id, title: `${(data as any).title} — ${Number((data as any).price).toLocaleString('ru-RU')} ₸` };
  } else if (typeof b.wanted === 'string' && UUID.test(b.wanted)) {
    const { data, error } = await db().from('wanted_requests').select('id,user_id,part,model').eq('id', b.wanted).maybeSingle();
    dbErr(error);
    if (!data) throw new HttpError(404, 'Заявка не найдена');
    other = Number((data as any).user_id);
    about = { kind: 'wanted', id: (data as any).id, title: `Ищу: ${[(data as any).part, (data as any).model].filter(Boolean).join(' ')}` };
  } else if (typeof b.service === 'string' && UUID.test(b.service)) {
    const { data, error } = await db().from('services').select('id,user_id,title').eq('id', b.service).maybeSingle();
    dbErr(error);
    if (!data) throw new HttpError(404, 'Услуга не найдена');
    other = Number((data as any).user_id);
    about = { kind: 'service', id: (data as any).id, title: String((data as any).title ?? 'Услуга') };
  } else if (typeof b.used === 'string' && UUID.test(b.used)) {
    const { data, error } = await db().from('used_equipment').select('id,user_id,title,price').eq('id', b.used).maybeSingle();
    dbErr(error);
    if (!data) throw new HttpError(404, 'Объявление не найдено');
    other = Number((data as any).user_id);
    about = { kind: 'used', id: (data as any).id, title: `${(data as any).title} — ${Number((data as any).price).toLocaleString('ru-RU')} ₸` };
  } else if (Number.isFinite(Number(b.user)) && Number(b.user) > 0) {
    other = Number(b.user);
    const title = cleanText(b.about, 120);
    about = title ? { kind: 'panic', id: String(cleanText(b.about_id, 40) || 'profile'), title } : null;
  } else {
    throw new HttpError(400, 'Не указан собеседник');
  }

  const chat = await openChat(me.id, other, about);
  // Через сутки бот спросит, купил ли, и попросит оценить продавца — как при «Написать продавцу»
  if (about && (about.kind === 'listing' || about.kind === 'product' || about.kind === 'used' || about.kind === 'service')) {
    await recordContact(me.id, { user: other }, about.kind, about.title).catch(() => {});
  }
  return { id: chat.id };
});
