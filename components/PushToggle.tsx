'use client';

import { useEffect, useState } from 'react';
import { api, alertMsg, haptic, isIOS, isStandalone } from '@/lib/client';
import { useApp, useT } from './AppProvider';

type State = 'loading' | 'unsupported' | 'ios-browser' | 'denied' | 'off' | 'on';

/** base64url → байты (ключ сервера для подписки) */
function keyBytes(s: string) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js'));
}

/**
 * Push-уведомления на этом устройстве (сайт, приложение на экране телефона, Android-приложение).
 * Дублируют сообщения бота: покупатели, предложения по заявкам, новые объявления по подпискам.
 * Для входа через Google без Telegram — единственный способ получать уведомления.
 */
export default function PushToggle() {
  const { me } = useApp();
  const { t } = useT();
  const [state, setState] = useState<State>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState(isIOS() && !isStandalone() ? 'ios-browser' : 'unsupported');
        return;
      }
      if (Notification.permission === 'denied') return setState('denied');
      try {
        const sub = await (await registration()).pushManager.getSubscription();
        setState(sub && Notification.permission === 'granted' ? 'on' : 'off');
        // Подписка есть, а сервер мог её потерять (вход под другим аккаунтом) — тихо напомним
        if (sub && Notification.permission === 'granted') api('/api/push', { body: { subscription: sub.toJSON() } }).catch(() => {});
      } catch {
        setState('unsupported');
      }
    })();
  }, []);

  async function enable() {
    setBusy(true);
    try {
      const { publicKey } = await api<{ publicKey: string | null }>('/api/push');
      if (!publicKey) throw new Error(t('Уведомления на сервере пока не настроены'));
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        setState(perm === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await registration();
      await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      const opts = { userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) };
      try {
        if (!sub) sub = await reg.pushManager.subscribe(opts);
      } catch {
        // Старая подписка с другим ключом — пересоздаём
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        sub = await reg.pushManager.subscribe(opts);
      }
      await api('/api/push', { body: { subscription: sub.toJSON() } });
      setState('on');
      haptic('success');
      await api('/api/push/test', { method: 'POST' }).catch((e) => alertMsg((e as Error).message));
    } catch (e) {
      alertMsg((e as Error).message || t('Не получилось включить уведомления'));
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const sub = await (await registration()).pushManager.getSubscription();
      if (sub) {
        await api('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {});
        await sub.unsubscribe();
      }
      setState('off');
      haptic();
    } finally {
      setBusy(false);
    }
  }

  if (state === 'loading') return null;
  const web = !!me?.user.web_user;
  return (
    <>
      {state === 'on' || state === 'off' ? (
        <label className="toggle">
          <span className="small">{t('Уведомления на этом устройстве')}</span>
          <input type="checkbox" checked={state === 'on'} disabled={busy} onChange={(e) => (e.target.checked ? enable() : disable())} />
        </label>
      ) : (
        <div className="small"><b>{t('Уведомления на этом устройстве')}</b></div>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        {state === 'ios-browser'
          ? t('На iPhone уведомления работают в приложении на экране «Домой»: Safari → «Поделиться» → «На экран „Домой“», затем включите здесь.')
          : state === 'unsupported'
            ? t('Этот браузер не поддерживает уведомления. Откройте TauAppAll в Chrome или установите приложение.')
            : state === 'denied'
              ? t('Уведомления запрещены в настройках браузера. Разрешите их для tauappall.kz и обновите страницу.')
              : web
                ? t('Вы вошли через Google — бот Telegram вам не пишет. Включите, чтобы узнавать о новых объявлениях по подпискам.')
                : t('Дублируют сообщения бота: покупатели, предложения по заявкам и новые объявления по подпискам.')}
      </p>
    </>
  );
}
