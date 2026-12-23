import { db, tgApi, notify, esc, displayName, appButton, cleanMultiline } from './server';
import { isWebUser } from './google';

/**
 * Отзыв после покупки. Покупатель нажал «Написать» / WhatsApp → запоминаем пару «покупатель — продавец» (contact_events).
 * Через сутки (ежедневный cron) бот спрашивает покупателя: «Получилось купить? Оцените продавца» — кнопки 1–5 и «Не договорились».
 * Оценка сразу становится отзывом (тот же, что в профиле продавца), текст можно дописать ответом на сообщение бота.
 * Не чаще одного вопроса в день одному покупателю, одна пара — один раз; кто уже оставил отзыв — не спрашиваем.
 * Таблица — supabase/reminders.sql.
 */

export type ContactKind = 'listing' | 'product' | 'service' | 'used' | 'offer';
type Target = { user?: number; supplier?: string };

const H = 3600_000;
const ASK_AFTER_MS = 20 * H;
const ASK_UNTIL_MS = 7 * 24 * H;
const MAX_REVIEWS_PER_DAY = 20;
const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
const keyOf = (t: Target) => (t.supplier ? `s:${t.supplier}` : `u:${t.user}`);

/** Обращение к продавцу. Ошибки не мешают самому обращению. */
export async function recordContact(buyerId: number, target: Target, kind: ContactKind, title: string) {
  if (!target.user && !target.supplier) return;
  try {
    const { error } = await db()
      .from('contact_events')
      .upsert(
        {
          buyer_id: buyerId,
          target_key: keyOf(target),
          target_user_id: target.user ?? null,
          target_supplier_id: target.supplier ?? null,
          kind,
          title: title.slice(0, 120),
          last_at: new Date().toISOString(),
        },
        { onConflict: 'buyer_id,target_key' },
      );
    if (error && !/contact_events/.test(error.message)) console.error('contact event', error.message);
  } catch (e) {
    console.error('contact event', e);
  }
}

/** Писал ли покупатель этому продавцу (тогда отзыв можно и без подтверждённого телефона). */
export async function hasContacted(buyerId: number, target: Target): Promise<boolean> {
  const { data, error } = await db().from('contact_events').select('id').eq('buyer_id', buyerId).eq('target_key', keyOf(target)).limit(1);
  return !error && !!data?.length;
}

function askText(kind: string, name: string, title: string) {
  const what = `«${esc(title)}»`;
  const intro =
    kind === 'product'
      ? `Вы писали поставщику <b>${esc(name)}</b> по товару ${what}.`
      : kind === 'service'
        ? `Вы обращались к мастеру <b>${esc(name)}</b> по услуге ${what}.`
        : kind === 'offer'
          ? `Вы писали продавцу <b>${esc(name)}</b> по своей заявке ${what}.`
          : `Вы писали продавцу <b>${esc(name)}</b> по объявлению ${what}.`;
  return `⭐ <b>Как всё прошло?</b>\n\n${intro}\n\nЕсли договорились — оцените, пожалуйста. Это поможет другим мастерам выбрать надёжного продавца.`;
}

const askKeyboard = (id: number, kind: string) => ({
  inline_keyboard: [
    [1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `rv:${id}:${n}` })),
    [{ text: kind === 'service' ? 'Не договорились' : 'Не покупал(а)', callback_data: `rv:${id}:0` }],
  ],
});

