import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, tgApi, esc, env, ownPhotos } from '@/lib/server';
import { CITIES } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Рассылка по боту (только админ).
 * Отправляем пачками по 25 сообщений: приложение админа вызывает этот адрес снова и снова,
 * пока не придёт done: true. Так не упираемся ни в лимит Telegram (~30 сообщений в секунду),
 * ни в лимит времени работы сервера на Vercel.
 */
type Segment = 'all' | 'city' | 'no_listings' | 'suppliers' | 'inactive' | 'no_city' | 'test';
const SEGMENTS: Segment[] = ['all', 'city', 'no_listings', 'suppliers', 'inactive', 'no_city', 'test'];
// «Не заходили» — последний вход раньше этого срока (возврат неактивных)
const INACTIVE_DAYS = 7;
const BATCH = 25;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function parseSegment(v: unknown, city: unknown): { segment: Segment; city: string } {
  const segment = SEGMENTS.includes(v as Segment) ? (v as Segment) : null;
  if (!segment) throw new HttpError(400, 'Выберите, кому отправить');
  const c = typeof city === 'string' ? city : '';
  if (segment === 'city' && !CITIES.includes(c)) throw new HttpError(400, 'Выберите город');
  return { segment, city: c };
}

/** Базовый запрос: не заблокированные и не отписавшиеся. */
function usersQuery(segment: Segment, city: string, count = false) {
  let q = db()
    .from('users')
    .select('id', count ? { count: 'exact', head: true } : undefined)
    .eq('blocked', false)
    .eq('broadcast_off', false);
  if (segment === 'city') q = q.eq('city', city);
  if (segment === 'inactive') q = q.lt('last_seen', new Date(Date.now() - INACTIVE_DAYS * 86400_000).toISOString());
  if (segment === 'no_city') q = q.is('city', null);
  return q;
}

async function approvedSupplierOwners(): Promise<number[]> {
  const { data, error } = await db().from('suppliers').select('owner_id').eq('status', 'approved').limit(10000);
  dbErr(error);
  return (data ?? []).map((r: any) => Number(r.owner_id));
}

/** Кто из этих мастеров уже выставлял объявления. Supabase отдаёт не больше 1000 строк — спрашиваем порциями по 50 мастеров. */
async function sellerIdsAmong(ids: number[]): Promise<Set<number>> {
  const out = new Set<number>();
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const { data, error } = await db().from('listings').select('seller_id').in('seller_id', part).limit(1000);
    dbErr(error);
    (data ?? []).forEach((r: any) => out.add(Number(r.seller_id)));
  }
  return out;
}

// Сколько человек получит рассылку
export const GET = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const sp = req.nextUrl.searchParams;
  const { segment, city } = parseSegment(sp.get('segment'), sp.get('city'));
  if (segment === 'test') return { count: 1, adminId: admin.id };

  if (segment === 'suppliers') {
    const owners = await approvedSupplierOwners();
    if (!owners.length) return { count: 0 };
    const { count, error } = await usersQuery('all', '', true).in('id', owners);
    dbErr(error);
    return { count: count ?? 0 };
  }

  if (segment === 'no_listings') {
    // Supabase отдаёт не больше 1000 строк за раз — идём по мастерам порциями
    let total = 0;
    let after = 0;
    for (;;) {
      const { data, error } = await usersQuery('all', '').gt('id', after).order('id').limit(1000);
      dbErr(error);
      const ids = (data ?? []).map((r: any) => Number(r.id));
      if (!ids.length) break;
      const sellers = await sellerIdsAmong(ids);
      total += ids.filter((id) => !sellers.has(id)).length;
      after = ids[ids.length - 1];
      if (ids.length < 1000) break;
    }
    return { count: total };
  }

  const { count, error } = await usersQuery(segment, city, true);
  dbErr(error);
  return { count: count ?? 0 };
});

/** Текст рассылки: экранируем HTML, **жирный** → <b>жирный</b>. */
function format(text: string) {
  return esc(text).replace(/\*\*([^*\n]{1,200})\*\*/g, '<b>$1</b>');
}

