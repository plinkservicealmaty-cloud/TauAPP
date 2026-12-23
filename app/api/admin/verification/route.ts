import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, notify, esc, cleanText, displayName, appButton } from '@/lib/server';
import { binChecksumOk } from '@/lib/verification';

export const dynamic = 'force-dynamic';

// Админ: заявки на галочку «Проверенный мастер»
export const GET = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const status = req.nextUrl.searchParams.get('status') || 'pending';
  if (!['pending', 'approved', 'rejected'].includes(status)) throw new HttpError(400, 'Неизвестный статус');
  const { data, error } = await db()
    .from('verification_requests')
    .select('*,user:users!inner(*)')
    .eq('status', status)
    .order('created_at', { ascending: status === 'pending' })
    .limit(100);
  dbErr(error);
  return {
    items: (data ?? []).map((r: any) => ({
      id: r.id,
      company: r.company,
      bin: r.bin,
      bin_ok: binChecksumOk(r.bin),
      city: r.city,
      address: r.address,
      gis_url: r.gis_url,
      photos: r.photos ?? [],
      show_public: !!r.show_public,
      status: r.status,
      reject_reason: r.reject_reason,
      created_at: r.created_at,
      user: {
        id: Number(r.user.id),
        name: displayName(r.user),
        username: r.user.username ?? null,
        phone: r.user.phone ?? null, // админу телефон нужен, чтобы позвонить и уточнить
        verified: !!r.user.verified,
      },
    })),
  };
});

// Одобрить / отклонить
export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const id = String(b.id || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Заявка не найдена');
  const { data: r, error } = await db().from('verification_requests').select('*').eq('id', id).maybeSingle();
  dbErr(error);
  if (!r) throw new HttpError(404, 'Заявка не найдена');
  const now = new Date().toISOString();

  if (b.action === 'approve') {
    const { error: e1 } = await db().from('verification_requests').update({ status: 'approved', reviewed_at: now, reject_reason: null }).eq('id', id);
    dbErr(e1);
    const { error: e2 } = await db()
      .from('users')
      .update({ verified: true, shop_address: r.show_public ? `${r.city}, ${r.address}` : null, shop_gis_url: r.show_public ? r.gis_url : null })
      .eq('id', r.user_id);
    dbErr(e2);
    await notify(
      Number(r.user_id),
      '🟢 <b>Заявка одобрена!</b> Вам присвоен статус «Проверенный мастер» — галочка видна в ваших объявлениях и профиле.' +
        (r.show_public ? '\n\nАдрес сервиса и карточка 2ГИС показываются в вашем профиле.' : ''),
      appButton('Открыть кабинет', '/me'),
    );
    return { ok: true };
  }

  if (b.action === 'reject') {
    const reason = cleanText(b.reason, 300);
    if (reason.length < 3) throw new HttpError(400, 'Напишите причину отказа');
    const { error: e1 } = await db().from('verification_requests').update({ status: 'rejected', reviewed_at: now, reject_reason: reason }).eq('id', id);
    dbErr(e1);
    await notify(
      Number(r.user_id),
      `🔴 <b>Заявка на галочку отклонена</b>\n\nПричина: ${esc(reason)}\n\nИсправьте данные и отправьте заявку снова.`,
      appButton('Подать снова', '/verify'),
    );
    return { ok: true };
  }

  throw new HttpError(400, 'Неизвестное действие');
});
