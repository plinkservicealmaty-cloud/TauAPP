import { NextRequest } from 'next/server';
import { route, requireAdmin, db, dbErr, HttpError, notify, esc, appButton, cleanText } from '@/lib/server';
import { maybeRewardSupplier } from '@/lib/referrals';

export const dynamic = 'force-dynamic';

const count = async (q: any) => {
  const { count: c, error } = await q;
  dbErr(error);
  return c ?? 0;
};

export const GET = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const section = req.nextUrl.searchParams.get('section') || 'stats';

  if (section === 'stats') {
    const now = new Date().toISOString();
    const dayAgo = new Date(Date.now() - 86400_000).toISOString();
    const head = { count: 'exact' as const, head: true };
    const [users, verified, phones, listings, active, today, complaints, review, suppliers, supplierRequests, products] = await Promise.all([
      count(db().from('users').select('id', head)),
      count(db().from('users').select('id', head).eq('verified', true)),
      count(db().from('users').select('id', head).not('phone', 'is', null)),
      count(db().from('listings').select('id', head)),
      count(db().from('listings').select('id', head).eq('status', 'active').gt('expires_at', now)),
      count(db().from('listings').select('id', head).gte('created_at', dayAgo)),
      count(db().from('complaints').select('id', head).eq('status', 'open')),
      count(db().from('users').select('id', head).eq('under_review', true)),
      count(db().from('suppliers').select('id', head).eq('status', 'approved')),
      count(db().from('suppliers').select('id', head).eq('status', 'pending')),
      count(db().from('supplier_products').select('id', head).eq('status', 'active')),
    ]);
    const { data: sums, error } = await db().from('listings').select('views,contacts').limit(100000);
    dbErr(error);
    const views = (sums ?? []).reduce((s: number, r: any) => s + r.views, 0);
    const contacts = (sums ?? []).reduce((s: number, r: any) => s + r.contacts, 0);
    return { stats: { users, verified, phones, listings, active, today, complaints, review, views, contacts, suppliers, supplierRequests, products } };
  }

  // Рост и активность по дням (supabase/growth.sql → admin_growth)
  if (section === 'growth') {
    const days = Math.min(90, Math.max(7, Number(req.nextUrl.searchParams.get('days')) || 30));
    const { data, error } = await db().rpc('admin_growth', { p_days: days });
    if (error) {
      console.error('admin_growth', error.message);
      return { growth: null, hint: 'Выполните supabase/growth.sql в Supabase → SQL Editor' };
    }
    return { growth: data };
  }

  if (section === 'complaints') {
    const { data, error } = await db()
      .from('complaints')
      .select('id,reason,comment,status,created_at,listing_id,reporter:users!complaints_reporter_id_fkey(id,first_name,username),target:users!complaints_target_user_id_fkey(id,first_name,last_name,username,under_review,blocked,verified)')
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(100);
    dbErr(error);
    return { items: data ?? [] };
  }

  if (section === 'users') {
    const q = (req.nextUrl.searchParams.get('q') || '').trim().replace(/[^\p{L}\p{N}_ @+]/gu, '');
    let query = db()
      .from('users')
      .select('id,first_name,last_name,username,phone,city,verified,blocked,under_review,free_left,created_at')
      .order('created_at', { ascending: false })
      .limit(50);
    if (q) {
      const n = Number(q.replace('@', ''));
      if (Number.isFinite(n) && n > 0) query = query.eq('id', n);
      else {
        const s = q.replace('@', '');
        query = query.or(`username.ilike.%${s}%,first_name.ilike.%${s}%,last_name.ilike.%${s}%,phone.ilike.%${s}%`);
      }
    }
    if (req.nextUrl.searchParams.get('filter') === 'review') query = query.eq('under_review', true);
    const { data, error } = await query;
    dbErr(error);
    return { items: data ?? [] };
  }

  if (section === 'suppliers') {
    const st = req.nextUrl.searchParams.get('status') || 'pending';
    const status = ['pending', 'approved', 'rejected', 'blocked'].includes(st) ? st : 'pending';
    const { data, error } = await db()
      .from('suppliers')
      .select('*,owner:users!inner(id,first_name,last_name,username)')
      .eq('status', status)
      .order('updated_at', { ascending: false })
      .limit(100);
    dbErr(error);
    return { items: data ?? [] };
  }

  throw new HttpError(400, 'Неизвестный раздел');
});

async function supplierById(id: unknown) {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, 'Нет supplier_id');
  const { data, error } = await db().from('suppliers').select('id,owner_id,company').eq('id', id).maybeSingle();
  dbErr(error);
  if (!data) throw new HttpError(404, 'Поставщик не найден');
  return data as { id: string; owner_id: number; company: string };
}

