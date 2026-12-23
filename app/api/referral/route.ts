import { NextRequest } from 'next/server';
import { route, requireUser, db, isAdmin } from '@/lib/server';
import { ref, inviteLink } from '@/lib/referrals';

export const dynamic = 'force-dynamic';

// Данные для блока «Пригласить коллегу» в кабинете
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const enabled = ref.enabled();
  // Пока система выключена, блок видят только админы — чтобы проверить
  if (!enabled && !isAdmin(user.id)) return { enabled: false, visible: false };

  const [{ count: invited, error: e1 }, { data: rewards, error: e2 }] = await Promise.all([
    db().from('users').select('id', { count: 'exact', head: true }).eq('referred_by', user.id),
    db().from('referral_rewards').select('bonus,kind').eq('inviter_id', user.id).limit(1000),
  ]);
  if (e1 || e2) {
    console.error('referral', e1?.message || e2?.message);
    return { enabled, visible: true, ready: false };
  }

  return {
    enabled,
    visible: true,
    ready: true,
    link: await inviteLink(user.id),
    invited: invited ?? 0,
    rewarded: (rewards ?? []).length,
    earned: (rewards ?? []).reduce((s, r: any) => s + (r.bonus || 0), 0),
    bonuses: { inviter: ref.bonusInviter(), invitee: ref.bonusNew(), supplier: ref.bonusSupplier() },
    limit: ref.monthlyLimit(),
  };
});
