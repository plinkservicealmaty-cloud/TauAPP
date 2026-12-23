import { NextRequest } from 'next/server';
import { route, db, dbErr, HttpError, isAdmin } from '@/lib/server';
import { isLoginCode, LOGIN_CODE_TTL_MS, signSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Шаг 2: приложение спрашивает, подтвердил ли пользователь вход в боте.
// Когда подтвердил — выдаём токен сессии и удаляем код (он одноразовый).
export const GET = route(async (req: NextRequest) => {
  const code = req.nextUrl.searchParams.get('code') || '';
  if (!isLoginCode(code)) throw new HttpError(400, 'Неверный код входа');

  const { data, error } = await db().from('login_codes').select('user_id,created_at,confirmed_at').eq('code', code).maybeSingle();
  dbErr(error);
  if (!data || Date.now() - new Date(data.created_at).getTime() > LOGIN_CODE_TTL_MS) return { status: 'expired' };
  if (!data.user_id || !data.confirmed_at) return { status: 'waiting' };

  await db().from('login_codes').delete().eq('code', code);
  const userId = Number(data.user_id);
  const { data: u, error: uErr } = await db().from('users').select('id,blocked').eq('id', userId).maybeSingle();
  dbErr(uErr);
  if (!u) return { status: 'expired' };
  if (u.blocked && !isAdmin(userId)) throw new HttpError(403, 'Ваш аккаунт заблокирован. Напишите администратору.');

  return { status: 'ok', token: signSession(userId) };
});
