import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { route, db, dbErr, HttpError, env } from '@/lib/server';
import { signSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Номер демо-аккаунта для проверки Google Play / App Store. Такого номера нет у реальных пользователей Telegram. */
const REVIEW_USER_ID = 999000000001;

/**
 * Вход по коду доступа — для проверяющих Google Play и App Store (у них нет нашего Telegram).
 * Включается переменной REVIEW_LOGIN_CODE в Vercel (не короче 10 символов). Пусто — вход по коду выключен.
 * Код вписывается в Play Console → «Доступ к приложению». Вход — в отдельный демо-аккаунт.
 */
export const POST = route(async (req: NextRequest) => {
  const secret = (process.env.REVIEW_LOGIN_CODE || '').trim();
  const body = await req.json().catch(() => ({}));
  const code = typeof body?.code === 'string' ? body.code.trim() : '';
  const ok =
    secret.length >= 10 &&
    code.length === secret.length &&
    crypto.timingSafeEqual(Buffer.from(code), Buffer.from(secret));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 1500)); // перебор кодов — медленно
    throw new HttpError(403, 'Неверный код доступа');
  }

  const { data, error } = await db().from('users').select('id').eq('id', REVIEW_USER_ID).maybeSingle();
  dbErr(error);
  if (!data) {
    const { error: insErr } = await db()
      .from('users')
      .insert({ id: REVIEW_USER_ID, first_name: 'Google Play', last_name: 'Review', city: 'Алматы', free_left: env.freeListings(), broadcast_off: true });
    if (insErr && (insErr as any).code !== '23505') dbErr(insErr);
  }
  return { token: signSession(REVIEW_USER_ID, 30) };
});
