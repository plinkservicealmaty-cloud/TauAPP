import { db, tgApi, ensureTelegramUser } from './server';
import { CITIES } from './catalog';

/**
 * Город одной кнопкой в боте: после /start, если город не указан, и в первых шагах новичка.
 * Город нужен для фильтров «в моём городе», подписок и заявок «Ищу запчасть».
 */

/** Кнопки городов по 3 в ряд. callback_data — номер города в CITIES (короче лимита 64 байта). */
export function cityKeyboard() {
  const rows: { text: string; callback_data: string }[][] = [];
  CITIES.forEach((c, i) => {
    if (i % 3 === 0) rows.push([]);
    rows[rows.length - 1].push({ text: c, callback_data: `city:${i}` });
  });
  return { inline_keyboard: rows };
}

export const CITY_QUESTION =
  '📍 <b>Из какого вы города?</b>\n\nПокажем объявления и заявки рядом с вами, а покупатели из вашего города найдут вас быстрее. Изменить можно в профиле.';

export async function askCity(chatId: number) {
  return tgApi('sendMessage', { chat_id: chatId, parse_mode: 'HTML', text: CITY_QUESTION, reply_markup: cityKeyboard() });
}

/** Спросить город, если его ещё нет (нет аккаунта — тоже спросим: создадим при ответе). */
export async function askCityIfMissing(from: { id: number }) {
  const { data, error } = await db().from('users').select('city').eq('id', from.id).maybeSingle();
  if (error || data?.city) return;
  await askCity(from.id);
}

/** Нажата кнопка города. */
export async function onCityCallback(cb: any) {
  const i = Number(String(cb.data).slice(5));
  const city = Number.isInteger(i) ? CITIES[i] : undefined;
  if (!city) return tgApi('answerCallbackQuery', { callback_query_id: cb.id });
  const user = await ensureTelegramUser(cb.from);
  if (user.blocked) return tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Аккаунт заблокирован', show_alert: true });
  const { error } = await db().from('users').update({ city }).eq('id', cb.from.id);
  if (error) {
    console.error('city save', error.message);
    return tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Не получилось, выберите город в профиле', show_alert: true });
  }
  await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: `📍 ${city}` });
  if (cb.message?.chat?.id) {
    await tgApi('editMessageText', {
      chat_id: cb.message.chat.id,
      message_id: cb.message.message_id,
      parse_mode: 'HTML',
      text: `📍 Ваш город: <b>${city}</b>. Изменить можно в TauAppAll → Профиль.`,
    });
  }
}
