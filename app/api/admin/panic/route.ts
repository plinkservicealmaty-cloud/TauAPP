import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, displayName, tgApi } from '@/lib/server';
import { importPanicXlsx, panicAllowed, panicDailyLimit, panicMode } from '@/lib/panic-db';
import { consultChatId, consultEnabled, consultGroupProblem } from '@/lib/consult';
import { archiveChatId, archiveLink } from '@/lib/panic-archive';

export const dynamic = 'force-dynamic';

const count = async (table: string, f?: (q: any) => any) => {
  let q = db().from(table).select('id', { count: 'exact', head: true });
  if (f) q = f(q);
  const { count: n, error } = await q;
  dbErr(error);
  return n ?? 0;
};

// Админка → Panic: режим, база, статистика, последние разборы и нераспознанные коды
export const GET = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const week = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const testers = (process.env.PANIC_TESTERS || '').split(',').filter((s) => s.trim()).length;

  // Статистика бота — только разборы из бота (source = bot), архивные из админки считаем отдельно
  const bot = (q: any) => q.eq('source', 'bot');
  const [rules, total, last7, recognized, good, bad, notes, consultsOpen, consultsAll, archived, fromArchive] = await Promise.all([
    count('panic_rules'),
    count('panic_reports', bot),
    count('panic_reports', (q) => bot(q).gt('created_at', week)),
    count('panic_reports', (q) => bot(q).eq('recognized', true)),
    count('panic_reports', (q) => q.eq('feedback', 1)),
    count('panic_reports', (q) => q.eq('feedback', -1)),
    count('panic_reports', (q) => q.not('feedback_note', 'is', null)),
    count('consults', (q) => q.eq('status', 'open')),
    count('consults'),
    count('panic_reports', (q) => q.not('file_id', 'is', null)),
    count('panic_reports', (q) => q.eq('source', 'archive')),
  ]);
  const { count: models } = await db().from('panic_models').select('product', { count: 'exact', head: true });
  const { data: imp } = await db().from('panic_imports').select('file_name,rules,models,created_at').order('created_at', { ascending: false }).limit(1);

  const { data: recent, error } = await db()
    .from('panic_reports')
    .select('id,user_id,product,model,ios,first_line,codes,result,recognized,feedback,feedback_note,created_at,file_id,archive_msg_id,source,user:users(*)')
    .order('created_at', { ascending: false })
    .limit(150);
  dbErr(error);
  const rows = (recent ?? []).map((r: any) => {
    const hex = (r.result?.hex ?? []) as any[];
    const unknownCodes = hex.filter((h) => h.how === 'unknown' || h.how === 'partial').map((h) => (h.how === 'partial' ? `${h.value} (часть ${h.rest})` : h.value));
    const fixes = [...new Set([...hex.flatMap((h) => (h.parts ?? []).flatMap((p: any) => (p.rules ?? []).map((x: any) => x.fix || x.cause))), ...((r.result?.hits ?? []) as any[]).map((x) => x.fix || x.cause)])];
    return {
      id: Number(r.id),
      user: r.user ? { id: Number(r.user.id), name: displayName(r.user), username: r.user.username ?? null } : null,
      model: r.model ?? null,
      product: r.product ?? null,
      ios: r.ios ?? null,
      firstLine: r.first_line ?? '',
      codes: r.codes ?? [],
      fixes,
      unknownCodes,
      recognized: !!r.recognized,
      feedback: r.feedback ?? null,
      note: r.feedback_note ?? null,
      created_at: r.created_at,
      hasFile: !!r.file_id,
      link: archiveLink(r.archive_msg_id),
      source: (r.source as string) ?? 'bot',
    };
  });

  // Вебхук бота: доходят ли сообщения от Telegram и была ли ошибка
  const wh: any = await tgApi('getWebhookInfo', {}).catch(() => null);
  const webhook = wh?.ok
    ? {
        host: (() => {
          try {
            return wh.result.url ? new URL(wh.result.url).host : '';
          } catch {
            return '';
          }
        })(),
        pending: Number(wh.result.pending_update_count) || 0,
        lastError: (wh.result.last_error_message as string | undefined) ?? null,
        lastErrorAt: wh.result.last_error_date ? new Date(wh.result.last_error_date * 1000).toISOString() : null,
      }
    : null;

  // Группа специалистов: видит ли её бот
  const group = consultChatId();
  let consultGroup: { ok: boolean; text: string } | null = null;
  if (group) {
    const g: any = await tgApi('getChat', { chat_id: group }).catch(() => null);
    consultGroup = g?.ok ? { ok: true, text: `«${g.result.title ?? group}»` } : { ok: false, text: consultGroupProblem(g, group) };
  }

  // Группа архива паник: видит ли её бот
  const ag = archiveChatId();
  let archiveGroup: { ok: boolean; text: string } | null = null;
  if (ag) {
    const g: any = await tgApi('getChat', { chat_id: ag }).catch(() => null);
    archiveGroup = g?.ok ? { ok: true, text: `«${g.result.title ?? ag}»` } : { ok: false, text: consultGroupProblem(g, ag).replace(/CONSULT_CHAT_ID/g, 'PANIC_ARCHIVE_CHAT_ID') };
  }

  // Исправления специалистов из группы архива (supabase/panic-fixes.sql). Нет таблицы — блок просто не показываем.
  const { data: fx, error: fxErr } = await db()
    .from('panic_fixes')
    .select('id,report_id,author,text,msg_id,status,note,created_at,report:panic_reports(model,product,codes,first_line,recognized)')
    .order('created_at', { ascending: false })
    .limit(60);
  const fixes = fxErr
    ? null
    : (fx ?? []).map((f: any) => ({
        id: Number(f.id),
        reportId: Number(f.report_id),
        author: (f.author as string | null) ?? null,
        text: f.text as string,
        status: f.status as 'new' | 'added' | 'rejected',
        note: (f.note as string | null) ?? null,
        created_at: f.created_at as string,
        link: archiveLink(f.msg_id),
        model: f.report?.model ?? f.report?.product ?? null,
        codes: (f.report?.codes as string[] | undefined) ?? [],
        firstLine: (f.report?.first_line as string | undefined) ?? '',
        recognized: !!f.report?.recognized,
      }));

  return {
    fixes,
    archiveGroup,
    archived,
    fromArchive,
    consultGroup,
    mode: panicMode(),
    envValue: (process.env.PANIC_ENABLED ?? '').trim(),
    youAllowed: panicAllowed(admin.id),
    webhook,
    testers,
    limit: panicDailyLimit(),
    consult: consultEnabled(),
    base: { rules, models: models ?? 0, last: imp?.[0] ?? null },
    stats: { total, last7, recognized, good, bad, notes, consultsOpen, consultsAll },
    recent: rows.slice(0, 40),
    unknown: rows.filter((r) => !r.recognized || r.unknownCodes.length).slice(0, 40),
  };
});

// Загрузить базу из Excel (Panic_обработанная.xlsx) — заменяет правила и модели целиком
export const POST = route(async (req: NextRequest) => {
  const admin = await requireAdmin(req);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string') throw new HttpError(400, 'Выберите файл Excel (.xlsx)');
  const f = file as File;
  if (f.size > 4 * 1024 * 1024) throw new HttpError(400, 'Файл больше 4 МБ — это точно база panic?');
  const res = await importPanicXlsx(Buffer.from(await f.arrayBuffer()), admin.id, f.name || 'panic.xlsx');
  return { ok: true, ...res };
});
