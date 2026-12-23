import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { CITIES, SERVICE_SECTIONS, normalizeQuery } from '@/lib/catalog';
import { MAX_SERVICES_PER_USER, SERVICE_WITH_PROVIDER, parseService, serviceCard } from '@/lib/services';

export const dynamic = 'force-dynamic';
const PAGE = 20;

// Аутсорс: список услуг (или «Мои услуги» — mine=1)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sp = req.nextUrl.searchParams;
  const page = Math.max(0, Math.floor(Number(sp.get('page')) || 0));
  const mine = sp.get('mine') === '1';

  let q = db().from('services').select(SERVICE_WITH_PROVIDER);
  if (mine) q = q.eq('user_id', user.id);
  else q = q.eq('status', 'active').eq('provider.blocked', false).eq('provider.under_review', false);

  const section = SERVICE_SECTIONS.find((s) => s.key === sp.get('section'));
  if (section) {
    q = q.eq('section', section.key);
    const sub = sp.get('sub');
    if (sub && section.subs.includes(sub)) q = q.eq('subcategory', sub);
  }
  // Город — строго мастера этого города. Раньше сюда добавлялись все «удалённые» из других городов,
  // и казалось, что фильтр не работает. Удалённых показывает отдельная кнопка «Удалённо».
  const city = sp.get('city');
  if (city && CITIES.includes(city)) q = q.eq('city', city);
  if (sp.get('remote') === '1') q = q.eq('remote', true);
  for (const t of normalizeQuery(sp.get('q') || '')) q = q.ilike('search_text', `%${t}%`);

  const { data, error } = await q.order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1);
  dbErr(error);
  const items = (data ?? []).map(serviceCard);
  return { items, hasMore: items.length === PAGE };
});

// Разместить услугу (бесплатно). Нужен подтверждённый телефон.
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'размещать услуги');
  if (!user.phone) throw new HttpError(403, 'Чтобы размещать услуги, подтвердите телефон в Кабинете');
  if (user.under_review) throw new HttpError(403, 'Аккаунт на проверке из-за жалоб. Публикация временно недоступна.');
  const fields = parseService(await req.json().catch(() => ({})), user.id);

  const { count, error: cErr } = await db().from('services').select('id', { count: 'exact', head: true }).eq('user_id', user.id);
  dbErr(cErr);
  if ((count ?? 0) >= MAX_SERVICES_PER_USER) throw new HttpError(400, `Не больше ${MAX_SERVICES_PER_USER} услуг. Удалите ненужные.`);

  const { data, error } = await db().from('services').insert({ user_id: user.id, ...fields }).select('id').single();
  dbErr(error);
  return { id: data!.id };
});
