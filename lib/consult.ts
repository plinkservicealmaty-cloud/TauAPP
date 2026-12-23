import { db, tgApi, esc, ensureTelegramUser, displayName, isAdmin, notifyAdmins } from './server';

/**
 * Консультация специалиста через бота.
 * Мастер пишет боту → бот пересылает в закрытую группу специалистов (CONSULT_CHAT_ID).
 * Специалист отвечает реплаем на сообщение консультации → бот копирует ответ мастеру от своего имени:
 * мастер не видит, кто именно ответил. «//» в начале — заметка для своих, мастеру не уходит. /close — завершить.
 */

export function consultChatId(): number | null {
  const n = Number((process.env.CONSULT_CHAT_ID || '').trim());
  return Number.isFinite(n) && n !== 0 ? n : null;
}
export const consultEnabled = () => consultChatId() !== null;

async function openConsultOf(userId: number) {
  const { data, error } = await db().from('consults').select('id,root_msg_id').eq('user_id', userId).eq('status', 'open').order('id', { ascending: false }).limit(1);
  if (error) {
    console.error('consults:', error.message);
    return null;
  }
  return (data?.[0] as { id: number; root_msg_id: number | null } | undefined) ?? null;
}

/** Почему бот не смог написать в группу специалистов — понятным языком и что исправить. */
export function consultGroupProblem(res: any, group: number): string {
  const d = String(res?.description || 'нет ответа от Telegram');
  const migrated = res?.parameters?.migrate_to_chat_id;
  if (migrated) return `Группа стала супергруппой, у неё новый номер: ${migrated}. Поставьте его в Vercel → CONSULT_CHAT_ID и сделайте Redeploy.`;
  if (/chat not found/i.test(d)) return `Бот не видит группу ${group}: номер неверный или бота нет в группе. Добавьте бота в группу, напишите там /chatid и вставьте ответ в CONSULT_CHAT_ID (номер с минусом, например -100…), затем Redeploy.`;
  if (/kicked|not a member|bot was blocked/i.test(d)) return `Бота удалили из группы ${group}. Добавьте его снова.`;
  if (/not enough rights|have no rights|CHAT_WRITE_FORBIDDEN|restricted/i.test(d)) return `В группе ${group} боту запрещено писать. Разрешите ему отправлять сообщения (или сделайте администратором).`;
  return `Telegram ответил: ${d} (CONSULT_CHAT_ID = ${group}).`;
}

/** Открытая консультация мастера (для подсказки в /panic). */
export const openConsultFor = (userId: number) => (consultEnabled() ? openConsultOf(userId) : Promise.resolve(null));

const remember = (msgId: number, consultId: number) => db().from('consult_msgs').upsert({ msg_id: msgId, consult_id: consultId });

/** Кнопка «💬 Консультация» под разбором panic (или без разбора — reportId = null). */
export async function startConsult(cb: any, reportId: number | null) {
  const answer = (text: string, alert = false) => tgApi('answerCallbackQuery', { callback_query_id: cb.id, text, show_alert: alert });
  const group = consultChatId();
  if (!group) return answer('Консультации пока недоступны', true);
  const user = await ensureTelegramUser(cb.from);
  if (user.blocked) return answer('Аккаунт заблокирован', true);
  if (await openConsultOf(cb.from.id)) return answer('Консультация уже открыта — просто напишите вопрос сюда, в чат с ботом.', true);

  let report: any = null;
  if (reportId) {
    const { data } = await db().from('panic_reports').select('*').eq('id', reportId).eq('user_id', cb.from.id).maybeSingle();
    report = data;
  }
  const { data: c, error } = await db().from('consults').insert({ user_id: cb.from.id, report_id: report?.id ?? null }).select('id').single();
  if (error || !c) {
    console.error('consult insert', error?.message);
    return answer('Не получилось открыть консультацию, попробуйте позже', true);
  }
  const id = Number(c.id);

  const name = esc(displayName(cb.from));
  const link = cb.from.username ? `@${esc(cb.from.username)}` : `<a href="tg://user?id=${cb.from.id}">профиль</a>`;
  const fixes = (rows: any[]) => [...new Set(rows.map((r) => r.fix || r.cause).filter(Boolean))].join('; ');
  let about = '';
  if (report) {
    const res = report.result ?? {};
    const rules = [...(res.hex ?? []).flatMap((h: any) => (h.parts ?? []).flatMap((p: any) => p.rules ?? [])), ...(res.hits ?? [])];
    about =
      `\n📱 ${esc(report.model || report.product || 'модель не определена')}${report.ios ? ` · ${esc(report.ios)}` : ''}` +
      `\nКоды: ${esc((report.codes ?? []).join(', ') || '—')}` +
      `\nПервая строка: <code>${esc(String(report.first_line || '').slice(0, 200))}</code>` +
      `\nБот ответил: ${esc(fixes(rules) || 'не распознал')}`;
  }
  const sent: any = await tgApi('sendMessage', {
    chat_id: group,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    text:
      `🆕 <b>Консультация №${id}</b>\nМастер: ${name} (${link})${about}\n\n` +
      '<i>Отвечайте реплаем на сообщения этой консультации — бот перешлёт ответ без вашего имени. «//» в начале — заметка для своих. /close — завершить.</i>',
  }).catch(() => null);
  if (!sent?.ok) {
    const why = consultGroupProblem(sent, group);
    console.error('consult group send', sent?.description);
    await db().from('consults').delete().eq('id', id);
    // Админам — точная причина и что исправить; мастеру — коротко
    await notifyAdmins(`⚠️ <b>Консультация не дошла до группы специалистов</b>\n${esc(why)}`);
    return answer(isAdmin(cb.from.id) ? why.slice(0, 190) : 'Не получилось связаться со специалистом, попробуйте позже', true);
  }
  const root = Number(sent.result.message_id);
  await db().from('consults').update({ root_msg_id: root }).eq('id', id);
  await remember(root, id);
  await answer('Запрос отправлен специалисту');
  await tgApi('sendMessage', {
    chat_id: cb.from.id,
    parse_mode: 'HTML',
    text:
      `💬 <b>Консультация №${id} открыта</b>\n\nСпециалист TauAppAll ответит здесь, в чате с ботом. ` +
      'Опишите, что с телефоном: симптомы, что уже меняли. Можно прислать фото или видео.\n\nЗавершить консультацию: /stop',
  });
}

