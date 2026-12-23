import crypto from 'crypto';
import { HttpError, env, type DbUser } from './server';

/**
 * Вход через Google (OAuth 2.0 / OpenID Connect, «код + PKCE»).
 * Ключи — GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET в Vercel (Google Cloud → APIs & Services → Credentials → OAuth client «Web application»).
 * Разрешённые redirect URI в Google: https://tauappall.kz/api/auth/google/callback (и тот же путь на старом адресе vercel.app).
 */

export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID || '').trim() && !!(process.env.GOOGLE_CLIENT_SECRET || '').trim();
const clientId = () => (process.env.GOOGLE_CLIENT_ID || '').trim();
const clientSecret = () => (process.env.GOOGLE_CLIENT_SECRET || '').trim();

/** Веб-аккаунты (вход только через Google, без Telegram) получают номера от 900 000 000 000 001. */
export const WEB_ID_BASE = 900_000_000_000_000;
export const isWebUser = (id: number) => id >= WEB_ID_BASE;

/** Публиковать могут только мастера с Telegram: через него покупатели пишут и приходят уведомления. */
export function requireTelegram(user: Pick<DbUser, 'id'>, what = 'публиковать') {
  if (isWebUser(user.id)) {
    throw new HttpError(400, `Чтобы ${what}, войдите через Telegram: через него покупатели вам пишут и приходят уведомления. Google потом можно привязать в профиле.`);
  }
}

/** Адреса, с которых можно начинать вход (на них же Google вернёт пользователя). */
export function allowedOrigins(): string[] {
  const out = new Set<string>();
  const app = env.appUrl();
  if (app) out.add(new URL(app).origin);
  const vercel = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim().replace(/^https?:\/\//, '');
  if (vercel) out.add(`https://${vercel}`);
  return [...out];
}

export const redirectUri = (origin: string) => `${origin}/api/auth/google/callback`;

export type GoogleState = {
  state: string;
  verifier: string;
  origin: string;
  next: string;
  link: number | null; // привязка к уже вошедшему пользователю
  exp: number;
};

export function newPkce() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function authUrl(st: GoogleState, challenge: string) {
  const p = new URLSearchParams({
    client_id: clientId(),
    redirect_uri: redirectUri(st.origin),
    response_type: 'code',
    scope: 'openid email profile',
    state: st.state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

export type GoogleProfile = { sub: string; email: string | null; emailVerified: boolean; name: string | null; given: string | null; family: string | null };

/** Обмен кода на id_token. Токен приходит напрямую от Google по HTTPS, поэтому проверяем поля, а не подпись (OpenID Connect, 3.1.3.7). */
export async function exchangeCode(code: string, st: GoogleState): Promise<GoogleProfile> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: clientId(),
      client_secret: clientSecret(),
      redirect_uri: redirectUri(st.origin),
      grant_type: 'authorization_code',
      code_verifier: st.verifier,
    }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const json: any = res ? await res.json().catch(() => null) : null;
  if (!res?.ok || !json?.id_token) {
    console.error('google token', res?.status, json?.error, json?.error_description);
    throw new HttpError(400, 'Google не подтвердил вход. Попробуйте ещё раз.');
  }
  return parseIdToken(String(json.id_token));
}

export function parseIdToken(idToken: string): GoogleProfile {
  const part = idToken.split('.')[1] || '';
  let c: any = null;
  try {
    c = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
  } catch {
    c = null;
  }
  const now = Date.now() / 1000;
  if (!c || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.aud !== clientId() || !(Number(c.exp) > now) || !c.sub) {
    throw new HttpError(400, 'Не удалось проверить вход через Google. Попробуйте ещё раз.');
  }
  return {
    sub: String(c.sub),
    email: typeof c.email === 'string' ? c.email : null,
    emailVerified: c.email_verified === true || c.email_verified === 'true',
    name: typeof c.name === 'string' ? c.name : null,
    given: typeof c.given_name === 'string' ? c.given_name : null,
    family: typeof c.family_name === 'string' ? c.family_name : null,
  };
}

/** Куда вернуть после входа: только внутренние пути. */
export const safeNext = (n: unknown) => (typeof n === 'string' && /^\/(?!\/)[A-Za-z0-9/_\-?=&%.]*$/.test(n) ? n : '/');

/** Почту в интерфейсе показываем частично: al***@gmail.com */
export const maskEmail = (e: string | null) => (e ? e.replace(/^(.{2})[^@]*(@.*)$/, '$1***$2') : null);

/** Кто пишет продавцу — для уведомления в Telegram. У веб-аккаунта (Google) нет Telegram-профиля, ссылку не даём. */
export function buyerRef(buyer: { id: number; username: string | null }, name: string): string {
  if (buyer.username) return `@${buyer.username.replace(/[^A-Za-z0-9_]/g, '')}`;
  if (isWebUser(buyer.id)) return `${name} (вошёл через Google — ответит в TauAppAll или WhatsApp)`;
  return `<a href="tg://user?id=${buyer.id}">${name}</a>`;
}
