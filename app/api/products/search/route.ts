import { NextRequest, after } from 'next/server';
import { route, requireUser, db, productCard, PRODUCT_CARD_COLS } from '@/lib/server';
import { BRANDS, BRAND_KEYWORDS, CITIES, PARTS, categoriesForPart, partKeywords, queryVariants } from '@/lib/catalog';
import { demandLabel, logSearch } from '@/lib/demand';

export const dynamic = 'force-dynamic';
const LIMIT = 6;

/** Значение в двойных кавычках для фильтров PostgREST: так пробелы, «/» и запятые не ломают запрос. */
const quoted = (v: string) => `"${v.replace(/["\\]/g, '')}"`;
/** Условие «в тексте товара есть любое из слов» для .or(). */
const anyWord = (words: string[]) => words.map((w) => `search_text.ilike.${quoted(`*${w}*`)}`).join(',');

type Filters = { words: string[][]; model: string; brand: string | null; part: string | null };

/** Запрос к товарам. strict=false — запасной простой вариант (только первое слово), если сложный не прошёл. */
function buildQuery(f: Filters, strict: boolean) {
  let q = db()
    .from('supplier_products')
    .select(`${PRODUCT_CARD_COLS},supplier:suppliers!inner(id,company,city,status,owner_id)`)
    .eq('status', 'active')
    .eq('supplier.status', 'approved');

  if (!strict) {
    // Запасной путь: одно самое «сильное» слово обычным ilike — так работает и поиск объявлений мастеров
    const first = f.words[0]?.[0] || (f.model ? f.model.toLowerCase() : '') || (f.part ? f.part.toLowerCase() : '');
    if (first) q = q.ilike('search_text', `%${first}%`);
    return q;
  }

  // Слова из строки поиска: каждое должно найтись (в любом написании)
  for (const v of f.words) q = q.or(anyWord(v));

  if (f.model) {
    // Модель: каждое слово модели в тексте товара (у товара без выбранной модели — по названию)
    for (const v of queryVariants(f.model)) q = q.or(anyWord(v));
  } else if (f.brand) {
    // Только бренд: выбранный бренд или его слова в названии
    const kw = BRAND_KEYWORDS[f.brand] ?? [];
    q = q.or([`brand.eq.${quoted(f.brand)}`, ...(kw.length ? [anyWord(kw)] : [])].join(','));
  }

  if (f.part) {
    // Деталь: подходящая категория поставщика или слово детали в названии
    const cats = categoriesForPart(f.part);
    const kw = partKeywords(f.part);
    const conds = [...(cats.length ? [`category.in.(${cats.map(quoted).join(',')})`] : []), ...(kw.length ? [anyWord(kw)] : [])];
    if (conds.length) q = q.or(conds.join(','));
  }
  return q;
}

/**
 * Предложения поставщиков для поиска на главной: тот же запрос, бренд, модель и деталь.
 * Поставщики пишут названия как угодно («Дисплей айфон 13», «iPhone 13 LCD»), поэтому ищем гибко:
 * по выбранной категории/бренду ИЛИ по словам в названии, с учётом русского и латинского написания.
 * Сначала — поставщики города мастера, потом в наличии, потом дешевле.
 */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const f: Filters = {
    words: queryVariants(sp.get('q') || ''),
    brand: BRANDS.find((b) => b.name === sp.get('brand'))?.name ?? null,
    model: (sp.get('model') || '').trim().slice(0, 60),
    part: PARTS.find((p) => p.name === sp.get('part'))?.name ?? null,
  };
  const city = sp.get('city');
  // Без запроса и фильтров блок не показываем — иначе это просто весь каталог
  if (!f.words.length && !f.brand && !f.part) return { items: [], total: 0 };

  let res = await buildQuery(f, true).order('created_at', { ascending: false }).limit(60);
  let note: string | null = null;
  if (res.error) {
    // Если сложный фильтр не понравился базе — не прячем блок молча, а пробуем простой вариант
    console.error('products/search strict:', res.error.message);
    note = res.error.message;
    res = await buildQuery(f, false).order('created_at', { ascending: false }).limit(60);
    if (res.error) {
      console.error('products/search simple:', res.error.message);
      return { items: [], total: 0, error: res.error.message };
    }
  }

  // Не показываем товары заблокированных владельцев
  let rows = (res.data ?? []) as any[];
  const owners = [...new Set(rows.map((r) => Number(r.supplier?.owner_id)).filter(Boolean))];
  if (owners.length) {
    const { data: blockedUsers } = await db().from('users').select('id').in('id', owners).eq('blocked', true);
    const blocked = new Set((blockedUsers ?? []).map((u: any) => Number(u.id)));
    rows = rows.filter((r) => !blocked.has(Number(r.supplier?.owner_id)));
  }

  const myCity = city && CITIES.includes(city) ? city : null;

  // «Что ищут, но не находят»: запоминаем запрос и сколько нашлось у поставщиков (после ответа, поиск не тормозит).
  // Пишем только понятные запросы: модель, деталь или текст от 3 букв (один бренд — слишком общо).
  const text = (sp.get('q') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (f.model || f.part || text.length >= 3) {
    const label = demandLabel([f.model || (f.brand && (f.part || text) ? f.brand : null), f.part, text]);
    const found = rows.length;
    after(() => logSearch({ userId: user.id, source: 'parts', label, city: myCity ?? user.city ?? null, found }));
  }

  rows.sort((a, b) => {
    const ca = myCity && a.supplier.city === myCity ? 0 : 1;
    const cb = myCity && b.supplier.city === myCity ? 0 : 1;
    if (ca !== cb) return ca - cb;
    if (a.in_stock !== b.in_stock) return a.in_stock ? -1 : 1;
    return a.price - b.price;
  });
  return {
    items: rows.slice(0, LIMIT).map((r) => ({ ...productCard(r), supplier: { id: r.supplier.id, company: r.supplier.company, city: r.supplier.city } })),
    total: rows.length,
    ...(note ? { note } : {}),
  };
});
