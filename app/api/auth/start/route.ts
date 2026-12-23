import { NextRequest } from 'next/server';
import { route, db, dbErr, HttpError } from '@/lib/server';
import { botUsername } from '@/lib/referrals';
import { deviceLabel, newLoginCode } from '@/lib/session';
import { googleEnabled } from '@/lib/google';

export const dynamic = 'force-dynamic';

// Шаг 1 входа вне Telegram: создаём одноразовый код и ссылку на бота.
export const POST = route(async (req: NextRequest) => {
  const bot = await botUsername();
  if (!bot) throw new HttpError(500, 'Не удалось получить имя бота. Проверьте BOT_TOKEN на Vercel.');

  // Простая защита от спама: не больше 120 новых кодов в минуту на весь сервис
  const minuteAgo = new Date(Date.now() - 60_000).toISOString();
  const { count, error: cntErr } = await db().from('login_codes').select('code', { count: 'exact', head: true }).gte('created_at', minuteAgo);
  dbErr(cntErr);
  if ((count ?? 0) > 120) throw new HttpError(429, 'Слишком много попыток. Попробуйте через минуту.');

  // Старые коды больше не нужны
  await db().from('login_codes').delete().lt('created_at', new Date(Date.now() - 86400_000).toISOString());

  const code = newLoginCode();
  const { error } = await db().from('login_codes').insert({ code, device: deviceLabel(req.headers.get('user-agent')) });
  dbErr(error);

  const start = `login_${code}`;
  return {
    code,
    link: `https://t.me/${bot}?start=${start}`,
    app: `tg://resolve?domain=${bot}&start=${start}`,
    google: googleEnabled(), // показать на экране входа кнопку «Войти через Google»
  };
});
