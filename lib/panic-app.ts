// Разбор panic-full внутри приложения (экран /panic). Та же логика, что у бота (lib/panic-bot.ts):
// база, лимит в сутки, токены, «где купить», архив, награда пригласившему — только ответ уходит не в Telegram,
// а в приложение в виде JSON. Бот при этом работает как раньше. Только сервер.
import { db, dbErr, HttpError, isAdmin, type DbUser } from './server';
import { BRANDS } from './catalog';
import { readPanicFile, diagnose, diagnosisText, partsToBuy, needsSolder, maybeSolder, listingPartFor, matchedRules, adviceFor, type PanicInput, type Diagnosis } from './panic';
import { panicAllowed, panicDailyLimit, loadPanicBase, reportRow, findOffers, type Offer } from './panic-db';
import { archiveFromText } from './panic-archive';
import { photoEnabled, readPanicPhoto } from './panic-photo';
import { tokenBalance, useToken, maybeRewardPanicInviter, panicRefTokens } from './panic-tokens';
import { consultEnabled } from './consult';

const BOARD_SUB = 'Сложный компонентный ремонт платы';
export const MAX_PANIC_FILE = 8 * 1024 * 1024;

export type PanicAppResult = {
  reportId: number | null;
  model: string | null;
  product: string | null;
  ios: string | null;
  recognized: boolean;
  /** Готовый текст разбора (как в боте, без HTML) — на случай, если экран захочет показать «как есть» */
  text: string;
  /** Что сломано и что делать — по блокам, чтобы красиво нарисовать в приложении */
  findings: { cause: string; reasons: string[]; steps: string[] }[];
  parts: string[];
  solder: 'yes' | 'maybe' | 'no';
  offers: Offer[];
  links: { search: string | null; wanted: string | null; masters: string | null };
  tokens: { balance: number | null; used: boolean; line: string } | null;
  consult: boolean;
  photo?: { modelBy: 'product' | 'board' | null; readable: string; note: string };
  unknownHint: string | null;
};

/** Проверки перед разбором: доступ, блокировка, лимит в сутки, токены. Бросает понятную ошибку. */
async function precheck(user: DbUser): Promise<{ admin: boolean; balance: number | null }> {
  if (!panicAllowed(user.id)) throw new HttpError(403, 'Разбор panic-full пока недоступен. Скоро включим для всех.');
  if (user.blocked) throw new HttpError(403, 'Аккаунт заблокирован');
  const admin = isAdmin(user.id);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count, error } = await db().from('panic_reports').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gt('created_at', since);
  if (error) throw new HttpError(500, 'Разбор panic временно недоступен. Попробуйте позже.');
  if ((count ?? 0) >= panicDailyLimit() && !admin) throw new HttpError(429, `На сегодня лимит — ${panicDailyLimit()} разборов. Завтра можно снова.`);
  const balance = await tokenBalance(user.id);
  if (balance !== null && balance <= 0 && !admin) {
    throw new HttpError(402, `Токены закончились (остаток: 0). Пригласите коллегу — за каждого, кто пришлёт свой первый panic-full, вам +${panicRefTokens()} токена.`);
  }
  return { admin, balance };
}

/** Файл panic-full (текст) → разбор. */
export async function analyzeText(user: DbUser, raw: string, fileName: string): Promise<PanicAppResult> {
  const pre = await precheck(user);
  const input = readPanicFile(raw);
  if (!input) throw new HttpError(400, 'Это не похоже на panic-full. Нужен файл «panic-full-…» из Данных аналитики iPhone.');
  if (input.bugType && input.bugType !== '210') throw new HttpError(400, 'Это отчёт другого типа — нужен файл, имя которого начинается с «panic-full».');
  return finish(user, input, pre, 'file', fileName);
}

/** Фото или скриншот экрана с panic → ИИ читает текст → разбор. */
export async function analyzePhoto(user: DbUser, image: Buffer, mediaType: string): Promise<PanicAppResult> {
  if (!photoEnabled()) throw new HttpError(503, 'Разбор по фото сейчас выключен — пришлите сам файл panic-full.');
  const pre = await precheck(user);
  const r = await readPanicPhoto(image, mediaType === 'image/jpg' ? 'image/jpeg' : mediaType);
  if (r.error) throw new HttpError(502, pre.admin ? `Фото не распознано. Anthropic: ${r.error.slice(0, 300)}` : 'Не получилось распознать фото — пришлите, пожалуйста, сам файл panic-full.');
  if (!r.input) throw new HttpError(400, 'На фото не нашли panic-full. Сфотографируйте экран так, чтобы было видно «product» и начало «panicString», или пришлите сам файл.');
  return finish(user, r.input, pre, 'photo', `panic-photo`, { modelBy: r.modelBy ?? null, readable: r.readable });
}

