import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { route, HttpError, tgApi, env } from '@/lib/server';
import { runOnboarding } from '@/lib/onboarding';
import { checkCert, checkSite } from '@/lib/uptime';
import { runExpiryReminders } from '@/lib/renew';
import { runReviewAsks } from '@/lib/review-ask';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Каждый день в 10:00 по Алматы (vercel.json): первые шаги новичкам, проверка tauappall.kz и сертификата HTTPS,
 * «объявление скоро снимется» с кнопкой «Продлить» и «Как прошла покупка? Оцените продавца».
 * Vercel Cron сам присылает Authorization: Bearer <CRON_SECRET>.
 */
export const GET = route(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) throw new HttpError(500, 'Не задан CRON_SECRET в настройках Vercel (Environment Variables)');
  const got = Buffer.from(req.headers.get('authorization') || '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Нет доступа');

  const [site, cert] = await Promise.all([checkSite(true).catch((e) => ({ error: String(e) })), checkCert().catch((e) => ({ error: String(e) }))]);
  const onboarding = await runOnboarding().catch((e) => ({ ok: false, error: String(e) }));
  const expiry = await runExpiryReminders().catch((e) => ({ ok: false, error: String(e) }));
  const reviews = await runReviewAsks().catch((e) => ({ ok: false, error: String(e) }));

  // Кнопка «Открыть» в меню бота всегда ведёт на текущий APP_URL: если адрес приложения поменяли в настройках,
  // кнопка исправится сама в течение суток — открывать /api/setup для этого не нужно.
  const app = env.appUrl();
  const menu = app.startsWith('https://')
    ? await tgApi('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: app } } })
        .then((r: any) => !!r?.ok)
        .catch(() => false)
    : false;
  return { site, cert, onboarding, expiry, reviews, menu };
});
