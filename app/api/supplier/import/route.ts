import { NextRequest } from 'next/server';
import { route, requireSupplier, db, dbErr, HttpError, cleanText } from '@/lib/server';
import { BRANDS, SUPPLIER_CATEGORIES, EQUIPMENT, buildProductSearchText, guessRepairSub } from '@/lib/catalog';
import { MAX_PRODUCTS_PER_SUPPLIER } from '@/lib/products';
import { externalUrl, safeFetch } from '@/lib/safe-fetch';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Загрузка прайса Kaspi (XML) на Склад поставщика. Файл разбирается в приложении,
 * сюда приходят пачки товаров (до 100, с фото — до 20):
 *   { action: 'batch', items: [...], defaultCategory, copyPhotos }  → добавить новые / обновить по артикулу
 *   { action: 'finish', skus: [...] }                               → товары, которых нет в файле, — «нет в наличии»
 * При повторной загрузке обновляются название, цена и наличие. Категорию, модель, фото и описание,
 * которые поставщик поправил вручную, не трогаем. Подписчикам массовая загрузка уведомлений не шлёт.
 */
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * Скачивает фото с сайта поставщика и кладёт в наше хранилище (до 4 МБ, JPG/PNG/WEBP, 8 секунд).
 * Ссылка — только на внешний сайт; перенаправления проверяются на каждом шаге (lib/safe-fetch.ts).
 */
