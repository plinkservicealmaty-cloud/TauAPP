'use client';

import { useEffect, useState } from 'react';
import { BellRingingIcon, TrashIcon } from '@phosphor-icons/react';
import { AppIcon, Ico } from './ui';
import { useT } from './AppProvider';
import { api, alertMsg, haptic } from '@/lib/client';
import { Alert, alertTitle } from '@/lib/alerts-shared';

/** Кабинет → «Мои подписки»: на какие объявления бот присылает уведомления. */
export default function MyAlerts() {
  const { t } = useT();
  const [items, setItems] = useState<Alert[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api<{ items: Alert[] }>('/api/alerts')
      .then((r) => setItems(r.items))
      .catch(() => setFailed(true)); // таблица ещё не создана — блок не показываем
  }, []);

  if (failed || items === null) return null;

  async function remove(id: string) {
    try {
      await api(`/api/alerts?id=${id}`, { method: 'DELETE' });
      haptic();
      setItems((a) => (a ?? []).filter((x) => x.id !== id));
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  return (
    <>
      <div className="section-title">{t('Мои подписки')}</div>
      <div className="card stack">
        {items.length === 0 ? (
          <div className="banner">
            <AppIcon icon={BellRingingIcon} tone="tint" />
            <span className="small muted banner-text">
              {t('На главной выберите бренд, модель или деталь и нажмите «Сообщать о новых поступлениях» — бот напишет, когда запчасть появится у мастеров или поставщиков.')}
            </span>
          </div>
        ) : (
          items.map((a) => (
            <div key={a.id} className="trust-row">
              <AppIcon icon={BellRingingIcon} size="sm" tone="tint" />
              <span className="trust-label">{alertTitle(a, t)}</span>
              <button type="button" className="icon-btn trust-value" aria-label={t('Удалить')} onClick={() => remove(a.id)}>
                <Ico icon={TrashIcon} size={18} />
              </button>
            </div>
          ))
        )}
      </div>
    </>
  );
}