// Отправить следующую пачку
export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const { segment, city } = parseSegment(b.segment, b.city);

  const raw = typeof b.text === 'string' ? b.text.trim() : '';
  const photo = ownPhotos(b.photo ? [b.photo] : [], admin.id, 1)[0] || null;
  const limit = photo ? 1000 : 3800;
  if (!raw) throw new HttpError(400, 'Напишите текст рассылки');
  if (raw.length > limit) throw new HttpError(400, `Текст длиннее ${limit} символов${photo ? ' (с фото Telegram разрешает до 1024)' : ''}`);
  const after = Number.isFinite(Number(b.after)) ? Number(b.after) : 0;

  // Кнопка-ссылка (например, на Telegram-канал). Только https-адреса.
  const linkUrl = typeof b.link?.url === 'string' ? b.link.url.trim() : '';
  const linkText = typeof b.link?.text === 'string' ? b.link.text.trim().slice(0, 40) : '';
  if (linkUrl && !/^https:\/\/[^\s<>"']{3,200}$/.test(linkUrl)) throw new HttpError(400, 'Ссылка для кнопки должна начинаться с https://');
  if (linkUrl && !linkText) throw new HttpError(400, 'Напишите текст кнопки-ссылки');

  // Кому отправляем в этой пачке
  let recipients: number[] = [];
  let lastScanned = after;
  let done = false;

  if (segment === 'test') {
    recipients = [admin.id];
    done = true;
  } else if (segment === 'suppliers') {
    const owners = await approvedSupplierOwners();
    const { data, error } = await usersQuery('all', '').in('id', owners.length ? owners : [0]).gt('id', after).order('id').limit(BATCH);
    dbErr(error);
    recipients = (data ?? []).map((r: any) => Number(r.id));
    lastScanned = recipients.length ? recipients[recipients.length - 1] : after;
    done = recipients.length < BATCH;
  } else if (segment === 'no_listings') {
    const SCAN = 100;
    const { data, error } = await usersQuery('all', '').gt('id', after).order('id').limit(SCAN);
    dbErr(error);
    const ids = (data ?? []).map((r: any) => Number(r.id));
    const sellers = await sellerIdsAmong(ids);
    for (const id of ids) {
      lastScanned = id;
      if (!sellers.has(id)) recipients.push(id);
      if (recipients.length >= BATCH) break;
    }
    done = ids.length < SCAN && lastScanned === (ids[ids.length - 1] ?? after);
  } else {
    const { data, error } = await usersQuery(segment, city).gt('id', after).order('id').limit(BATCH);
    dbErr(error);
    recipients = (data ?? []).map((r: any) => Number(r.id));
    lastScanned = recipients.length ? recipients[recipients.length - 1] : after;
    done = recipients.length < BATCH;
  }

  const app = env.appUrl();
  const keyboard: any[] = [];
  if (linkUrl) keyboard.push([{ text: linkText, url: linkUrl }]);
  if (b.button !== false && app) keyboard.push([{ text: '🔧 Открыть TauAppAll', web_app: { url: app } }]);
  keyboard.push([{ text: '🔕 Отписаться от рассылок', callback_data: 'unsub' }]);
  const html = format(raw);

  let sent = 0;
  let blocked = 0;
  let failed = 0;
  let next = lastScanned;

  for (let i = 0; i < recipients.length; i++) {
    const chatId = recipients[i];
    const payload = photo
      ? { chat_id: chatId, photo, caption: html, parse_mode: 'HTML', reply_markup: { inline_keyboard: keyboard } }
      : { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: keyboard } };
    let r: any = await tgApi(photo ? 'sendPhoto' : 'sendMessage', payload).catch(() => null);

    // Telegram попросил подождать
    if (r?.error_code === 429) {
      const wait = Number(r.parameters?.retry_after || 1);
      if (wait <= 3) {
        await sleep(wait * 1000 + 200);
        r = await tgApi(photo ? 'sendPhoto' : 'sendMessage', payload).catch(() => null);
      }
      if (r?.error_code === 429) {
        // Остановимся и продолжим с этого же человека после паузы
        next = i > 0 ? recipients[i - 1] : after;
        return { sent, blocked, failed, next, done: false, retryAfter: Number(r.parameters?.retry_after || 5) };
      }
    }

    if (r?.ok) sent++;
    else if (r?.error_code === 403) blocked++; // заблокировал бота или не запускал его
    else {
      failed++;
      // Ошибка в самом тексте (например, неверное оформление) — нет смысла слать остальным
      if (r?.error_code === 400 && /parse|entities|caption|text is too long|wrong file|photo/i.test(r?.description || '')) {
        throw new HttpError(400, `Telegram не принял сообщение: ${r.description}`);
      }
    }
    await sleep(45);
  }

  return { sent, blocked, failed, next, done };
});
