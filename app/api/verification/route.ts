import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, cleanText, ownPhotos, notifyAdmins, esc, appButton, displayName } from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { CITIES } from '@/lib/catalog';
import { gisUrlOk } from '@/lib/verification';

export const dynamic = 'force-dynamic';
const COLS = 'id,company,bin,city,address,gis_url,photos,show_public,status,reject_reason,created_at,reviewed_at';

// Моя последняя заявка на галочку
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const { data, error } = await db()
    .from('verification_requests')
    .select(COLS)
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  dbErr(error);
  return { request: data ?? null, verified: !!user.verified };
});

// Подать заявку
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'получить отметку «проверенный мастер»');
  if (user.verified) throw new HttpError(400, 'У вас уже есть галочка «Проверенный мастер»');
  if (!user.phone) throw new HttpError(400, 'Сначала подтвердите телефон');
  const b = await req.json().catch(() => ({}));

  const company = cleanText(b.company, 120);
  if (company.length < 3) throw new HttpError(400, 'Укажите название ИП или ТОО');
  const bin = String(b.bin ?? '').replace(/\D/g, '');
  if (bin.length !== 12) throw new HttpError(400, 'БИН/ИИН — 12 цифр');
  const city = cleanText(b.city, 40);
  if (!CITIES.includes(city)) throw new HttpError(400, 'Выберите город');
  const address = cleanText(b.address, 200);
  if (address.length < 5) throw new HttpError(400, 'Укажите адрес сервисного центра');
  const gis_url = cleanText(b.gis_url, 300);
  if (!gisUrlOk(gis_url)) throw new HttpError(400, 'Вставьте ссылку на карточку в 2ГИС (начинается с https://2gis.kz или https://go.2gis.com)');
  const photos = ownPhotos(b.photos, user.id, 3);

  const { error } = await db()
    .from('verification_requests')
    .insert({ user_id: user.id, company, bin, city, address, gis_url, photos, show_public: b.show_public !== false });
  if (error?.code === '23505') throw new HttpError(400, 'Заявка уже на проверке');
  dbErr(error);

  await notifyAdmins(
    `🛡 <b>Заявка на галочку «Проверенный мастер»</b>\n\n${esc(displayName(user))} (ID ${user.id})\n${esc(company)} · БИН ${bin}\n${esc(city)}, ${esc(address)}`,
    appButton('Открыть заявки', '/admin?tab=verify'),
  );
  return { ok: true };
});