/** Сообщение мастера в чате с ботом, пока открыта консультация → в группу специалистов. true — обработано. */
export async function relayFromUser(msg: any): Promise<boolean> {
  const group = consultChatId();
  if (!group || !msg.from) return false;
  const text = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (text.startsWith('/') && !/^\/stop\b/.test(text)) return false; // /start и другие команды — как обычно
  const c = await openConsultOf(msg.from.id);
  if (!c) return false;

  if (/^\/stop\b/.test(text)) {
    await db().from('consults').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', c.id);
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: '✅ Консультация завершена. Спасибо! Если появятся вопросы — пришлите panic-full снова или нажмите «Консультация» под разбором.' });
    await tgApi('sendMessage', {
      chat_id: group,
      text: `🔒 Мастер завершил консультацию №${c.id}`,
      ...(c.root_msg_id ? { reply_parameters: { message_id: c.root_msg_id, allow_sending_without_reply: true } } : {}),
    });
    return true;
  }

  const r: any = await tgApi('copyMessage', {
    chat_id: group,
    from_chat_id: msg.chat.id,
    message_id: msg.message_id,
    ...(c.root_msg_id ? { reply_parameters: { message_id: c.root_msg_id, allow_sending_without_reply: true } } : {}),
  }).catch(() => null);
  if (r?.ok) {
    await remember(Number(r.result.message_id), c.id);
    // Мастеру — тихая отметка «передано специалисту», чтобы не казалось, что бот молчит
    await tgApi('setMessageReaction', { chat_id: msg.chat.id, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '👌' }] }).catch(() => null);
  } else {
    console.error('consult relay to group', r?.description);
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Не получилось передать сообщение специалисту. Попробуйте ещё раз чуть позже.' });
  }
  return true;
}

/** Сообщение в группе специалистов: ответ реплаем → мастеру (без имени специалиста). */
export async function relayFromConsultant(msg: any): Promise<void> {
  const reply = msg.reply_to_message;
  if (!reply?.message_id) return;
  const { data: link } = await db().from('consult_msgs').select('consult_id').eq('msg_id', reply.message_id).maybeSingle();
  if (!link) return;
  const { data: c } = await db().from('consults').select('id,user_id,status').eq('id', link.consult_id).maybeSingle();
  if (!c) return;
  const say = (text: string) =>
    tgApi('sendMessage', { chat_id: msg.chat.id, text, reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true } });
  const text = String(msg.text ?? msg.caption ?? '').trim();

  if (text.startsWith('//')) return; // заметка для своих
  if (c.status !== 'open') {
    await say(`Консультация №${c.id} уже закрыта — мастер не получит это сообщение.`);
    return;
  }
  if (/^\/close(@\w+)?\b/.test(text)) {
    await db().from('consults').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', c.id);
    await tgApi('sendMessage', {
      chat_id: c.user_id,
      text: '✅ Специалист завершил консультацию. Если вопрос остался — пришлите panic-full снова или нажмите «Консультация» под разбором.',
    });
    await say(`🔒 Консультация №${c.id} закрыта`);
    return;
  }
  const r: any = await tgApi('copyMessage', { chat_id: c.user_id, from_chat_id: msg.chat.id, message_id: msg.message_id }).catch(() => null);
  if (r?.ok) {
    // Отметка «доставлено» реакцией на сообщение специалиста
    await tgApi('setMessageReaction', { chat_id: msg.chat.id, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '👍' }] }).catch(() => null);
  } else {
    await say(`Не доставлено мастеру (${r?.description || 'ошибка Telegram'}). Возможно, он остановил бота.`);
  }
}
