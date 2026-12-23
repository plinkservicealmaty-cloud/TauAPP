import { NextRequest } from 'next/server';
import { route, HttpError } from '@/lib/server';
import { loadPreview } from '@/lib/publicPreview';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ kind: string; id: string }> };

// Просмотр по ссылке «Поделиться» — без входа. Только фото, цена, город и что это за товар/услуга.
export const GET = route(async (_req: NextRequest, ctx: Ctx) => {
  const { kind, id } = await ctx.params;
  const item = await loadPreview(kind, id);
  if (!item) throw new HttpError(404, 'Объявление снято с публикации');
  return { item };
});
