'use client';

import { useEffect, useState } from 'react';
import { MapPinIcon, XIcon } from '@phosphor-icons/react';
import { api, alertMsg, haptic } from '@/lib/client';
import { CITIES } from '@/lib/catalog';
import type { Me } from './AppProvider';

type TFn = (s: string, vars?: Record<string, string | number>) => string;

const SKIP_KEY = 'pp_city_skip';
const SKIP_DAYS = 3;

/**
 * Город при первом входе: если в профиле нет города — окно с кнопками городов.
 * «Не сейчас» — спросим снова через 3 дня. Ждёт, пока закроются другие окна (например, «установите приложение»).
 */
export default function CitySheet({ me, t, onSaved }: { me: Me | null; t: TFn; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!me || me.user.city) return;
    try {
      const skipped = Number(localStorage.getItem(SKIP_KEY) || 0);
      if (skipped && Date.now() - skipped < SKIP_DAYS * 86400_000) return;
    } catch {
      /* приватный режим — просто спросим */
    }
    let tries = 0;
    let tm: ReturnType<typeof setTimeout>;
    const tick = () => {
      // Открыто другое окно — подождём
      if (document.querySelector('.sheet-backdrop') && tries++ < 20) {
        tm = setTimeout(tick, 3000);
        return;
      }
      setOpen(true);
    };
    tm = setTimeout(tick, 2500);
    return () => clearTimeout(tm);
  }, [me]);

  if (!open) return null;

  function skip() {
    try {
      localStorage.setItem(SKIP_KEY, String(Date.now()));
    } catch {
      /* приватный режим */
    }
    setOpen(false);
  }

  async function pick(city: string) {
    setBusy(true);
    try {
      await api('/api/me', { method: 'PATCH', body: { city } });
      haptic('success');
      setOpen(false);
      onSaved();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={skip}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="sheet-close" aria-label={t('Закрыть')} onClick={skip}>
          <XIcon size={18} weight="bold" />
        </button>
        <h2 className="inline" style={{ margin: '4px 0 6px' }}>
          <MapPinIcon size={22} weight="fill" /> {t('Из какого вы города?')}
        </h2>
        <p className="muted small" style={{ marginBottom: 12 }}>
          {t('Покажем объявления и заявки рядом с вами, а покупатели из вашего города найдут вас быстрее. Изменить можно в профиле.')}
        </p>
        <div className="chips city-chips">
          {CITIES.map((c) => (
            <button key={c} type="button" className="chip" disabled={busy} onClick={() => pick(c)}>
              {t(c)}
            </button>
          ))}
        </div>
        <button type="button" className="btn ghost" onClick={skip}>{t('Не сейчас')}</button>
      </div>
    </div>
  );
}
