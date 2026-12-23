import { createHmac, timingSafeEqual } from 'node:crypto';
import { notifyAdmins, esc } from './server';

/**
 * WhatsApp Cloud API (Meta) — бот пишет поставщикам в WhatsApp и получает их ответы.
 * Настройки на Vercel:
 *   WA_PHONE_ID      — Phone number ID из Meta for Developers → WhatsApp → API Setup
 *   WA_TOKEN         — постоянный токен системного пользователя (или временный токен для теста, живёт 24 ч)
 *   WA_VERIFY_TOKEN  — любая случайная строка; её же указать при подключении вебхука в Meta
 *   WA_APP_SECRET    — App secret приложения Meta (проверка подписи вебхука); обязателен — без него вебхук отклоняется
 *   WA_TEMPLATE      — имя одобренного шаблона для заявок (нужен, когда поставщик не писал боту больше 24 ч)
 *   WA_TEMPLATE_LANG — язык шаблона (по умолчанию ru)
 *   WA_API_VERSION   — версия Graph API (по умолчанию v25.0)
 * Правило WhatsApp: писать поставщику свободным текстом можно только 24 часа после его последнего сообщения.
 * Раньше или позже — только одобренным шаблоном. Ответы поставщика и наши ответы в окне — бесплатно.
 */

export const waApiVersion = () => (process.env.WA_API_VERSION || 'v25.0').trim();
export const waPhoneId = () => (process.env.WA_PHONE_ID || '').trim();
const waToken = () => (process.env.WA_TOKEN || '').trim();
export const waEnabled = () => !!waPhoneId() && !!waToken();
export const waVerifyToken = () => (process.env.WA_VERIFY_TOKEN || '').trim();
export const waAppSecret = () => (process.env.WA_APP_SECRET || '').trim();
export const waTemplate = () => (process.env.WA_TEMPLATE || '').trim();
export const waTemplateLang = () => (process.env.WA_TEMPLATE_LANG || 'ru').trim();

/** Окно WhatsApp: 24 часа после последнего сообщения поставщика (берём с запасом). */
export const WA_WINDOW_MS = 23 * 3600_000;
export const inWindow = (lastInboundAt: string | null | undefined) =>
  !!lastInboundAt && Date.now() - new Date(lastInboundAt).getTime() < WA_WINDOW_MS;

export type WaResult = { ok: true; id: string } | { ok: false; error: string; code: number | null; hint: string };

/** Что значит код ошибки Meta — чтобы админ понял, что чинить. */
export function waErrorHint(code: number | null, message = ''): string {
  switch (code) {
    case 131047:
      return 'Поставщик не писал боту больше 24 часов — такое сообщение можно отправить только одобренным шаблоном (WA_TEMPLATE).';
    case 131030:
      return 'Номер не в списке получателей тестового номера. Meta for Developers → WhatsApp → API Setup → «To» → добавьте номер (до 5 штук).';
    case 131026:
      return 'У этого номера нет WhatsApp, или он заблокировал бизнес-номер.';
    case 131056:
    case 130429:
      return 'Слишком много сообщений — подождите несколько минут.';
    case 131049:
      return 'WhatsApp ограничил маркетинговые сообщения этому номеру. Шаблон заявки должен быть категории UTILITY.';
    case 132000:
      return 'Число параметров не совпадает с шаблоном: проверьте, что в шаблоне ровно три подстановки {{1}}, {{2}}, {{3}}.';
    case 132001:
      return 'Шаблон не найден или не одобрен: проверьте имя WA_TEMPLATE и язык WA_TEMPLATE_LANG (ru).';
    case 132012:
      return 'Параметр шаблона не подходит по формату (переносы строк или лишние пробелы).';
    case 133010:
      return 'Номер не зарегистрирован в Cloud API: Meta for Developers → WhatsApp → API Setup → зарегистрируйте номер.';
    case 131042:
      return 'Проблема с оплатой или бизнес-аккаунтом Meta: проверьте способ оплаты в WhatsApp Manager.';
    case 190:
      return 'Токен WA_TOKEN недействителен или истёк. Временный токен живёт 24 часа — создайте постоянный (System User) и обновите переменную.';
    case 100:
      return /phone|Unsupported post request|does not exist/i.test(message)
        ? 'Проверьте WA_PHONE_ID: это Phone number ID (число из 15–16 цифр), а не сам номер телефона.'
        : 'Неверный параметр запроса — проверьте WA_PHONE_ID и имя шаблона.';
    case 10:
    case 200:
      return 'У токена нет прав: при создании токена отметьте whatsapp_business_messaging и whatsapp_business_management.';
    case 80007:
      return 'Исчерпан лимит сообщений этого номера на сегодня.';
    default:
      return '';
  }
}

let lastAlert = 0;
/** Админам — о сломанной настройке (токен, оплата), не чаще раза в 30 минут. */
async function alertAdmins(text: string) {
  if (Date.now() - lastAlert < 30 * 60_000) return;
  lastAlert = Date.now();
  await notifyAdmins(`⚠️ <b>WhatsApp для поставщиков не работает</b>\n${esc(text)}`).catch(() => null);
}

