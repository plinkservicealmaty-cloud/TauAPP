import { db, tgApi, env, esc, ensureTelegramUser, isAdmin, notifyAdmins } from './server';
import { BRANDS } from './catalog';
import { readPanicFile, diagnose, diagnosisText, partsToBuy, needsSolder, maybeSolder, listingPartFor, type PanicInput } from './panic';
import { panicAllowed, panicMode, panicDailyLimit, loadPanicBase, reportRow, findOffers, type Offer } from './panic-db';
import { consultChatId, consultEnabled, consultGroupProblem, startConsult } from './consult';
import { archiveChatId, archiveFromChat, archiveFromPhoto } from './panic-archive';
import { photoEnabled, readPanicPhoto, keyCheck } from './panic-photo';
import { APP_VERSION } from './version';
import { tokenBalance, useToken, maybeRewardPanicInviter, inviteMessages, panicRefTokens } from './panic-tokens';

/** Разбор panic-full в боте: мастер присылает файл — бот отвечает, что менять, и показывает, у кого купить. */

const MAX_FILE = 8 * 1024 * 1024;
const BOARD_SUB = 'Сложный компонентный ремонт платы';

export function panicHelp(balance: number | null = null): string {
  const bot = ' → чат с этим ботом';
  const tokens =
    balance === null
      ? ''
      : `\n\n🪙 У вас <b>${balance}</b> токенов. 1 токен — за разбор, где ошибка найдена; не нашли — бесплатно. ` +
        `+${panicRefTokens()} токена за каждого приглашённого коллегу: /invite`;
  return (
    '🩺 <b>Разбор panic-full</b>\n\n' +
    'Пришлите сюда файл panic-full — бот скажет, что сломано и что менять, и покажет, у кого в TauAppAll есть деталь.\n\n' +
    '<b>Где взять файл на iPhone:</b>\n' +
    'Настройки → Конфиденциальность и безопасность → Аналитика и улучшения → Данные аналитики → ' +
    `файл <code>panic-full-…</code> (самый свежий) → «Поделиться» → Telegram${bot}.\n\n` +
    (photoEnabled() ? '📷 Можно прислать и скриншот или фото экрана с паникой — главное, чтобы было видно начало «panicString» (строку после «panic(cpu …»).\n\n' : '') +
    `До ${panicDailyLimit()} файлов в сутки.` +
    tokens
  );
}

/** Похоже на файл panic: .ips, в имени есть panic, или текст / JSON. */
export function looksLikePanicDoc(doc: any): boolean {
  const name = String(doc?.file_name || '').toLowerCase();
  const mime = String(doc?.mime_type || '').toLowerCase();
  return name.endsWith('.ips') || name.includes('panic') || name.endsWith('.txt') || name.endsWith('.json') || mime.startsWith('text/') || mime === 'application/json';
}

