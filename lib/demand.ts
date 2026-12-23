// «Что ищут, но не находят»: записываем, что ищут мастера и сколько нашлось у поставщиков,
// и раз в неделю рассказываем поставщикам о спросе, который никто не закрывает. Только сервер.
import { db, dbErr, tgApi, env, esc } from './server';

export type DemandSource = 'parts' | 'repair';
export type DemandItem = { source: DemandSource; key: string; label: string; users: number; cities: string[]; last_day: string };

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Запрос в одном виде: «iPhone 14 Pro Max · Задняя крышка». Пусто — записывать нечего. */
export function demandLabel(parts: (string | null | undefined)[]): string {
  return parts.map(clean).filter(Boolean).join(' · ').slice(0, 120);
}

const keyOf = (label: string) => label.toLowerCase().replace(/ё/g, 'е');

/**
 * Запись в журнал. Ошибки не мешают поиску: если таблицы ещё нет (не выполнен supabase/demand.sql) —
 * просто ничего не пишем. Один мастер + один запрос + один день = одна строка.
 */
export async function logSearch(e: { userId: number; source: DemandSource; label: string; city: string | null; found: number }) {
  if (!e.label || e.label.length < 3) return;
  try {
    const { error } = await db()
      .from('search_log')
      .upsert(
        { user_id: e.userId, source: e.source, key: keyOf(e.label), label: e.label, city: e.city, found: Math.max(0, Math.round(e.found)) },
        { onConflict: 'day,user_id,source,key' },
      );
    if (error && !/search_log/.test(error.message || '')) console.error('search_log:', error.message);
  } catch {
    /* журнал не важнее поиска */
  }
}

/** Сводка спроса без предложений. */
export async function loadDemand(opts: { days: number; city?: string | null; source?: DemandSource | null; limit?: number; minUsers?: number }) {
  const { data, error } = await db().rpc('search_demand', {
    p_days: opts.days,
    p_city: opts.city || null,
    p_source: opts.source || null,
    p_limit: opts.limit ?? 50,
    p_min_users: opts.minUsers ?? 1,
  });
  dbErr(error);
  return ((data ?? []) as any[]).map((r) => ({
    source: r.source as DemandSource,
    key: r.key as string,
    label: r.label as string,
    users: Number(r.users),
    cities: (r.cities ?? []) as string[],
    last_day: r.last_day as string,
  })) as DemandItem[];
}

/** 1 мастер, 2 мастера, 5 мастеров */
export function mastersRu(n: number) {
  const a = n % 10;
  const b = n % 100;
  const w = a === 1 && b !== 11 ? 'мастер' : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 'мастера' : 'мастеров';
  return `${n} ${w}`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Еженедельное сообщение поставщикам: топ запросов за 7 дней, которые искали хотя бы 2 мастера и не нашли.
 * Не пишем тем, кто отписался от рассылок. Заодно чистим журнал старше 120 дней.
 */
export async function sendDemandDigest(opts: { onlyTo?: number } = {}) {
  const items = await loadDemand({ days: 7, limit: 10, minUsers: opts.onlyTo ? 1 : 2 });
  // журнал больше 4 месяцев не нужен
  await db().from('search_log').delete().lt('day', new Date(Date.now() - 120 * 86400_000).toISOString().slice(0, 10));
  if (!items.length) return { items: 0, sent: 0, blocked: 0 };

  let recipients: number[];
  if (opts.onlyTo) recipients = [opts.onlyTo];
  else {
    const { data: sups, error } = await db().from('suppliers').select('owner_id').eq('status', 'approved').limit(5000);
    dbErr(error);
    const owners = (sups ?? []).map((r: any) => Number(r.owner_id));
    if (!owners.length) return { items: items.length, sent: 0, blocked: 0 };
    const { data: users, error: uErr } = await db().from('users').select('id').in('id', owners).eq('blocked', false).eq('broadcast_off', false);
    dbErr(uErr);
    recipients = (users ?? []).map((u: any) => Number(u.id));
  }

  const lines = items.map((it, i) => {
    const where = it.cities.length ? ` (${it.cities.slice(0, 3).map(esc).join(', ')}${it.cities.length > 3 ? '…' : ''})` : '';
    return `${i + 1}. <b>${esc(it.label)}</b> — ${mastersRu(it.users)}${where}`;
  });
  const html =
    `📊 <b>Что мастера искали на этой неделе и не нашли</b>\n\n${lines.join('\n')}\n\n` +
    'Добавьте эти товары на склад — мастера их уже ищут.';
  const app = env.appUrl();
  const keyboard: any[] = [];
  if (app) keyboard.push([{ text: '📋 Весь список', web_app: { url: `${app}/supplier/demand` } }]);
  keyboard.push([{ text: '🔕 Отписаться от рассылок', callback_data: 'unsub' }]);

  let sent = 0;
  let blocked = 0;
  const started = Date.now();
  for (const chatId of recipients) {
    if (Date.now() - started > 50_000) break; // не упираемся в лимит времени Vercel
    let r: any = await tgApi('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: keyboard } }).catch(() => null);
    if (r?.error_code === 429) {
      await sleep(Number(r.parameters?.retry_after || 1) * 1000 + 200);
      r = await tgApi('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: keyboard } }).catch(() => null);
    }
    if (r?.ok) sent++;
    else if (r?.error_code === 403) blocked++;
    await sleep(45);
  }
  return { items: items.length, sent, blocked };
}
