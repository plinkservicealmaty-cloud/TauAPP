import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { route, requireUser, HttpError } from '@/lib/server';
import { sealData } from '@/lib/session';
import { googleEnabled, allowedOrigins, authUrl, newPkce, safeNext, isWebUser, type GoogleState } from '@/lib/google';

export const dynamic = 'force-dynamic';

/**
 * Шаг 1 входа через Google: готовим ссылку на Google и запоминаем состояние в защищённой cookie (10 минут).
 * mode = 'login' — войти; mode = 'link' — привязать Google к уже вошедшему мастеру (только на сайте, не в Telegram).
 */
export const POST = route(async (req: NextRequest) => {
  if (!googleEnabled()) throw new HttpError(400, 'Вход через Google пока не включён.');
  const body = await req.json().catch(() => ({}));
  const mode = body?.mode === 'link' ? 'link' : 'login';

  // Google вернёт на тот же адрес, с которого начали (tauappall.kz или старый vercel.app) — там же лежит cookie
  const origins = allowedOrigins();
  const origin = origins.includes(req.headers.get('origin') || '') ? (req.headers.get('origin') as string) : origins[0];
  if (!origin) throw new HttpError(500, 'Не задан APP_URL');

  let link: number | null = null;
  if (mode === 'link') {
    const user = await requireUser(req);
    if (isWebUser(user.id)) throw new HttpError(400, 'Вы уже вошли через Google.');
    link = user.id;
  }

  const { verifier, challenge } = newPkce();
  const st: GoogleState = {
    state: crypto.randomBytes(24).toString('base64url'),
    verifier,
    origin,
    next: mode === 'link' ? '/me/profile' : safeNext(body?.next),
    link,
    exp: Date.now() + 10 * 60_000,
  };
  const res = NextResponse.json({ url: authUrl(st, challenge) });
  res.headers.append('set-cookie', `g_oauth=${sealData(st)}; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  return res;
});
