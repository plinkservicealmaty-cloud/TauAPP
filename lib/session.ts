import crypto from 'crypto';

/**
 * Сессия для входа вне Telegram (приложение на экране телефона).
 * Токен: v1.<userId>.<expires>.<подпись HMAC-SHA256>. Хранится на телефоне, в базе ничего не пишем.
 * Ключ берётся из SESSION_SECRET, а если его нет — выводится из BOT_TOKEN.
 */
const DAY = 86400;
export const SESSION_DAYS = 90;
export const LOGIN_CODE_TTL_MS = 10 * 60 * 1000;

function key(): Buffer | null {
  const base = process.env.SESSION_SECRET || process.env.BOT_TOKEN;
  return base ? crypto.createHmac('sha256', 'TauAppAll-session-v1').update(base).digest() : null;
}

const sign = (k: Buffer, body: string) => crypto.createHmac('sha256', k).update(body).digest('base64url');

export function signSession(userId: number, days = SESSION_DAYS): string {
  const k = key();
  if (!k) throw new Error('Нет BOT_TOKEN/SESSION_SECRET для подписи сессии');
  const exp = Math.floor(Date.now() / 1000) + days * DAY;
  const body = `v1.${userId}.${exp}`;
  return `${body}.${sign(k, body)}`;
}

/** Возвращает id пользователя или null, если токен поддельный или истёк. */
export function verifySession(token: string): number | null {
  const k = key();
  const m = /^v1\.(\d{1,15})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(token || '');
  if (!k || !m) return null;
  const calc = sign(k, `v1.${m[1]}.${m[2]}`);
  if (!crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(m[3]))) return null;
  if (Number(m[2]) < Date.now() / 1000) return null;
  return Number(m[1]);
}

/** Подписанные данные (например, состояние входа через Google в cookie): base64url(JSON).подпись */
export function sealData(data: unknown): string {
  const k = key();
  if (!k) throw new Error('Нет BOT_TOKEN/SESSION_SECRET для подписи');
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${body}.${sign(k, `seal.${body}`)}`;
}
export function openData<T = any>(sealed: string | null | undefined): T | null {
  const k = key();
  const m = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/.exec(sealed || '');
  if (!k || !m) return null;
  const calc = sign(k, `seal.${m[1]}`);
  if (!crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(m[2]))) return null;
  try {
    return JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

/** Случайный код входа: 32 символа [A-Za-z0-9_-] — помещается в ссылку t.me/bot?start=login_… */
export const newLoginCode = () => crypto.randomBytes(24).toString('base64url');
export const isLoginCode = (s: string) => /^[A-Za-z0-9_-]{32}$/.test(s);

/** «iPhone · Safari» — чтобы в боте было видно, с какого устройства входят. */
export function deviceLabel(ua: string | null): string {
  const s = ua || '';
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X/.test(s) ? 'Mac' : /Linux/.test(s) ? 'Linux' : 'устройство';
  const br = /YaBrowser/.test(s) ? 'Яндекс Браузер' : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox|FxiOS/.test(s) ? 'Firefox' : /CriOS|Chrome/.test(s) ? 'Chrome' : /Safari/.test(s) ? 'Safari' : 'браузер';
  return `${os} · ${br}`;
}
