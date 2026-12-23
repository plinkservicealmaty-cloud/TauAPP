import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { isWebUser } from '@/lib/google';

export const dynamic = 'force-dynamic';

// Отвязать Google. У веб-аккаунта это единственный способ входа — отвязать нельзя (можно удалить аккаунт).
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  if (isWebUser(user.id)) throw new HttpError(400, 'Google — ваш единственный способ входа, его нельзя отвязать.');
  const { error } = await db().from('auth_identities').delete().eq('provider', 'google').eq('user_id', user.id);
  dbErr(error);
  return { ok: true };
});
