import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { route, HttpError } from '@/lib/server';
import { sendDemandDigest } from '@/lib/demand';
import { syncAllFeeds } from '@/lib/feed';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Каждый понедельник в 9:00 по Алматы (vercel.json) — поставщикам сводка «Что ищут, но не находят».
 * Vercel Cron сам присылает заголовок Authorization: Bearer <CRON_SECRET>, если переменная задана в настройках проекта.
 */
export const GET = route(async (req: NextRequest) => {
  const secret = process.env.CRON_SECRET || '';
  if (!secret) throw new HttpError(500, 'Не задан CRON_SECRET в настройках Vercel (Environment Variables)');
  const got = Buffer.from(req.headers.get('authorization') || '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'Нет доступа');
  const digest = await sendDemandDigest().catch((e) => ({ error: String(e?.message || e) }));
  // Тем же понедельничным запуском — автообновление складов поставщиков по ссылкам на прайс (lib/feed.ts)
  const feeds = await syncAllFeeds({ report: true }).catch((e) => [{ ok: false, error: String(e?.message || e) }]);
  return { digest, feeds };
});
