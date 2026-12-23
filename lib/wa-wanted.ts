import { db, esc, env, notify, notifyAdmins, appButton } from './server';
import { listingTitle, categoriesForPart, QUALITIES, CONDITIONS } from './catalog';
import { isActive, offerLine } from './wanted';
import type { WantedForNotify } from './wanted-notify';
import {
  waEnabled, waSendText, waSendTemplate, waTemplate, waTemplateLang, waMarkRead, inWindow,
  type WaInbound, type WaStatus, type WaResult,
} from './whatsapp';

/**
 * Заявка «Ищу запчасть» → WhatsApp-поставщикам (lib/whatsapp.ts), их ответы → предложения мастеру.
 *
 * Как это выглядит для поставщика:
 *   бот:        🔎 Запрос от мастера TauAppAll №A1B2 · Дисплей iPhone 15 Pro Max · 📍 Алматы — есть?
 *   поставщик:  есть, 55000 ориг
 *   бот:        ✅ Передал мастеру: 55 000 ₸ · Оригинал. Если он выберет вас — напишет сюда.
 * Ответ разбирает Claude Haiku (ANTHROPIC_API_KEY, как для panic по фото); без ключа — простой разбор по словам.
 * Мастер получает предложение в Telegram и на странице заявки, как от обычного продавца.
 */

export const WA_MAX_PER_REQUEST = Math.max(1, Number(process.env.WA_MAX_PER_REQUEST) || 20);
export const WA_PER_SUPPLIER_DAY = Math.max(1, Number(process.env.WA_PER_SUPPLIER_DAY) || 15);
const DAY = 24 * 3600_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();

export type WaSupplier = {
  id: string;
  phone: string;
  company: string;
  contact_name: string | null;
  city: string | null;
  brands: string[];
  categories: string[];
  supplier_id: string | null;
  status: 'active' | 'paused' | 'blocked';
  opted_out: boolean;
  last_inbound_at: string | null;
  last_sent_at: string | null;
  sent_count: number;
  reply_count: number;
  note: string | null;
  created_at: string;
  updated_at: string;
};

type RequestRow = {
  id: string;
  user_id: number;
  brand: string;
  model: string;
  part: string;
  quality: string | null;
  budget: number | null;
  city: string | null;
  note: string | null;
  status: string;
  offers: number;
  expires_at: string;
};

const REQUEST_COLS = 'id,user_id,brand,model,part,quality,budget,city,note,status,offers,expires_at';

// ---------- Кому отправлять ----------

/** Подходит ли поставщик под заявку: категории (из детали) и бренды; пустые списки — всё подряд. */
export function waSupplierFits(s: Pick<WaSupplier, 'brands' | 'categories'>, w: Pick<WantedForNotify, 'brand' | 'part'>) {
  const cats = categoriesForPart(w.part);
  if (!cats.length) return !s.categories?.length; // «телефон на разбор» и т. п. — только поставщикам без ограничений
  if (s.categories?.length && !s.categories.some((c) => cats.includes(c))) return false;
  if (s.brands?.length && !s.brands.includes(w.brand)) return false;
  return true;
}

/** WhatsApp-поставщики, которым уйдёт заявка: свой город первым, без повторов, не больше WA_PER_SUPPLIER_DAY в сутки. */
export async function waRecipients(w: WantedForNotify): Promise<WaSupplier[]> {
  if (!waEnabled()) return [];
  const { data, error } = await db().from('wa_suppliers').select('*').eq('status', 'active').eq('opted_out', false).limit(500);
  if (error) {
    console.error('wa recipients', error.message);
    return [];
  }
  let list = ((data ?? []) as WaSupplier[]).filter((s) => waSupplierFits(s, w));
  if (!list.length) return [];

  const ids = list.map((s) => s.id);
  const [{ data: done }, { data: recent }] = await Promise.all([
    db().from('wa_dispatches').select('wa_supplier_id').eq('request_id', w.id),
    db().from('wa_dispatches').select('wa_supplier_id').in('wa_supplier_id', ids).gt('created_at', new Date(Date.now() - DAY).toISOString()).limit(5000),
  ]);
  const doneIds = new Set((done ?? []).map((d: any) => String(d.wa_supplier_id)));
  const perDay = new Map<string, number>();
  for (const d of (recent ?? []) as any[]) perDay.set(String(d.wa_supplier_id), (perDay.get(String(d.wa_supplier_id)) ?? 0) + 1);
  list = list.filter((s) => !doneIds.has(s.id) && (perDay.get(s.id) ?? 0) < WA_PER_SUPPLIER_DAY);

  const rank = (s: WaSupplier) => {
    const city = !w.city || s.city === w.city ? 0 : !s.city ? 1 : 2;
    return city * 10 + (inWindow(s.last_inbound_at) ? 0 : 1); // в окне — бесплатно и быстрее
  };
  return list.sort((a, b) => rank(a) - rank(b) || b.reply_count - a.reply_count).slice(0, WA_MAX_PER_REQUEST);
}

