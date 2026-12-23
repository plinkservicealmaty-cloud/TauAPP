import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError } from '@/lib/server';
import { loadPanicBase, reportRow } from '@/lib/panic-db';
import { loadArchived } from '@/lib/panic-archive';
import { diagnose } from '@/lib/panic';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;
const BATCH = 20;

/**
 * «Перепроверить сохранённые по текущей базе»: берём паники из архива пачками (новые → старые),
 * разбираем заново и обновляем коды и ответ. Админка вызывает по кругу, пока next не станет null.
 */
export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const before = Number(b?.before) || null;
  const base = await loadPanicBase(true);
  if (!base.rules.length) throw new HttpError(400, 'База кодов пустая — сначала загрузите Excel');

  let q = db().from('panic_reports').select('id,user_id,recognized,file_id').not('file_id', 'is', null).order('id', { ascending: false }).limit(BATCH);
  if (before) q = q.lt('id', before);
  const { data, error } = await q;
  dbErr(error);
  const rows = (data ?? []) as { id: number; user_id: number; recognized: boolean; file_id: string }[];

  let checked = 0;
  let nowRecognized = 0;
  let stillUnknown = 0;
  let failed = 0;
  await Promise.all(
    rows.map(async (r) => {
      const input = await loadArchived(r.file_id);
      if (!input) {
        failed++;
        return;
      }
      const d = diagnose(input, base.rules, base.models);
      const { user_id: _u, ...fields } = reportRow(Number(r.user_id), d);
      const { error: uErr } = await db().from('panic_reports').update({ ...fields, rechecked_at: new Date().toISOString() }).eq('id', r.id);
      if (uErr) {
        failed++;
        return;
      }
      checked++;
      if (!r.recognized && d.recognized) nowRecognized++;
      if (!d.recognized) stillUnknown++;
    }),
  );
  return { checked, nowRecognized, stillUnknown, failed, next: rows.length === BATCH ? rows[rows.length - 1].id : null };
});
