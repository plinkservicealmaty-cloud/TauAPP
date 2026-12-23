import { db, tgApi, displayName } from './server';
import { archiveChatId } from './panic-archive';

/**
 * Исправления специалистов в группе «Архив паник».
 * Как писать: ответить (reply) на файл или фото паники в группе — «на самом деле шлейф зарядки, после замены заработал».
 * Или без ответа: «№26 шлейф зарядки» (так бот увидит, только если он админ группы или у него выключен privacy mode).
 * Бот сохраняет текст в panic_fixes и ставит ✍. По этим исправлениям пополняется база кодов (Excel + panic_rules).
 */

const NOISE = /^(спасибо|спс|рахмет|ок|окей|ok|понял|ясно|да|нет|\+|👍|🔥|👌)[\s!.)]*$/i;

/** Номер паники из подписи сообщения бота: «📎 Panic №26 · …» или «📷 Фото к Panic №26». */
export const reportIdFromCaption = (s: unknown): number | null => {
  const m = /Panic №(\d{1,9})/.exec(String(s ?? ''));
  return m ? Number(m[1]) : null;
};

/** Разобрать сообщение: к какой панике и сам текст исправления. archived — номер паники по archive_msg_id (если нашли). */
export function parseFix(text: string, reply: any | null, archived: number | null): { reportId: number; body: string } | null {
  let body = text.trim();
  let reportId = archived ?? (reply ? reportIdFromCaption(reply.caption ?? reply.text) : null);
  if (!reportId) {
    // «№26 шлейф зарядки», «#26: шлейф», «Panic №26 — шлейф»
    const m = /^(?:panic\s*)?[№#]\s?(\d{1,9})\b[\s:.,—–-]*/i.exec(body);
    if (!m) return null;
    reportId = Number(m[1]);
    body = body.slice(m[0].length).trim();
  }
  if (body.length < 4 || NOISE.test(body)) return null;
  return { reportId, body: body.slice(0, 2000) };
}

/** Сообщение в группе архива. true — это исправление и мы его обработали. */
export async function handleArchiveFix(msg: any): Promise<boolean> {
  const chat = archiveChatId();
  if (!chat || msg?.chat?.id !== chat || !msg.from || msg.from.is_bot) return false;
  const text = String(msg.text ?? msg.caption ?? '').trim();
  if (!text || text.startsWith('/')) return false;

  const reply = msg.reply_to_message ?? null;
  let archived: number | null = null;
  if (reply?.message_id) {
    const { data } = await db().from('panic_reports').select('id').eq('archive_msg_id', reply.message_id).maybeSingle();
    if (data) archived = Number(data.id);
  }
  const fix = parseFix(text, reply, archived);
  if (!fix) return false;

  const { data: rep } = await db().from('panic_reports').select('id').eq('id', fix.reportId).maybeSingle();
  if (!rep) {
    await tgApi('sendMessage', { chat_id: chat, text: `Panic №${fix.reportId} не нашёлся. Ответьте прямо на сообщение с файлом паники.`, reply_parameters: { message_id: msg.message_id } });
    return true;
  }

  const { error } = await db().from('panic_fixes').insert({
    report_id: fix.reportId,
    author_id: msg.from.id,
    author: displayName(msg.from).slice(0, 100),
    text: fix.body,
    msg_id: msg.message_id,
  });
  if (error) {
    console.error('panic fix insert', error.message);
    await tgApi('sendMessage', { chat_id: chat, text: '⚠️ Не получилось записать исправление. Попробуйте позже.', reply_parameters: { message_id: msg.message_id } });
    return true;
  }

  // ✍ под сообщением — «записал». Если реакции в группе выключены — коротким ответом.
  const r: any = await tgApi('setMessageReaction', { chat_id: chat, message_id: msg.message_id, reaction: [{ type: 'emoji', emoji: '✍' }] }).catch(() => null);
  if (!r?.ok) {
    await tgApi('sendMessage', { chat_id: chat, text: `✍️ Исправление к Panic №${fix.reportId} записано.`, reply_parameters: { message_id: msg.message_id } });
  }
  return true;
}