// ---------- Текст заявки ----------

export const requestTitle = (w: Pick<WantedForNotify, 'part' | 'model'>) => listingTitle(w.part, w.model);

/** Вторая строка заявки: город, бюджет, качество (одной строкой — так же уходит в шаблон). */
export function requestDetails(w: Pick<WantedForNotify, 'city' | 'budget' | 'quality' | 'note'>) {
  const parts = [
    w.city ? `📍 ${w.city}` : '📍 Весь Казахстан',
    w.budget ? `бюджет до ${Number(w.budget).toLocaleString('ru-RU')} ₸` : '',
    w.quality ? `качество: ${w.quality}` : 'любое качество',
  ].filter(Boolean);
  let line = parts.join(' · ');
  if (w.note) line += ` · «${w.note.replace(/\s+/g, ' ').trim().slice(0, 150)}»`;
  return line;
}

export const HOW_TO_REPLY = 'Есть в наличии? Ответьте на это сообщение ценой — например «есть, 55000 оригинал» или «нет».';
const STOP_LINE = 'Чтобы больше не получать запросы, ответьте СТОП.';

export function requestText(w: WantedForNotify, code: string) {
  return `🔎 Запрос от мастера TauAppAll №${code}\n${requestTitle(w)}\n${requestDetails(w)}\n\n${HOW_TO_REPLY}\n${STOP_LINE}`;
}

/** Подстановки для шаблона Meta: {{1}} — номер, {{2}} — деталь и модель, {{3}} — город, бюджет, качество. */
export const requestTemplateParams = (w: WantedForNotify, code: string) => [code, requestTitle(w), requestDetails(w)];

/** Короткий код заявки (№A1B2) — по нему понимаем, на какую заявку отвечает поставщик. */
async function requestCode(requestId: string, supplierId: string): Promise<string> {
  const hex = requestId.replace(/-/g, '').toUpperCase();
  for (const len of [4, 6, 8]) {
    const code = hex.slice(0, len);
    const { data } = await db()
      .from('wa_dispatches')
      .select('request_id')
      .eq('wa_supplier_id', supplierId)
      .eq('code', code)
      .neq('request_id', requestId)
      .gt('created_at', new Date(Date.now() - 10 * DAY).toISOString())
      .limit(1);
    if (!data?.length) return code;
  }
  return hex.slice(0, 8);
}

// ---------- Отправка ----------

async function logOut(sup: WaSupplier, requestId: string | null, kind: string, text: string, r: WaResult) {
  await db()
    .from('wa_messages')
    .insert({
      wa_supplier_id: sup.id,
      phone: sup.phone,
      request_id: requestId,
      direction: 'out',
      kind,
      wa_id: r.ok && r.id ? r.id : null,
      text,
      status: r.ok ? 'sent' : 'failed',
      error: r.ok ? null : `${r.error}${r.hint ? `\n${r.hint}` : ''}`.slice(0, 1000),
    })
    .then(({ error }) => error && console.error('wa_messages out', error.message));
}

/** Текст — если поставщик писал боту в последние 24 часа, иначе шаблон (или текст наудачу, если шаблона нет). */
async function sendToSupplier(sup: WaSupplier, text: string, params: string[]) {
  if (inWindow(sup.last_inbound_at) || !waTemplate()) return { r: await waSendText(sup.phone, text), kind: 'text' };
  return { r: await waSendTemplate(sup.phone, waTemplate(), waTemplateLang(), params), kind: 'template' };
}

