// Автообновление склада поставщика по ссылке на прайс Kaspi (XML). Только сервер.
//
// Настройка — в app_state, ключ «supplier_feeds»: [{ supplierId, url, name }].
// Запуск — каждый понедельник вместе со сводкой спроса (/api/cron/demand) или вручную из админки (/api/admin/feeds).
//
// Что делает:
//  • товары, которые уже есть на складе (по артикулу), — обновляет цену и наличие. Название, категорию, модель
//    и фото не трогаем: их могли поправить вручную;
//  • новые артикулы — добавляет, но только запчасти, инструмент, расходники и оборудование (строгий отбор ниже).
//    Остальное (смартфоны, аксессуары, бытовая техника) пропускаем;
//  • артикулы со склада, которых больше нет в прайсе или там нет остатка, — «нет в наличии».
import { db, dbErr, notifyAdmins, esc } from './server';
import { externalUrl, safeFetch } from './safe-fetch';
import { SUPPLIER_CATEGORIES, EQUIPMENT, buildProductSearchText, guessRepairSub } from './catalog';
import { guessBrand, guessCategory, guessModel } from './importGuess';
import { MAX_PRODUCTS_PER_SUPPLIER } from './products';

export type FeedConfig = { supplierId: string; url: string; name?: string };
export type FeedOffer = { sku: string; title: string; brandField: string; price: number; inStock: boolean };
export type FeedResult = {
  supplierId: string;
  name: string;
  ok: boolean;
  error?: string;
  offers?: number;
  updated?: number;
  priceChanged?: number;
  added?: number;
  addedTitles?: string[];
  outOfStock?: number;
  skipped?: number;
  at: string;
};

const KEY = 'supplier_feeds';
const LOG_KEY = 'supplier_feeds_log';

export async function loadFeeds(): Promise<FeedConfig[]> {
  const { data, error } = await db().from('app_state').select('value').eq('key', KEY).maybeSingle();
  dbErr(error);
  const v = (data as any)?.value;
  return Array.isArray(v) ? v.filter((f: any) => f && typeof f.supplierId === 'string' && typeof f.url === 'string') : [];
}

// ---------- разбор XML без браузера ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
      e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e.toLowerCase()] ?? '',
    )
    .replace(/\s+/g, ' ')
    .trim();
