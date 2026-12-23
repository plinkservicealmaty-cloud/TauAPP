import { HttpError, db, dbErr, ownPhotos, cleanText, cleanMultiline, publicUser, SELLER_COLS } from './server';
import { CITIES, SERVICE_SECTIONS, buildServiceSearchText } from './catalog';

/** Аутсорс: услуги мастеров друг другу (ремонт, программисты, реселлеры программаторов). */

export const MAX_SERVICES_PER_USER = 20;
export const SERVICE_COLS = 'id,user_id,section,subcategory,title,price_from,city,remote,photos,status,views,contacts,created_at';
export const SERVICE_WITH_PROVIDER = `${SERVICE_COLS},provider:users!inner(${SELLER_COLS})`;

export function serviceCard(row: any) {
  return {
    id: row.id as string,
    section: row.section as string,
    subcategory: row.subcategory as string,
    title: row.title as string,
    price_from: (row.price_from as number | null) ?? null,
    city: row.city as string,
    remote: !!row.remote,
    photo: (row.photos?.[0] as string) ?? null,
    status: row.status as string,
    created_at: row.created_at as string,
    views: row.views as number | undefined,
    contacts: row.contacts as number | undefined,
    provider: row.provider ? publicUser(row.provider) : null,
  };
}

/** Проверяет и нормализует поля услуги. Бросает понятную ошибку, если что-то не так. */
export function parseService(b: any, userId: number) {
  const section = SERVICE_SECTIONS.find((s) => s.key === b.section);
  if (!section) throw new HttpError(400, 'Выберите раздел');
  const subcategory = cleanText(b.subcategory, 80);
  if (!section.subs.includes(subcategory)) throw new HttpError(400, 'Выберите подраздел');
  const title = cleanText(b.title, 80);
  if (title.length < 3) throw new HttpError(400, 'Напишите название услуги');
  const description = cleanMultiline(b.description, 1000) || null;

  let price_from: number | null = null;
  if (b.price_from !== null && b.price_from !== undefined && String(b.price_from).trim() !== '') {
    price_from = Math.round(Number(String(b.price_from).replace(/\s/g, '')));
    if (!Number.isFinite(price_from) || price_from < 0 || price_from > 10_000_000) throw new HttpError(400, 'Неверная цена');
  }
  const city = cleanText(b.city, 40);
  if (!CITIES.includes(city)) throw new HttpError(400, 'Выберите город');
  if (section.rules && b.rules !== true) throw new HttpError(400, 'Подтвердите правила раздела');

  return {
    section: section.key,
    subcategory,
    title,
    description,
    price_from,
    city,
    remote: !!b.remote,
    photos: ownPhotos(b.photos, userId, 5),
    search_text: buildServiceSearchText(title, section.name, subcategory, description),
    rules_accepted_at: section.rules ? new Date().toISOString() : null,
  };
}

/** Услуга + мастер. visible — видна ли всем. */
export async function loadService(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Услуга не найдена');
  const { data, error } = await db().from('services').select(`*,provider:users!inner(${SELLER_COLS})`).eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Услуга не найдена');
  const s = data as any;
  const visible = s.status === 'active' && !s.provider?.blocked && !s.provider?.under_review;
  return { service: s, visible };
}
