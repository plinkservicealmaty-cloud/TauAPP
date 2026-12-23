import { db, esc, env, notify } from './server';
import { listingTitle, categoriesForPart, PHONE_FOR_PARTS } from './catalog';
import { isWebUser } from './google';

/**
 * Новая заявка «Ищу запчасть» → сообщение в бот тем, у кого такая деталь есть:
 * мастерам с активным объявлением на эту модель и деталь (или телефоном этой модели на разбор)
 * и поставщикам с товарами этой модели в подходящей категории.
 * Без повторов, не больше MAX_PER_REQUEST получателей на заявку и PER_SELLER_DAY заявок в сутки одному продавцу.
 * Кнопка «🔕 Не присылать заявки» → users.wanted_off (включить снова — в профиле).
 */

const MAX_PER_REQUEST = 30;
const PER_SELLER_DAY = 6;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type WantedForNotify = {
  id: string;
  user_id: number;
  brand: string;
  model: string;
  part: string;
  quality: string | null;
  budget: number | null;
  city: string | null;
  note: string | null;
};

type Recipient = { userId: number; city: string | null; why: 'listing' | 'donor' | 'supplier'; label: string };

/** Кому отправить заявку. Свой город — первым. Ошибка или нет таблиц — пустой список (заявка всё равно создаётся). */
export async function wantedRecipients(w: WantedForNotify): Promise<Recipient[]> {
  const now = new Date().toISOString();
  const found = new Map<number, Recipient>();

  // 1. Объявления мастеров: та же модель и деталь, или телефон этой модели на разбор
  const { data: ls, error: lErr } = await db()
    .from('listings')
    .select('seller_id,part,city')
    .eq('status', 'active')
    .gt('expires_at', now)
    .eq('model', w.model)
    .in('part', [...new Set([w.part, PHONE_FOR_PARTS])])
    .limit(300);
  if (lErr) {
    console.error('wanted recipients listings', lErr.message);
    return [];
  }
  for (const l of (ls ?? []) as any[]) {
    const uid = Number(l.seller_id);
    const exact = l.part === w.part;
    const prev = found.get(uid);
    if (prev && (prev.why === 'listing' || !exact)) continue;
    found.set(uid, { userId: uid, city: l.city ?? null, why: exact ? 'listing' : 'donor', label: listingTitle(l.part, w.model) });
  }

  // 2. Поставщики: товары этой модели в категориях, где бывает такая деталь
  const cats = categoriesForPart(w.part);
  if (cats.length) {
    const { data: ps, error: pErr } = await db()
      .from('supplier_products')
      .select('title,category,supplier:suppliers!inner(owner_id,city,status)')
      .eq('status', 'active')
      .eq('model', w.model)
      .in('category', cats)
      .eq('supplier.status', 'approved')
      .limit(300);
    if (pErr) console.error('wanted recipients products', pErr.message);
    for (const p of (ps ?? []) as any[]) {
      const uid = Number(p.supplier?.owner_id);
      if (!uid || found.has(uid)) continue;
      found.set(uid, { userId: uid, city: p.supplier?.city ?? null, why: 'supplier', label: String(p.title || p.category) });
    }
  }

  found.delete(Number(w.user_id));
  for (const uid of [...found.keys()]) if (isWebUser(uid)) found.delete(uid);
  if (!found.size) return [];

  // Без заблокированных, «на проверке» и тех, кто отключил заявки
  const { data: us, error: uErr } = await db().from('users').select('id,blocked,under_review,wanted_off').in('id', [...found.keys()]);
  if (uErr) {
    console.error('wanted recipients users', uErr.message);
    return []; // нет колонки wanted_off (не выполнен supabase/growth.sql) — никому не пишем
  }
  const okIds = new Set(((us ?? []) as any[]).filter((u) => !u.blocked && !u.under_review && !u.wanted_off).map((u) => Number(u.id)));
  for (const uid of [...found.keys()]) if (!okIds.has(uid)) found.delete(uid);
  if (!found.size) return [];

  // Не чаще PER_SELLER_DAY заявок в сутки одному продавцу
  const ids = [...found.keys()];
  const { data: recent, error: rErr } = await db()
    .from('wanted_notified')
    .select('user_id')
    .in('user_id', ids)
    .gt('created_at', new Date(Date.now() - 24 * 3600_000).toISOString())
    .limit(5000);
  if (rErr) {
    console.error('wanted_notified', rErr.message);
    return []; // таблицы ещё нет (не выполнен supabase/growth.sql) — никому не пишем
  }
  const perUser = new Map<number, number>();
  for (const r of (recent ?? []) as any[]) perUser.set(Number(r.user_id), (perUser.get(Number(r.user_id)) ?? 0) + 1);

  const rank = (r: Recipient) => (w.city && r.city === w.city ? 0 : 1) * 10 + (r.why === 'listing' ? 0 : r.why === 'supplier' ? 1 : 2);
  return [...found.values()]
    .filter((r) => (perUser.get(r.userId) ?? 0) < PER_SELLER_DAY)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MAX_PER_REQUEST);
}

/** Разослать заявку выбранным продавцам. Вызывается в after() — мастер не ждёт. */
export async function sendWantedToSellers(w: WantedForNotify, list: Recipient[]) {
  if (!list.length) return;
  const { error } = await db()
    .from('wanted_notified')
    .upsert(list.map((r) => ({ request_id: w.id, user_id: r.userId })), { onConflict: 'request_id,user_id', ignoreDuplicates: true });
  if (error) {
    console.error('wanted_notified insert', error.message);
    return;
  }
  const app = env.appUrl();
  const title = listingTitle(w.part, w.model);
  const details = [
    w.city ? `📍 ${esc(w.city)}` : '📍 Весь Казахстан',
    w.budget ? `бюджет до ${Number(w.budget).toLocaleString('ru-RU')} ₸` : '',
    w.quality ? `качество: ${esc(w.quality)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  for (const r of list) {
    const why =
      r.why === 'listing'
        ? `У вас есть объявление «${esc(r.label)}».`
        : r.why === 'donor'
          ? `У вас есть ${esc(r.label)} — может, деталь с него подойдёт.`
          : `У вас в каталоге есть «${esc(r.label.slice(0, 80))}».`;
    const keyboard: any[] = [];
    if (app) keyboard.push([{ text: '💰 Предложить цену', web_app: { url: `${app}/wanted/${w.id}?back=/wanted` } }]);
    keyboard.push([{ text: '🔕 Не присылать заявки', callback_data: 'wanted_off' }]);
    await notify(
      r.userId,
      `🔎 <b>Ищут: ${esc(title)}</b>\n${details}` +
        (w.note ? `\n«${esc(w.note.slice(0, 200))}»` : '') +
        `\n\n${why} Предложите цену — мастер получит её сразу.`,
      { reply_markup: { inline_keyboard: keyboard } },
    );
    await sleep(40); // лимит Telegram ~30 сообщений в секунду
  }
}
