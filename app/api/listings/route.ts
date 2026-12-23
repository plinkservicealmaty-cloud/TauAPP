import { NextRequest, after } from 'next/server';
import { route, requireUser, db, dbErr, toCard, CARD_COLS, SELLER_COLS, HttpError } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { maybeRewardMaster } from '@/lib/referrals';
import { notifyAlerts } from '@/lib/alerts';
import {
  BRANDS, PARTS, CONDITIONS, QUALITIES, CITIES, OTHER_BRAND, OTHER_MODEL, WARRANTIES,
  buildSearchText, normalizeQuery,
} from '@/lib/catalog';

export const dynamic = 'force-dynamic';
const PAGE = 20;

// Поиск объявлений
export const GET = route(async (req: NextRequest) => {
  await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));

  let q = db()
    .from('listings')
    .select(`${CARD_COLS},seller:users!inner(${SELLER_COLS})`)
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .eq('seller.blocked', false)
    .eq('seller.under_review', false);

  for (const t of normalizeQuery(sp.get('q') || '')) q = q.ilike('search_text', `%${t}%`);

  const brand = sp.get('brand');
  const city = sp.get('city');
  const condition = sp.get('condition');
  const quality = sp.get('quality');
  const seller = Number(sp.get('seller'));
  const min = Number(sp.get('min'));
  const max = Number(sp.get('max'));
  if (brand && BRANDS.some((b) => b.name === brand)) q = q.eq('brand', brand);
  // Модель (из списка выбранного бренда) и деталь
  const model = (sp.get('model') || '').trim().slice(0, 60);
  const part = sp.get('part');
  if (model) q = q.eq('model', model);
  if (part && PARTS.some((p) => p.name === part)) q = q.eq('part', part);
  if (city && CITIES.includes(city)) q = q.eq('city', city);
  if (condition && CONDITIONS.includes(condition)) q = q.eq('condition', condition);
  if (quality && QUALITIES.includes(quality)) q = q.eq('quality', quality);
  if (seller > 0) q = q.eq('seller_id', seller);
  if (sp.get('warranty') === '1') q = q.gt('warranty_days', 0);
  if (min > 0) q = q.gte('price', min);
  if (max > 0) q = q.lte('price', max);

  const sort = sp.get('sort');
  if (sort === 'price_asc') q = q.order('price', { ascending: true });
  else if (sort === 'price_desc') q = q.order('price', { ascending: false });
  q = q.order('created_at', { ascending: false });

  const { data, error } = await q.range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);
  const items = (data ?? []).map(toCard);
  return { items, hasMore: items.length === PAGE };
});

// Создание объявления
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'публиковать объявления');
  if (user.under_review) throw new HttpError(403, 'Аккаунт на проверке из-за жалоб. Публикация временно недоступна.');
  const b = await req.json().catch(() => ({}));

  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const brandName = str(b.brand, 60);
  const brand = BRANDS.find((x) => x.name === brandName);
  if (!brand) throw new HttpError(400, 'Выберите бренд');

  let model = str(b.model, 60);
  if (model === OTHER_MODEL || brand.name === OTHER_BRAND || !brand.models.includes(model)) {
    model = str(b.customModel ?? b.model, 60);
    if (model === OTHER_MODEL) model = '';
  }
  if (model.length < 2) throw new HttpError(400, 'Укажите модель');

  const part = str(b.part, 60);
  if (!PARTS.some((p) => p.name === part)) throw new HttpError(400, 'Выберите деталь');
  const condition = str(b.condition, 40);
  if (!CONDITIONS.includes(condition)) throw new HttpError(400, 'Выберите состояние');
  const quality = str(b.quality, 40);
  if (!QUALITIES.includes(quality)) throw new HttpError(400, 'Выберите качество');
  const city = str(b.city, 40);
  if (!CITIES.includes(city)) throw new HttpError(400, 'Выберите город');
  const price = Math.round(Number(b.price));
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw new HttpError(400, 'Укажите цену');
  const warranty = Math.round(Number(b.warranty) || 0);
  if (!WARRANTIES.includes(warranty)) throw new HttpError(400, 'Выберите гарантию');

  const photoPrefix = `${process.env.SUPABASE_URL}/storage/v1/object/public/photos/${user.id}/`;
  const photos: string[] = Array.isArray(b.photos)
    ? b.photos.filter((p: unknown) => typeof p === 'string' && p.startsWith(photoPrefix)).slice(0, 5)
    : [];

  if (user.free_left <= 0) {
    throw new HttpError(402, 'Бесплатные публикации закончились. Пригласите коллегу — за каждого мастера вы получите бесплатные публикации (Профиль → «Пригласить коллегу»).');
  }

  const { data, error } = await db()
    .from('listings')
    .insert({
      seller_id: user.id,
      brand: brand.name,
      model,
      part,
      condition,
      quality,
      tested: !!b.tested,
      price,
      city,
      description: str(b.description, 500) || null,
      photos,
      search_text: buildSearchText(brand.name, model, part),
      // колонку пишем, только если гарантия есть — объявления без гарантии сохраняются и до warranty.sql
      ...(warranty ? { warranty_days: warranty } : {}),
    })
    .select('id')
    .single();
  dbErr(error);

  await db().from('users').update({ free_left: user.free_left - 1, city: user.city ?? city }).eq('id', user.id);
  await maybeRewardMaster(user.id);

  // Подписчикам на такую запчасть — уведомление в бот. after(): мастер не ждёт рассылку.
  const listing = { id: data!.id as string, seller_id: user.id, brand: brand.name, model, part, city, price, quality, condition };
  const send = () => notifyAlerts(listing);
  if (typeof after === 'function') after(send);
  else await send();

  return { id: data!.id };
});