async function copyPhoto(src: string, userId: number): Promise<string | null> {
  if (!externalUrl(src)) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await safeFetch(src, { signal: ctl.signal });
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const ext = TYPES[type];
    if (!res.ok || !ext) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await db().storage.from('photos').upload(path, buf, { contentType: type, cacheControl: '31536000' });
    if (error) return null;
    return db().storage.from('photos').getPublicUrl(path).data.publicUrl;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Item = { sku: string; title: string; brand: string | null; model: string | null; category: string; price: number; in_stock: boolean; picture: string | null };

function cleanItem(raw: any, defaultCategory: string): Item | null {
  const sku = cleanText(raw?.sku, 64);
  const title = cleanText(raw?.title, 100);
  const price = Math.round(Number(raw?.price));
  if (!sku || title.length < 3 || !Number.isFinite(price) || price < 0 || price > 10_000_000) return null;
  const cat = SUPPLIER_CATEGORIES.find((c) => c.name === raw?.category) ?? SUPPLIER_CATEGORIES.find((c) => c.name === defaultCategory)!;
  const brand = cat.parts && BRANDS.some((b) => b.name === raw?.brand) ? (raw.brand as string) : null;
  const model = brand ? cleanText(raw?.model, 60) || null : null;
  return { sku, title, brand, model, category: cat.name, price, in_stock: raw?.in_stock !== false, picture: typeof raw?.picture === 'string' ? raw.picture : null };
}

export const POST = route(async (req: NextRequest) => {
  const { user, supplier } = await requireSupplier(req);
  const b = await req.json().catch(() => ({}));

  // ---------- финал: всё, чего нет в файле, — «нет в наличии» ----------
  if (b.action === 'finish') {
    const inFile = new Set<string>((Array.isArray(b.skus) ? b.skus : []).map((s: unknown) => String(s)));
    const { data, error } = await db()
      .from('supplier_products')
      .select('id,sku')
      .eq('supplier_id', supplier.id)
      .eq('in_stock', true)
      .not('sku', 'is', null)
      .limit(MAX_PRODUCTS_PER_SUPPLIER);
    dbErr(error);
    const gone = (data ?? []).filter((r: any) => !inFile.has(String(r.sku))).map((r: any) => r.id as string);
    for (let i = 0; i < gone.length; i += 100) {
      const { error: uErr } = await db().from('supplier_products').update({ in_stock: false, updated_at: new Date().toISOString() }).in('id', gone.slice(i, i + 100));
      dbErr(uErr);
    }
    return { outOfStock: gone.length };
  }

  // ---------- пачка товаров ----------
  if (b.action !== 'batch' || !Array.isArray(b.items)) throw new HttpError(400, 'Неверный запрос');
  const copyPhotos = b.copyPhotos === true;
  const max = copyPhotos ? 20 : 100;
  if (b.items.length > max) throw new HttpError(400, `Не больше ${max} товаров за раз`);
  const defaultCategory = SUPPLIER_CATEGORIES.some((c) => c.name === b.defaultCategory) ? b.defaultCategory : 'Другие запчасти';

  const items = b.items.map((x: any) => cleanItem(x, defaultCategory)).filter(Boolean) as Item[];
  const skipped = b.items.length - items.length;
  if (!items.length) return { added: 0, updated: 0, skipped, photos: 0 };

  // Что уже есть на складе (по артикулу). subcategory — после supabase/repair.sql; до него читаем без неё.
  const skus = items.map((i) => i.sku);
  let { data: existing, error: exErr } = await db()
    .from('supplier_products')
    .select('id,sku,category,brand,model,status,photos,subcategory')
    .eq('supplier_id', supplier.id)
    .in('sku', skus);
  const hasSub = !exErr;
  if (exErr) {
    ({ data: existing, error: exErr } = await db()
      .from('supplier_products')
      .select('id,sku,category,brand,model,status,photos')
      .eq('supplier_id', supplier.id)
      .in('sku', skus));
  }
  dbErr(exErr);
  const bySku = new Map((existing ?? []).map((r: any) => [String(r.sku), r]));
  const fresh = items.filter((i) => !bySku.has(i.sku));

  // Лимит товаров на поставщика
  if (fresh.length) {
    const { count, error: cErr } = await db().from('supplier_products').select('id', { count: 'exact', head: true }).eq('supplier_id', supplier.id);
    dbErr(cErr);
    if ((count ?? 0) + fresh.length > MAX_PRODUCTS_PER_SUPPLIER) {
      throw new HttpError(400, `Превышен лимит ${MAX_PRODUCTS_PER_SUPPLIER} товаров на поставщика. Удалите неактуальные или напишите администратору.`);
    }
  }

  // Фото — только для новых товаров
  let photos = 0;
  const newPhotos = new Map<string, string>();
  if (copyPhotos) {
    await Promise.all(
      fresh
        .filter((i) => i.picture)
        .map(async (i) => {
          const url = await copyPhoto(i.picture!, user.id);
          if (url) {
            newPhotos.set(i.sku, url);
            photos++;
          }
        }),
    );
  }

  const now = new Date().toISOString();
  let hiddenNoPhoto = 0;
  // Одинаковый набор полей у всех строк: у существующих переносим то, что поставщик мог поправить вручную
  const rows = items.map((i) => {
    const old = bySku.get(i.sku) as any;
    const category = old ? old.category : i.category;
    const brand = old ? old.brand : i.brand;
    const model = old ? old.model : i.model;
    const subcategory = old?.subcategory ?? guessRepairSub(category, i.title);
    const photosArr: string[] = old ? old.photos ?? [] : newPhotos.has(i.sku) ? [newPhotos.get(i.sku)!] : [];
    // Новое оборудование без фото не публикуем: фото обязательно. Поставщик добавит фото и вернёт товар в продажу.
    let status = old ? old.status : 'active';
    if (!old && category === EQUIPMENT.category && !photosArr.length) {
      status = 'hidden';
      hiddenNoPhoto++;
    }
    return {
      supplier_id: supplier.id,
      sku: i.sku,
      category,
      brand,
      model,
      title: i.title,
      price: i.price,
      in_stock: i.in_stock,
      status,
      photos: photosArr,
      search_text: buildProductSearchText(i.title, category, brand, model, subcategory),
      updated_at: now,
      ...(hasSub ? { subcategory } : {}),
    };
  });

  const { error } = await db().from('supplier_products').upsert(rows, { onConflict: 'supplier_id,sku' });
  dbErr(error);
  return { added: fresh.length, updated: items.length - fresh.length, skipped, photos, hiddenNoPhoto };
});
