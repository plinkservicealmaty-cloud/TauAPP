import { NextRequest, NextResponse } from 'next/server';
import { db, tgApi, env, esc, ensureTelegramUser, isAdmin, notifyAdmins, safeEqual } from '@/lib/server';
import { attributeFromBot, maybeRewardMaster, ref } from '@/lib/referrals';
import { isLoginCode, LOGIN_CODE_TTL_MS } from '@/lib/session';
import { handlePanicDocument, handlePanicPhoto, handleFeedbackReply, onPanicCallback, panicHelp, panicStatus, sendInvite } from '@/lib/panic-bot';
import { tokenBalance } from '@/lib/panic-tokens';
import { panicAllowed, panicMode } from '@/lib/panic-db';
import { consultChatId, openConsultFor, relayFromConsultant, relayFromUser } from '@/lib/consult';
import { deleteAccount } from '@/lib/account';
import { handleArchiveFix } from '@/lib/panic-fixes';
import { askCityIfMissing, onCityCallback } from '@/lib/city-bot';
import { onInlineQuery } from '@/lib/inline';
import { onRenewCallback } from '@/lib/renew';
import { onReviewCallback, handleReviewReply } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // скачать и разобрать panic-full или фото (ИИ читает 5–20 с) + поиск у поставщиков

/** Код входа из приложения на экране телефона: существует, не подтверждён и не старше 10 минут. */
async function freshLoginCode(code: string) {
  if (!isLoginCode(code)) return null;
  const { data } = await db().from('login_codes').select('code,device,created_at,confirmed_at').eq('code', code).maybeSingle();
  if (!data || data.confirmed_at || Date.now() - new Date(data.created_at).getTime() > LOGIN_CODE_TTL_MS) return null;
  return data as { code: string; device: string | null };
}

const EXPIRED_LOGIN = 'Ссылка для входа устарела. Откройте TauAppAll и нажмите «Войти через Telegram» ещё раз.';

/** Нажата кнопка «✅ Войти» под сообщением бота. */
async function onCallback(cb: any) {
  const data = String(cb.data || '');

  // Разбор panic: ✅ / ❌ и «Консультация специалиста»
  if (data.startsWith('pf:') || data.startsWith('pc:')) {
    await onPanicCallback(cb);
    return;
  }

  // «🔕 Отписаться от рассылок» под сообщением рассылки. Уведомления о покупателях остаются.
  if (data === 'unsub') {
    const { error } = await db().from('users').update({ broadcast_off: true }).eq('id', cb.from.id);
    if (error) console.error('unsub', error.message);
    return tgApi('answerCallbackQuery', {
      callback_query_id: cb.id,
      show_alert: true,
      text: '🔕 Вы отписались от рассылок TauAppAll.\n\nУведомления о покупателях и ваших объявлениях будут приходить как раньше.',
    });
  }

  // «🔕 Не присылать заявки» под заявкой «Ищу запчасть»
  if (data === 'wanted_off') {
    const { error } = await db().from('users').update({ wanted_off: true }).eq('id', cb.from.id);
    if (error) console.error('wanted_off', error.message);
    return tgApi('answerCallbackQuery', {
      callback_query_id: cb.id,
      show_alert: true,
      text: '🔕 Больше не присылаем заявки «Ищу запчасть».\n\nВключить снова: TauAppAll → Профиль → «Заявки „Ищу запчасть“».',
    });
  }

  // Город из кнопок после /start
  if (data.startsWith('city:')) {
    await onCityCallback(cb);
    return;
  }

  // «🔄 Продлить» под напоминанием «скоро снимется»
  if (data.startsWith('renew:')) {
    await onRenewCallback(cb);
    return;
  }

  // Оценка продавца после покупки: rv:<обращение>:<0–5>
  if (data.startsWith('rv:')) {
    await onReviewCallback(cb);
    return;
  }

  // /delete → «Удалить навсегда» / «Отмена»
  if (data === 'delacc' || data === 'delacc:no') {
    const chatId = cb.message?.chat?.id;
    const messageId = cb.message?.message_id;
    if (data === 'delacc:no') {
      await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Отменено' });
      if (chatId) await tgApi('editMessageText', { chat_id: chatId, message_id: messageId, text: 'Хорошо, аккаунт остаётся.' });
      return;
    }
    const { data: exists } = await db().from('users').select('id').eq('id', cb.from.id).maybeSingle();
    if (!exists) {
      await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Аккаунта уже нет', show_alert: true });
      return;
    }
    await deleteAccount(cb.from.id);
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: '🗑 Аккаунт удалён' });
    if (chatId) {
      await tgApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text: '🗑 Ваш аккаунт TauAppAll удалён: профиль, объявления, заявки, отзывы и фото.\n\nЕсли снова откроете приложение, будет создан новый аккаунт.',
      });
    }
    return;
  }

  // Согласие показывать номер (кнопка WhatsApp)
  if (data === 'wa:on' || data === 'wa:off') {
    const on = data === 'wa:on';
    const { error } = await db().from('users').update({ show_phone: on }).eq('id', cb.from.id).not('phone', 'is', null);
    if (error) console.error('wa toggle', error.message);
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: error ? 'Не получилось, попробуйте в Кабинете' : on ? '✅ Кнопка WhatsApp включена' : 'Хорошо, не показываем' });
    if (!error && cb.message?.chat?.id) {
      await tgApi('editMessageText', {
        chat_id: cb.message.chat.id,
        message_id: cb.message.message_id,
        text: on
          ? '✅ Кнопка «WhatsApp» включена — покупатели смогут написать вам. Выключить: Кабинет → «Кнопка WhatsApp».'
          : 'Хорошо, номер не показываем. Включить кнопку WhatsApp можно в Кабинете.',
      });
    }
    return;
  }

  // Отключить подписку на поиск из уведомления
  if (data.startsWith('alert_off:')) {
    const alertId = data.slice(10);
    if (/^[0-9a-f-]{36}$/i.test(alertId)) await db().from('search_alerts').delete().eq('id', alertId).eq('user_id', cb.from.id);
    return tgApi('answerCallbackQuery', { callback_query_id: cb.id, show_alert: true, text: '🔕 Подписка отключена. Новые подписки — на главной: выберите модель и нажмите «Сообщать о новых».' });
  }

  if (!data.startsWith('login:')) return tgApi('answerCallbackQuery', { callback_query_id: cb.id });

  const chatId = cb.message?.chat?.id;
  const messageId = cb.message?.message_id;
  const row = await freshLoginCode(data.slice(6));
  if (!row) {
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Ссылка устарела', show_alert: false });
    if (chatId) await tgApi('editMessageText', { chat_id: chatId, message_id: messageId, text: EXPIRED_LOGIN });
    return;
  }
  const user = await ensureTelegramUser(cb.from);
  if (user.blocked) {
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: 'Аккаунт заблокирован', show_alert: true });
    return;
  }
  await db()
    .from('login_codes')
    .update({ user_id: cb.from.id, confirmed_at: new Date().toISOString() })
    .eq('code', row.code)
    .is('confirmed_at', null);
  await tgApi('answerCallbackQuery', { callback_query_id: cb.id, text: '✅ Вход подтверждён' });
  if (chatId) {
    await tgApi('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      parse_mode: 'HTML',
      text: `✅ <b>Вход подтверждён</b> (${esc(row.device || 'устройство')}).\n\nВернитесь в приложение TauAppAll — оно уже открыто для вас.`,
    });
  }
}

