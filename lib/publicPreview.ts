// Публичные ссылки «Поделиться»: /p/<вид>/<id> открывается в браузере без входа.
// Без регистрации видно только что это, фото, цену и город. Имя мастера, название сервиса / компании,
// описание и контакты — после входа. Только сервер.
import { db, dbErr, HttpError, CARD_COLS, SELLER_COLS } from './server';
import { listingTitle } from './catalog';
import { loadService } from './services';
import { loadProduct } from './products';
import { loadUsed } from './used';

export const PREVIEW_KINDS = ['listing', 'service', 'product', 'used'] as const;
export type PreviewKind = (typeof PREVIEW_KINDS)[number];

export type Preview = {
  kind: PreviewKind;
  id: string;
  title: string;
  /** null — договорная (у услуг) */
  price: number | null;
  /** у услуг цена «от» */
  priceFrom: boolean;
  city: string;
  photos: string[];
  /** Что это: «Запчасть», «Услуга мастера», «Товар поставщика», «Б/у оборудование» */
  label: string;
  /** у запчастей — чтобы название перевести на казахский в приложении */
  part?: string;
  model?: string;
};

/** Куда вести вошедшего пользователя — полная карточка. */
export const fullPath = (kind: string, id: string) =>
  ({ listing: `/listing/${id}`, service: `/service/${id}`, product: `/product/${id}`, used: `/used/${id}` } as Record<string, string>)[kind] ?? null;

const UUID = /^[0-9a-f-]{36}$/i;

/** Карточка для просмотра без входа. null — нет такой или она скрыта. */
export async function loadPreview(kind: string, id: string): Promise<Preview | null> {
  if (!UUID.test(id) || !PREVIEW_KINDS.includes(kind as PreviewKind)) return null;
  try {
    if (kind === 'listing') {
      const { data, error } = await db()
        .from('listings')
        .select(`${CARD_COLS},seller:users!inner(${SELLER_COLS})`)
        .eq('id', id)
        .maybeSingle();
      dbErr(error);
      const r = data as any;
      if (!r || r.status !== 'active' || r.seller?.blocked || r.seller?.under_review) return null;
      if (r.expires_at && new Date(r.expires_at).getTime() < Date.now()) return null;
      return {
        kind, id, title: listingTitle(r.part, r.model), price: r.price, priceFrom: false, city: r.city, photos: r.photos ?? [], label: 'Запчасть',
        part: r.part, model: r.model,
      };
    }
    if (kind === 'service') {
      const { service: s, visible } = await loadService(id);
      if (!visible) return null;
      return { kind, id, title: s.title, price: s.price_from ?? null, priceFrom: s.price_from != null, city: s.city, photos: s.photos ?? [], label: 'Услуга мастера' };
    }
    if (kind === 'product') {
      const { product: p, supplier, visible } = await loadProduct(id);
      if (!visible) return null;
      return { kind, id, title: p.title, price: p.price, priceFrom: false, city: supplier.city, photos: p.photos ?? [], label: 'Товар поставщика' };
    }
    const { item: u, visible } = await loadUsed(id);
    if (!visible) return null;
    return { kind: 'used', id, title: u.title, price: u.price, priceFrom: false, city: u.city, photos: u.photos ?? [], label: 'Б/у оборудование' };
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}
