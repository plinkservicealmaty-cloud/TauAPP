'use client';

import Link from 'next/link';
import { useState } from 'react';
import { TrashIcon, CheckCircleIcon } from '@phosphor-icons/react';
import { Page, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, tg, inTelegram, clearSession } from '@/lib/client';
import { LEGAL } from '@/lib/legal';

/**
 * Удаление аккаунта. Открывается и без входа (ссылка для Google Play):
 * гость видит, как удалить аккаунт; вошедший — кнопку удаления.
 */
export default function DeleteAccountPage() {
  const { me } = useApp();
  const { t } = useT();
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function remove() {
    if (!sure || busy) return;
    setBusy(true);
    try {
      await api('/api/me', { method: 'DELETE', body: { confirm: 'DELETE' } });
      haptic('success');
      clearSession();
      setDone(true);
      // В Telegram закрываем мини-апп: иначе при следующем запросе аккаунт создастся заново
      if (inTelegram()) setTimeout(() => tg()?.close?.(), 3000);
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Page nav={false}>
        <div className="center-screen" style={{ minHeight: '60vh', textAlign: 'center' }}>
          <Ico icon={CheckCircleIcon} size={48} weight="fill" />
          <h2>{t('Аккаунт удалён')}</h2>
          <p className="muted">{t('Профиль, объявления, заявки, отзывы и фото удалены. Если снова откроете TauAppAll, будет создан новый аккаунт.')}</p>
        </div>
      </Page>
    );
  }

  return (
    <Page nav={false}>
      <h1>{t('Удаление аккаунта')}</h1>

      <div className="card legal">
        <p><b>{t('Что будет удалено сразу')}</b></p>
        <ul>
          <li>{t('профиль: имя, название сервиса, аватарка, город, телефон, адрес магазина;')}</li>
          <li>{t('объявления, заявки «Ищу запчасть», отклики на заявки, услуги и б/у оборудование;')}</li>
          <li>{t('ваши отзывы, жалобы, подписки на новые объявления, история поиска;')}</li>
          <li>{t('загруженные фото;')}</li>
          <li>{t('чаты в приложении — ваши сообщения и фото исчезнут и у собеседников;')}</li>
          <li>{t('оставшиеся бесплатные публикации и токены разбора panic.')}</li>
        </ul>
        <p><b>{t('Что останется')}</b></p>
        <ul>
          <li>{t('разборы panic-full — без вашего имени и без связи с вами: они пополняют базу ошибок;')}</li>
          <li>{t('обезличенная отметка (хэш номера Telegram) и сколько бесплатных публикаций и токенов оставалось — чтобы после повторной регистрации они не выдавались заново;')}</li>
          <li>{t('если аккаунт был заблокирован — номер Telegram и отметка о блокировке;')}</li>
          <li>{t('переписка в Telegram с ботом хранится в самом Telegram — её можно удалить в приложении Telegram.')}</li>
        </ul>
      </div>

      {me ? (
        <div className="card">
          <label className="inline" style={{ gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} style={{ marginTop: 3 }} />
            <span>{t('Я понимаю, что удаление нельзя отменить')}</span>
          </label>
          <div className="spacer" />
          <button type="button" className="btn danger" disabled={!sure || busy} onClick={remove}>
            <Ico icon={TrashIcon} size={18} /> {busy ? t('Удаляем…') : t('Удалить аккаунт навсегда')}
          </button>
        </div>
      ) : (
        <div className="card legal">
          <p><b>{t('Как удалить аккаунт')}</b></p>
          <ol>
            <li>{t('В приложении TauAppAll: Профиль → «Удалить аккаунт».')}</li>
            <li>
              {t('Или в Telegram: откройте бота')}{' '}
              <a className="link" href={`https://t.me/${LEGAL.bot}`} target="_blank" rel="noopener noreferrer">@{LEGAL.bot}</a>{' '}
              {t('и отправьте команду /delete.')}
            </li>
            <li>
              {t('Если нет доступа к Telegram — напишите на')}{' '}
              <a className="link" href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a>{' '}
              {t('и укажите имя пользователя Telegram. Удалим в течение 7 дней после проверки, что аккаунт ваш.')}
            </li>
          </ol>
        </div>
      )}

      <p className="small muted" style={{ textAlign: 'center' }}>
        <Link className="link" href="/privacy">{t('Политика конфиденциальности')}</Link>
      </p>
    </Page>
  );
}
