import { NextResponse } from 'next/server';
import { checkSite } from '@/lib/uptime';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

/**
 * Проверка tauappall.kz для внешнего планировщика (cron-job.org, каждые 5 минут).
 * Вызывать по адресу Vercel: https://<проект>.vercel.app/api/health/kz — так проверка работает и при упавшем сервере в Казахстане.
 * Ключ не нужен: функция только читает страницу и пишет админам при смене состояния, чаще раза в минуту не проверяет.
 */
export async function GET() {
  const r = await checkSite().catch((e) => ({ ok: false, error: String((e as Error)?.message || e) }));
  return NextResponse.json(r, { headers: { 'cache-control': 'no-store' } });
}