async function downloadText(fileId: string): Promise<string | null> {
  const r: any = await tgApi('getFile', { file_id: fileId }).catch(() => null);
  const path = r?.result?.file_path;
  if (!path) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${path}`).catch(() => null);
  if (!res?.ok) return null;
  return res.text();
}

const send = (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  tgApi('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

const priceText = (n: number) => `${Number(n).toLocaleString('ru-RU')} ₸`;
/** Обрезать по слову: «Шлейф беспроводной зарядки iPhone 14…» */
const short = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '').replace(/[\s(,.:;-]+$/, '') + '…');

/** Состояние разбора для админа: режим, значение на сервере, база. Чтобы сразу видеть, почему бот молчит. */
export async function panicStatus(): Promise<string> {
  const raw = (process.env.PANIC_ENABLED ?? '').trim();
  const mode = panicMode();
  const modeText = mode === 'all' ? 'включён для всех' : mode === 'testers' ? 'только тестеры и админы' : 'выключен';
  let baseText: string;
  const r = await db().from('panic_rules').select('id', { count: 'exact', head: true });
  if (r.error) baseText = 'таблиц нет — выполните supabase/panic.sql в Supabase';
  else baseText = r.count ? `${r.count} правил` : 'пустая — загрузите Excel в Админке → Panic-full';
  // Группы архива и специалистов: видит ли их бот
  const groupText = async (id: number | null, env: string) => {
    if (!id) return `не настроен (${env} пустой)`;
    const g: any = await tgApi('getChat', { chat_id: id }).catch(() => null);
    return g?.ok ? `✅ «${esc(g.result.title ?? String(id))}»` : `❌ ${esc(consultGroupProblem(g, id).replace(/CONSULT_CHAT_ID/g, env))}`;
  };
  const [archiveText, consultText] = await Promise.all([groupText(archiveChatId(), 'PANIC_ARCHIVE_CHAT_ID'), groupText(consultChatId(), 'CONSULT_CHAT_ID')]);
  return (
    `⚙️ <b>Разбор panic (видно только админам)</b>\n` +
    `Версия сайта: ${esc(APP_VERSION)}\n` +
    `Режим: <b>${modeText}</b> (PANIC_ENABLED = «${esc(raw || 'не задан')}»)\n` +
    `База кодов: ${baseText}\n` +
    `Архив паник: ${archiveText}\n` +
    `Консультации: ${consultText}\n` +
    `Разбор по фото: ${photoEnabled() ? '✅ включён' : 'выключен (нет ANTHROPIC_API_KEY)'}\n` +
    (photoEnabled() ? `Ключ Anthropic: ${esc(keyCheck())}\n` : '') +
    (mode === 'off' ? '\nЧтобы включить: Vercel → Settings → Environment Variables → PANIC_ENABLED = testers → Save → Deployments → Redeploy. Без Redeploy новые переменные не применяются.' : '')
  );
}

/** Документ в чате с ботом. true — это был panic-файл и мы ответили. */
export async function handlePanicDocument(msg: any): Promise<boolean> {
  const doc = msg.document;
  const from = msg.from;
  if (!doc || !from || !looksLikePanicDoc(doc)) return false;
  if (!panicAllowed(from.id)) {
    // Мастера пока ничего не видят, а админу объясняем, почему бот молчит
    if (!isAdmin(from.id)) return false;
    await send(msg.chat.id, await panicStatus());
    return true;
  }
  try {
    return await processPanicDocument(msg);
  } catch (e) {
    console.error('panic document', e);
    const why = String((e as Error)?.message || e).slice(0, 300);
    await send(msg.chat.id, isAdmin(from.id) ? `⚠️ Ошибка разбора: <code>${esc(why)}</code>` : 'Не получилось разобрать файл. Попробуйте ещё раз чуть позже.');
    return true;
  }
}

/** Общие проверки перед разбором: блокировка, лимит в сутки, токены. null — уже ответили, разбор не делаем. */
async function precheck(msg: any): Promise<{ admin: boolean; balance: number | null } | null> {
  const from = msg.from;
  const chat = msg.chat.id;
  const user = await ensureTelegramUser(from);
  if (user.blocked) return null;

  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error: cErr } = await db().from('panic_reports').select('id', { count: 'exact', head: true }).eq('user_id', from.id).gt('created_at', since);
  if (cErr) {
    console.error('panic_reports:', cErr.message);
    await send(chat, 'Разбор panic временно недоступен. Попробуйте позже.');
    return null;
  }
  const admin = isAdmin(from.id);
  if ((count ?? 0) >= panicDailyLimit() && !admin) {
    await send(chat, `На сегодня лимит — ${panicDailyLimit()} разборов. Завтра можно снова. Если срочно — нажмите «Консультация» под последним разбором.`);
    return null;
  }

  // Токены: null — ещё не подключены (старая база), тогда без ограничений
  const balance = await tokenBalance(from.id);
  if (balance !== null && balance <= 0 && !admin) {
    await send(
      chat,
      `🪙 Токены закончились (остаток: 0).\n\nПригласите коллегу — за каждого, кто пришлёт свой первый panic-full, вам <b>+${panicRefTokens()}</b> токена.`,
      { reply_markup: { inline_keyboard: [[{ text: `🎁 Получить +${panicRefTokens()} токена`, callback_data: 'pinv' }]] } },
    );
    return null;
  }
  return { admin, balance };
}

async function processPanicDocument(msg: any): Promise<boolean> {
  const doc = msg.document;
  const chat = msg.chat.id;
  if (doc.file_size && doc.file_size > MAX_FILE) {
    await send(chat, 'Файл слишком большой. Пришлите сам файл <code>panic-full-…</code> из «Данных аналитики».');
    return true;
  }
  const pre = await precheck(msg);
  if (!pre) return true;

  await tgApi('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => null);
  const raw = await downloadText(doc.file_id);
  if (raw === null) {
    await send(chat, 'Не получилось скачать файл. Попробуйте отправить ещё раз.');
    return true;
  }
  const input = readPanicFile(raw);
  if (!input) {
    await send(chat, 'Это не похоже на panic-full.\n\n' + panicHelp());
    return true;
  }
  if (input.bugType && input.bugType !== '210') {
    await send(chat, 'Это отчёт другого типа, а нужен файл, имя которого начинается с <code>panic-full</code>.\n\n' + panicHelp());
    return true;
  }
  return finishPanic(msg, input, pre, 'file');
}

/** Фото или скриншот panic (или картинка, отправленная файлом). true — обработали. */
export async function handlePanicPhoto(msg: any): Promise<boolean> {
  const from = msg.from;
  const photo = Array.isArray(msg.photo) && msg.photo.length ? msg.photo[msg.photo.length - 1] : null;
  const docMime = String(msg.document?.mime_type || '').toLowerCase();
  const imgDoc = msg.document && /^image\/(jpe?g|png|webp|gif)$/.test(docMime) ? msg.document : null;
  const file = photo || imgDoc;
  if (!from || !panicAllowed(from.id)) return false;
  const admin = isAdmin(from.id);
  // HEIC / HEIF (фото iPhone, отправленное файлом) ИИ не читает — просим отправить как фото
  if (!file && /^image\/hei[cf]/.test(docMime)) {
    await send(msg.chat.id, '📷 Это фото в формате HEIC — отправьте его как <b>фото</b> (не файлом), или сделайте скриншот экрана.');
    return true;
  }
  if (!file) return false;
  if (!photoEnabled()) {
    // Мастерам — тишина (как раньше), админу — почему не работает
    if (!admin) return false;
    await send(msg.chat.id, '📷 Разбор по фото выключен: на сервере нет <code>ANTHROPIC_API_KEY</code>. Добавьте ключ в Vercel → Environment Variables и сделайте <b>Redeploy</b>.');
    return true;
  }
  try {
    if (file.file_size && file.file_size > MAX_FILE) {
      await send(msg.chat.id, 'Фото слишком большое. Пришлите обычный скриншот или сам файл panic-full.');
      return true;
    }
    const pre = await precheck(msg);
    if (!pre) return true;
    // Сразу показываем, что фото дошло: ИИ читает его 5–20 секунд
    await send(msg.chat.id, '📷 Читаю фото, это займёт до 20 секунд…');
    await tgApi('sendChatAction', { chat_id: msg.chat.id, action: 'typing' }).catch(() => null);
    const bytes = await downloadBytes(file.file_id);
    if (!bytes) {
      await send(msg.chat.id, 'Не получилось скачать фото. Попробуйте отправить ещё раз.');
      return true;
    }
    const mime = imgDoc ? String(imgDoc.mime_type).toLowerCase() : 'image/jpeg';
    const r = await readPanicPhoto(bytes, mime === 'image/jpg' ? 'image/jpeg' : mime);
    if (r.error) {
      // Админу — точная причина от Anthropic (ключ, баланс, модель), мастеру — просьба прислать файл
      await send(
        msg.chat.id,
        admin
          ? `⚠️ Фото не распознано. Anthropic: <code>${esc(r.error.slice(0, 300))}</code>\n\nПроверьте ключ, баланс (console.anthropic.com → Billing) и модель (<code>PANIC_PHOTO_MODEL</code>).`
          : 'Не получилось распознать фото — пришлите, пожалуйста, сам файл panic-full.\n\n' + panicHelp(),
      );
      return true;
    }
    if (!r.input) {
      await send(
        msg.chat.id,
        '📷 На фото не нашли panic-full. Сфотографируйте экран так, чтобы было видно <code>"product"</code> и начало <code>"panicString"</code> (строку после «panic(cpu …»), или пришлите сам файл.\n\n' +
          panicHelp(),
      );
      return true;
    }
    return await finishPanic(msg, r.input, pre, 'photo', { modelBy: r.modelBy ?? null, readable: r.readable });
  } catch (e) {
    console.error('panic photo', e);
    const why = String((e as Error)?.message || e).slice(0, 300);
    await send(msg.chat.id, isAdmin(from.id) ? `⚠️ Ошибка разбора фото: <code>${esc(why)}</code>` : 'Не получилось разобрать фото. Пришлите, пожалуйста, сам файл panic-full.');
    return true;
  }
}

async function downloadBytes(fileId: string): Promise<Buffer | null> {
  const r: any = await tgApi('getFile', { file_id: fileId }).catch(() => null);
  const path = r?.result?.file_path;
  if (!path) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${process.env.BOT_TOKEN}/${path}`).catch(() => null);
  if (!res?.ok) return null;
  return Buffer.from(await res.arrayBuffer());
}

