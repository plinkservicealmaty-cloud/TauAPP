import { db, tgApi, env } from './server';
import { panicMode } from './panic-db';
import { ref, inviteLink } from './referrals';
import { isWebUser } from './google';
import { askCity } from './city-bot';

/**
 * Первые шаги для новичков: 3 сообщения бота в первую неделю (ежедневный cron /api/cron/daily).
 *   шаг 1 — на 2-й день: выставить первую запчасть (или подписаться на поиск, если объявление уже есть) + город, если не указан;
 *   шаг 2 — на 4-й день: заявка «Ищу запчасть» и разбор panic-full;
 *   шаг 3 — на 7-й день: пригласить коллегу.
 * users.onboard_step: 0–2 — сколько отправлено, 9 — больше не писать (supabase/growth.sql).
 * Не пишем заблокированным, отписавшимся от рассылок (broadcast_off), веб-аккаунтам без Telegram и тем, кому больше 14 дней.
 */

const DAY = 86400_000;
const STEP_DAY = [0, 1, 3, 6]; // шаг N — не раньше, чем через STEP_DAY[N] суток после регистрации
const LAST_STEP = 3;
const MAX_AGE_DAYS = 14;
const MAX_PER_RUN = 150;
const DONE = 9;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type U = { id: number; city: string | null; free_left: number; blocked: boolean; broadcast_off: boolean; onboard_step: number; created_at: string };
type Facts = { listings: number; panics: number };
type Msg = { text: string; buttons: any[][]; askCity?: boolean } | null;

const UNSUB = [{ text: '🔕 Не присылать советы', callback_data: 'unsub' }];

function webButton(text: string, path: string) {
  const app = env.appUrl();
  return app ? [{ text, web_app: { url: `${app}${path}` } }] : null;
}

/** Текст шага для этого мастера. null — шаг пропускаем. */
export async function stepMessage(step: number, u: U, f: Facts): Promise<Msg> {
  if (step === 1) {
    if (!f.listings) {
      return {
        text:
          '👋 <b>Первый шаг в TauAppAll</b>\n\n' +
          'Выставьте запчасть, которая лежит без дела, — это займёт минуту. Мастера из вашего города напишут вам прямо в Telegram.' +
          (u.free_left > 0 ? `\n\nБесплатных публикаций у вас: <b>${u.free_left}</b>.` : ''),
        buttons: [webButton('➕ Выставить запчасть', '/new')].filter(Boolean) as any[][],
        askCity: !u.city,
      };
    }
    return {
      text:
        '👍 <b>Объявление уже есть — отлично!</b>\n\n' +
        'Совет: подпишитесь на нужные запчасти. На главной выберите модель и деталь → «Сообщать о новых» — бот напишет, как только кто-то выставит такую.',
      buttons: [webButton('🔔 Открыть поиск', '/')].filter(Boolean) as any[][],
      askCity: !u.city,
    };
  }
  if (step === 2) {
    const panic = panicMode() === 'all' && !f.panics;
    return {
      text:
        '🔎 <b>Не нашли нужную деталь?</b>\n\n' +
        'Создайте заявку «Ищу запчасть» — её сразу получат мастера и поставщики, у которых такая деталь есть, и пришлют цены. Бесплатно.' +
        (panic ? '\n\n🩺 А ещё пришлите сюда файл panic-full с iPhone — бот скажет, что сломано и что менять. 7 разборов в подарок.' : ''),
      buttons: [webButton('🔎 Ищу запчасть', '/wanted/new')].filter(Boolean) as any[][],
    };
  }
  if (step === 3) {
    const link = ref.enabled() ? await inviteLink(u.id) : null;
    if (link) {
      const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('TauAppAll — запчасти и разбор panic для мастеров. Заходи:')}`;
      return {
        text:
          '🎁 <b>Пригласите коллегу</b>\n\n' +
          `Когда мастер по вашей ссылке выставит первое объявление, вы получите <b>+${ref.bonusInviter()}</b> бесплатных публикаций.\n\n` +
          `Ваша ссылка: ${link}`,
        buttons: [[{ text: '📤 Отправить коллеге', url: share }]],
      };
    }
    const channel = env.channelUrl();
    if (channel) {
      return {
        text: '📢 <b>Новости и советы TauAppAll</b> — в нашем канале: новые функции, акции поставщиков и разборы сложных ремонтов.',
        buttons: [[{ text: '📢 Открыть канал', url: channel }]],
      };
    }
    return null;
  }
  return null;
}

export async function runOnboarding() {
  const now = Date.now();
  const since = new Date(now - MAX_AGE_DAYS * DAY).toISOString();

  // Старше 14 дней и не дошли до конца — больше не пишем
  await db().from('users').update({ onboard_step: DONE }).lt('onboard_step', LAST_STEP).lt('created_at', since);

  const { data, error } = await db()
    .from('users')
    .select('id,city,free_left,blocked,broadcast_off,onboard_step,created_at')
    .lt('onboard_step', LAST_STEP)
    .gte('created_at', since)
    .lte('created_at', new Date(now - STEP_DAY[1] * DAY).toISOString())
    .order('created_at', { ascending: true })
    .limit(MAX_PER_RUN);
  if (error) return { ok: false, error: error.message }; // нет колонки onboard_step — не выполнен supabase/growth.sql

  const users = (data ?? []) as U[];
  const due = users.filter((u) => {
    const next = Number(u.onboard_step) + 1;
    return now - new Date(u.created_at).getTime() >= STEP_DAY[next] * DAY;
  });
  if (!due.length) return { ok: true, sent: 0, skipped: 0 };

  // Что новичок уже сделал: объявления и разборы panic
  const ids = due.map((u) => u.id);
  const [{ data: ls }, { data: ps }] = await Promise.all([
    db().from('listings').select('seller_id').in('seller_id', ids).limit(5000),
    db().from('panic_reports').select('user_id').in('user_id', ids).limit(5000),
  ]);
  const countBy = (rows: any[] | null, key: string) => {
    const m = new Map<number, number>();
    for (const r of rows ?? []) m.set(Number(r[key]), (m.get(Number(r[key])) ?? 0) + 1);
    return m;
  };
  const lc = countBy(ls, 'seller_id');
  const pc = countBy(ps, 'user_id');

  let sent = 0;
  let skipped = 0;
  for (const u of due) {
    const next = Number(u.onboard_step) + 1;
    const setStep = (s: number) => db().from('users').update({ onboard_step: s }).eq('id', u.id);
    if (u.blocked || u.broadcast_off || isWebUser(u.id)) {
      await setStep(DONE);
      skipped++;
      continue;
    }
    const m = await stepMessage(next, u, { listings: lc.get(u.id) ?? 0, panics: pc.get(u.id) ?? 0 });
    if (!m) {
      await setStep(next >= LAST_STEP ? DONE : next);
      skipped++;
      continue;
    }
    const r: any = await tgApi('sendMessage', {
      chat_id: u.id,
      parse_mode: 'HTML',
      text: m.text,
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [...m.buttons, UNSUB] },
    }).catch(() => null);
    if (r?.ok) {
      sent++;
      if (m.askCity) await askCity(u.id).catch(() => null);
      await setStep(next >= LAST_STEP ? DONE : next);
    } else if (r?.error_code === 403 || r?.error_code === 400) {
      // Бот заблокирован или чата нет — больше не пытаемся
      await setStep(DONE);
      skipped++;
    }
    await sleep(60);
  }
  return { ok: true, sent, skipped };
}
