import { NextRequest } from 'next/server';
import { route, requireAdmin, db, HttpError } from '@/lib/server';
import { loadPanicBase, reportRow } from '@/lib/panic-db';
import { archiveChatId, archiveFromText } from '@/lib/panic-archive';
import { diagnose, diagnosisText, diagnosisCodes, partsToBuy, needsSolder, type PanicInput } from '@/lib/panic';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const s = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/**
 * Проверка архива без бота: браузер сам читает panic-файлы и присылает только нужное (модель, iOS, текст паники).
 * save=true — ещё и сохраняем: разбор (source = archive) + файл в группу архива паник.
 */
export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const items = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
  if (!items.length) throw new HttpError(400, 'Нет файлов');
  const save = b.save === true;
  if (save && !archiveChatId()) throw new HttpError(400, 'Группа архива не настроена: Vercel → PANIC_ARCHIVE_CHAT_ID');
  const base = await loadPanicBase(true);
  if (!base.rules.length) throw new HttpError(400, 'База кодов пустая — сначала загрузите Excel');

  const out: Record<string, unknown>[] = [];
  for (const it of items) {
    const input: PanicInput = {
      product: s(it?.input?.product, 40),
      ios: s(it?.input?.ios, 80),
      time: s(it?.input?.time, 60),
      initiator: s(it?.input?.initiator, 60),
      bugType: s(it?.input?.bugType, 10),
      panicString: typeof it?.input?.panicString === 'string' ? it.input.panicString.slice(0, 60_000) : '',
    };
    const name = s(it?.name, 120) ?? 'файл';
    const d = diagnose(input, base.rules, base.models);
    let saved = false;
    if (save) {
      const { data: rep, error } = await db().from('panic_reports').insert({ ...reportRow(admin.id, d), source: 'archive' }).select('id').single();
      if (error) console.error('archive report insert', error.message);
      else saved = await archiveFromText(input, Number(rep!.id), d, name);
    }
    out.push({
      name,
      model: d.model ?? input.product ?? '—',
      ios: input.ios,
      codes: diagnosisCodes(d),
      parts: partsToBuy(d).map((p) => p.name),
      solder: needsSolder(d),
      recognized: d.recognized,
      text: diagnosisText(d, false, true),
      saved,
    });
  }
  return { items: out };
});