async function call(body: Record<string, unknown>): Promise<WaResult> {
  if (!waEnabled()) return { ok: false, error: 'WhatsApp не настроен: нет WA_PHONE_ID или WA_TOKEN', code: null, hint: '' };
  const res = await fetch(`https://graph.facebook.com/${waApiVersion()}/${waPhoneId()}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${waToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...body }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e) => {
    console.error('whatsapp fetch', e);
    return null;
  });
  if (!res) return { ok: false, error: 'Нет связи с graph.facebook.com', code: null, hint: '' };
  const json: any = await res.json().catch(() => null);
  if (!res.ok) {
    const err = json?.error ?? {};
    const code = Number.isFinite(Number(err.code)) ? Number(err.code) : null;
    const details = err.error_data?.details ? ` — ${err.error_data.details}` : '';
    const error = `${err.message || `HTTP ${res.status}`}${details}`;
    console.error('whatsapp error', res.status, code, error);
    if (code === 190 || code === 131042 || code === 10 || code === 200) await alertAdmins(`${error}\n${waErrorHint(code, error)}`);
    return { ok: false, error, code, hint: waErrorHint(code, error) };
  }
  return { ok: true, id: String(json?.messages?.[0]?.id || '') };
}

/** Обычное текстовое сообщение (только в 24-часовом окне). replyTo — ответить на сообщение поставщика. */
export const waSendText = (to: string, text: string, replyTo?: string | null) =>
  call({
    to,
    type: 'text',
    text: { body: text.slice(0, 4000), preview_url: false },
    ...(replyTo ? { context: { message_id: replyTo } } : {}),
  });

/** В параметрах шаблона нельзя переносы строк и больше 4 пробелов подряд. */
export const templateParam = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 500) || '—';

/** Сообщение по одобренному шаблону (работает и вне 24-часового окна). params — подстановки {{1}}, {{2}}… */
export const waSendTemplate = (to: string, name: string, lang: string, params: string[]) =>
  call({
    to,
    type: 'template',
    template: {
      name,
      language: { code: lang },
      ...(params.length ? { components: [{ type: 'body', parameters: params.map((t) => ({ type: 'text', text: templateParam(t) })) }] } : {}),
    },
  });

/** Пометить сообщение поставщика прочитанным (две синие галочки). Ошибки не важны. */
export async function waMarkRead(messageId: string) {
  if (!waEnabled() || !messageId) return;
  await fetch(`https://graph.facebook.com/${waApiVersion()}/${waPhoneId()}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${waToken()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

/**
 * Подпись вебхука X-Hub-Signature-256 = sha256=HMAC(App secret, тело).
 * Без WA_APP_SECRET вебхук НЕ принимаем: адрес публичный, и любой мог бы прислать «ответ поставщика» с ценой
 * или «СТОП» от его имени. Админам — напоминание задать переменную (не чаще раза в 30 минут).
 */
export function waVerifySignature(rawBody: string, header: string | null): boolean {
  const secret = waAppSecret();
  if (!secret) {
    alertAdmins('Вебхук WhatsApp отклонён: на Vercel не задан WA_APP_SECRET (Meta → App settings → Basic → App secret). Задайте и сделайте Redeploy.').catch(() => null);
    return false;
  }
  if (!header || !header.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Входящее сообщение из вебхука в удобном виде. */
export type WaInbound = {
  waId: string; // идентификатор сообщения (wamid…)
  from: string; // номер поставщика, только цифры
  name: string | null; // имя из профиля WhatsApp
  text: string; // текст, или заголовок нажатой кнопки, или «[фото]»
  type: string;
  replyTo: string | null; // на какое сообщение бота ответил
  timestamp: number;
};

export type WaStatus = { waId: string; status: string; error: string | null; recipient: string };

/** Разобрать тело вебхука Meta: сообщения и статусы доставки. */
export function parseWebhook(body: any): { messages: WaInbound[]; statuses: WaStatus[] } {
  const messages: WaInbound[] = [];
  const statuses: WaStatus[] = [];
  if (body?.object !== 'whatsapp_business_account') return { messages, statuses };
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const v = change?.value;
      if (!v || change.field !== 'messages') continue;
      const names = new Map<string, string>();
      for (const c of v.contacts ?? []) if (c?.wa_id && c?.profile?.name) names.set(String(c.wa_id), String(c.profile.name));
      for (const m of v.messages ?? []) {
        const from = String(m.from || '').replace(/\D/g, '');
        if (!m.id || !from) continue;
        let text = '';
        if (m.type === 'text') text = String(m.text?.body || '');
        else if (m.type === 'button') text = String(m.button?.text || m.button?.payload || '');
        else if (m.type === 'interactive') text = String(m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '');
        else if (m.type === 'image' || m.type === 'video' || m.type === 'document') text = String(m[m.type]?.caption || `[${m.type === 'image' ? 'фото' : m.type === 'video' ? 'видео' : 'файл'}]`);
        else if (m.type === 'audio' || m.type === 'voice') text = '[голосовое]';
        else if (m.type === 'reaction') continue; // реакции не разбираем
        else text = `[${m.type}]`;
        messages.push({
          waId: String(m.id),
          from,
          name: names.get(from) ?? null,
          text: text.trim().slice(0, 2000),
          type: String(m.type || ''),
          replyTo: m.context?.id ? String(m.context.id) : null,
          timestamp: Number(m.timestamp) || Math.floor(Date.now() / 1000),
        });
      }
      for (const s of v.statuses ?? []) {
        if (!s?.id) continue;
        const e = s.errors?.[0];
        statuses.push({
          waId: String(s.id),
          status: String(s.status || ''),
          error: e ? `${e.code ? `${e.code}: ` : ''}${e.title || e.message || ''}${e.error_data?.details ? ` — ${e.error_data.details}` : ''}` : null,
          recipient: String(s.recipient_id || '').replace(/\D/g, ''),
        });
      }
    }
  }
  return { messages, statuses };
}