export type DispatchReport = { sent: number; failed: number; items: { company: string; phone: string; ok: boolean; via: string; error?: string }[] };

/** Разослать заявку WhatsApp-поставщикам. Вызывается в after() после создания заявки или из админки. */
export async function dispatchWantedToWhatsApp(w: WantedForNotify, list?: WaSupplier[]): Promise<DispatchReport> {
  const report: DispatchReport = { sent: 0, failed: 0, items: [] };
  if (!waEnabled()) return report;
  const recipients = list ?? (await waRecipients(w));
  for (const sup of recipients) {
    const code = await requestCode(w.id, sup.id);
    const text = requestText(w, code);
    const { r, kind } = await sendToSupplier(sup, text, requestTemplateParams(w, code));
    const { error } = await db().from('wa_dispatches').upsert(
      {
        request_id: w.id,
        wa_supplier_id: sup.id,
        code,
        wa_id: r.ok ? r.id || null : null,
        status: r.ok ? 'sent' : 'failed',
        error: r.ok ? null : `${r.error}${r.hint ? `\n${r.hint}` : ''}`.slice(0, 1000),
        updated_at: now(),
      },
      { onConflict: 'request_id,wa_supplier_id' },
    );
    if (error) console.error('wa_dispatches', error.message);
    await logOut(sup, w.id, kind, text, r);
    if (r.ok) {
      report.sent++;
      await db().from('wa_suppliers').update({ last_sent_at: now(), sent_count: sup.sent_count + 1, updated_at: now() }).eq('id', sup.id);
    } else report.failed++;
    report.items.push({ company: sup.company, phone: sup.phone, ok: r.ok, via: kind, error: r.ok ? undefined : `${r.error}${r.hint ? ` (${r.hint})` : ''}` });
    await sleep(80);
  }
  return report;
}

/** Заявка из базы в виде, который нужен для рассылки (для админки: «отправить заявку поставщикам сейчас»). */
export async function loadRequestForDispatch(id: string): Promise<WantedForNotify | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db().from('wanted_requests').select(REQUEST_COLS).eq('id', id).maybeSingle();
  if (!data) return null;
  const r = data as RequestRow;
  return { id: r.id, user_id: Number(r.user_id), brand: r.brand, model: r.model, part: r.part, quality: r.quality, budget: r.budget, city: r.city, note: r.note };
}

// ---------- Разбор ответа поставщика ----------

export type ParsedReply = {
  intent: 'offer' | 'decline' | 'stop' | 'question' | 'other';
  price: number | null;
  quality: string | null;
  condition: string | null;
  in_stock: boolean | null;
  note: string | null;
  request_code: string | null;
  by: 'ai' | 'rules';
};

// В JS \b не работает с кириллицей — границы слов задаём явно
const L = '[a-zа-яё]';
const word = (alts: string) => new RegExp(`(?<!${L})(?:${alts})(?!${L})`, 'i');
const QUALITY_WORDS: [RegExp, string][] = [
  [/перекле|(?<![a-zа-яё])реф(?![a-zа-яё])|refurb|восстан\S* ориг|ориг\S* перекле/i, 'Оригинал (переклей)'],
  [word('ориг\\S*|orig|original|oem'), 'Оригинал'],
  [/(копия|копи[яи]|copy)\s*(выс|хор|премиум|aaa)|(?<![a-zа-яё])(aaa|incell|in-cell|hd\+?|premium|премиум|люкс)(?![a-zа-яё])|хорош\S* копи/i, 'Копия высокого качества'],
  [word('копия|копи[яи]|copy|китай\\S*|реплика'), 'Копия'],
];
const CONDITION_WORDS: [RegExp, string][] = [
  [word('б\\/?у|бу|снят\\S*|с разбора|разбор'), 'Б/у'],
  [/восстановлен/i, 'Восстановленный'],
  [word('нов\\S*|new'), 'Новый'],
];

