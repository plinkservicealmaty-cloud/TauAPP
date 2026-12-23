import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, tgApi, esc } from '@/lib/server';

export const dynamic = 'force-dynamic';

// «📎 Прислать мне»: бот присылает админу сохранённый panic-файл разбора (по file_id — без скачивания)
export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const id = Number(b?.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Нет номера разбора');
  const { data: r, error } = await db().from('panic_reports').select('id,model,product,ios,codes,file_id').eq('id', id).maybeSingle();
  dbErr(error);
  if (!r) throw new HttpError(404, 'Разбор не найден');
  if (!r.file_id) throw new HttpError(404, 'Файл этого разбора не сохранён');
  const res: any = await tgApi('sendDocument', {
    chat_id: admin.id,
    document: r.file_id,
    parse_mode: 'HTML',
    caption: `📎 Panic №${r.id} · ${esc(r.model || r.product || '—')}${r.ios ? ` · ${esc(String(r.ios).replace(/^iPhone OS /, 'iOS '))}` : ''}\nКоды: ${esc((r.codes ?? []).join(', ') || '—')}`,
  });
  if (!res?.ok) throw new HttpError(502, `Telegram: ${res?.description || 'не отправилось'}. Откройте бота и нажмите «Старт».`);
  return { ok: true };
});
