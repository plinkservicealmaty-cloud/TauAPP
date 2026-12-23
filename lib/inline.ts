import { db, tgApi, env, esc, CARD_COLS, SELLER_COLS } from './server';
import { listingTitle, normalizeQuery } from './catalog';

/**
 * Поиск в любом чате: мастер пишет в группе «@tauappall_bot дисплей 15 pro» — бот показывает объявления с ценами.
 * Выбранное объявление уходит в чат карточкой со ссылкой на страницу «Поделиться» (/p/listing/<id>):
 * её видно без входа, а для связи с продавцом человек регистрируется — так приложение само попадает в группы.
 * Нужно один раз включить inline-режим: @BotFather → /setinline → бот → подсказка «запчасть и модель…»,
 * и заново открыть /api/setup?key=… (вебхук начнёт получать inline_query).
 */

const LIMIT = 20;
const money = (n: number) => `${Number(n).toLocaleString('ru-RU')} ₸`;
const isJpeg = (u: unknown): u is string => typeof u === 'string' && /\.jpe?g(\?|$)/i.test(u);

/** Результаты для ответа Telegram (отдельно — чтобы проверить без бота). */
export function inlineResults(rows: any[], app: string) {
  return rows.map((r) => {
    const title = listingTitle(r.part, r.model);
    const url = `${app}/p/listing/${r.id}`;
    const warranty = Number(r.warranty_days) > 0 ? ` · гарантия ${Number(r.warranty_days)} дн.` : '';
    const info = `${r.city} · ${r.quality}, ${r.condition}${warranty}`;
    const res: Record<string, unknown> = {
      type: 'article',
      id: String(r.id).slice(0, 64),
      title: `${title} — ${money(r.price)}`,
      description: info,
      url,
      input_message_content: {
        message_text: `🔧 <b>${esc(title)}</b> — ${money(r.price)}\n📍 ${esc(info)}\n\n${url}`,
        parse_mode: 'HTML',
        link_preview_options: { url, prefer_large_media: true },
      },
      reply_markup: { inline_keyboard: [[{ text: '👀 Открыть в TauAppAll', url }]] },
    };
    const photo = r.photos?.[0];
    if (isJpeg(photo)) res.thumbnail_url = photo;
    return res;
  });
}

export async function onInlineQuery(q: any) {
  const text = String(q?.query ?? '').trim().slice(0, 64);
  const app = env.appUrl();
  let query = db()
    .from('listings')
    .select(`${CARD_COLS},seller:users!inner(${SELLER_COLS})`)
    .eq('status', 'active')
    .gt('expires_at', new Date().toISOString())
    .eq('seller.blocked', false)
    .eq('seller.under_review', false);
  for (const t of normalizeQuery(text)) query = query.ilike('search_text', `%${t}%`);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(LIMIT);
  if (error) console.error('inline search', error.message);
  const rows = app ? ((data ?? []) as any[]) : [];
  const results = inlineResults(rows, app);

  await tgApi('answerInlineQuery', {
    inline_query_id: q.id,
    results,
    cache_time: 60,
    is_personal: false,
    // Кнопка над результатами — открывает чат с ботом (/start inline)
    button: {
      text: results.length ? '➕ Выставить свою запчасть в TauAppAll' : 'Не нашли? Создайте заявку «Ищу запчасть»',
      start_parameter: 'inline',
    },
  });
}