async function finish(
  user: DbUser,
  input: PanicInput,
  pre: { admin: boolean; balance: number | null },
  kind: 'file' | 'photo',
  fileName: string,
  photo?: { modelBy: 'product' | 'board' | null; readable: string },
): Promise<PanicAppResult> {
  const base = await loadPanicBase();
  if (!base.rules.length) throw new HttpError(503, 'База кодов ещё не загружена. Администратор скоро её добавит.');
  const d = diagnose(input, base.rules, base.models);

  // Журнал: как в боте, плюс отметка «из приложения»
  const row = { ...reportRow(user.id, d), source: 'app' } as Record<string, unknown>;
  let { data: rep, error } = await db().from('panic_reports').insert(row).select('id').single();
  if (error && /source/.test(error.message)) {
    // Колонки source ещё нет (не выполнен supabase/chats.sql) — пишем без неё
    delete row.source;
    ({ data: rep, error } = await db().from('panic_reports').insert(row).select('id').single());
  }
  if (error) console.error('panic report insert', error.message);
  const reportId = rep ? Number((rep as any).id) : null;

  // Где купить: по 2 предложения на каждую деталь (до трёх деталей), сначала свой город
  const parts = partsToBuy(d);
  const found = await Promise.all(parts.slice(0, 3).map((p) => findOffers(p, d.model, user.city ?? null, 2)));
  const offers: Offer[] = [];
  for (const list of found) for (const o of list) if (!offers.some((x) => x.id === o.id)) offers.push(o);

  // Токены: списываем только если ошибка найдена
  let tokens: PanicAppResult['tokens'] = null;
  if (pre.balance !== null) {
    if (pre.admin) tokens = { balance: pre.balance, used: false, line: `Админ — токен не списывается (остаток: ${pre.balance})` };
    else if (d.recognized) {
      const rest = await useToken(user.id);
      tokens =
        rest === null
          ? { balance: pre.balance, used: false, line: 'Токен не списан (ошибка базы)' }
          : { balance: Math.max(0, rest), used: true, line: rest < 0 ? 'Токены закончились' : `Списан 1 токен (остаток: ${rest})` };
    } else tokens = { balance: pre.balance, used: false, line: `Токен не списан — ошибку не нашли в базе (остаток: ${pre.balance})` };
  }

  // Ссылки на экраны приложения: поиск детали, заявка «Ищу», мастера по платам
  const links: PanicAppResult['links'] = { search: null, wanted: null, masters: null };
  if (parts.length) {
    const brand = d.model ? BRANDS.find((b) => b.models.includes(d.model!))?.name : null;
    const lp = listingPartFor(parts[0].name);
    const search = new URLSearchParams();
    const wanted = new URLSearchParams();
    if (brand && d.model) {
      search.set('brand', brand);
      search.set('model', d.model);
      wanted.set('brand', brand);
      wanted.set('model', d.model);
    }
    if (lp) {
      search.set('part', lp);
      wanted.set('part', lp);
    } else search.set('q', `${d.model ?? ''} ${parts[0].keywords[0] ?? ''}`.trim());
    wanted.set('note', `По panic-full: ${parts.map((p) => p.name).join(', ')}`.slice(0, 100));
    links.search = `/?${search}`;
    links.wanted = `/wanted/new?${wanted}`;
  }
  if (needsSolder(d) || maybeSolder(d)) links.masters = `/outsource?section=repair&sub=${encodeURIComponent(BOARD_SUB)}`;

  // Архив: распознанный текст файлом в закрытую группу — по нему работает перепроверка по новой базе
  if (reportId) {
    const note = kind === 'photo' ? '📷 Из приложения, распознано по фото' : 'Из приложения';
    await archiveFromText(input, reportId, d, fileName, user, note).catch((e) => console.error('panic archive', e));
  }
  await maybeRewardPanicInviter({ id: user.id, first_name: user.first_name ?? undefined, last_name: user.last_name ?? undefined }).catch(() => {});

  let photoOut: PanicAppResult['photo'];
  if (kind === 'photo') {
    let note = '';
    if (!d.model) note = 'Модель на фото не видна — разбор общий, коды датчиков у каждой модели свои. Пришлите фото начала файла, где видно «product», или сам файл.';
    else if (photo?.modelBy === 'board') note = `Модель определена по коду платы, строки «product» на фото нет — проверьте, что это ${d.model}.`;
    if (photo && photo.readable !== 'good') note += (note ? ' ' : '') + 'На фото видна только часть файла — часть ошибок могла не попасть в кадр.';
    photoOut = { modelBy: photo?.modelBy ?? null, readable: photo?.readable ?? '', note };
  }

  return {
    reportId,
    model: d.model,
    product: d.product,
    ios: d.ios ? d.ios.replace(/^iPhone OS /, 'iOS ').replace(/\s*\([^)]*\)\s*$/, '') : null,
    recognized: d.recognized,
    text: diagnosisText(d, false),
    findings: findings(d),
    parts: parts.map((p) => p.name),
    solder: needsSolder(d) ? 'yes' : maybeSolder(d) ? 'maybe' : 'no',
    offers,
    links,
    tokens,
    consult: consultEnabled(),
    photo: photoOut,
    unknownHint: unknownHint(d),
  };
}

