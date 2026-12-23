'use client';

import { useEffect, useState } from 'react';
import { CircleNotchIcon, CheckCircleIcon, WarningCircleIcon } from '@phosphor-icons/react';
import BrandMark from '@/components/BrandMark';
import { setSession } from '@/lib/client';
import { useT } from '@/components/AppProvider';

const AFTER_LOGIN_KEY = 'pp_after_login'; // как в AppProvider: вернуть туда, откуда пришли

/**
 * Возврат от Google. Сервер передаёт результат после «#» (он не уходит на серверы и не попадает в журналы):
 * #token=…&next=… — вошли; #linked=1 — Google привязан; #error=… — что пошло не так.
 */
export default function GoogleDonePage() {
  const { t } = useT();
  const [state, setState] = useState<{ kind: 'wait' | 'ok' | 'linked' | 'error'; text?: string }>({ kind: 'wait' });

  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.slice(1));
    // Сразу убираем токен из адресной строки
    history.replaceState(null, '', window.location.pathname);
    const token = h.get('token');
    if (token) {
      setSession(token);
      let next = h.get('next') || '/';
      try {
        const r = localStorage.getItem(AFTER_LOGIN_KEY);
        localStorage.removeItem(AFTER_LOGIN_KEY);
        if (r && /^\/(?!\/)[A-Za-z0-9/_\-?=&]*$/.test(r)) next = r;
      } catch {
        /* приватный режим */
      }
      if (!/^\/(?!\/)/.test(next)) next = '/';
      setState({ kind: 'ok' });
      window.location.replace(next);
      return;
    }
    if (h.get('linked')) {
      setState({ kind: 'linked' });
      setTimeout(() => window.location.replace('/me/profile'), 1500);
      return;
    }
    setState({ kind: 'error', text: h.get('error') || t('Не получилось войти через Google. Попробуйте ещё раз.') });
  }, [t]);

  return (
    <main className="page center-screen">
      <BrandMark size={72} />
      {state.kind === 'wait' || state.kind === 'ok' ? (
        <p className="inline muted">
          <CircleNotchIcon size={18} weight="bold" className="spin" /> {t('Входим…')}
        </p>
      ) : state.kind === 'linked' ? (
        <p className="inline">
          <CheckCircleIcon size={20} weight="fill" /> <b>{t('Google привязан')}</b>
        </p>
      ) : (
        <>
          <p className="inline">
            <WarningCircleIcon size={20} weight="fill" /> <b>{state.text}</b>
          </p>
          <button type="button" className="btn secondary" style={{ width: 'auto' }} onClick={() => window.location.replace('/')}>
            {t('Назад ко входу')}
          </button>
        </>
      )}
    </main>
  );
}
