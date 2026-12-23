import crypto from 'crypto';
import { db, env } from './server';
import { LEGAL } from './legal';

/**
 * Push-уведомления на сайте и в Android-приложении (Web Push: RFC 8291 — шифрование, RFC 8292 — VAPID).
 * Без сторонних библиотек: только crypto из Node.
 * Ключ VAPID выводится из SESSION_SECRET / BOT_TOKEN (как подпись сессий) — отдельных переменных не нужно.
 * Можно задать свой: VAPID_PRIVATE_KEY (base64url, открытый ключ считается из него). Если ключ поменяется, подписки придётся включить заново.
 * Подписки — в push_subs (supabase/growth.sql). Мёртвые подписки (404/410) удаляются сами.
 */

export type PushPayload = { title: string; body: string; url: string; tag?: string };
type Sub = { endpoint: string; p256dh: string; auth: string; fails?: number };
type Keys = { publicKey: Buffer; privateKey: Buffer; publicB64: string };

const b64u = (b: Buffer) => b.toString('base64url');
const fromB64u = (s: string) => Buffer.from(s, 'base64url');
const hmac = (key: Buffer, data: Buffer) => crypto.createHmac('sha256', key).update(data).digest();

let _keys: Keys | null = null;
export function vapidKeys(): Keys | null {
  if (_keys) return _keys;
  let priv: Buffer;
  const own = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (own) priv = fromB64u(own);
  else {
    const base = process.env.SESSION_SECRET || process.env.BOT_TOKEN;
    if (!base) return null;
    priv = hmac(Buffer.from('TauAppAll-vapid-v1'), Buffer.from(base));
  }
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    const pub = ecdh.getPublicKey(); // 65 байт: 0x04 || x || y
    _keys = { publicKey: pub, privateKey: priv, publicB64: b64u(pub) };
    return _keys;
  } catch (e) {
    console.error('vapid key', e);
    return null;
  }
}

/** Подпись VAPID (JWT ES256) для сервиса уведомлений (aud — его адрес). */
export function vapidJwt(aud: string, keys: Keys, now = Math.floor(Date.now() / 1000)): string {
  const header = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payload = b64u(Buffer.from(JSON.stringify({ aud, exp: now + 12 * 3600, sub: `mailto:${LEGAL.email}` })));
  const key = crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', d: b64u(keys.privateKey), x: b64u(keys.publicKey.subarray(1, 33)), y: b64u(keys.publicKey.subarray(33, 65)) },
    format: 'jwk',
  });
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${b64u(sig)}`;
}

/** Шифрование тела уведомления (aes128gcm, одна запись). asPrivate и salt — только для проверки по примеру из RFC 8291. */
export function encryptPayload(plaintext: Buffer, uaPublic: Buffer, authSecret: Buffer, opts: { asPrivate?: Buffer; salt?: Buffer } = {}) {
  const ecdh = crypto.createECDH('prime256v1');
  if (opts.asPrivate) ecdh.setPrivateKey(opts.asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = opts.salt ?? crypto.randomBytes(16);

  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info'), Buffer.from([0]), uaPublic, asPublic]);
  const ikm = hmac(prkKey, Buffer.concat([keyInfo, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm'), Buffer.from([0, 1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce'), Buffer.from([0, 1])])).subarray(0, 12);

  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, ct]);
}

/** Куда можно слать: только известные сервисы уведомлений браузеров (не произвольные адреса). */
export function allowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
}

/** Отправить одно уведомление. Возвращает HTTP-код сервиса (0 — не дошло). */
export async function sendPush(sub: Sub, p: PushPayload): Promise<number> {
  const keys = vapidKeys();
  if (!keys || !allowedEndpoint(sub.endpoint)) return 0;
  const body = encryptPayload(Buffer.from(JSON.stringify(p)), fromB64u(sub.p256dh), fromB64u(sub.auth));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      TTL: '86400',
      Urgency: 'normal',
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      Authorization: `vapid t=${vapidJwt(new URL(sub.endpoint).origin, keys)}, k=${keys.publicB64}`,
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  return res?.status ?? 0;
}

let tableMissing = false;

/** Всем устройствам человека, где включены уведомления. Возвращает, сколько дошло. */
export async function pushToUser(userId: number, p: PushPayload): Promise<number> {
  if (tableMissing || !(userId > 0)) return 0;
  const { data, error } = await db().from('push_subs').select('endpoint,p256dh,auth,fails').eq('user_id', userId).limit(10);
  if (error) {
    if (/push_subs/.test(error.message)) tableMissing = true; // не выполнен supabase/growth.sql
    return 0;
  }
  if (!data?.length) return 0;
  let ok = 0;
  await Promise.all(
    (data as Sub[]).map(async (s) => {
      const st = await sendPush(s, p);
      if (st >= 200 && st < 300) {
        ok++;
        await db().from('push_subs').update({ last_ok_at: new Date().toISOString(), fails: 0 }).eq('endpoint', s.endpoint);
      } else if (st === 404 || st === 410 || (s.fails ?? 0) >= 20) {
        await db().from('push_subs').delete().eq('endpoint', s.endpoint); // подписка больше не действует
      } else {
        await db().from('push_subs').update({ fails: (s.fails ?? 0) + 1 }).eq('endpoint', s.endpoint);
      }
    }),
  );
  return ok;
}

export async function pushCount(userId: number): Promise<number> {
  const { count, error } = await db().from('push_subs').select('endpoint', { count: 'exact', head: true }).eq('user_id', userId);
  return error ? 0 : (count ?? 0);
}

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Сообщение бота (HTML + кнопки) → уведомление: первая строка — заголовок, остальное — текст, ссылка — из кнопки. */
export function pushFromTelegram(html: string, extra: any = {}, fallbackUrl = '/'): PushPayload {
  const text = unescape(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''));
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const app = env.appUrl();
  let url = fallbackUrl;
  for (const row of extra?.reply_markup?.inline_keyboard ?? []) {
    for (const b of row ?? []) {
      const u: unknown = b?.web_app?.url || b?.url;
      if (typeof u === 'string' && app && u.startsWith(app) && url === fallbackUrl) url = u.slice(app.length) || '/';
    }
  }
  return { title: (lines[0] || 'TauAppAll').slice(0, 90), body: lines.slice(1).join('\n').slice(0, 300), url };
}