/** Разбор → ответ (где купить, токены, кнопки) → архив → награда пригласившему. Общий для файла и фото. */
async function finishPanic(
  msg: any,
  input: PanicInput,
  pre: { admin: boolean; balance: number | null },
  kind: 'file' | 'photo',
  photo?: { modelBy: 'product' | 'board' | null; readable: string },
): Promise<boolean> {
  const from = msg.from;
  const chat = msg.chat.id;
  const { admin, balance } = pre;

  const base = await loadPanicBase();
  if (!base.rules.length) {
    await send(chat, 'База кодов ещё не загружена. Администратор скоро её добавит.');
    return true;
  }
  const d = diagnose(input, base.rules, base.models);
  const { data: rep, error } = await db().from('panic_reports').insert(reportRow(from.id, d)).select('id').single();
  if (error) console.error('panic report insert', error.message);
  const reportId = rep ? Number(rep.id) : null;

  // Где купить: по 2 предложения поставщиков на каждую деталь (до трёх деталей)
  const parts = partsToBuy(d);
  const { data: u } = await db().from('users').select('city').eq('id', from.id).maybeSingle();
  const city = (u?.city as string | null) ?? null;
  const found = await Promise.all(parts.slice(0, 3).map((p) => findOffers(p, d.model, city, 2)));
  const offers: Offer[] = [];
  for (const list of found) for (const o of list) if (!offers.some((x) => x.id === o.id)) offers.push(o);

  // По фото: без кодов, только модель — мастер сверит; коды видны в архиве и админке
  let note = '';
  if (kind === 'photo') {
    note = `📷 <b>Разобрано по фото</b>${d.model ? ` (${esc(d.model)})` : ''}. Если что-то прочитано неверно — пришлите сам файл.\n`;
    // Модель не гадаем: если на фото нет строки "product", честно говорим, откуда взяли модель или что её нет
    if (!d.model) note += '⚠️ <b>Модель на фото не видна</b> — разбор общий, коды датчиков у каждой модели свои. Пришлите фото начала файла, где видно <code>"product"</code>, или сам файл.\n';
    else if (photo?.modelBy === 'board') note += `ℹ️ Модель определена по коду платы, строки <code>"product"</code> на фото нет — проверьте, что это ${esc(d.model)}.\n`;
    if (photo && photo.readable !== 'good') note += '✂️ На фото видна только часть файла — часть ошибок могла не попасть в кадр.\n';
    note += '\n';
  }
  let text = note + diagnosisText(d, true);
  if (offers.length) {
    text +=
      `\n\n🛒 <b>Есть у поставщиков TauAppAll:</b>\n` +
      offers.map((o) => `• ${esc(o.title)} — <b>${priceText(o.price)}</b> · ${esc(o.company)}, ${esc(o.city)}${o.inStock ? '' : ' (под заказ)'}`).join('\n');
  } else if (parts.length) {
    text += '\n\n🛒 У поставщиков TauAppAll этой детали пока нет — нажмите «Ищу запчасть», продавцы пришлют цены.';
  }

  // Отчёт токенов: списываем только если ошибка найдена
  if (balance !== null) {
    let line: string;
    if (admin) line = `🪙 Админ — токен не списывается (остаток: ${balance})`;
    else if (d.recognized) {
      const rest = await useToken(from.id);
      line = rest === null ? '🪙 Токен не списан (ошибка базы)' : rest < 0 ? '🪙 Токены закончились' : `🪙 Списан 1 токен (остаток: <b>${rest}</b>)`;
    } else line = `🪙 Токен не списан — ошибку не нашли в базе (остаток: <b>${balance}</b>)`;
    text += `\n\n${line}\n🎁 +${panicRefTokens()} токена за каждого приглашённого коллегу: /invite`;
  }

  const app = env.appUrl();
  const rows: any[][] = [];
  if (app) {
    for (const o of offers.slice(0, 4)) {
      rows.push([{ text: `🛒 ${short(o.title, 38)} — ${priceText(o.price)}`, web_app: { url: `${app}/product/${o.id}` } }]);
    }
    if (parts.length) {
      const brand = d.model ? BRANDS.find((b) => b.models.includes(d.model!))?.name : null;
      const lp = listingPartFor(parts[0].name);
      const search = new URLSearchParams();
      if (brand && d.model) {
        search.set('brand', brand);
        search.set('model', d.model);
      }
      if (lp) search.set('part', lp);
      else search.set('q', `${d.model ?? ''} ${parts[0].keywords[0] ?? ''}`.trim());
      const wanted = new URLSearchParams();
      if (brand && d.model) {
        wanted.set('brand', brand);
        wanted.set('model', d.model);
      }
      if (lp) wanted.set('part', lp);
      wanted.set('note', `По panic-full: ${parts.map((p) => p.name).join(', ')}`.slice(0, 100));
      rows.push([
        { text: '🔎 Искать в TauAppAll', web_app: { url: `${app}/?${search}` } },
        { text: '📣 Ищу запчасть', web_app: { url: `${app}/wanted/new?${wanted}` } },
      ]);
    }
    if (needsSolder(d) || maybeSolder(d)) {
      rows.push([{ text: '🛠 Мастера по ремонту плат', web_app: { url: `${app}/outsource?section=repair&sub=${encodeURIComponent(BOARD_SUB)}` } }]);
    }
  }
  if (reportId && consultEnabled()) rows.push([{ text: '💬 Консультация специалиста', callback_data: `pc:${reportId}` }]);
  if (reportId) {
    rows.push([
      { text: '✅ Верно', callback_data: `pf:${reportId}:1` },
      { text: '❌ Не то', callback_data: `pf:${reportId}:0` },
    ]);
  }
  if (balance !== null) rows.push([{ text: `🎁 +${panicRefTokens()} токена за коллегу`, callback_data: 'pinv' }]);
  await send(chat, text, rows.length ? { reply_markup: { inline_keyboard: rows } } : {});
  // Архив: копия файла (или фото + распознанный текст) в закрытую группу — после ответа мастеру
  if (reportId) {
    const save = kind === 'photo' ? archiveFromPhoto(msg, input, reportId, d) : archiveFromChat(msg, reportId, d);
    await save.catch((e) => console.error('panic archive', e));
  }
  // Первый panic-full приглашённого → пригласившему +2 токена
  await maybeRewardPanicInviter(from);
  return true;
}

