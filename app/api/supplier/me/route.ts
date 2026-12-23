import { NextRequest } from 'next/server';
import {
  route, requireUser, db, dbErr, HttpError, getSupplierByOwner, ownPhotos, removePhotos,
  notifyAdmins, appButton, esc, cleanText, cleanMultiline,
} from '@/lib/server';
import { requireTelegram } from '@/lib/google';
import { CITIES } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

// Моя компания-поставщик (или null, если заявки нет)
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const supplier = await getSupplierByOwner(user.id);
  if (!supplier) return { supplier: null };

  const { data, error } = await db()
    .from('supplier_products')
    .select('status,views,contacts')
    .eq('supplier_id', supplier.id);
  dbErr(error);
  const rows = data ?? [];
  return {
    supplier,
    stats: {
      active: rows.filter((r) => r.status === 'active').length,
      total: rows.length,
      views: rows.reduce((s, r) => s + (r.views || 0), 0),
      contacts: rows.reduce((s, r) => s + (r.contacts || 0), 0),
    },
  };
});

// Подать заявку / исправить отклонённую / обновить профиль компании
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  requireTelegram(user, 'стать поставщиком');
  const b = await req.json().catch(() => ({}));

  const company = cleanText(b.company, 80);
  if (company.length < 2) throw new HttpError(400, 'Укажите название компании');
  const contact_name = cleanText(b.contact_name, 60);
  if (contact_name.length < 2) throw new HttpError(400, 'Укажите контактное лицо');
  const digits = String(b.phone ?? '').replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 12) throw new HttpError(400, 'Укажите телефон, например +7 701 123 45 67');
  const phone = `+${digits.length === 10 ? '7' + digits : digits.replace(/^8/, '7')}`;
  const city = cleanText(b.city, 40);
  if (!CITIES.includes(city)) throw new HttpError(400, 'Выберите город');
  const description = cleanMultiline(b.description, 600) || null;
  const logo = ownPhotos(b.logo ? [b.logo] : [], user.id, 1)[0] ?? null;

  const existing = await getSupplierByOwner(user.id);
  if (existing?.status === 'blocked') throw new HttpError(403, 'Компания заблокирована администратором');

  const fields = { company, contact_name, phone, city, description, logo, updated_at: new Date().toISOString() };
  let becamePending = false;

  if (!existing) {
    const { error } = await db().from('suppliers').insert({ owner_id: user.id, ...fields, status: 'pending' });
    dbErr(error);
    becamePending = true;
  } else {
    const patch: Record<string, unknown> = { ...fields };
    if (existing.status === 'rejected') {
      patch.status = 'pending';
      patch.reject_reason = null;
      becamePending = true;
    }
    const { error } = await db().from('suppliers').update(patch).eq('id', existing.id);
    dbErr(error);
    if (existing.logo && existing.logo !== logo) await removePhotos([existing.logo]);
  }

  if (becamePending) {
    const who = user.username ? `@${esc(user.username)}` : `ID ${user.id}`;
    await notifyAdmins(
      `🏪 <b>Новая заявка поставщика</b>\n\n${esc(company)} — ${esc(city)}\nКонтакт: ${esc(contact_name)}, ${esc(phone)}\nTelegram: ${who}`,
      appButton('Открыть заявки', '/admin?tab=suppliers'),
    );
  }

  return { supplier: await getSupplierByOwner(user.id) };
});
