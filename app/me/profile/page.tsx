'use client';

import Link from 'next/link';
import { SignOutIcon } from '@phosphor-icons/react';
import ProfileHead from '@/components/ProfileHead';
import GoogleG from '@/components/GoogleG';
import ReferralCard from '@/components/ReferralCard';
import PushToggle from '@/components/PushToggle';
import { ThemeSwitch } from '@/components/ThemeSwitch';
import { Page, Loader, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, confirmMsg, haptic, isIOS, isStandalone } from '@/lib/client';
import { CITIES } from '@/lib/catalog';

/** Мой профиль: название и аватарка, город, язык, оформление, приглашение коллег. */
export default function ProfilePage() {
  const { me, reload, mode, logout } = useApp();
  const { t, lang, setLang } = useT();

  async function setCity(city: string) {
    try {
      await api('/api/me', { method: 'PATCH', body: { city } });
      haptic('success');
      reload();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function setWantedOn(on: boolean) {
    try {
      await api('/api/me', { method: 'PATCH', body: { wanted_off: !on } });
      haptic('success');
      reload();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  // Привязать Google: браузер уходит на Google и возвращается на /auth/google
  async function linkGoogle() {
    haptic();
    try {
      const r = await api<{ url: string }>('/api/auth/google/start', { method: 'POST', body: { mode: 'link' } });
      window.location.href = r.url;
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function unlinkGoogle() {
    if (!(await confirmMsg(t('Отвязать Google? Входить можно будет только через Telegram.')))) return;
    try {
      await api('/api/auth/google/link', { method: 'DELETE' });
      haptic('success');
      reload();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (!me) return <Page nav={false}><Loader /></Page>;
  const u = me.user;

  return (
    <Page>
      <ProfileHead />

      <div className="section-title">{t('Мой город')}</div>
      <select className="input" value={u.city ?? ''} onChange={(e) => setCity(e.target.value)}>
        <option value="" disabled>{t('Выберите город')}</option>
        {CITIES.map((c) => (
          <option key={c} value={c}>{t(c)}</option>
        ))}
      </select>

      <div className="section-title">{t('Язык')}</div>
      <div className="chips">
        {(
          [
            ['ru', 'Русский'],
            ['kk', 'Қазақша'],
          ] as const
        ).map(([code, label]) => (
          <button key={code} type="button" className={`chip ${lang === code ? 'active' : ''}`} onClick={() => { haptic(); setLang(code); }}>
            {label}
          </button>
        ))}
      </div>

      <div className="section-title">{t('Оформление')}</div>
      <ThemeSwitch />

      <div className="section-title">{t('Уведомления')}</div>
      <div className="card stack">
        {!u.web_user && (
          <>
            <label className="toggle">
              <span className="small">{t('Заявки «Ищу запчасть» по моим запчастям')}</span>
              <input type="checkbox" checked={!u.wanted_off} onChange={(e) => setWantedOn(e.target.checked)} />
            </label>
            <p className="small muted" style={{ margin: 0 }}>
              {t('Когда мастер ищет деталь, которая есть у вас в объявлениях или на складе, бот пришлёт заявку — можно сразу предложить цену.')}
            </p>
          </>
        )}
        {mode === 'web' && <PushToggle />}
      </div>

      <ReferralCard />

      {/* Вход через Google — только на сайте и в приложении на телефоне (внутри Telegram Google вход не разрешает) */}
      {mode === 'web' && me.google_enabled && (
        <>
          <div className="section-title">{t('Вход через Google')}</div>
          <div className="card">
            {u.web_user ? (
              <p className="small" style={{ margin: 0 }}>
                {t('Вы вошли через Google ({email}).', { email: u.google ?? '' })}{' '}
                {t('Чтобы публиковать объявления, выйдите и войдите через Telegram, затем привяжите Google здесь — аккаунты объединятся.')}
              </p>
            ) : u.google ? (
              <div className="inline" style={{ justifyContent: 'space-between', width: '100%', gap: 10 }}>
                <span className="inline">
                  <GoogleG /> {t('Привязан')}: {u.google}
                </span>
                <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={unlinkGoogle}>
                  {t('Отвязать')}
                </button>
              </div>
            ) : isIOS() && isStandalone() ? (
              <p className="small muted" style={{ margin: 0 }}>{t('Привязать Google можно на сайте tauappall.kz в браузере.')}</p>
            ) : (
              <>
                <button type="button" className="btn google-btn" onClick={linkGoogle}>
                  <GoogleG /> {t('Привязать Google')}
                </button>
                <p className="small muted" style={{ margin: '8px 0 0' }}>{t('Тогда сможете входить на сайт и в приложение без Telegram.')}</p>
              </>
            )}
          </div>
        </>
      )}

      {mode === 'web' && (
        <>
          <div className="spacer" />
          <button
            type="button"
            className="btn secondary"
            onClick={async () => {
              if (await confirmMsg(t('Выйти из аккаунта на этом устройстве?'))) logout();
            }}
          >
            <Ico icon={SignOutIcon} size={18} /> {t('Выйти из аккаунта')}
          </button>
        </>
      )}

      <div className="legal-links small">
        <Link className="link" href="/privacy">{t('Политика конфиденциальности')}</Link>
        <Link className="link danger-text" href="/delete-account">{t('Удалить аккаунт')}</Link>
      </div>
    </Page>
  );
}