const ASK_RE = /Разбор №(\d+): что оказалось/;

/** /invite и кнопка «🎁 +2 токена»: объяснение + сообщение для пересылки коллеге. */
export async function sendInvite(chatId: number) {
  const m = await inviteMessages(chatId);
  if (!m) {
    await send(chatId, 'Не получилось сделать ссылку-приглашение. Попробуйте позже.');
    return;
  }
  await send(chatId, m[0]);
  await send(chatId, m[1]);
}

/** Кнопки под разбором: ✅ / ❌ и «Консультация». true — наша кнопка. */
export async function onPanicCallback(cb: any): Promise<boolean> {
  const data = String(cb.data || '');
  const fb = data.match(/^pf:(\d+):([01])$/);
  if (fb) {
    const id = Number(fb[1]);
    const good = fb[2] === '1';
    const { error } = await db()
      .from('panic_reports')
      .update({ feedback: good ? 1 : -1, feedback_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', cb.from.id);
    await tgApi('answerCallbackQuery', {
      callback_query_id: cb.id,
      text: error ? 'Не получилось сохранить' : good ? '✅ Спасибо! Это помогает базе.' : 'Спасибо, учтём',
    });
    if (!error) {
      await send(cb.from.id, `📝 Разбор №${id}: что оказалось на самом деле? Ответьте на это сообщение одной строкой — например, «поменял нижний шлейф». Так база станет точнее.`, {
        reply_markup: { force_reply: true, input_field_placeholder: 'Что заменили в итоге?' },
      });
    }
    return true;
  }
  if (data === 'pinv') {
    await tgApi('answerCallbackQuery', { callback_query_id: cb.id });
    await sendInvite(cb.from.id);
    return true;
  }
  const cs = data.match(/^pc:(\d+)$/);
  if (cs) {
    await startConsult(cb, Number(cs[1]));
    return true;
  }
  return false;
}

/** Ответ на «что оказалось на самом деле?» → в разбор (feedback_note) и админам. true — обработано. */
export async function handleFeedbackReply(msg: any): Promise<boolean> {
  const asked = msg.reply_to_message;
  const m = asked?.from?.is_bot && typeof asked.text === 'string' ? asked.text.match(ASK_RE) : null;
  if (!m || typeof msg.text !== 'string' || !msg.from) return false;
  const id = Number(m[1]);
  const note = msg.text.trim().slice(0, 300);
  if (!note) return true;
  const { data, error } = await db()
    .from('panic_reports')
    .update({ feedback_note: note, feedback_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', msg.from.id)
    .select('model,product,codes,feedback')
    .maybeSingle();
  if (error || !data) {
    await send(msg.chat.id, 'Не нашли этот разбор.');
    return true;
  }
  await send(msg.chat.id, '🙏 Спасибо! Записали — по таким ответам специалист уточняет базу.');
  await notifyAdmins(
    `📝 <b>Panic №${id}</b> ${data.feedback === 1 ? '✅' : data.feedback === -1 ? '❌' : ''}\n` +
      `${esc(data.model || data.product || '—')} · ${esc((data.codes ?? []).join(', ') || '—')}\n` +
      `Мастер: «${esc(note)}»`,
  );
  return true;
}
