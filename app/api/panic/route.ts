import { NextRequest } from 'next/server';
import { route, requireUser, HttpError, isAdmin, notifyAdmins, esc, displayName } from '@/lib/server';
import { panicAllowed, panicDailyLimit } from '@/lib/panic-db';
import { photoEnabled } from '@/lib/panic-photo';
import { tokenBalance, panicRefTokens, inviteMessages } from '@/lib/panic-tokens';
import { consultEnabled } from '@/lib/consult';
import { analyzeText, analyzePhoto, myReports, setFeedback, MAX_PANIC_FILE } from '@/lib/panic-app';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif']);

/**
 * Разбор panic-full в приложении (экран /panic). Бот в Telegram работает как раньше — тот же код разбора.
 *  GET            → доступ, токены, лимит, история моих разборов
 *  POST multipart → file: panic-full-….ips (или фото экрана) → результат разбора
 *  PATCH          → { id, good?: true|false, note?: string } — ✅/❌ и «что оказалось на самом деле»
 */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const [balance, reports] = await Promise.all([tokenBalance(user.id), myReports(user.id)]);
  return {
    allowed: panicAllowed(user.id),
    admin: isAdmin(user.id),
    photo: photoEnabled(),
    consult: consultEnabled(),
    limit: panicDailyLimit(),
    tokens: balance,
    refTokens: panicRefTokens(),
    reports,
  };
});

export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof Blob)) throw new HttpError(400, 'Нет файла');
  if (file.size > MAX_PANIC_FILE) throw new HttpError(400, 'Файл слишком большой. Пришлите сам файл panic-full из «Данных аналитики».');
  const name = typeof (file as any).name === 'string' ? String((file as any).name) : 'panic-full.ips';
  const type = (file.type || '').toLowerCase();

  if (/^image\/hei[cf]/.test(type) || /\.hei[cf]$/i.test(name)) {
    throw new HttpError(400, 'Это фото в формате HEIC — сделайте скриншот экрана или пришлите сам файл panic-full.');
  }
  if (IMAGE_TYPES.has(type)) {
    const buf = Buffer.from(await file.arrayBuffer());
    return analyzePhoto(user, buf, type);
  }
  const raw = await file.text();
  return analyzeText(user, raw, name);
});

export const PATCH = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const b = await req.json().catch(() => ({}));
  const id = Number(b.id);
  if (!id) throw new HttpError(400, 'Нет разбора');
  if (b.invite === true) {
    // Ссылка-приглашение (+токены за коллегу) — тот же текст, что в боте
    const m = await inviteMessages(user.id);
    return { invite: m ? m[1] : null };
  }
  const good = b.good === true ? true : b.good === false ? false : null;
  const note = typeof b.note === 'string' ? b.note : null;
  if (good === null && note === null) throw new HttpError(400, 'Нечего сохранять');
  const r = await setFeedback(user.id, id, good, note);
  if (note && note.trim()) {
    await notifyAdmins(
      `📝 <b>Panic №${id}</b> ${r.feedback === 1 ? '✅' : r.feedback === -1 ? '❌' : ''} (из приложения)\n` +
        `${esc(r.model || r.product || '—')} · ${esc((r.codes ?? []).join(', ') || '—')}\n` +
        `Мастер ${esc(displayName(user))}: «${esc(note.trim().slice(0, 300))}»`,
    ).catch(() => {});
  }
  return { ok: true, feedback: r.feedback };
});
