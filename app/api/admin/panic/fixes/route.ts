import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError } from '@/lib/server';

export const dynamic = 'force-dynamic';

const STATUSES = ['new', 'added', 'rejected'] as const;

// Админка → Panic → «Исправления специалистов»: отметить «добавлено в базу» / «отклонено» / вернуть в новые
export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const id = Number(b?.id);
  const status = String(b?.status ?? '') as (typeof STATUSES)[number];
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Нет номера исправления');
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Неизвестный статус');
  const note = typeof b?.note === 'string' ? b.note.trim().slice(0, 500) || null : undefined;
  const { error } = await db()
    .from('panic_fixes')
    .update({ status, done_at: status === 'new' ? null : new Date().toISOString(), ...(note !== undefined ? { note } : {}) })
    .eq('id', id);
  dbErr(error);
  return { ok: true };
});
