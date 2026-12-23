import { NextRequest } from 'next/server';
import { route, requireUser, HttpError, isAdmin, getSupplierByOwner } from '@/lib/server';
import { CITIES } from '@/lib/catalog';
import { loadDemand, sendDemandDigest, type DemandSource } from '@/lib/demand';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Кто видит отчёт: одобренные поставщики и админы. */
async function requireViewer(req: NextRequest) {
  const user = await requireUser(req);
  const admin = isAdmin(user.id);
  if (!admin) {
    const s = await getSupplierByOwner(user.id);
    if (s?.status !== 'approved') throw new HttpError(403, 'Отчёт доступен одобренным поставщикам');
  }
  return { user, admin };
}

// «Что ищут, но не находят»: days=7|30|90, city (пусто — весь Казахстан), source=parts|repair (пусто — всё)
export const GET = route(async (req: NextRequest) => {
  const { admin } = await requireViewer(req);
  const sp = req.nextUrl.searchParams;
  const days = [7, 30, 90].includes(Number(sp.get('days'))) ? Number(sp.get('days')) : 7;
  const city = sp.get('city');
  const src = sp.get('source');
  const items = await loadDemand({
    days,
    city: city && CITIES.includes(city) ? city : null,
    source: src === 'parts' || src === 'repair' ? (src as DemandSource) : null,
    limit: 100,
  });
  return { items, isAdmin: admin };
});

// Админ: разослать поставщикам сводку сейчас (или себе на проверку — test: true)
export const POST = route(async (req: NextRequest) => {
  const { user, admin } = await requireViewer(req);
  if (!admin) throw new HttpError(403, 'Нет доступа');
  const b = await req.json().catch(() => ({}));
  return sendDemandDigest(b.test ? { onlyTo: user.id } : {});
});