/** Ежедневно: спросить покупателей об отзыве (обращение было 20 часов – 7 дней назад). */
export async function runReviewAsks() {
  const now = Date.now();
  const { data, error } = await db()
    .from('contact_events')
    .select('id,buyer_id,target_user_id,target_supplier_id,kind,title,last_at')
    .is('asked_at', null)
    .lte('last_at', new Date(now - ASK_AFTER_MS).toISOString())
    .gte('last_at', new Date(now - ASK_UNTIL_MS).toISOString())
    .order('last_at', { ascending: false })
    .limit(500);
  if (error) return { ok: false, error: error.message }; // не выполнен supabase/reminders.sql

  // Один вопрос в день одному покупателю — о самом свежем обращении
  const seen = new Set<number>();
  const pick = ((data ?? []) as any[]).filter((r) => {
    const b = Number(r.buyer_id);
    if (seen.has(b)) return false;
    seen.add(b);
    return true;
  });
  if (!pick.length) return { ok: true, asked: 0 };

  const buyerIds = pick.map((r) => Number(r.buyer_id));
  const userIds = pick.map((r) => Number(r.target_user_id)).filter(Boolean);
  const supIds = pick.map((r) => r.target_supplier_id).filter(Boolean);
  const [{ data: buyers }, { data: masters }, { data: sups }, { data: revs }] = await Promise.all([
    db().from('users').select('id,blocked,under_review').in('id', buyerIds),
    userIds.length ? db().from('users').select('id,blocked,display_name,first_name,last_name').in('id', userIds) : Promise.resolve({ data: [] as any[] }),
    supIds.length ? db().from('suppliers').select('id,owner_id,company,status').in('id', supIds) : Promise.resolve({ data: [] as any[] }),
    db().from('reviews').select('author_id,target_user_id,target_supplier_id').in('author_id', buyerIds).limit(5000),
  ]);
  const B = new Map(((buyers ?? []) as any[]).map((u) => [Number(u.id), u]));
  const M = new Map(((masters ?? []) as any[]).map((u) => [Number(u.id), u]));
  const S = new Map(((sups ?? []) as any[]).map((s) => [String(s.id), s]));
  const reviewed = new Set(((revs ?? []) as any[]).map((r) => `${r.author_id}|${r.target_user_id ?? ''}|${r.target_supplier_id ?? ''}`));

  let asked = 0;
  for (const r of pick) {
    const buyerId = Number(r.buyer_id);
    const mark = (extra: Record<string, unknown> = {}) =>
      db().from('contact_events').update({ asked_at: new Date().toISOString(), ...extra }).eq('id', r.id);
    const buyer = B.get(buyerId);
    const master = r.target_user_id ? M.get(Number(r.target_user_id)) : null;
    const sup = r.target_supplier_id ? S.get(String(r.target_supplier_id)) : null;
    const name = master ? displayName(master) : sup?.company;
    const ownerId = master ? Number(master.id) : Number(sup?.owner_id);
    const skip =
      !buyer || buyer.blocked || buyer.under_review || isWebUser(buyerId) ||
      !name || (master && master.blocked) || (sup && sup.status !== 'approved') || ownerId === buyerId ||
      reviewed.has(`${buyerId}|${r.target_user_id ?? ''}|${r.target_supplier_id ?? ''}`);
    if (skip) {
      await mark();
      continue;
    }
    const res: any = await tgApi('sendMessage', {
      chat_id: buyerId,
      parse_mode: 'HTML',
      text: askText(r.kind, name, r.title || 'TauAppAll'),
      reply_markup: askKeyboard(Number(r.id), r.kind),
    }).catch(() => null);
    if (res?.ok) {
      asked++;
      await mark({ asked_msg_id: Number(res.result.message_id) });
    } else if (res?.error_code === 403 || res?.error_code === 400) {
      await mark(); // бот заблокирован — больше не пытаемся
    }
    await new Promise((ok) => setTimeout(ok, 40));
  }
  return { ok: true, asked };
}

