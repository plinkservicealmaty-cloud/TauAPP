import { db, tgApi, esc, displayName, notifyAdmins } from './server';
import { consultGroupProblem } from './consult';
import { readPanicFile, type PanicInput, type Diagnosis, matchedRules } from './panic';

/**
 * Архив паник — закрытая Telegram-группа (PANIC_ARCHIVE_CHAT_ID).
 * Каждый присланный боту panic-файл бот копирует туда с подписью: №, модель, коды, ответ бота, мастер.
 * В разборе (panic_reports) храним file_id документа — по нему бот достаёт файл снова: перепроверка по новой базе,
 * «Прислать мне» в админке. Место в Telegram не ограничено и бесплатно.
 */

export function archiveChatId(): number | null {
  const n = Number((process.env.PANIC_ARCHIVE_CHAT_ID || '').trim());
  return Number.isFinite(n) && n !== 0 ? n : null;
}

/** Ссылка на сообщение в закрытой супергруппе (видна участникам группы). */
export function archiveLink(msgId: number | null | undefined): string | null {
  const chat = archiveChatId();
  if (!chat || !msgId) return null;
  const s = String(chat);
  return s.startsWith('-100') ? `https://t.me/c/${s.slice(4)}/${msgId}` : null;
}

/** Почему бот не смог написать в группу архива — понятным языком (как у группы специалистов). */
export const archiveProblem = (res: any, chat: number) => consultGroupProblem(res, chat).replace(/CONSULT_CHAT_ID/g, 'PANIC_ARCHIVE_CHAT_ID');

const shortIos = (ios: string | null) => (ios ? ios.replace(/^iPhone OS /, 'iOS ') : '');

/** Подпись к файлу в группе архива. */
export function archiveCaption(reportId: number, d: Diagnosis, master: any | null, note?: string): string {
  const fixes = [...new Set(matchedRules(d).map((r) => r.fix || r.cause).filter(Boolean))].join('; ');
  const who = master ? `${esc(displayName(master))}${master.username ? ` @${esc(master.username)}` : ''}` : '';
  return [
    `📎 <b>Panic №${reportId}</b> · ${esc(d.model || d.product || 'модель?')}${d.ios ? ` · ${esc(shortIos(d.ios))}` : ''}`,
    `Коды: ${esc([...d.values.map((v) => '0x' + v.toString(16)), ...d.hits.map((r) => r.code)].join(', ') || '—')}`,
    `Бот: ${esc(fixes || 'не распознал')}`,
    who ? `Мастер: ${who}` : '',
    note ? esc(note) : '',
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 1000);
}

/** Файл мастера из чата с ботом → в группу архива. Запоминаем file_id и номер сообщения. Ошибки — только в лог. */
export async function archiveFromChat(msg: any, reportId: number, d: Diagnosis) {
  const chat = archiveChatId();
  if (!chat || !msg?.document?.file_id) return;
  const r: any = await tgApi('copyMessage', {
    chat_id: chat,
    from_chat_id: msg.chat.id,
    message_id: msg.message_id,
    caption: archiveCaption(reportId, d, msg.from),
    parse_mode: 'HTML',
  }).catch(() => null);
  if (!r?.ok) {
    console.error('panic archive copy', r?.description);
    // Админам — почему файл не попал в архив и что исправить
    await notifyAdmins(`⚠️ <b>Panic №${reportId} не сохранён в архив</b>\n${esc(archiveProblem(r, chat))}`);
  }
  const { error } = await db()
    .from('panic_reports')
    .update({ file_id: msg.document.file_id, archive_msg_id: r?.ok ? Number(r.result.message_id) : null })
    .eq('id', reportId);
  if (error) console.error('panic archive link', error.message);
}

/** Паника без исходного файла (проверка архива в админке) → в группу как .ips: шапка + текст паники. */
export async function archiveFromText(input: PanicInput, reportId: number, d: Diagnosis, name: string, master: any = null, note = 'Из проверки архива', replyTo?: number) {
  const chat = archiveChatId();
  if (!chat) return false;
  const head = JSON.stringify({ bug_type: input.bugType || '210', timestamp: input.time, os_version: input.ios });
  const body = JSON.stringify({ product: input.product, panicInitiator: input.initiator, panicString: input.panicString });
  const fileName = (name.replace(/[^\w.\-а-яё]+/gi, '_').replace(/\.ips$/i, '') || `panic-${reportId}`) + '.ips';
  const r: any = await sendDocument(chat, fileName, `${head}\n${body}`, archiveCaption(reportId, d, master, note), replyTo);
  if (!r?.ok) {
    console.error('panic archive send', r?.description);
    return false;
  }
  await db()
    .from('panic_reports')
    .update({ file_id: r.result.document?.file_id ?? null, archive_msg_id: Number(r.result.message_id) })
    .eq('id', reportId);
  return true;
}

/** Достать файл по file_id и прочитать панику. */
export async function loadArchived(fileId: string): Promise<PanicInput | null> {
  const f: any = await tgApi('getFile', { file_id: fileId }).catch(() => null);
  const path = f?.result?.file_path;
  if (!path) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${path}`).catch(() => null);
  if (!res?.ok) return null;
  return readPanicFile(await res.text());
}

/** Фото panic → в группу архива: само фото + распознанный текст файлом .ips (по нему работает перепроверка). */
export async function archiveFromPhoto(msg: any, input: PanicInput, reportId: number, d: Diagnosis) {
  const chat = archiveChatId();
  if (!chat) return;
  const r: any = await tgApi('copyMessage', {
    chat_id: chat,
    from_chat_id: msg.chat.id,
    message_id: msg.message_id,
    caption: `📷 Фото к Panic №${reportId}`,
  }).catch(() => null);
  if (!r?.ok) {
    console.error('panic archive photo', r?.description);
    await notifyAdmins(`⚠️ <b>Panic №${reportId} не сохранён в архив</b>\n${esc(archiveProblem(r, chat))}`);
    return;
  }
  await archiveFromText(input, reportId, d, `panic-photo-${reportId}`, msg.from, '📷 Распознано по фото', Number(r.result.message_id));
}

/** Отправить документ из текста (multipart). */
export async function sendDocument(chatId: number, name: string, text: string, caption?: string, replyTo?: number) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (replyTo) form.append('reply_parameters', JSON.stringify({ message_id: replyTo, allow_sending_without_reply: true }));
  if (caption) {
    form.append('caption', caption);
    form.append('parse_mode', 'HTML');
  }
  form.append('document', new Blob([text], { type: 'application/octet-stream' }), name);
  const res = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendDocument`, { method: 'POST', body: form }).catch(() => null);
  return res ? res.json().catch(() => null) : null;
}