/** Ошибки по блокам: причина → возможные причины → что делать (повтор причин убираем, как в тексте бота). */
function findings(d: Diagnosis) {
  const out: { cause: string; reasons: string[]; steps: string[] }[] = [];
  const seen = new Set<string>();
  for (const r of matchedRules(d)) {
    if (seen.has(r.cause)) continue;
    seen.add(r.cause);
    const a = adviceFor(r);
    out.push({ cause: r.cause, reasons: a.reasons, steps: a.steps });
  }
  return out;
}

/** Подсказка, если код не в базе — тот же смысл, что в тексте бота. */
function unknownHint(d: Diagnosis): string | null {
  const unknown = d.hex.some((h) => h.how === 'unknown' || h.rest > 0);
  if (!unknown && d.recognized) return null;
  if (unknown && /smc panic/i.test(d.firstLine)) {
    return 'Ещё один датчик не отвечает — этого кода пока нет в базе. Проверьте шлейфы с датчиками (нижний, беспроводной зарядки, датчика освещения) и коннекторы на плате. Пришлите panic после следующей перезагрузки — сравним коды.';
  }
  if (!d.recognized) return 'Этой ошибки пока нет в базе. Пришлите ещё 1–2 panic-файла после следующих перезагрузок — если ошибка та же, причину найти проще. Или нажмите «Консультация специалиста». Разбор сохранён — специалист посмотрит и пополнит базу.';
  return null;
}

/** Мои разборы — для истории на экране /panic. */
export async function myReports(userId: number, limit = 30) {
  const { data, error } = await db()
    .from('panic_reports')
    .select('id,model,product,ios,codes,recognized,feedback,feedback_note,created_at,source,result')
    .eq('user_id', userId)
    .order('id', { ascending: false })
    .limit(limit);
  if (error) {
    // Колонки source может ещё не быть
    const r2 = await db().from('panic_reports').select('id,model,product,ios,codes,recognized,feedback,feedback_note,created_at,result').eq('user_id', userId).order('id', { ascending: false }).limit(limit);
    dbErr(r2.error);
    return (r2.data ?? []).map(briefReport);
  }
  return (data ?? []).map(briefReport);
}

function briefReport(r: any) {
  const res = r.result ?? {};
  const rules = [...(res.hex ?? []).flatMap((h: any) => (h.parts ?? []).flatMap((p: any) => p.rules ?? [])), ...(res.hits ?? [])];
  const fixes = [...new Set(rules.map((x: any) => x.fix || x.cause).filter(Boolean))];
  return {
    id: Number(r.id),
    model: (r.model as string | null) ?? (r.product as string | null) ?? null,
    ios: r.ios ? String(r.ios).replace(/^iPhone OS /, 'iOS ').replace(/\s*\([^)]*\)\s*$/, '') : null,
    codes: (r.codes as string[]) ?? [],
    recognized: !!r.recognized,
    fixes,
    feedback: (r.feedback as number | null) ?? null,
    note: (r.feedback_note as string | null) ?? null,
    source: (r.source as string | null) ?? 'bot',
    created_at: r.created_at as string,
  };
}

/** ✅ / ❌ и «что оказалось на самом деле» — из приложения. */
export async function setFeedback(userId: number, reportId: number, good: boolean | null, note: string | null) {
  const patch: Record<string, unknown> = { feedback_at: new Date().toISOString() };
  if (good !== null) patch.feedback = good ? 1 : -1;
  if (note !== null) patch.feedback_note = note.trim().slice(0, 300) || null;
  const { data, error } = await db().from('panic_reports').update(patch).eq('id', reportId).eq('user_id', userId).select('id,model,product,codes,feedback').maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Разбор не найден');
  return data as { id: number; model: string | null; product: string | null; codes: string[]; feedback: number | null };
}
