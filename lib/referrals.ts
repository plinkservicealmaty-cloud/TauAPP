import { db, notify, tgApi, appButton, esc, env } from './server';

/** Настройки реферальной системы (Vercel → Environment Variables). */
export const ref = {
  enabled: () => process.env.REFERRALS_ENABLED === 'true',
  bonusInviter: () => Math.max(0, Number(process.env.REF_BONUS_INVITER ?? 5)),
  bonusNew: () => Math.max(0, Number(process.env.REF_BONUS_NEW ?? 5)),
  bonusSupplier: () => Math.max(0, Number(process.env.REF_BONUS_SUPPLIER ?? 20)),
  monthlyLimit: () => Math.max(0, Number(process.env.REF_MONTHLY_LIMIT ?? 20)),
};

/** «ref_123» → 123 */
export function parseRefCode(code: string | null | undefined): number | null {
  const m = /^ref_(\d{1,15})$/.exec(code || '');
  return m ? Number(m[1]) : null;
}

let _botUsername: string | null = null;
export async function botUsername(): Promise<string | null> {
  if (process.env.BOT_USERNAME) return process.env.BOT_USERNAME.replace(/^@/, '');
  if (_botUsername) return _botUsername;
  try {
    const r = await tgApi('getMe', {});
    _botUsername = r?.result?.username ?? null;
  } catch {
    _botUsername = null;
  }
  return _botUsername;
}

/** Ссылка-приглашение: открывает бота, бот запоминает, кто пригласил. */
export async function inviteLink(userId: number) {
  const bot = await botUsername();
  return bot ? `https://t.me/${bot}?start=ref_${userId}` : null;
}

/** Проверяет, что пригласивший существует, не заблокирован и это не сам пользователь. */
export async function validInviter(inviterId: number | null, newUserId: number): Promise<number | null> {
  if (!inviterId || inviterId === newUserId) return null;
  const { data } = await db().from('users').select('id,blocked').eq('id', inviterId).maybeSingle();
  return data && !data.blocked ? inviterId : null;
}

async function inviterUnderLimit(inviterId: number) {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { count } = await db()
    .from('referral_rewards')
    .select('id', { count: 'exact', head: true })
    .eq('inviter_id', inviterId)
    .gt('bonus', 0)
    .gte('created_at', since);
  return (count ?? 0) < ref.monthlyLimit();
}

/** Записывает награду. false — если за этого человека награда уже была. */
async function claimReward(inviterId: number, inviteeId: number, kind: 'master' | 'supplier', bonus: number) {
  const { data, error } = await db()
    .from('referral_rewards')
    .upsert({ inviter_id: inviterId, invitee_id: inviteeId, kind, bonus }, { onConflict: 'invitee_id,kind', ignoreDuplicates: true })
    .select('id');
  if (error) {
    console.error('referral claim', error.message);
    return false;
  }
  return (data ?? []).length > 0;
}

async function addFree(userId: number, amount: number) {
  if (amount > 0) await db().rpc('add_free_publications', { p_user: userId, p_amount: amount });
}

/**
 * Награда за приглашённого мастера: когда он подтвердил телефон И выставил первое объявление.
 * Вызывается после публикации объявления и после подтверждения телефона. Никогда не бросает ошибку.
 */
export async function maybeRewardMaster(userId: number) {
  try {
    if (!ref.enabled()) return;
    const { data: u } = await db().from('users').select('id,first_name,phone,referred_by').eq('id', userId).maybeSingle();
    if (!u?.referred_by || !u.phone) return;
    const { count } = await db().from('listings').select('id', { count: 'exact', head: true }).eq('seller_id', userId);
    if (!count) return;

    const inviterId = await validInviter(Number(u.referred_by), userId);
    if (!inviterId) return;
    const inviterBonus = (await inviterUnderLimit(inviterId)) ? ref.bonusInviter() : 0;
    if (!(await claimReward(inviterId, userId, 'master', inviterBonus))) return;

    const newBonus = ref.bonusNew();
    await Promise.all([addFree(inviterId, inviterBonus), addFree(userId, newBonus)]);

    const name = esc(u.first_name || 'Ваш коллега');
    if (inviterBonus > 0) {
      await notify(inviterId, `🎁 ${name} выставил первое объявление по вашему приглашению. Вам начислено <b>+${inviterBonus}</b> публикаций!`, appButton('Пригласить ещё', '/me/profile'));
    }
    if (newBonus > 0) {
      await notify(userId, `🎁 Спасибо, что с нами! Вам начислено <b>+${newBonus}</b> бесплатных публикаций за регистрацию по приглашению.`);
    }
  } catch (e) {
    console.error('maybeRewardMaster', e);
  }
}

/** Награда за приглашённого поставщика: когда админ одобрил компанию. Никогда не бросает ошибку. */
export async function maybeRewardSupplier(ownerId: number, company: string) {
  try {
    if (!ref.enabled()) return;
    const { data: u } = await db().from('users').select('id,referred_by').eq('id', ownerId).maybeSingle();
    if (!u?.referred_by) return;
    const inviterId = await validInviter(Number(u.referred_by), ownerId);
    if (!inviterId) return;
    const bonus = (await inviterUnderLimit(inviterId)) ? ref.bonusSupplier() : 0;
    if (!(await claimReward(inviterId, ownerId, 'supplier', bonus))) return;
    await addFree(inviterId, bonus);
    if (bonus > 0) {
      await notify(inviterId, `🎁 Компания <b>${esc(company)}</b> стала поставщиком по вашему приглашению. Вам начислено <b>+${bonus}</b> публикаций!`, appButton('Открыть кабинет', '/me'));
    }
  } catch (e) {
    console.error('maybeRewardSupplier', e);
  }
}

/**
 * /start ref_123 в боте: создаём пользователя сразу с пометкой, кто пригласил.
 * Если пользователь уже есть — ничего не меняем (приглашение засчитывается только новичкам).
 */
export async function attributeFromBot(from: { id: number; first_name?: string; last_name?: string; username?: string }, code: string) {
  try {
    const inviterId = await validInviter(parseRefCode(code), from.id);
    if (!inviterId) return false;
    const { data, error } = await db()
      .from('users')
      .upsert(
        {
          id: from.id,
          first_name: from.first_name ?? null,
          last_name: from.last_name ?? null,
          username: from.username ?? null,
          free_left: env.freeListings(),
          referred_by: inviterId,
        },
        { onConflict: 'id', ignoreDuplicates: true },
      )
      .select('id');
    if (error) {
      console.error('attributeFromBot', error.message);
      return false;
    }
    return (data ?? []).length > 0;
  } catch (e) {
    console.error('attributeFromBot', e);
    return false;
  }
}
