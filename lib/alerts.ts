import { db, esc, env, tgApi } from './server';
import { listingTitle, CATEGORY_PARTS, unitPer } from './catalog';
import { alertTitle, matches, AlertFilter } from './alerts-shared';
import { pushToUser, pushFromTelegram } from './push';
import { isWebUser } from './google';

type Alert = { id: string } & AlertFilter;
type NewListing = { id: string; seller_id: number; brand: string; model: string; part: string; city: string; price: number; quality: string; condition: string };
type NewProduct = {
  id: string; title: string; brand: string | null; model: string | null; category: string; price: number; unit: string;
  owner_id: number; company: string; city: string;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Подписки с этим брендом или «любой бренд». */
async function candidates(brand: string | null): Promise<Alert[] | null> {
  const cols = 'id,user_id,brand,model,part,city';
  const [byBrand, anyBrand] = await Promise.all([
    brand ? db().from('search_alerts').select(cols).eq('brand', brand).limit(5000) : Promise.resolve({ data: [], error: null }),
    db().from('search_alerts').select(cols).is('brand', null).limit(5000),
  ]);
  if (byBrand.error || anyBrand.error) {
    console.error('alerts:', (byBrand.error || anyBrand.error)!.message);
    return null; // таблицы ещё нет — молча пропускаем
  }
  return [...(byBrand.data ?? []), ...(anyBrand.data ?? [])] as any[];
}

/** Одно сообщение на человека (даже если подошли несколько его подписок), без заблокированных и без автора. */
async function deliver(found: Map<number, Alert>, build: (a: Alert) => { text: string; openPath: string; openText: string }) {
  if (!found.size) return;
  const { data: users } = await db().from('users').select('id,blocked').in('id', [...found.keys()]);
  const blocked = new Set((users ?? []).filter((u: any) => u.blocked).map((u: any) => Number(u.id)));
  const app = env.appUrl();
  const sent: string[] = [];
  for (const [uid, a] of found) {
    if (blocked.has(uid)) continue;
    const m = build(a);
    const keyboard: any[] = [];
    if (app) keyboard.push([{ text: m.openText, web_app: { url: `${app}${m.openPath}` } }]);
    keyboard.push([{ text: '🔕 Отключить эту подписку', callback_data: `alert_off:${a.id}` }]);
    // Веб-аккаунтам (вход через Google) — только push, остальным — Telegram и push, если включён на устройстве
    const r: any = isWebUser(uid)
      ? null
      : await tgApi('sendMessage', { chat_id: uid, parse_mode: 'HTML', text: m.text, reply_markup: { inline_keyboard: keyboard } }).catch(() => null);
    const pushed = await pushToUser(uid, { ...pushFromTelegram(m.text, {}, m.openPath), tag: `alert-${a.id}` }).catch(() => 0);
    if (r?.ok || pushed) sent.push(a.id);
    await sleep(40); // лимит Telegram ~30 сообщений в секунду
  }
  if (sent.length) await db().from('search_alerts').update({ last_sent_at: new Date().toISOString() }).in('id', sent);
}

/** Новое объявление мастера → уведомить подписчиков. Ошибки не ломают публикацию. */
export async function notifyAlerts(l: NewListing) {
  try {
    const list = await candidates(l.brand);
    if (!list) return;
    const found = new Map<number, Alert>();
    for (const a of list) {
      const uid = Number((a as any).user_id);
      if (uid === Number(l.seller_id) || found.has(uid) || !matches(a, l)) continue;
      found.set(uid, a);
    }
    const title = listingTitle(l.part, l.model);
    const price = `${Number(l.price).toLocaleString('ru-RU')} ₸`;
    await deliver(found, (a) => ({
      text:
        `🔔 <b>Новое объявление по вашей подписке</b>\n\n` +
        `<b>${esc(title)}</b> — ${price}\n${esc(l.city)} · ${esc(l.quality)}, ${esc(l.condition)}\n\n` +
        `<i>Подписка: ${esc(alertTitle(a))}</i>`,
      openPath: `/listing/${l.id}`,
      openText: '👀 Открыть объявление',
    }));
  } catch (e) {
    console.error('notifyAlerts', e);
  }
}

/**
 * Новый товар поставщика или «снова в наличии» → уведомить подписчиков.
 * Деталь подписки сверяется с категорией товара (например, «Плата» ↔ «Платы и микросхемы»).
 */
export async function notifyAlertsForProduct(p: NewProduct, reason: 'new' | 'back' = 'new') {
  try {
    const parts = CATEGORY_PARTS[p.category];
    if (!parts) return; // инструмент, расходники, оборудование — не по деталям
    const list = await candidates(p.brand);
    if (!list) return;
    const found = new Map<number, Alert>();
    for (const a of list) {
      const uid = Number((a as any).user_id);
      if (uid === Number(p.owner_id) || found.has(uid)) continue;
      const ok =
        (!a.brand || a.brand === p.brand) &&
        (!a.model || a.model === p.model) &&
        (!a.part || parts.includes(a.part)) &&
        (!a.city || a.city === p.city);
      if (ok) found.set(uid, a);
    }
    const price = `${Number(p.price).toLocaleString('ru-RU')} ₸ ${unitPer(p.unit)}`;
    await deliver(found, (a) => ({
      text:
        `🔔 <b>${reason === 'back' ? 'Снова в наличии у поставщика' : 'Новое поступление у поставщика'}</b>\n\n` +
        `<b>${esc(p.title)}</b> — ${esc(price)}\n🏪 ${esc(p.company)} · ${esc(p.city)}\n\n` +
        `<i>Подписка: ${esc(alertTitle(a))}</i>`,
      openPath: `/product/${p.id}`,
      openText: '👀 Открыть товар',
    }));
  } catch (e) {
    console.error('notifyAlertsForProduct', e);
  }
}
