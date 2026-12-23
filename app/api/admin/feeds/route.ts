import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, cleanText } from '@/lib/server';
import { loadFeeds, lastFeedResults, safeFeedUrl, syncAllFeeds, FeedConfig } from '@/lib/feed';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Автообновление складов поставщиков по ссылке на прайс (только админ).
 *  GET                                   → список ссылок и результат последнего запуска
 *  POST { action: 'set', supplierId, url } → добавить или поменять ссылку поставщика
 *  POST { action: 'remove', supplierId }   → убрать
 *  POST { action: 'run' }                  → обновить сейчас (обычно — сам каждый понедельник)
 */
const save = async (feeds: FeedConfig[]) => {
  const { error } = await db().from('app_state').upsert({ key: 'supplier_feeds', value: feeds, updated_at: new Date().toISOString() });
  dbErr(error);
};

export const GET = route(async (req: NextRequest) => {
  await requireAdmin(req);
  return { feeds: await loadFeeds(), last: await lastFeedResults() };
});

export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const feeds = await loadFeeds();

  if (b.action === 'run') return { results: await syncAllFeeds({ report: true }) };

  const supplierId = cleanText(b.supplierId, 64);
  if (!supplierId) throw new HttpError(400, 'Нет поставщика');

  if (b.action === 'remove') {
    await save(feeds.filter((f) => f.supplierId !== supplierId));
    return { ok: true };
  }
  if (b.action === 'set') {
    const url = safeFeedUrl(b.url);
    if (!url) throw new HttpError(400, 'Нужна ссылка вида https://сайт/прайс.xml');
    const { data: sup, error } = await db().from('suppliers').select('id,company').eq('id', supplierId).maybeSingle();
    dbErr(error);
    if (!sup) throw new HttpError(404, 'Поставщик не найден');
    const next = feeds.filter((f) => f.supplierId !== supplierId).concat({ supplierId, url, name: (sup as any).company });
    await save(next);
    return { ok: true, feeds: next };
  }
  throw new HttpError(400, 'Неверный запрос');
});
