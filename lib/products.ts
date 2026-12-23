import { HttpError, ownPhotos, cleanText, cleanMultiline, db, dbErr } from './server';
import { BRANDS, SUPPLIER_CATEGORIES, UNITS, EQUIPMENT, buildProductSearchText, repairSectionByCategory } from './catalog';

export const MAX_PRODUCTS_PER_SUPPLIER = 2000; // с загрузкой прайса Kaspi (XML) поставщики выкладывают сразу весь склад

/** Проверяет и нормализует поля товара поставщика. Бросает понятную ошибку, если что-то не так. */
export function parseProduct(b: any, userId: number) {
  const category = SUPPLIER_CATEGORIES.find((c) => c.name === cleanText(b.category, 60));
  if (!category) throw new HttpError(400, 'Выберите категорию');

  let brand: string | null = null;
  let model: string | null = null;
  if (category.parts) {
    const br = cleanText(b.brand, 60);
    if (br && BRANDS.some((x) => x.name === br)) {
      brand = br;
      model = cleanText(b.model, 60) || null;
    }
  }

  const title = cleanText(b.title, 100);
  if (title.length < 3) throw new HttpError(400, 'Напишите название товара');

  const price = Math.round(Number(String(b.price ?? '').replace(/\s/g, '')));
  if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw new HttpError(400, 'Укажите цену');

  const unit = UNITS.some((u) => u.value === b.unit) ? (b.unit as string) : null;
  if (!unit) throw new HttpError(400, 'Выберите единицу');

  const minOrder = Math.round(Number(b.min_order));
  if (!Number.isFinite(minOrder) || minOrder < 1 || minOrder > 100_000) throw new HttpError(400, 'Минимальный заказ — от 1');

  const photos = ownPhotos(b.photos, userId, 5);

  // «Всё для ремонта»: подраздел обязателен, у оборудования — обязательно фото
  const repair = repairSectionByCategory(category.name);
  let subcategory: string | null = null;
  if (repair) {
    subcategory = cleanText(b.subcategory, 80);
    if (!repair.subs.includes(subcategory)) throw new HttpError(400, 'Выберите подраздел');
    if (repair.key === EQUIPMENT.key && !photos.length) throw new HttpError(400, 'Для оборудования фото обязательно');
  }

  return {
    category: category.name,
    brand,
    model,
    title,
    description: cleanMultiline(b.description, 1000) || null,
    price,
    unit,
    min_order: minOrder,
    in_stock: b.in_stock !== false,
    photos,
    search_text: buildProductSearchText(title, category.name, brand, model, subcategory),
    // Колонка subcategory появляется после supabase/repair.sql — для запчастей её не трогаем,
    // чтобы обычные товары сохранялись и до выполнения SQL
    ...(repair ? { subcategory } : {}),
  };
}

/** Товар + поставщик + владелец. visible — виден ли покупателям. */
export async function loadProduct(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'Товар не найден');
  const { data: p, error } = await db().from('supplier_products').select('*').eq('id', id).maybeSingle();
  dbErr(error);
  if (!p) throw new HttpError(404, 'Товар не найден');
  const { data: s, error: sErr } = await db()
    .from('suppliers')
    .select('*,owner:users!inner(id,username,blocked)')
    .eq('id', p.supplier_id)
    .single();
  dbErr(sErr);
  const supplier = s as any;
  const visible = p.status === 'active' && supplier.status === 'approved' && !supplier.owner?.blocked;
  return { product: p as any, supplier, visible };
}
