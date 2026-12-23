import { NextRequest } from 'next/server';
import { route, requireUser, db, dbErr, HttpError, env, adminIds, notify, esc, displayName } from '@/lib/server';
import { COMPLAINT_REASONS } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const b = await req.json().catch(() => ({}));
  const target = Number(b.target_user_id);
  if (!target) throw new HttpError(400, 'Не указан продавец');
  if (target === user.id) throw new HttpError(400, 'Нельзя пожаловаться на себя');
  if (!COMPLAINT_REASONS.includes(b.reason)) throw new HttpError(400, 'Выберите причину');
  const listingId = typeof b.listing_id === 'string' && /^[0-9a-f-]{36}$/i.test(b.listing_id) ? b.listing_id : null;
  const comment = typeof b.comment === 'string' ? b.comment.trim().slice(0, 500) : null;

  const { data: targetUser } = await db().from('users').select('*').eq('id', target).maybeSingle();
  if (!targetUser) throw new HttpError(404, 'Продавец не найден');

  const { error } = await db().from('complaints').insert({
    reporter_id: user.id,
    target_user_id: target,
    listing_id: listingId,
    reason: b.reason,
    comment: comment || null,
  });
  if (error?.code === '23505') throw new HttpError(409, 'Вы уже жаловались на этого продавца. Администратор рассмотрит жалобу.');
  dbErr(error);

  const { count } = await db()
    .from('complaints')
    .select('id', { count: 'exact', head: true })
    .eq('target_user_id', target)
    .eq('status', 'open');

  const name = esc(displayName(targetUser));
  let autoReview = false;
  if (!targetUser.under_review && (count ?? 0) >= env.complaintThreshold()) {
    await db().from('users').update({ under_review: true }).eq('id', target);
    autoReview = true;
  }
  for (const admin of adminIds()) {
    await notify(
      admin,
      `⚠️ <b>Жалоба</b> на ${name} (ID ${target})\nПричина: ${esc(b.reason)}${comment ? `\n«${esc(comment)}»` : ''}\nОткрытых жалоб: ${count ?? 1}` +
        (autoReview ? '\n\n🔒 Продавец автоматически отправлен на проверку, его объявления скрыты.' : ''),
    );
  }
  return { ok: true };
});
