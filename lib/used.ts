import { HttpError, db, dbErr, ownPhotos, cleanText, cleanMultiline, publicUser, SELLER_COLS, type DbUser } from './server';
import { CITIES, EQUIPMENT, buildProductSearchText } from './catalog';

/** «Всё для ремонта» → Оборудование → Б/у: объявления проверенных мастеров (таблица used_equipment). */

export const MAX_USED_PER_USER = 20;
export const USED_COLS = 'id,user_id,subcategory,title,price,city,photos,status,views,contacts,created_at';
export const USED_WITH_SELLER = `${USED_COLS},seller:users!inner(${SELLER_COLS})`;

export function usedCard(row: any) {
  return {
    id: row.id as string,
    subcategory: row.subcategory as string,
    title: row.title as string,
    price: row.price as number,
    city: row.city as string,
    photo: (row.photos?.[0] as string) ?? null,
    status: row.status as string,
    created_at: row.created_at as string,
    views: row.views as number | undefined,
    contacts: row.contacts as number | undefined,
    seller: row.seller ? publicUser(row.seller) : null,
  };
}

/** Выкладывать б/у оборудование могут только проверенные мастера (галочка). */
export function assertCanSellUsed(user: DbUser) {
  if (!user.verified) throw new HttpError(403, 'Б/у оборудование могут выкладывать только проверенные мастера. Получите галочку в Кабинете.');
  if (user.under_review) throw new HttpError(403, 'Аккаунт на проверке из-за жалоб. Публикация временно недоступна.');
}

/** Проверяет и нормализует поля объявления. Бросает понятную ошибку, если что-то не так. */
export function parseUsed(b: any, userId: number) {
  const subcategory = cleanText(b.subcategory, 80);
  if (!EQUIPMENT.subs.includes(subcategory)) throw new HttpError(400, 'Выберите подраздел');
  const title = cleanText(b.title, 100);
  if (title.length < 3) throw new HttpError(400, 'Напишите название: что за оборудование и модель');
  const description = cleanMultiline(b.description, 1000) || null;
  const price = Math.round(Number(String(b.price ?? '').replace(/\s/g, '')));
  if (!Number.isFinite(price) || price <= 0 || price > 50_000_000) throw new HttpError(400, 'Укажите цену');
  const city = cleanText(b.city, 40);
  if (!CITIES.includes(city)) throw new HttpError(400, 'Выберите город');
  const photos = ownPhotos(b.photos, userId, 5);
  if (!photos.length) throw new HttpError(400, 'Для оборудования фото обязательно');

  return {
    subcategory,
    title,
    description,
    price,
    city,
    photos,
    search_text: buildProductSearchText(`${title} ${description ?? ''} б/у`, EQUIPMENT.category, null, null, subcategory),
  };
}

/** Объявление + мастер. visible — видно ли всем. */
export async function loadUsed(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Объявление не найдено');
  const { data, error } = await db().from('used_equipment').select(`*,seller:users!inner(${SELLER_COLS})`).eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Объявление не найдено');
  const u = data as any;
  const visible = u.status === 'active' && !u.seller?.blocked && !u.seller?.under_review;
  return { item: u, visible };
}
