import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, notify } from '@/lib/server';
import { addTokens } from '@/lib/panic-tokens';

export const dynamic = 'force-dynamic';

// Админка → Panic-full: начислить (или списать, если минус) токены разбора мастеру по его Telegram ID
export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const userId = Number(b?.userId);
  const amount = Math.round(Number(b?.amount));
  if (!Number.isInteger(userId) || userId <= 0) throw new HttpError(400, 'Укажите Telegram ID мастера');
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1000) throw new HttpError(400, 'Укажите количество (от -1000 до 1000)');
  const { data: u, error } = await db().from('users').select('id').eq('id', userId).maybeSingle();
  dbErr(error);
  if (!u) throw new HttpError(404, 'Такого пользователя нет — пусть сначала откроет бота');
  const rest = await addTokens(userId, amount);
  if (rest === null) throw new HttpError(500, 'Не получилось — выполните supabase/panic.sql (токены)');
  if (amount > 0) await notify(userId, `🎁 Вам начислено <b>+${amount}</b> токенов разбора panic-full (остаток: ${rest}).`);
  return { ok: true, rest };
});
