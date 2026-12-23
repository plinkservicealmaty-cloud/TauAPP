import { NextRequest, NextResponse } from 'next/server';
import { db, dbErr, env, isAdmin, notifyAdmins, esc } from '@/lib/server';
import { openData, signSession } from '@/lib/session';
import { allowedOrigins, exchangeCode, isWebUser, type GoogleState } from '@/lib/google';

export const dynamic = 'force-dynamic';

const CLEAR = 'g_oauth=; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

/** Куда вернуть: страница /auth/google разбирает #… и сохраняет вход в браузере (токен не попадает в журналы серверов). */
function back(origin: string, params: Record<string, string>) {
  const res = NextResponse.redirect(`${origin}/auth/google#${new URLSearchParams(params)}`, 303);
  res.headers.append('set-cookie', CLEAR);
  return res;
}

/** Шаг 2: Google вернул пользователя с кодом. Проверяем состояние, получаем профиль, входим или привязываем. */
export async function GET(req: NextRequest) {
  const st = openData<GoogleState>(req.cookies.get('g_oauth')?.value);
  const origin = st?.origin || allowedOrigins()[0] || '';
  const q = req.nextUrl.searchParams;
  try {
    if (q.get('error')) return back(origin, { error: 'Вход через Google отменён.' });
    if (!st || st.exp < Date.now() || !q.get('state') || q.get('state') !== st.state) {
      return back(origin, { error: 'Ссылка для входа устарела. Нажмите «Войти через Google» ещё раз.' });
    }
    const g = await exchangeCode(String(q.get('code') || ''), st);
    const email = g.emailVerified ? g.email : null;

    const { data: ident, error: iErr } = await db().from('auth_identities').select('user_id').eq('provider', 'google').eq('subject', g.sub).maybeSingle();
    dbErr(iErr);
    let userId = ident ? Number(ident.user_id) : null;

    // ---- Привязка к уже вошедшему мастеру ----
    if (st.link) {
      if (userId !== st.link) {
        if (userId && !isWebUser(userId)) return back(origin, { error: 'Этот Google уже привязан к другому аккаунту TauAppAll.' });
        if (userId) {
          // Был отдельный веб-аккаунт (вход только через Google, без публикаций) — переносим Google к мастеру, пустой аккаунт удаляем
          const { error } = await db().from('auth_identities').update({ user_id: st.link, email }).eq('provider', 'google').eq('subject', g.sub);
          dbErr(error);
          await db().from('users').delete().eq('id', userId);
        } else {
          // У мастера мог быть другой Google — заменяем на новый
          await db().from('auth_identities').delete().eq('provider', 'google').eq('user_id', st.link);
          const { error } = await db().from('auth_identities').insert({ provider: 'google', subject: g.sub, user_id: st.link, email });
          dbErr(error);
        }
      }
      return back(origin, { linked: '1' });
    }

    // ---- Вход ----
    if (!userId) {
      // Новый человек без Telegram — веб-аккаунт: смотреть, искать, писать продавцам. Публиковать — после входа через Telegram.
      const { data: nid, error: nErr } = await db().rpc('new_web_user_id');
      dbErr(nErr);
      userId = Number(nid);
      const { error: uErr } = await db()
        .from('users')
        .insert({ id: userId, first_name: (g.given || g.name || 'Мастер').slice(0, 60), last_name: g.family?.slice(0, 60) ?? null, free_left: env.freeListings(), broadcast_off: true });
      dbErr(uErr);
      const { error: aErr } = await db().from('auth_identities').insert({ provider: 'google', subject: g.sub, user_id: userId, email });
      dbErr(aErr);
      await notifyAdmins(`🆕 Новый вход через Google: ${esc(g.name || 'без имени')} (ID ${userId})`).catch(() => {});
    } else if (email) {
      await db().from('auth_identities').update({ email }).eq('provider', 'google').eq('subject', g.sub);
    }

    const { data: u } = await db().from('users').select('id,blocked').eq('id', userId).maybeSingle();
    if (!u) return back(origin, { error: 'Аккаунт не найден. Попробуйте ещё раз.' });
    if (u.blocked && !isAdmin(userId)) return back(origin, { error: 'Ваш аккаунт заблокирован. Напишите администратору.' });
    return back(origin, { token: signSession(userId), next: st.next });
  } catch (e) {
    console.error('google callback', e);
    const msg = (e as Error)?.message && /Google|вход/i.test((e as Error).message) ? (e as Error).message : 'Не получилось войти через Google. Попробуйте ещё раз.';
    return back(origin, { error: msg });
  }
}