/** Первое число в тексте как цена в тенге: «55к» → 55000, «55 000» → 55000, «55.000» → 55000. */
export function priceFromText(text: string): number | null {
  // «55000тг» → «55000 »; суффикс «к»/«тыс» только если за ним не идёт слово («55000 копия» — не 55 млн)
  const t = text.replace(/(тенге|тнг|тг|₸|руб\.?|р\.)/gi, ' ');
  const re = /(\d{1,3}(?:[ .]\d{3})+|\d+(?:[.,]\d+)?)(?:\s*(к|k|тыс\.?|тр))?(?![a-zа-яё\d])/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    let num = Number(m[1].replace(/ /g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (m[2]) num *= 1000;
    num = Math.round(num);
    if (num >= 300 && num <= 10_000_000) return num;
  }
  return null;
}

export const isStopText = (t: string) => /^\s*(стоп|stop|отпис\S*|не пишите|удалите меня|хватит)(?![a-zа-яё])/i.test(t);
export const isStartText = (t: string) => /^\s*(старт|start|да|включ\S*|пишите|присылайте|ок|ok)(?![a-zа-яё])/i.test(t);

/** Разбор без ИИ: по словам и числам. */
export function parseReplyByRules(text: string): ParsedReply {
  const t = text.trim();
  const code = /(?:№|#|no\.?|номер)\s*([0-9a-f]{4,8})\b/i.exec(t)?.[1]?.toUpperCase() ?? null;
  const price = priceFromText(t.replace(/(?:№|#)\s*[0-9a-f]{4,8}/gi, ''));
  const quality = QUALITY_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
  const condition = CONDITION_WORDS.find(([re]) => re.test(t))?.[1] ?? null;
  const declined = word('нет|нету|неа|не бывает|не возим|не занимаемся|закончил\\S*|не будет|нет в наличии|нет такого|нету такого').test(t);
  const inStock = /под заказ|привез\S*|через \d|закаж\S*|будет через|ожида\S*/i.test(t) ? false : word('есть|в наличии|имеется|имеем|наличие').test(t) ? true : null;
  let intent: ParsedReply['intent'] = 'other';
  if (isStopText(t)) intent = 'stop';
  else if (price !== null) intent = 'offer';
  else if (declined) intent = 'decline';
  else if (/\?/.test(t) || /какой|какое|сколько|какого|цвет/i.test(t)) intent = 'question';
  return { intent, price, quality, condition, in_stock: inStock, note: null, request_code: code, by: 'rules' };
}

const PARSE_TOOL = {
  name: 'supplier_reply',
  description: 'Structured meaning of a phone-parts supplier reply',
  input_schema: {
    type: 'object',
    properties: {
      intent: { type: 'string', enum: ['offer', 'decline', 'stop', 'question', 'other'] },
      price: { type: 'integer', description: 'price in tenge for the requested part, full number (55к → 55000); omit if none' },
      quality: { type: 'string', enum: ['', ...QUALITIES] },
      condition: { type: 'string', enum: ['', ...CONDITIONS] },
      in_stock: { type: 'boolean', description: 'true — available now; false — on order / will bring later; omit if unclear' },
      note: { type: 'string', description: 'short extra info in Russian (other variants and prices, delivery time, warranty, conditions), ≤150 chars; empty if none' },
      request_code: { type: 'string', description: 'request number mentioned in the message, like A1B2; empty if none' },
    },
    required: ['intent', 'quality', 'condition', 'note', 'request_code'],
  },
};

/** Разбор ответа через Claude Haiku (ключ ANTHROPIC_API_KEY). Если ключа нет или ИИ не ответил — по правилам. */
export async function parseSupplierReply(text: string, r: Pick<RequestRow, 'part' | 'model' | 'quality' | 'budget'>): Promise<ParsedReply> {
  const rules = parseReplyByRules(text);
  if (rules.intent === 'stop') return rules;
  const key = (process.env.ANTHROPIC_API_KEY || '').trim();
  if (!key) return rules;
  const workspace = (process.env.ANTHROPIC_WORKSPACE_ID || '').trim();
  const model = (process.env.WA_PARSE_MODEL || process.env.PANIC_PHOTO_MODEL || 'claude-haiku-5-5').trim();

  const prompt =
    `A phone-parts supplier in Kazakhstan replied on WhatsApp to a bot's request. Replies are informal Russian (sometimes Kazakh), with typos and abbreviations.\n` +
    `The request: "${requestTitle(r)}"${r.quality ? `, requested quality: ${r.quality}` : ', any quality'}${r.budget ? `, budget up to ${r.budget} ₸` : ''}.\n` +
    `Prices are in tenge: "55к", "55 000", "55000тг", "55.000" all mean 55000; "1.5к" means 1500.\n` +
    `intent: offer — has it (now or on order) and names a price; decline — does not have it / will not supply ("нет", "не бывает", "закончились"); ` +
    `stop — asks to stop receiving requests; question — asks something back (which quality, color, how many); other — greetings, thanks, unrelated.\n` +
    `If a message has several prices for different qualities, choose the one matching the requested quality (or the cheapest when any quality is fine) and list the rest in note.\n` +
    `quality words: ориг/оригинал/orig/OEM → "Оригинал"; переклей/реф/refurbished → "Оригинал (переклей)"; хорошая копия/AAA/incell/OLED копия/HD/премиум → "Копия высокого качества"; копия/китай/реплика → "Копия"; not mentioned → "".\n` +
    `condition: новый → "Новый"; бу/б/у/снятый → "Б/у"; восстановленный → "Восстановленный"; not mentioned → "".\n` +
    `Do not invent anything that is not in the message.\n\nMessage:\n"""${text.slice(0, 1500)}"""`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(25_000),
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      ...(workspace ? { 'anthropic-workspace-id': workspace } : {}),
    },
    body: JSON.stringify({
      model,
      max_tokens: 400,
      tools: [PARSE_TOOL],
      tool_choice: { type: 'tool', name: 'supplier_reply' },
      messages: [{ role: 'user', content: prompt }],
    }),
  }).catch((e) => {
    console.error('wa parse fetch', e);
    return null;
  });
  if (!res) return rules;
  const json: any = await res.json().catch(() => null);
  if (!res.ok) {
    console.error('wa parse error', res.status, json?.error?.message);
    return rules;
  }
  const input = (json?.content ?? []).find((c: any) => c.type === 'tool_use')?.input;
  if (!input || !['offer', 'decline', 'stop', 'question', 'other'].includes(input.intent)) return rules;
  const price = Number.isFinite(Number(input.price)) && Number(input.price) > 0 ? Math.round(Number(input.price)) : null;
  const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
  return {
    intent: input.intent === 'offer' && !price ? (rules.price ? 'offer' : 'question') : input.intent,
    price: price ?? (input.intent === 'offer' ? rules.price : null),
    quality: QUALITIES.includes(input.quality) ? input.quality : rules.quality,
    condition: CONDITIONS.includes(input.condition) ? input.condition : rules.condition,
    in_stock: typeof input.in_stock === 'boolean' ? input.in_stock : rules.in_stock,
    note: str(input.note, 200),
    request_code: str(input.request_code, 8)?.toUpperCase() ?? rules.request_code,
    by: 'ai',
  };
}

// ---------- Входящие сообщения ----------

type Dispatch = { request_id: string; code: string; wa_id: string | null; status: string };

async function supplierByPhone(phone: string): Promise<WaSupplier | null> {
  const { data, error } = await db().from('wa_suppliers').select('*').eq('phone', phone).maybeSingle();
  if (error) console.error('wa supplier by phone', error.message);
  return (data as WaSupplier | null) ?? null;
}

async function loadRequest(id: string): Promise<RequestRow | null> {
  const { data } = await db().from('wanted_requests').select(REQUEST_COLS).eq('id', id).maybeSingle();
  return (data as RequestRow | null) ?? null;
}

/** На какую заявку отвечает поставщик: ответ на конкретное сообщение → код в тексте → последняя открытая заявка. */
async function findDispatch(sup: WaSupplier, m: WaInbound, code: string | null): Promise<Dispatch | null> {
  const cols = 'request_id,code,wa_id,status';
  if (m.replyTo) {
    const { data } = await db().from('wa_dispatches').select(cols).eq('wa_supplier_id', sup.id).eq('wa_id', m.replyTo).maybeSingle();
    if (data) return data as Dispatch;
    // ответил на подтверждение бота («✅ Передал мастеру…») — оно тоже привязано к заявке
    const { data: msg } = await db().from('wa_messages').select('request_id').eq('wa_id', m.replyTo).not('request_id', 'is', null).maybeSingle();
    if (msg?.request_id) {
      const { data: d } = await db().from('wa_dispatches').select(cols).eq('wa_supplier_id', sup.id).eq('request_id', msg.request_id).maybeSingle();
      if (d) return d as Dispatch;
    }
  }
  if (code) {
    const { data } = await db()
      .from('wa_dispatches')
      .select(cols)
      .eq('wa_supplier_id', sup.id)
      .ilike('code', `${code}%`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (data) return data as Dispatch;
  }
  const { data } = await db()
    .from('wa_dispatches')
    .select(`${cols},request:wanted_requests!inner(status,expires_at)`)
    .eq('wa_supplier_id', sup.id)
    .in('status', ['sent', 'offered'])
    .eq('request.status', 'open')
    .gt('request.expires_at', now())
    .gt('created_at', new Date(Date.now() - 4 * DAY).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Dispatch | null) ?? null;
}

async function reply(sup: WaSupplier, text: string, requestId: string | null, kind: string, replyTo?: string | null) {
  const r = await waSendText(sup.phone, text, replyTo);
  await logOut(sup, requestId, kind, text, r);
  return r;
}

/** Сколько сообщений такого вида бот уже отправил этому номеру за период (чтобы не спамить ответами). */
async function sentRecently(phone: string, kind: string, ms: number) {
  const { count } = await db()
    .from('wa_messages')
    .select('id', { count: 'exact', head: true })
    .eq('phone', phone)
    .eq('direction', 'out')
    .eq('kind', kind)
    .gt('created_at', new Date(Date.now() - ms).toISOString());
  return count ?? 0;
}

/** Написал незнакомый номер: один раз в сутки — кто мы и как подключиться, админам — уведомление. */
async function onUnknownNumber(m: WaInbound, msgId: number) {
  await db().from('wa_messages').update({ status: 'unknown' }).eq('id', msgId);
  if ((await sentRecently(m.from, 'intro', DAY)) > 0) return;
  const text =
    'Здравствуйте! Это бот TauAppAll — площадки мастеров по ремонту телефонов (tauappall.kz).\n\n' +
    'Если вы поставщик запчастей и хотите бесплатно получать запросы мастеров («ищу дисплей iPhone 15 Pro Max»), ' +
    'напишите сюда название компании и город — администратор подключит вас.';
  const r = await waSendText(m.from, text, m.waId);
  await db().from('wa_messages').insert({ phone: m.from, direction: 'out', kind: 'intro', wa_id: r.ok ? r.id || null : null, text, status: r.ok ? 'sent' : 'failed', error: r.ok ? null : r.error });
  const app = env.appUrl();
  await notifyAdmins(
    `💬 <b>В WhatsApp написал незнакомый номер</b>\n+${esc(m.from)}${m.name ? ` (${esc(m.name)})` : ''}:\n«${esc(m.text.slice(0, 300))}»\n\nДобавить его как поставщика: Админ-панель → WhatsApp.`,
    app ? appButton('Открыть WhatsApp-поставщиков', '/admin?tab=whatsapp') : {},
  );
}

/** Предложение из ответа поставщика → wanted_offers → мастеру в Telegram, поставщику — подтверждение. */
async function saveOffer(sup: WaSupplier, r: RequestRow, d: Dispatch, p: ParsedReply, m: WaInbound) {
  const noteParts = [p.note, p.in_stock === false ? 'под заказ' : ''].filter(Boolean);
  const fields = { price: p.price!, quality: p.quality, condition: p.condition, note: noteParts.join(' · ').slice(0, 300) || null };
  const { data: old, error: oErr } = await db().from('wanted_offers').select('id,price').eq('request_id', r.id).eq('wa_supplier_id', sup.id).maybeSingle();
  if (oErr) console.error('wa offer load', oErr.message);
  if (old) {
    const { error } = await db().from('wanted_offers').update({ ...fields, updated_at: now() }).eq('id', old.id);
    if (error) console.error('wa offer update', error.message);
  } else {
    const { error } = await db().from('wanted_offers').insert({ request_id: r.id, seller_id: null, wa_supplier_id: sup.id, ...fields, photos: [] });
    if (error) {
      console.error('wa offer insert', error.message);
      await reply(sup, 'Не получилось сохранить предложение — попробуйте ещё раз через минуту.', r.id, 'ack', m.waId);
      return;
    }
  }
  await db().from('wa_dispatches').update({ status: 'offered', updated_at: now() }).eq('request_id', r.id).eq('wa_supplier_id', sup.id);

  const priceChanged = old && Number(old.price) !== fields.price;
  if (!old || priceChanged) {
    const { data: fresh } = await db().from('wanted_requests').select('offers').eq('id', r.id).maybeSingle();
    const total = Number(fresh?.offers ?? r.offers + (old ? 0 : 1));
    await notify(
      Number(r.user_id),
      `${old ? '✏️ <b>Поставщик изменил цену</b>' : '💰 <b>Новое предложение по вашему запросу</b>'}\n\n` +
        `Ищу: <b>${esc(requestTitle(r))}</b>\n${esc(offerLine(fields))}${fields.note ? ` · ${esc(fields.note)}` : ''}\n` +
        `От: 🏪 ${esc(sup.company)}${sup.city ? `, ${esc(sup.city)}` : ''} (WhatsApp)\n\nВсего предложений: ${total}`,
      appButton('Открыть предложения', `/wanted/${r.id}?back=/wanted`),
    );
  }
  await reply(
    sup,
    `✅ Передал мастеру: ${offerLine(fields)}${fields.note ? ` · ${fields.note}` : ''}\n(запрос №${d.code} — ${requestTitle(r)})\n\nЕсли мастер выберет ваше предложение, он напишет вам сюда.`,
    r.id,
    'ack',
    m.waId,
  );
}

/** Обработать сообщение поставщика из вебхука. Повторный вебхук с тем же сообщением — пропускаем. */
export async function handleInbound(m: WaInbound) {
  const { data: ins, error } = await db()
    .from('wa_messages')
    .insert({ phone: m.from, direction: 'in', kind: m.type || 'text', wa_id: m.waId, reply_to: m.replyTo, text: m.text, status: 'received' })
    .select('id')
    .single();
  if (error) {
    if (error.code !== '23505') console.error('wa_messages in', error.message);
    return;
  }
  const msgId = Number(ins!.id);
  const sup = await supplierByPhone(m.from);
  if (!sup) return onUnknownNumber(m, msgId);

  await Promise.all([
    db().from('wa_messages').update({ wa_supplier_id: sup.id }).eq('id', msgId),
    db().from('wa_suppliers').update({ last_inbound_at: now(), reply_count: sup.reply_count + 1, updated_at: now() }).eq('id', sup.id),
  ]);
  sup.last_inbound_at = now();
  waMarkRead(m.waId).catch(() => null);
  const done = (status: string, extra: Record<string, unknown> = {}) => db().from('wa_messages').update({ status, updated_at: now(), ...extra }).eq('id', msgId);

  const t = m.text.trim();
  if (isStopText(t)) {
    await db().from('wa_suppliers').update({ opted_out: true, updated_at: now() }).eq('id', sup.id);
    await reply(sup, '🔕 Хорошо, больше не присылаем запросы. Чтобы включить снова — напишите «Старт».', null, 'ack', m.waId);
    await done('handled');
    return;
  }
  if (sup.opted_out) {
    if (isStartText(t)) {
      await db().from('wa_suppliers').update({ opted_out: false, updated_at: now() }).eq('id', sup.id);
      await reply(sup, '✅ Снова присылаем запросы мастеров. Спасибо!', null, 'ack', m.waId);
    }
    await done('handled');
    return;
  }
  if (sup.status !== 'active') {
    await done('handled');
    return;
  }

  const codeInText = /(?:№|#|no\.?|номер)\s*([0-9a-f]{4,8})\b/i.exec(t)?.[1]?.toUpperCase() ?? null;
  let d = await findDispatch(sup, m, codeInText);
  let r = d ? await loadRequest(d.request_id) : null;
  if (!d || !r) {
    // Заявок нет — на приветствие отвечаем один раз в сутки, остальное просто записываем
    if (t && t.length < 200 && (await sentRecently(sup.phone, 'hello', DAY)) === 0) {
      await reply(sup, 'Здравствуйте! Это бот TauAppAll. Когда мастер будет искать запчасть по вашему профилю, я пришлю запрос — ответьте ценой.', null, 'hello', m.waId);
    }
    await done('handled');
    return;
  }

  const p = await parseSupplierReply(t, r);
  // ИИ нашёл в тексте номер другой заявки
  if (p.request_code && p.request_code !== d.code && !d.code.startsWith(p.request_code)) {
    const other = await findDispatch(sup, { ...m, replyTo: null }, p.request_code);
    const otherReq = other ? await loadRequest(other.request_id) : null;
    if (other && otherReq) {
      d = other;
      r = otherReq;
    }
  }
  await done('handled', { request_id: r.id, parsed: p });

  if (p.intent === 'stop') {
    await db().from('wa_suppliers').update({ opted_out: true, updated_at: now() }).eq('id', sup.id);
    await reply(sup, '🔕 Хорошо, больше не присылаем запросы. Чтобы включить снова — напишите «Старт».', null, 'ack', m.waId);
    return;
  }
  if (!isActive(r)) {
    if ((await sentRecently(sup.phone, 'closed', 3600_000)) === 0) {
      await reply(sup, `Запрос №${d.code} (${requestTitle(r)}) уже закрыт — мастер нашёл деталь или срок вышел. Спасибо!`, r.id, 'closed', m.waId);
    }
    return;
  }
  if (p.intent === 'offer' && p.price) {
    await saveOffer(sup, r, d, p, m);
    return;
  }
  if (p.intent === 'decline') {
    await db().from('wa_dispatches').update({ status: 'declined', updated_at: now() }).eq('request_id', r.id).eq('wa_supplier_id', sup.id);
    await reply(sup, 'Понял, спасибо 👍', r.id, 'ack', m.waId);
    return;
  }
  // Вопрос или непонятный текст — один раз на заявку подсказываем, как ответить
  const { count } = await db()
    .from('wa_messages')
    .select('id', { count: 'exact', head: true })
    .eq('wa_supplier_id', sup.id)
    .eq('request_id', r.id)
    .eq('direction', 'out')
    .eq('kind', 'ask');
  if (!count) {
    await reply(
      sup,
      `Это автоматический бот: вопрос мастеру передать не могу, но цену — да. Напишите, например: «есть, 55000 оригинал» или «нет».\n(запрос №${d.code} — ${requestTitle(r)}${r.quality ? `, качество: ${r.quality}` : ''})`,
      r.id,
      'ask',
      m.waId,
    );
  }
}

/** Статус доставки из вебхука: sent / delivered / read / failed. */
export async function handleStatus(s: WaStatus) {
  if (!s.waId || !s.status) return;
  const patch: Record<string, unknown> = { status: s.status, updated_at: now() };
  if (s.error) patch.error = s.error;
  const { data } = await db().from('wa_messages').update(patch).eq('wa_id', s.waId).select('request_id,wa_supplier_id').maybeSingle();
  if (s.status === 'failed' && data?.request_id && data?.wa_supplier_id) {
    await db()
      .from('wa_dispatches')
      .update({ status: 'failed', error: s.error, updated_at: now() })
      .eq('request_id', data.request_id)
      .eq('wa_supplier_id', data.wa_supplier_id)
      .eq('status', 'sent');
  }
}

// ---------- Мастер выбрал предложение ----------

/** Сообщить поставщику в WhatsApp, что мастер выбрал его предложение (только если окно 24 ч ещё открыто). */
export async function notifyOfferChosen(sup: WaSupplier, r: Pick<RequestRow, 'id' | 'part' | 'model'>, offer: { price: number; quality?: string | null; condition?: string | null }, masterName: string) {
  if (!waEnabled() || !inWindow(sup.last_inbound_at)) return;
  const { data: d } = await db().from('wa_dispatches').select('code').eq('request_id', r.id).eq('wa_supplier_id', sup.id).maybeSingle();
  const text =
    `🙋 Мастер ${masterName} выбрал ваше предложение${d?.code ? ` по запросу №${d.code}` : ''}: ${requestTitle(r)} — ${offerLine(offer)}.\n\n` +
    'Он напишет вам сюда, в WhatsApp.';
  const res = await waSendText(sup.phone, text);
  await logOut(sup, r.id, 'chosen', text, res);
}
