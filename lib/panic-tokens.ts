import { db, notify, esc, displayName } from './server';
import { inviteLink, validInviter } from './referrals';

/**
 * Токены разбора panic-full.
 * Каждому 7 на старте (значение по умолчанию в базе). 1 токен — за разбор, где ошибка найдена; не нашли — бесплатно.
 * Пригласившему +PANIC_REF_TOKENS (по умолчанию 2), когда приглашённый пришлёт свой первый panic-full.
 */

export const panicRefTokens = () => Math.max(0, Number(process.env.PANIC_REF_TOKENS ?? 2));

/** Остаток токенов. null — токены ещё не подключены (не выполнен новый supabase/panic.sql): разбор без ограничений. */
export async function tokenBalance(userId: number): Promise<number | null> {
  const { data, error } = await db().from('users').select('panic_tokens').eq('id', userId).maybeSingle();
  if (error || !data || typeof (data as any).panic_tokens !== 'number') return null;
  return (data as any).panic_tokens as number;
}

/** Списать 1 токен. Возвращает остаток, -1 — токенов нет, null — ошибка базы. */
export async function useToken(userId: number): Promise<number | null> {
  const { data, error } = await db().rpc('use_panic_token', { p_user: userId });
  if (error) {
    console.error('use_panic_token', error.message);
    return null;
  }
  return Number(data);
}

/** Добавить токены. Возвращает новый остаток или null. */
export async function addTokens(userId: number, amount: number): Promise<number | null> {
  const { data, error } = await db().rpc('add_panic_tokens', { p_user: userId, p_amount: amount });
  if (error) {
    console.error('add_panic_tokens', error.message);
    return null;
  }
  const n = Number(data);
  return n >= 0 ? n : null;
}

/** Приглашённый прислал первый panic-full → пригласившему +2 токена (один раз за человека). Ошибки — только в лог. */
export async function maybeRewardPanicInviter(from: { id: number; first_name?: string; last_name?: string }) {
  try {
    const bonus = panicRefTokens();
    if (!bonus) return;
    // Атомарно: отметка «награда выдана» ставится один раз — повторные файлы приглашённого ничего не дают
    const { data, error } = await db()
      .from('users')
      .update({ panic_ref_paid: true })
      .eq('id', from.id)
      .eq('panic_ref_paid', false)
      .not('referred_by', 'is', null)
      .select('referred_by')
      .maybeSingle();
    if (error || !data?.referred_by) return;
    const inviterId = await validInviter(Number(data.referred_by), from.id);
    if (!inviterId) return;
    const rest = await addTokens(inviterId, bonus);
    if (rest === null) return;
    await notify(
      inviterId,
      `🎁 <b>${esc(displayName(from))}</b> прислал свой первый panic-full по вашему приглашению. Вам <b>+${bonus}</b> токена (остаток: ${rest}).\n\nПригласить ещё: /invite`,
    );
  } catch (e) {
    console.error('maybeRewardPanicInviter', e);
  }
}

/** Два сообщения: объяснение + текст для пересылки коллеге со ссылкой-приглашением. */
export async function inviteMessages(userId: number): Promise<[string, string] | null> {
  const link = await inviteLink(userId);
  if (!link) return null;
  const bonus = panicRefTokens();
  return [
    `🎁 <b>Приглашайте коллег</b> — за каждого, кто пришлёт свой первый panic-full, вам <b>+${bonus}</b> токена.\n\nПерешлите коллеге сообщение ниже 👇`,
    `🩺 Бесплатный разбор panic-full для мастеров по ремонту iPhone: бот скажет, что сломано и что менять, и покажет, у кого купить деталь. 7 разборов в подарок.\n\n👉 ${link}`,
  ];
}
