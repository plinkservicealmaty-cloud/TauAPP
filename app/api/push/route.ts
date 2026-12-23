import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { allowedEndpoint, pushCount, vapidKeys } from '@/lib/push';

export const dynamic = 'force-dynamic';
const MAX_DEVICES = 10;

// Открытый ключ для подписки в браузере и сколько устройств уже подписано
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const keys = vapidKeys();
  return { publicKey: keys?.publicB64 ?? null, devices: await pushCount(user.id) };
});

// Включить уведомления на этом устройстве: { subscription: PushSubscription.toJSON() }
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const b = await req.json().catch(() => ({}));
  const s = b?.subscription ?? {};
  const endpoint = typeof s.endpoint === 'string' ? s.endpoint.slice(0, 1000) : '';
  const p256dh = typeof s.keys?.p256dh === 'string' ? s.keys.p256dh : '';
  const auth = typeof s.keys?.auth === 'string' ? s.keys.auth : '';
  if (!allowedEndpoint(endpoint)) throw new HttpError(400, 'Этот браузер не поддерживает уведомления');
  const pk = Buffer.from(p256dh, 'base64url');
  const au = Buffer.from(auth, 'base64url');
  if (pk.length !== 65 || pk[0] !== 4 || au.length !== 16) throw new HttpError(400, 'Не удалось включить уведомления');

  // То же устройство после входа под другим аккаунтом — подписка переходит к новому
  const { error } = await db()
    .from('push_subs')
    .upsert({ endpoint, user_id: user.id, p256dh, auth, ua: (req.headers.get('user-agent') || '').slice(0, 200), fails: 0 }, { onConflict: 'endpoint' });
  if (error) throw new HttpError(500, 'Уведомления заработают после обновления базы (supabase/growth.sql)');

  // Не больше 10 устройств: старые подписки убираем
  const { data: all } = await db().from('push_subs').select('endpoint,created_at').eq('user_id', user.id).order('created_at', { ascending: false });
  const extra = (all ?? []).slice(MAX_DEVICES).map((r: any) => r.endpoint);
  if (extra.length) await db().from('push_subs').delete().in('endpoint', extra);
  return { ok: true };
});

// Выключить на этом устройстве: { endpoint }
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const b = await req.json().catch(() => ({}));
  const endpoint = typeof b?.endpoint === 'string' ? b.endpoint : '';
  if (!endpoint) throw new HttpError(400, 'Нет подписки');
  const { error } = await db().from('push_subs').delete().eq('endpoint', endpoint).eq('user_id', user.id);
  dbErr(error);
  return { ok: true };
});
