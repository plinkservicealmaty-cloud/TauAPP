import { HttpError, db, dbErr, ownPhotos, cleanText, cleanMultiline, SELLER_COLS, type DbUser } from './server';
import { BRANDS, PARTS, QUALITIES, CONDITIONS, CITIES, OTHER_MODEL, OTHER_BRAND, listingTitle } from './catalog';

/**
 * «Ищу запчасть»: мастер пишет, что ищет; продавцы отвечают «Есть у меня» и ценой.
 * Продавцы видят запрос в ленте «Ищут», а тем, у кого такая деталь есть, бот присылает его сразу (lib/wanted-notify.ts).
 * Ищущему бот присылает каждое предложение.
 */

export const WANTED_DAYS = 3; // сколько живёт запрос
export const WANTED_PER_DAY = 5; // запросов от одного мастера за сутки
export const OFFERS_PER_DAY = 40; // предложений от одного продавца за сутки
export const WANTED_PHOTOS = 3;

export const WANTED_COLS = 'id,user_id,brand,model,part,quality,budget,city,note,photos,status,offers,views,expires_at,created_at';
// Автор запроса — явно по внешнему ключу: таблица wanted_notified тоже связывает запросы и users, иначе Supabase не знает, какой путь взять
export const WANTED_OWNER = 'owner:users!wanted_requests_user_id_fkey!inner';
export const OFFER_COLS = 'id,request_id,seller_id,price,quality,condition,note,photos,contacts,created_at,updated_at';

const DAY = 24 * 3600 * 1000;
export const expiresIn = (days = WANTED_DAYS) => new Date(Date.now() + days * DAY).toISOString();

/** Запрос открыт и срок не вышел. */
export const isActive = (r: { status: string; expires_at: string }) => r.status === 'open' && new Date(r.expires_at).getTime() > Date.now();

/** Карточка запроса для ленты. Кто ищет — не показываем (видит только сам автор). */
export function wantedCard(row: any) {
  return {
    id: row.id as string,
    title: listingTitle(row.part, row.model),
    brand: row.brand as string,
    model: row.model as string,
    part: row.part as string,
    quality: (row.quality as string | null) ?? null,
    budget: (row.budget as number | null) ?? null,
    city: (row.city as string | null) ?? null,
    note: (row.note as string | null) ?? null,
    photo: (row.photos?.[0] as string) ?? null,
    status: row.status as string,
    active: isActive(row),
    offers: Number(row.offers) || 0,
    views: Number(row.views) || 0,
    expires_at: row.expires_at as string,
    created_at: row.created_at as string,
  };
}

/** На проверке из-за жалоб — ни запросов, ни предложений. */
export function assertCanPost(user: DbUser) {
  if (user.under_review) throw new HttpError(403, 'Аккаунт на проверке из-за жалоб. Публикация временно недоступна.');
}

const priceOf = (v: unknown) => Math.round(Number(String(v ?? '').replace(/\s/g, '')));

/** Поля запроса «Ищу». Бросает понятную ошибку, если что-то не так. */
export function parseWanted(b: any, userId: number) {
  const brand = BRANDS.find((x) => x.name === cleanText(b.brand, 60));
  if (!brand) throw new HttpError(400, 'Выберите бренд');

  let model = cleanText(b.model, 60);
  if (model === OTHER_MODEL || brand.name === OTHER_BRAND || !brand.models.includes(model)) {
    model = cleanText(b.customModel ?? b.model, 60);
    if (model === OTHER_MODEL) model = '';
  }
  if (model.length < 2) throw new HttpError(400, 'Укажите модель');

  const part = cleanText(b.part, 60);
  if (!PARTS.some((p) => p.name === part)) throw new HttpError(400, 'Выберите деталь');

  const quality = cleanText(b.quality, 40);
  if (quality && !QUALITIES.includes(quality)) throw new HttpError(400, 'Выберите качество');

  let budget: number | null = null;
  if (b.budget !== undefined && b.budget !== null && String(b.budget).trim() !== '') {
    budget = priceOf(b.budget);
    if (!Number.isFinite(budget) || budget <= 0 || budget > 10_000_000) throw new HttpError(400, 'Проверьте бюджет');
  }

  const city = cleanText(b.city, 40);
  if (city && !CITIES.includes(city)) throw new HttpError(400, 'Выберите город');

  return {
    brand: brand.name,
    model,
    part,
    quality: quality || null,
    budget,
    city: city || null,
    note: cleanMultiline(b.note, 300) || null,
    photos: ownPhotos(b.photos, userId, WANTED_PHOTOS),
  };
}

/** Поля предложения «Есть у меня». */
export function parseOffer(b: any, userId: number) {
  const price = priceOf(b.price);
  if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) throw new HttpError(400, 'Укажите цену');
  const quality = cleanText(b.quality, 40);
  if (quality && !QUALITIES.includes(quality)) throw new HttpError(400, 'Выберите качество');
  const condition = cleanText(b.condition, 40);
  if (condition && !CONDITIONS.includes(condition)) throw new HttpError(400, 'Выберите состояние');
  return {
    price,
    quality: quality || null,
    condition: condition || null,
    note: cleanMultiline(b.note, 300) || null,
    photos: ownPhotos(b.photos, userId, WANTED_PHOTOS),
  };
}

/** Запрос + автор. visible — показывать ли другим (автор не заблокирован и не на проверке). */
export async function loadWanted(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Запрос не найден');
  const { data, error } = await db().from('wanted_requests').select(`*,${WANTED_OWNER}(${SELLER_COLS})`).eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Запрос не найден');
  const r = data as any;
  const visible = r.status !== 'blocked' && !r.owner?.blocked && !r.owner?.under_review;
  return { item: r, visible };
}

/** Сколько записей человек сделал за последние сутки (ограничение от спама). */
export async function countLastDay(table: 'wanted_requests' | 'wanted_offers', column: 'user_id' | 'seller_id', userId: number) {
  const { count, error } = await db()
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq(column, userId)
    .gt('created_at', new Date(Date.now() - DAY).toISOString());
  dbErr(error);
  return count ?? 0;
}

/** Компании-поставщики продавцов (чтобы ищущий видел «🏪 Компания»). Нет таблицы — просто пусто. */
export async function suppliersOf(ownerIds: number[]): Promise<Map<number, { id: string; company: string }>> {
  const out = new Map<number, { id: string; company: string }>();
  if (!ownerIds.length) return out;
  const { data, error } = await db().from('suppliers').select('id,owner_id,company').in('owner_id', ownerIds).eq('status', 'approved');
  if (error) return out;
  for (const s of data ?? []) out.set(Number((s as any).owner_id), { id: (s as any).id, company: (s as any).company });
  return out;
}

export const offerLine = (o: { price: number; quality?: string | null; condition?: string | null }) =>
  [`${Number(o.price).toLocaleString('ru-RU')} ₸`, o.quality, o.condition].filter(Boolean).join(' · ');