// Вебхук бота: /start, вход вне Telegram и подтверждение телефона
export async function POST(req: NextRequest) {
  // Запросы принимаем только от Telegram: он присылает секрет, заданный при setWebhook (/api/setup).
  if (!safeEqual(req.headers.get('x-telegram-bot-api-secret-token'), process.env.BOT_WEBHOOK_SECRET)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const update = await req.json().catch(() => null);
  if (update?.callback_query) {
    try {
      await onCallback(update.callback_query);
    } catch (e) {
      console.error('bot callback error', e);
    }
    return NextResponse.json({ ok: true });
  }
  // Поиск в любом чате: «@бот дисплей 15 pro»
  if (update?.inline_query) {
    try {
      await onInlineQuery(update.inline_query);
    } catch (e) {
      console.error('bot inline error', e);
    }
    return NextResponse.json({ ok: true });
  }
  const msg = update?.message;
  if (!msg?.chat?.id) return NextResponse.json({ ok: true });

  // Группы: /chatid (админу — узнать номер группы), исправления в архиве паник и ответы специалистов на консультации
  if (msg.chat.type !== 'private') {
    try {
      const text = typeof msg.text === 'string' ? msg.text.trim() : '';
      if (/^\/chatid(@\w+)?$/.test(text) && msg.from && isAdmin(msg.from.id)) {
        await tgApi('sendMessage', { chat_id: msg.chat.id, text: `ID этой группы: ${msg.chat.id}\nВставьте его в Vercel → Environment Variables: CONSULT_CHAT_ID — если это группа специалистов, PANIC_ARCHIVE_CHAT_ID — если архив паник. Затем Redeploy.` });
      } else if (await handleArchiveFix(msg)) {
        // Специалист ответил на файл в «Архиве паник» — исправление записано
      } else if (consultChatId() === msg.chat.id) {
        await relayFromConsultant(msg);
      }
    } catch (e) {
      console.error('bot group error', e);
    }
    return NextResponse.json({ ok: true });
  }
  const app = env.appUrl();
  const openButton = { inline_keyboard: [[{ text: '🔧 Открыть TauAppAll', web_app: { url: app } }]] };

  try {
    const text = typeof msg.text === 'string' ? msg.text : '';
    // Ответ на «Купили? Оцените продавца» — текст отзыва
    if (await handleReviewReply(msg)) return NextResponse.json({ ok: true });
    // Ответ на «что оказалось на самом деле?» после разбора panic
    if (await handleFeedbackReply(msg)) return NextResponse.json({ ok: true });
    // Файл panic-full → разбор (если включено для этого мастера)
    if (msg.document && (await handlePanicDocument(msg))) return NextResponse.json({ ok: true });
    // /panic или /start panic — как прислать файл
    if (/^\/(panic|start panic)\b/.test(text) && msg.from && (panicAllowed(msg.from.id) || isAdmin(msg.from.id))) {
      // Админу — ещё и состояние: режим, значение PANIC_ENABLED на сервере, база
      let extra = isAdmin(msg.from.id) ? `\n\n${await panicStatus()}` : '';
      // Открыта консультация — всё, что пишет мастер (и фото), уходит специалисту, а не на разбор
      const oc = await openConsultFor(msg.from.id);
      if (oc) extra += `\n\n💬 У вас открыта консультация №${oc.id}: сообщения и фото сейчас уходят специалисту, а не на разбор. Закрыть: /stop`;
      await ensureTelegramUser(msg.from);
      await tgApi('sendMessage', { chat_id: msg.chat.id, parse_mode: 'HTML', text: panicHelp(await tokenBalance(msg.from.id)) + extra });
      return NextResponse.json({ ok: true });
    }
    // /invite — ссылка-приглашение: +2 токена разбора за каждого коллегу
    if (/^\/invite\b/.test(text) && msg.from && panicAllowed(msg.from.id)) {
      await ensureTelegramUser(msg.from);
      await sendInvite(msg.from.id);
      return NextResponse.json({ ok: true });
    }
    // /support текст — сообщение администратору: вопрос, жалоба или сообщение об уязвимости (см. SECURITY.md)
    if (/^\/(support|security)\b/.test(text) && msg.from) {
      const who = await ensureTelegramUser(msg.from);
      const body = text.replace(/^\/\w+(@\w+)?\s*/, '').trim().slice(0, 1500);
      if (who.blocked) return NextResponse.json({ ok: true });
      if (!body) {
        await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Напишите сообщение после команды, одним сообщением. Например:\n/support не открывается объявление' });
        return NextResponse.json({ ok: true });
      }
      const from = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ') || 'Мастер';
      await notifyAdmins(
        `✉️ <b>Сообщение администратору</b>\nОт: ${esc(from)} (ID ${msg.from.id}${msg.from.username ? `, @${esc(msg.from.username)}` : ''})\n\n${esc(body)}`,
      );
      await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Передал администратору. Ответ придёт сюда или в личные сообщения Telegram.' });
      return NextResponse.json({ ok: true });
    }
    // /delete — удалить аккаунт (требование Google Play). Спрашиваем подтверждение кнопкой.
    if (/^\/(delete|delete_account)\b/.test(text) && msg.from) {
      await tgApi('sendMessage', {
        chat_id: msg.chat.id,
        parse_mode: 'HTML',
        text:
          '⚠️ <b>Удалить аккаунт TauAppAll навсегда?</b>\n\nБудут удалены профиль, объявления, заявки «Ищу запчасть», отклики, услуги, отзывы, подписки и фото. ' +
          'Бесплатные публикации и токены разбора не вернутся. Разборы panic останутся без вашего имени.\n\nОтменить удаление будет нельзя.',
        reply_markup: { inline_keyboard: [[{ text: '🗑 Удалить навсегда', callback_data: 'delacc' }], [{ text: 'Отмена', callback_data: 'delacc:no' }]] },
      });
      return NextResponse.json({ ok: true });
    }
    // Открыта консультация — сообщения мастера уходят специалисту
    if (!msg.contact && !text.startsWith('/start') && (await relayFromUser(msg))) return NextResponse.json({ ok: true });
    // Фото или скриншот panic-full → распознаём текст и разбираем (если есть ANTHROPIC_API_KEY)
    if ((msg.photo || msg.document) && (await handlePanicPhoto(msg))) return NextResponse.json({ ok: true });

    if (msg.contact) {
      // Мастер поделился контактом из приложения. Принимаем только собственный номер.
      if (msg.contact.user_id && msg.contact.user_id === msg.from?.id) {
        const phone = String(msg.contact.phone_number || '').replace(/[^\d+]/g, '');
        await db().from('users').update({ phone }).eq('id', msg.from.id);
        await maybeRewardMaster(msg.from.id);
        await tgApi('sendMessage', {
          chat_id: msg.chat.id,
          text: '📱 Телефон подтверждён! Покупатели увидят отметку в вашем профиле.',
          reply_markup: openButton,
        });
        // Спрашиваем согласие показывать номер покупателям (кнопка WhatsApp)
        await tgApi('sendMessage', {
          chat_id: msg.chat.id,
          parse_mode: 'HTML',
          text:
            '💬 <b>Показывать кнопку «WhatsApp» в ваших объявлениях?</b>\n\n' +
            'Покупатели смогут написать вам в WhatsApp на этот номер. Номер увидит только тот, кто нажмёт кнопку. ' +
            'Изменить можно в любой момент: Кабинет → «Кнопка WhatsApp».',
          reply_markup: { inline_keyboard: [[{ text: '✅ Да, показывать', callback_data: 'wa:on' }, { text: 'Нет', callback_data: 'wa:off' }]] },
        });
      } else {
        await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Можно подтвердить только свой номер телефона.' });
      }
    } else if (typeof msg.text === 'string' && msg.text.startsWith('/start')) {
      const payload = msg.text.split(/\s+/)[1] || '';

      // /start login_КОД — вход в приложение на экране телефона: просим подтвердить кнопкой
      if (payload.startsWith('login_') && msg.from) {
        const row = await freshLoginCode(payload.slice(6));
        if (!row) {
          await tgApi('sendMessage', { chat_id: msg.chat.id, text: EXPIRED_LOGIN });
        } else {
          await ensureTelegramUser(msg.from);
          await tgApi('sendMessage', {
            chat_id: msg.chat.id,
            parse_mode: 'HTML',
            text:
              `🔐 <b>Вход в TauAppAll</b>\n\nУстройство: <b>${esc(row.device || 'неизвестно')}</b>\n\n` +
              'Если это вы — нажмите «Войти». Если вы не входили — ничего не нажимайте и никому не пересылайте это сообщение.',
            reply_markup: { inline_keyboard: [[{ text: '✅ Войти', callback_data: `login:${row.code}` }]] },
          });
        }
        return NextResponse.json({ ok: true });
      }

      // /start phone — подтверждение телефона из приложения на экране телефона
      if (payload === 'phone') {
        await tgApi('sendMessage', {
          chat_id: msg.chat.id,
          text: 'Нажмите кнопку ниже, чтобы подтвердить свой номер телефона 👇',
          reply_markup: { keyboard: [[{ text: '📱 Поделиться номером', request_contact: true }]], resize_keyboard: true, one_time_keyboard: true },
        });
        return NextResponse.json({ ok: true });
      }

      // /start ref_123 — пришёл по приглашению коллеги
      const invited = payload.startsWith('ref_') && msg.from ? await attributeFromBot(msg.from, payload) : false;
      if (invited && ref.enabled() && ref.bonusNew() > 0) {
        await tgApi('sendMessage', {
          chat_id: msg.chat.id,
          parse_mode: 'HTML',
          text: `🎁 Вас пригласил коллега! Подтвердите телефон и выставьте первое объявление — получите <b>+${ref.bonusNew()}</b> бесплатных публикаций.`,
        });
      }
      await tgApi('sendMessage', {
        chat_id: msg.chat.id,
        parse_mode: 'HTML',
        text:
          '🔧 <b>TauAppAll</b> — запчасти для мастеров по ремонту телефонов.\n\n' +
          '• Найдите нужную деталь у мастеров своего города\n' +
          '• Выставьте запчасти, которые лежат без дела\n' +
          '• Закажите запчасти и расходники у поставщиков\n' +
          (panicMode() === 'all' ? '• 🩺 Пришлите сюда panic-full — бот скажет, что сломано и что менять (7 разборов в подарок)\n' : '') +
          '\nНажмите кнопку ниже, чтобы открыть приложение.' +
          (env.channelUrl() ? '\n\n📢 Новости, акции и советы — в нашем канале.' : ''),
        reply_markup: env.channelUrl()
          ? { inline_keyboard: [...openButton.inline_keyboard, [{ text: '📢 Канал TauAppAll', url: env.channelUrl() }]] }
          : openButton,
      });
      // Город одной кнопкой — если ещё не указан
      if (msg.from) await askCityIfMissing(msg.from).catch((e) => console.error('ask city', e));
    } else if (typeof msg.text === 'string') {
      await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Всё работает в приложении 👇', reply_markup: openButton });
    }
  } catch (e) {
    console.error('bot error', e);
    // Админу — текст ошибки прямо в чат, чтобы не гадать, почему бот молчит
    if (msg.from && isAdmin(msg.from.id)) {
      await tgApi('sendMessage', { chat_id: msg.chat.id, text: `⚠️ Ошибка бота: ${String((e as Error)?.message || e).slice(0, 300)}` }).catch(() => null);
    }
  }
  return NextResponse.json({ ok: true });
}
