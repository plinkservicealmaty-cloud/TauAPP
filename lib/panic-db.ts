import { db, dbErr, HttpError, isAdmin } from './server';
import { parsePanicXlsx as parseXlsx } from './panic-xlsx';
import { queryVariants } from './catalog';
import type { Diagnosis, PanicRule } from './panic';
import { diagnosisCodes, hex } from './panic';

/** Режим разбора panic в боте: off — выключено, testers — только тестеры и админы, all — все. */
export function panicMode(): 'off' | 'testers' | 'all' {
  const v = (process.env.PANIC_ENABLED || '').trim().toLowerCase();
  if (v === 'true' || v === 'all' || v === '1') return 'all';
  if (v === 'testers' || v === 'test') return 'testers';
  return 'off';
}
const testers = () =>
  (process.env.PANIC_TESTERS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
export function panicAllowed(userId: number) {
  const m = panicMode();
  return m === 'all' || (m === 'testers' && (isAdmin(userId) || testers().includes(userId)));
}
export const panicDailyLimit = () => Math.max(1, Number(process.env.PANIC_DAILY_LIMIT) || 6);

// ---------- База кодов ----------

let cache: { at: number; rules: PanicRule[]; models: Record<string, string> } | null = null;

/** База из Supabase (на минуту в памяти — бот не ходит в базу на каждый файл). */
export async function loadPanicBase(fresh = false) {
  if (!fresh && cache && Date.now() - cache.at < 60_000) return cache;
  const [r, m] = await Promise.all([
    // «*» — чтобы бот работал и до колонки advice (supabase/panic.sql, обновление с советами)
    db().from('panic_rules').select('*').order('id').limit(5000),
    db().from('panic_models').select('product,model').limit(1000),
  ]);
  dbErr(r.error);
  dbErr(m.error);
  const models: Record<string, string> = {};
  for (const x of m.data ?? []) models[(x as any).product] = (x as any).model;
  cache = { at: Date.now(), rules: (r.data ?? []) as PanicRule[], models };
  return cache;
}

/** Загрузка базы из Excel: заменяет правила и модели целиком. */
export async function importPanicXlsx(buf: Buffer, adminId: number, fileName: string) {
  let parsed: ReturnType<typeof parseXlsx>;
  try {
    parsed = parseXlsx(buf);
  } catch (e) {
    throw new HttpError(400, (e as Error).message || 'Не получилось прочитать Excel');
  }
  // Колонку «Советы мастеру» пишем, только если она заполнена хоть где-то: старая база без колонки advice тоже загрузится
  const withAdvice = parsed.rules.some((r) => r.advice);
  const rules = parsed.rules.map(({ advice, ...r }) => (withAdvice ? { ...r, advice: advice ?? null } : r));
  const { models } = parsed;
  const del1 = await db().from('panic_rules').delete().gte('id', 0);
  dbErr(del1.error);
  for (let i = 0; i < rules.length; i += 500) {
    const { error } = await db().from('panic_rules').insert(rules.slice(i, i + 500));
    dbErr(error);
  }
  const del2 = await db().from('panic_models').delete().neq('product', '');
  dbErr(del2.error);
  const { error: mErr } = await db().from('panic_models').insert(Object.entries(models).map(([product, model]) => ({ product, model })));
  dbErr(mErr);
  await db().from('panic_imports').insert({ admin_id: adminId, file_name: fileName.slice(0, 120), rules: rules.length, models: Object.keys(models).length });
  cache = null;
  return { rules: rules.length, models: Object.keys(models).length };
}

// ---------- Журнал разборов ----------

/** Что сохраняем о разборе: коды и сработавшие правила (без файла и ключей устройства). */
export function reportRow(userId: number, d: Diagnosis) {
  const brief = (r: PanicRule) => ({ code: r.code, cause: r.cause, fix: r.fix });
  return {
    user_id: userId,
    product: d.product?.slice(0, 40) ?? null,
    model: d.model,
    ios: d.ios?.slice(0, 60) ?? null,
    initiator: d.initiator?.slice(0, 60) ?? null,
    first_line: d.firstLine.slice(0, 300),
    codes: diagnosisCodes(d).slice(0, 20),
    result: {
      hex: d.hex.map((h) => ({ value: hex(h.value), how: h.how, rest: h.rest ? hex(h.rest) : null, parts: h.parts.map((p) => ({ value: hex(p.value), rules: p.rules.map(brief) })) })),
      hits: d.hits.map(brief),
    },
    recognized: d.recognized,
  };
}

// ---------- Где купить ----------

export type Offer = { id: string; title: string; price: number; company: string; city: string; inStock: boolean };

const quoted = (v: string) => `"${v.replace(/["\\]/g, '')}"`;
const anyWord = (words: string[]) => words.map((w) => `search_text.ilike.${quoted(`*${w}*`)}`).join(',');

/**
 * Товары поставщиков для детали из разбора: слова детали + модель телефона.
 * Сначала точная модель, свой город, в наличии, дешевле.
 */
export async function findOffers(part: { keywords: string[] }, model: string | null, city: string | null, limit = 2): Promise<Offer[]> {
  if (!part.keywords.length) return [];
  let q = db()
    .from('supplier_products')
    .select('id,title,price,in_stock,model,supplier:suppliers!inner(company,city,status,owner_id)')
    .eq('status', 'active')
    .eq('supplier.status', 'approved')
    .or(anyWord(part.keywords.slice(0, 6)));
  if (model) for (const v of queryVariants(model)) q = q.or(anyWord(v));
  const { data, error } = await q.limit(40);
  if (error) {
    console.error('panic offers:', error.message);
    return [];
  }
  let rows = (data ?? []) as any[];
  const owners = [...new Set(rows.map((r) => Number(r.supplier?.owner_id)).filter(Boolean))];
  if (owners.length) {
    const { data: blocked } = await db().from('users').select('id').in('id', owners).eq('blocked', true);
    const set = new Set((blocked ?? []).map((u: any) => Number(u.id)));
    rows = rows.filter((r) => !set.has(Number(r.supplier?.owner_id)));
  }
  const score = (r: any) => [r.model === model ? 0 : 1, city && r.supplier.city === city ? 0 : 1, r.in_stock ? 0 : 1, r.price];
  rows.sort((a, b) => {
    const x = score(a);
    const y = score(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  });
  return rows.slice(0, limit).map((r) => ({
    id: r.id, title: r.title, price: r.price, company: r.supplier.company, city: r.supplier.city, inStock: !!r.in_stock,
  }));
}
