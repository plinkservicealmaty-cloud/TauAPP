import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { isWebUser } from '@/lib/google';
import { pushCount } from '@/lib/push';
import { BRANDS, CITIES, PARTS } from '@/lib/catalog';

export const dynamic = 'force-dynamic';
const MAX_ALERTS = 10;
const COLS = 'id,brand,model,part,city,created_at';

// Мои подписки на поиск
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const { data, error } = await db().from('search_alerts').select(COLS).eq('user_id', user.id).order('created_at', { ascending: false });
  dbErr(error);
  return { items: data ?? [] };
});

// Подписаться: бренд и/или деталь обязательны (иначе уведомления будут на каждое объявление)
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  // Вход через Google без Telegram: подписка работает, если на устройстве включены push-уведомления
  if (isWebUser(user.id) && !(await pushCount(user.id))) {
    throw new HttpError(400, 'Включите уведомления на этом устройстве (Профиль → Уведомления) — тогда сообщим о новых объявлениях.');
  }
  const b = await req.json().catch(() => ({}));
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : null);

  const brand = str(b.brand);
  const brandObj = brand ? BRANDS.find((x) => x.name === brand) : null;
  if (brand && !brandObj) throw new HttpError(400, 'Выберите бренд');
  const model = str(b.model);
  if (model && (!brandObj || !brandObj.models.includes(model))) throw new HttpError(400, 'Выберите модель из списка');
  const part = str(b.part);
  if (part && !PARTS.some((p) => p.name === part)) throw new HttpError(400, 'Выберите деталь');
  const city = str(b.city);
  if (city && !CITIES.includes(city)) throw new HttpError(400, 'Неизвестный город');
  if (!brand && !part) throw new HttpError(400, 'Выберите бренд или деталь, чтобы подписаться');

  // Уже есть такая подписка — вернём её
  let q = db().from('search_alerts').select(COLS).eq('user_id', user.id);
  q = brand ? q.eq('brand', brand) : q.is('brand', null);
  q = model ? q.eq('model', model) : q.is('model', null);
  q = part ? q.eq('part', part) : q.is('part', null);
  q = city ? q.eq('city', city) : q.is('city', null);
  const { data: existing, error: exErr } = await q.maybeSingle();
  dbErr(exErr);
  if (existing) return { item: existing };

  const { count, error: cErr } = await db().from('search_alerts').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  dbErr(cErr);
  if ((count ?? 0) >= MAX_ALERTS) throw new HttpError(400, `Не больше ${MAX_ALERTS} подписок. Удалите ненужные в Кабинете.`);

  const { data, error } = await db().from('search_alerts').insert({ user_id: user.id, brand, model, part, city }).select(COLS).single();
  dbErr(error);
  return { item: data };
});

// Отписаться
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const id = req.nextUrl.searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Подписка не найдена');
  const { error } = await db().from('search_alerts').delete().eq('id', id).eq('user_id', user.id);
  dbErr(error);
  return { ok: true };
});