/** Нажата оценка под вопросом «Как всё прошло?». */
export async function onReviewCallback(cb: any) {
  const [, idS, nS] = String(cb.data || '').split(':');
  const id = Number(idS);
  const n = Number(nS);
  const answer = (text: string, alert = false) => tgApi('answerCallbackQuery', { callback_query_id: cb.id, text, show_alert: alert });
  const edit = (text: string) =>
    cb.message?.chat?.id
      ? tgApi('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, parse_mode: 'HTML', text }).catch(() => null)
      : null;

  const { data: ev } = await db().from('contact_events').select('id,buyer_id,target_user_id,target_supplier_id,answer').eq('id', id).maybeSingle();
  if (!ev || Number(ev.buyer_id) !== Number(cb.from.id) || !(n >= 0 && n <= 5)) return answer('');
  if (ev.answer !== null && ev.answer !== undefined) return answer('Вы уже ответили, спасибо!');

  if (n === 0) {
    await db().from('contact_events').update({ answer: 0 }).eq('id', id);
    await edit('Понятно, спасибо! Если всё же договоритесь — отзыв можно оставить в профиле продавца в TauAppAll.');
    return answer('Спасибо!');
  }

  // Кого оцениваем
  let ownerId = 0;
  let path = '';
  let aboutSupplier = '';
  if (ev.target_user_id) {
    const { data: u } = await db().from('users').select('id,blocked').eq('id', ev.target_user_id).maybeSingle();
    if (!u || u.blocked) return answer('Продавец недоступен', true);
    ownerId = Number(u.id);
    path = `/seller/${u.id}`;
  } else {
    const { data: s } = await db().from('suppliers').select('id,owner_id,company,status').eq('id', ev.target_supplier_id).maybeSingle();
    if (!s || s.status !== 'approved') return answer('Поставщик недоступен', true);
    ownerId = Number(s.owner_id);
    path = `/suppliers/${s.id}`;
    aboutSupplier = ` о ${esc(String(s.company))}`;
  }
  const buyerId = Number(ev.buyer_id);
  if (ownerId === buyerId) return answer('Нельзя оставить отзыв о себе', true);
  const { data: buyer } = await db().from('users').select('*').eq('id', buyerId).maybeSingle();
  if (!buyer || buyer.blocked || buyer.under_review) return answer('Отзывы временно недоступны', true);

  const col = ev.target_user_id ? 'target_user_id' : 'target_supplier_id';
  const targetId = ev.target_user_id ?? ev.target_supplier_id;
  const { data: existing } = await db().from('reviews').select('id').eq('author_id', buyerId).eq(col, targetId).maybeSingle();
  const now = new Date().toISOString();
  if (existing) {
    await db().from('reviews').update({ rating: n, updated_at: now }).eq('id', existing.id);
  } else {
    const { count } = await db()
      .from('reviews')
      .select('id', { count: 'exact', head: true })
      .eq('author_id', buyerId)
      .gte('created_at', new Date(Date.now() - 24 * H).toISOString());
    if ((count ?? 0) >= MAX_REVIEWS_PER_DAY) return answer('Слишком много отзывов за сутки. Попробуйте завтра.', true);
    const { error } = await db().from('reviews').insert({ author_id: buyerId, [col]: targetId, rating: n });
    if (error) {
      console.error('review from bot', error.message);
      return answer('Не получилось сохранить отзыв. Попробуйте позже.', true);
    }
    await notify(
      ownerId,
      `⭐ <b>Новый отзыв${aboutSupplier}</b>\n\n${stars(n)} (${n}/5)\n\nОт: ${esc(displayName(buyer))}`,
      appButton('Открыть отзывы', path),
    ).catch(() => {});
  }
  await db().from('contact_events').update({ answer: n }).eq('id', id);
  await edit(
    `Спасибо! Ваша оценка: ${stars(n)}\n\n✍️ Хотите добавить пару слов? <b>Ответьте на это сообщение</b> — текст добавится к отзыву.`,
  );
  return answer('Спасибо за отзыв!');
}

/** Покупатель ответил (reply) на сообщение с оценкой — дописываем текст к отзыву. */
export async function handleReviewReply(msg: any): Promise<boolean> {
  const replyTo = msg?.reply_to_message?.message_id;
  const raw = typeof msg?.text === 'string' ? msg.text : '';
  if (!replyTo || !msg.from || !raw || raw.startsWith('/')) return false;
  const { data: ev, error } = await db()
    .from('contact_events')
    .select('id,buyer_id,target_user_id,target_supplier_id,answer')
    .eq('buyer_id', msg.from.id)
    .eq('asked_msg_id', replyTo)
    .maybeSingle();
  if (error || !ev) return false;
  if (!(Number(ev.answer) >= 1)) {
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Сначала поставьте оценку кнопками в сообщении выше.' });
    return true;
  }
  const text = cleanMultiline(raw, 1000);
  if (!text) return true;
  const col = ev.target_user_id ? 'target_user_id' : 'target_supplier_id';
  const targetId = ev.target_user_id ?? ev.target_supplier_id;
  const { data: rv } = await db()
    .from('reviews')
    .update({ text, updated_at: new Date().toISOString() })
    .eq('author_id', ev.buyer_id)
    .eq(col, targetId)
    .select('id,rating');
  if (!rv?.length) {
    await tgApi('sendMessage', { chat_id: msg.chat.id, text: 'Отзыв не нашёлся — возможно, вы его удалили. Оставить новый можно в профиле продавца.' });
    return true;
  }
  await tgApi('sendMessage', { chat_id: msg.chat.id, text: '✅ Добавили к отзыву. Спасибо!' });

  // Продавцу — текст отзыва
  let ownerId = Number(ev.target_user_id) || 0;
  let path = `/seller/${ev.target_user_id}`;
  if (!ownerId) {
    const { data: s } = await db().from('suppliers').select('id,owner_id').eq('id', ev.target_supplier_id).maybeSingle();
    ownerId = Number(s?.owner_id) || 0;
    path = `/suppliers/${ev.target_supplier_id}`;
  }
  if (ownerId) {
    await notify(ownerId, `⭐ <b>К отзыву добавлен текст</b>\n\n${stars(Number(rv[0].rating))}\n«${esc(text.slice(0, 300))}»`, appButton('Открыть отзывы', path)).catch(() => {});
  }
  return true;
}