const tag = (body: string, name: string) => {
  const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`, 'i').exec(body);
  return m ? decode(m[1]) : '';
};
const attr = (s: string, name: string) => new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(s)?.[1] ?? '';

/** Прайс Kaspi: <offer sku> <model> <brand> <availability available stockCount> <price> или <cityprice>. */
export function parseKaspiOffers(xml: string): FeedOffer[] {
  const out: FeedOffer[] = [];
  const seen = new Set<string>();
  for (const m of xml.matchAll(/<(?:\w+:)?offer\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?offer>/gi)) {
    const sku = decode(attr(m[1], 'sku') || attr(m[1], 'id')).slice(0, 64);
    const body = m[2];
    const title = (tag(body, 'model') || tag(body, 'name')).slice(0, 100);
    const price = Math.round(Number((tag(body, 'price') || tag(body, 'cityprice')).replace(/[^\d.]/g, '')));
    if (!sku || seen.has(sku) || title.length < 3 || !Number.isFinite(price) || price <= 0 || price > 10_000_000) continue;
    seen.add(sku);
    const avs = [...body.matchAll(/<(?:\w+:)?availability\b([^>]*)\/?>/gi)].map((a) => a[1]);
    // В наличии: хотя бы один склад available="yes" и остаток не 0 (если остаток указан)
    const inStock =
      avs.length === 0 ||
      avs.some((a) => attr(a, 'available').toLowerCase() === 'yes' && (attr(a, 'stockCount') === '' || Number(attr(a, 'stockCount')) > 0));
    out.push({ sku, title, brandField: tag(body, 'brand'), price, inStock });
  }
  return out;
}

// ---------- строгий отбор новых товаров ----------
// В прайсах магазинов бывает всё подряд: смартфоны, наушники, чайники. Берём только то, что нужно мастеру.
const NOT_OURS =
  /(внешн\S* аккумулятор|power ?bank|повербанк|смартфон|smartphone|наушник|airpods|buds|смарт-час|часы|кабел|cable|зарядн\S* устройств|адаптер|adapter|переходник|держател|чех[оа]л|колонк|роутер|router|wi-?fi|mesh|картридж|чернил|чайник|фонар|бритв|машинк|видеонаблюд|материнская плата|монитор|принтер|мфу|пылесос|массаж|увлажнит|утюг|флеш|flash|карта памяти|клавиатур|мыш[ьи]|коврик|штатив|tpm|sfp|шифрован|проектор|подушк|рюкзак|thermometer|hygrometer|термометр|гигрометр|tefal|кухон|посуд|сковород|кастрюл|(?<!паяльная )лампа|лампочк|светильник|ночник|весы|будильник|игрушк|самокат|велосипед)/i;
const TOOLS = /(отв[её]ртк|пинцет|паяльник|скальпел|лопатк|медиатор|присоск|набор инструментов|набор отв[её]рток)/i;
const CONSUMABLES = /(клей|флюс|припой|паяльная паста|b-?7000|t-?7000|e-?8000|изопропил|олово|оплетк|трафарет)/i;
const EQUIP = /(мультиметр|осциллограф|микроскоп|паяльная станция|термофен|источник питания|сепаратор|ламинатор|ультразвук|программатор)/i;
const MAH = /\b\d{3,5}\s?m?a?h\b|\d{3,5}\s?мач/i;
const PART_CATS = new Set(SUPPLIER_CATEGORIES.filter((c) => c.parts).map((c) => c.name));

/** Категория для нового товара из прайса или null — не наш товар. */
export function feedCategory(title: string, brandField: string): { category: string; brand: string | null; model: string | null } | null {
  if (NOT_OURS.test(title)) return null;
  if (TOOLS.test(title)) return { category: 'Инструмент', brand: null, model: null };
  if (EQUIP.test(title)) return { category: EQUIPMENT.category, brand: null, model: null };
  if (CONSUMABLES.test(title)) return { category: 'Расходники', brand: null, model: null };
  // Запчасти — только если в названии есть бренд телефона (иначе «корпус» ПК или «камера» видеонаблюдения)
  const brand = guessBrand(brandField, title);
  if (!brand) return null;
  let category = guessCategory(title);
  if (!category && MAH.test(title)) category = 'Аккумуляторы';
  if (!category || !PART_CATS.has(category)) return null;
  return { category, brand, model: guessModel(brand, title) };
}

// ---------- синхронизация ----------
/** Только внешний http(s)-адрес: не внутренние сети и не localhost (проверка — в lib/safe-fetch.ts). */
export const safeFeedUrl = externalUrl;

async function fetchXml(rawUrl: string): Promise<string> {
  if (!safeFeedUrl(rawUrl)) throw new Error('недопустимая ссылка на прайс');
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20_000);
  try {
    // Перенаправления проверяются на каждом шаге: прайс не может увести запрос на внутренний адрес
    const res = await safeFetch(rawUrl, { signal: ctl.signal, headers: { 'user-agent': 'TauAppAll price sync' } });
    if (!res.ok) throw new Error(`сайт ответил ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 20 * 1024 * 1024) throw new Error('файл больше 20 МБ');
    const head = buf.subarray(0, 300).toString('latin1');
    const enc = /encoding=["']([\w-]+)["']/i.exec(head)?.[1]?.toLowerCase() || 'utf-8';
    try {
      return new TextDecoder(enc).decode(buf);
    } catch {
      return new TextDecoder('utf-8').decode(buf);
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function syncFeed(cfg: FeedConfig): Promise<FeedResult> {
  const at = new Date().toISOString();
  const base = { supplierId: cfg.supplierId, name: cfg.name || cfg.supplierId, at };
  try {
    const { data: sup, error: sErr } = await db().from('suppliers').select('id,owner_id,company,status').eq('id', cfg.supplierId).maybeSingle();
    dbErr(sErr);
    if (!sup) throw new Error('поставщик не найден');
    const name = cfg.name || (sup as any).company || cfg.supplierId;
    if ((sup as any).status !== 'approved') return { ...base, name, ok: false, error: `поставщик не одобрен (${(sup as any).status})` };

    const offers = parseKaspiOffers(await fetchXml(cfg.url));
    if (!offers.length) throw new Error('в прайсе нет товаров (<offer>)');
    const bySku = new Map(offers.map((o) => [o.sku, o]));

    const { data: existing, error: eErr } = await db()
      .from('supplier_products')
      .select('id,sku,price,in_stock')
      .eq('supplier_id', cfg.supplierId)
      .not('sku', 'is', null)
      .limit(MAX_PRODUCTS_PER_SUPPLIER);
    dbErr(eErr);
    const now = new Date().toISOString();

    // 1) Цена и наличие у того, что уже на складе
    let updated = 0;
    let priceChanged = 0;
    let outOfStock = 0;
    for (const p of (existing ?? []) as any[]) {
      const o = bySku.get(String(p.sku));
      const price = o ? o.price : p.price;
      const inStock = o ? o.inStock : false;
      if (price === p.price && inStock === p.in_stock) continue;
      const { error } = await db().from('supplier_products').update({ price, in_stock: inStock, updated_at: now }).eq('id', p.id);
      dbErr(error);
      updated++;
      if (price !== p.price) priceChanged++;
      if (!inStock && p.in_stock) outOfStock++;
    }

    // 2) Новые артикулы — только наши категории и только в наличии
    const have = new Set(((existing ?? []) as any[]).map((p) => String(p.sku)));
    const { count, error: cErr } = await db().from('supplier_products').select('id', { count: 'exact', head: true }).eq('supplier_id', cfg.supplierId);
    dbErr(cErr);
    let room = Math.max(0, MAX_PRODUCTS_PER_SUPPLIER - (count ?? 0));
    const rows: any[] = [];
    let skipped = 0;
    for (const o of offers) {
      if (have.has(o.sku) || !o.inStock) continue;
      const g = feedCategory(o.title, o.brandField);
      if (!g || room <= 0) {
        skipped++;
        continue;
      }
      room--;
      const subcategory = guessRepairSub(g.category, o.title);
      rows.push({
        supplier_id: cfg.supplierId,
        sku: o.sku,
        category: g.category,
        brand: g.brand,
        model: g.model,
        title: o.title,
        price: o.price,
        in_stock: true,
        // Оборудование без фото не публикуем — поставщик добавит фото и включит товар
        status: g.category === EQUIPMENT.category ? 'hidden' : 'active',
        photos: [],
        search_text: buildProductSearchText(o.title, g.category, g.brand, g.model, subcategory),
        subcategory,
        updated_at: now,
      });
    }
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await db().from('supplier_products').upsert(rows.slice(i, i + 100), { onConflict: 'supplier_id,sku' });
      dbErr(error);
    }
    return { ...base, name, ok: true, offers: offers.length, updated, priceChanged, added: rows.length, addedTitles: rows.slice(0, 15).map((r) => r.title), outOfStock, skipped };
  } catch (e: any) {
    return { ...base, ok: false, error: String(e?.message || e).slice(0, 300) };
  }
}

/** Все прайсы по очереди + отчёт админам в Telegram. */
export async function syncAllFeeds(opts: { report?: boolean } = {}): Promise<FeedResult[]> {
  const feeds = await loadFeeds();
  const results: FeedResult[] = [];
  for (const f of feeds) results.push(await syncFeed(f));
  if (results.length) {
    await db().from('app_state').upsert({ key: LOG_KEY, value: results, updated_at: new Date().toISOString() });
    if (opts.report !== false) {
      const lines = results.map((r) =>
        r.ok
          ? `✅ <b>${esc(r.name)}</b>: в прайсе ${r.offers}, обновлено ${r.updated} (цены — ${r.priceChanged}), нет в наличии ${r.outOfStock}, новых ${r.added}` +
            (r.addedTitles?.length ? '\n' + r.addedTitles.map((t) => '• ' + esc(t)).join('\n') : '')
          : `⚠️ <b>${esc(r.name)}</b>: ${esc(r.error || 'ошибка')}`,
      );
      await notifyAdmins(`🔄 Автообновление прайсов поставщиков\n\n${lines.join('\n\n')}`).catch(() => {});
    }
  }
  return results;
}

export async function lastFeedResults(): Promise<FeedResult[]> {
  const { data } = await db().from('app_state').select('value').eq('key', LOG_KEY).maybeSingle();
  const v = (data as any)?.value;
  return Array.isArray(v) ? v : [];
}
