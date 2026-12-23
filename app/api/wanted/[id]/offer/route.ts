import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, notify, esc, appButton, displayName, removePhotos } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { listingTitle } from '@/lib/catalog';
import { OFFERS_PER_DAY, OFFER_COLS, assertCanPost, countLastDay, isActive, loadWanted, offerLine, parseOffer, suppliersOf } from '@/lib/wanted';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

// «Есть у меня»: продавец предлагает цену. Повторно — обновляет своё предложение.
export const POST = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  requireTelegram(user, 'откликаться на заявки');
  assertCanPost(user);
  const { id } = await ctx.params;
  const { item: r, visible } = await loadWanted(id);
  if (!visible || !isActive(r)) throw new HttpError(404, 'Запрос уже закрыт');
  if (Number(r.user_id) === user.id) throw new HttpError(400, 'Это ваш запрос');
  const fields = parseOffer(await req.json().catch(() => ({})), user.id);

  const { data: old, error: oErr } = await db()
    .from('wanted_offers')
    .select(OFFER_COLS)
    .eq('request_id', id)
    .eq('seller_id', user.id)
    .maybeSingle();
  dbErr(oErr);

  if (old) {
    const removed = ((old as any).photos ?? []).filter((p: string) => !fields.photos.includes(p));
    const { error } = await db().from('wanted_offers').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', (old as any).id);
    dbErr(error);
    if (removed.length) await removePhotos(removed);
  } else {
    if ((await countLastDay('wanted_offers', 'seller_id', user.id)) >= OFFERS_PER_DAY) {
      throw new HttpError(429, `Не больше ${OFFERS_PER_DAY} предложений в сутки. Попробуйте завтра.`);
    }
    const { error } = await db().from('wanted_offers').insert({ request_id: id, seller_id: user.id, ...fields });
    dbErr(error);
  }

  // Ищущему — сообщение о новом предложении (и о новой цене, если продавец её поменял)
  const priceChanged = old && Number((old as any).price) !== fields.price;
  if (!old || priceChanged) {
    const company = (await suppliersOf([user.id])).get(user.id);
    const who = `${esc(displayName(user))}${company ? ` (🏪 ${esc(company.company)})` : ''}`;
    const total = Number(r.offers) + (old ? 0 : 1);
    await notify(
      Number(r.user_id),
      `${old ? '✏️ <b>Продавец изменил цену</b>' : '💰 <b>Новое предложение по вашему запросу</b>'}\n\n` +
        `Ищу: <b>${esc(listingTitle(r.part, r.model))}</b>\n` +
        `${esc(offerLine(fields))}\nОт: ${who}\n\n` +
        `Всего предложений: ${total}`,
      appButton('Открыть предложения', `/wanted/${id}?back=/wanted`),
    );
  }
  return { ok: true, updated: !!old };
});

// Отозвать своё предложение
export const DELETE = route(async (req: NextRequest, ctx: Ctx) => {
  const user = await requireUser(req);
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Запрос не найден');
  const { data, error } = await db()
    .from('wanted_offers')
    .delete()
    .eq('request_id', id)
    .eq('seller_id', user.id)
    .select('photos');
  dbErr(error);
  const photos = (data ?? []).flatMap((o: any) => o.photos ?? []);
  if (photos.length) await removePhotos(photos);
  return { ok: true };
});