async function setSupplier(id: string, patch: Record<string, unknown>) {
  const { error } = await db().from('suppliers').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
  dbErr(error);
}

export const POST = route(async (req: NextRequest) => {
  await requireAdmin(req);
  const b = await req.json().catch(() => ({}));
  const userId = Number(b.user_id);

  const setUser = async (patch: Record<string, unknown>) => {
    if (!userId) throw new HttpError(400, 'Нет user_id');
    const { error } = await db().from('users').update(patch).eq('id', userId);
    dbErr(error);
  };

  switch (b.action) {
    case 'verify':
      await setUser({ verified: true });
      await notify(userId, '🟢 Поздравляем! Вам присвоен статус <b>«Проверенный мастер»</b> в TauAppAll.');
      break;
    case 'unverify':
      await setUser({ verified: false });
      break;
    case 'block':
      await setUser({ blocked: true });
      break;
    case 'unblock':
      await setUser({ blocked: false });
      break;
    case 'clear_review': {
      await setUser({ under_review: false });
      const { error } = await db().from('complaints').update({ status: 'closed' }).eq('target_user_id', userId).eq('status', 'open');
      dbErr(error);
      break;
    }
    case 'add_free': {
      const amount = Math.max(1, Math.min(1000, Math.round(Number(b.amount) || 10)));
      const { data, error } = await db().from('users').select('free_left').eq('id', userId).single();
      dbErr(error);
      await setUser({ free_left: (data!.free_left || 0) + amount });
      await notify(userId, `🎁 Вам начислено ${amount} публикаций в TauAppAll.`);
      break;
    }
    case 'close_complaint': {
      const { error } = await db().from('complaints').update({ status: 'closed' }).eq('id', b.complaint_id);
      dbErr(error);
      break;
    }
    case 'hide_listing':
    case 'unhide_listing': {
      const { error } = await db()
        .from('listings')
        .update({ status: b.action === 'hide_listing' ? 'hidden' : 'active' })
        .eq('id', b.listing_id);
      dbErr(error);
      break;
    }
    case 'approve_supplier': {
      const s = await supplierById(b.supplier_id);
      await setSupplier(s.id, { status: 'approved', reject_reason: null, approved_at: new Date().toISOString() });
      await notify(
        Number(s.owner_id),
        `✅ Компания <b>${esc(s.company)}</b> одобрена в TauAppAll!\n\nТеперь можно выставлять товары — откройте вкладку «Склад».`,
        appButton('Открыть склад', '/supplier'),
      );
      await maybeRewardSupplier(Number(s.owner_id), s.company);
      break;
    }
    case 'reject_supplier': {
      const s = await supplierById(b.supplier_id);
      const reason = cleanText(b.reason, 300) || 'Не указана';
      await setSupplier(s.id, { status: 'rejected', reject_reason: reason });
      await notify(
        Number(s.owner_id),
        `❌ Заявка компании <b>${esc(s.company)}</b> отклонена.\n\nПричина: ${esc(reason)}\n\nИсправьте данные и отправьте заявку снова.`,
        appButton('Исправить заявку', '/supplier/apply'),
      );
      break;
    }
    case 'block_supplier': {
      const s = await supplierById(b.supplier_id);
      await setSupplier(s.id, { status: 'blocked' });
      await notify(Number(s.owner_id), `⛔ Компания <b>${esc(s.company)}</b> заблокирована в TauAppAll. Товары скрыты из каталога.`);
      break;
    }
    case 'unblock_supplier': {
      const s = await supplierById(b.supplier_id);
      await setSupplier(s.id, { status: 'approved' });
      break;
    }
    case 'hide_product':
    case 'unhide_product': {
      if (typeof b.product_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.product_id)) throw new HttpError(400, 'Нет product_id');
      const { data: prod, error } = await db()
        .from('supplier_products')
        .update({ status: b.action === 'hide_product' ? 'blocked' : 'active', updated_at: new Date().toISOString() })
        .eq('id', b.product_id)
        .select('title,supplier:suppliers!inner(owner_id)')
        .maybeSingle();
      dbErr(error);
      if (prod && b.action === 'hide_product') {
        await notify(
          Number((prod as any).supplier.owner_id),
          `🚫 Товар «${esc((prod as any).title)}» скрыт администратором. Если это ошибка — напишите администратору.`,
        );
      }
      break;
    }
    default:
      throw new HttpError(400, 'Неизвестное действие');
  }
  return { ok: true };
});
