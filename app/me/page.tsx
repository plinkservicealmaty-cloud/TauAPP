'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CaretRightIcon, CheckCircleIcon, DeviceMobileIcon, GearSixIcon, HourglassMediumIcon, ListMagnifyingGlassIcon, PackageIcon, MegaphoneIcon, PaperPlaneTiltIcon, PlusIcon, SealCheckIcon, StethoscopeIcon, WhatsappLogoIcon } from '@phosphor-icons/react';
import MyAlerts from '@/components/MyAlerts';
import CabinetSwitch from '@/components/CabinetSwitch';
import { Page, Loader, ListingCard, TrustBadge, Empty, Card, AppIcon, Ico, UserAvatar } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, inTelegram, openLink, tg } from '@/lib/client';
import InstallHint from '@/components/InstallHint';
import { ThemeQuickToggle } from '@/components/ThemeSwitch';

export default function CabinetPage() {
  const { me, reload, mode } = useApp();
  const { t } = useT();
  const [items, setItems] = useState<Card[] | null>(null);
  const [tab, setTab] = useState<'active' | 'other'>('active');

  useEffect(() => {
    api<{ items: Card[] }>('/api/my/listings')
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, []);

  const [savingWa, setSavingWa] = useState(false);
  async function toggleWhatsApp(on: boolean) {
    setSavingWa(true);
    try {
      await api('/api/me', { method: 'PATCH', body: { show_phone: on } });
      haptic('success');
      await reload();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setSavingWa(false);
    }
  }

  function verifyPhone() {
    const w = tg();
    if (!inTelegram() || !w?.requestContact) {
      // Вне Telegram: бот попросит поделиться номером, профиль обновится, когда вернётесь сюда
      if (!me?.bot) return alertMsg(t('Подтвердить телефон можно только в приложении Telegram.'));
      alertMsg(t('Откроется бот — нажмите «Поделиться номером». Потом вернитесь сюда.'));
      return openLink(`https://t.me/${me.bot}?start=phone`);
    }
    w.requestContact((shared: boolean) => {
      if (shared) {
        haptic('success');
        // Бот получает контакт и сохраняет номер — обновим профиль через пару секунд
        setTimeout(reload, 2000);
        setTimeout(reload, 5000);
      }
    });
  }

  if (!me) return <Page><Loader /></Page>;
  const u = me.user;
  const now = Date.now();
  const active = (items ?? []).filter((i) => i.status === 'active' && new Date(i.expires_at).getTime() > now);
  const other = (items ?? []).filter((i) => !active.includes(i));
  const shown = tab === 'active' ? active : other;

  return (
    <Page>
      <CabinetSwitch active="master" />
      {/* Шапка → «Мой профиль»: название, аватарка, город, язык, оформление, приглашения.
          Справа сверху — день / ночь, как луна в профиле Telegram */}
      <div className="profile-head-wrap">
        <Link href="/me/profile" className="card profile-head" onClick={() => haptic()}>
          <UserAvatar name={u.name} src={u.avatar} tone="accent" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 className="profile-name"><span>{u.name}</span></h2>
            <TrustBadge verified={u.verified} phone={u.phone_verified} />
            <div className="muted small" style={{ marginTop: 4 }}>{t('Мой профиль: город, язык, приглашения')}</div>
          </div>
          <Ico icon={CaretRightIcon} size={20} className="muted profile-caret" />
        </Link>
        <ThemeQuickToggle />
      </div>

      {u.under_review && (
        <div className="card">
          <span className="badge red">
            <Ico icon={HourglassMediumIcon} size={13} /> {t('Аккаунт на проверке')}
          </span>
          <p className="small muted" style={{ marginTop: 6 }}>
            {t('На вас поступило несколько жалоб. Пока администратор разбирается, ваши объявления скрыты из поиска.')}
          </p>
        </div>
      )}

      <div className="stats">
        <div className="stat"><b>{me.stats.active}</b><span className="muted small">{t('Активных объявлений')}</span></div>
        <div className="stat"><b>{me.stats.views}</b><span className="muted small">{t('Просмотров')}</span></div>
        <div className="stat"><b>{me.stats.contacts}</b><span className="muted small">{t('Обращений')}</span></div>
        <div className="stat"><b>{u.free_left}</b><span className="muted small">{t('Бесплатных публикаций')}</span></div>
      </div>

      {me.channel && (
        <button type="button" className="card banner pressable" style={{ width: '100%', textAlign: 'left', font: 'inherit', color: 'inherit', cursor: 'pointer' }} onClick={() => { haptic(); openLink(me.channel!); }}>
          <AppIcon icon={MegaphoneIcon} tone="accent" />
          <div className="banner-text">
            <b>{t('Канал TauAppAll')}</b>
            <span className="muted small">{t('Новости, акции и советы для мастеров — подпишитесь')}</span>
          </div>
        </button>
      )}

      <div className="section-title">{t('Доверие')}</div>
      <div className="card stack">
        <div className="trust-row">
          <AppIcon icon={PaperPlaneTiltIcon} size="sm" tone="soft" />
          <span className="trust-label">Telegram</span>
          <span className="trust-value small inline ok-text">
            <Ico icon={CheckCircleIcon} size={14} /> {t('Подтверждён')}
          </span>
        </div>
        <div className="trust-row">
          <AppIcon icon={DeviceMobileIcon} size="sm" tone="soft" />
          <span className="trust-label">{t('Телефон')}</span>
          {u.phone_verified ? (
            <span className="trust-value small inline ok-text">
              <Ico icon={CheckCircleIcon} size={14} /> {t('Подтверждён')}
            </span>
          ) : (
            <button className="btn small trust-value" onClick={verifyPhone}>{t('Подтвердить')}</button>
          )}
        </div>
        <div className="trust-row">
          <AppIcon icon={SealCheckIcon} size="sm" tone="tint" />
          <span className="trust-label">{t('Проверенный мастер')}</span>
          {u.verified ? (
            <span className="trust-value small inline ok-text">
              <Ico icon={CheckCircleIcon} size={14} /> {t('Есть')}
            </span>
          ) : me.verification?.status === 'pending' ? (
            <Link href="/verify" className="trust-value small muted">{t('Заявка на проверке')}</Link>
          ) : (
            <Link href="/verify" className="btn small trust-value">{t('Подать заявку')}</Link>
          )}
        </div>
      </div>

      {/* WhatsApp: номер показываем покупателям только с согласия мастера */}
      <div className="card stack">
        <label className="toggle">
          <span className="inline" style={{ gap: 8 }}>
            <Ico icon={WhatsappLogoIcon} size={20} /> <b>{t('Кнопка WhatsApp в моих объявлениях')}</b>
          </span>
          <input type="checkbox" checked={!!u.show_phone} disabled={!u.phone_verified || savingWa} onChange={(e) => toggleWhatsApp(e.target.checked)} />
        </label>
        <span className="small muted">
          {u.phone_verified
            ? t('Покупатели смогут написать вам в WhatsApp на номер {phone}. Номер увидит только тот, кто нажмёт кнопку.', { phone: u.phone_hint || '' })
            : t('Сначала подтвердите телефон — затем можно включить кнопку WhatsApp.')}
        </span>
      </div>

      <MyAlerts />

      {/* Разбор panic-full прямо в приложении (в боте — как раньше) */}
      <Link href="/panic" className="card banner pressable" onClick={() => haptic()}>
        <AppIcon icon={StethoscopeIcon} tone="tint" />
        <div className="banner-text">
          <b>{t('Разбор panic-full')}</b>
          <span className="muted small">{t('Загрузите файл или фото экрана — узнаете, что менять')}</span>
        </div>
        <Ico icon={CaretRightIcon} size={18} className="muted" />
      </Link>

      {/* «Ищу запчасть»: мои запросы и предложения продавцов */}
      <Link href="/wanted?tab=mine" className="card banner pressable" onClick={() => haptic()}>
        <AppIcon icon={ListMagnifyingGlassIcon} tone="tint" />
        <div className="banner-text">
          <b>{t('Мои запросы «Ищу»')}</b>
          <span className="muted small">{t('Что я ищу и какие цены прислали продавцы')}</span>
        </div>
        <Ico icon={CaretRightIcon} size={18} className="muted" />
      </Link>

      <div className="section-title">{t('Мои объявления')}</div>
      <div className="tabs">
        <button className={`btn small ${tab === 'active' ? '' : 'secondary'}`} onClick={() => setTab('active')}>
          {t('Активные ({n})', { n: active.length })}
        </button>
        <button className={`btn small ${tab === 'other' ? '' : 'secondary'}`} onClick={() => setTab('other')}>
          {t('Архив ({n})', { n: other.length })}
        </button>
      </div>
      {items === null ? (
        <Loader />
      ) : shown.length === 0 ? (
        <Empty icon={PackageIcon} text={tab === 'active' ? t('У вас пока нет активных объявлений') : t('Архив пуст')}>
          {tab === 'active' && <Link href="/new" className="btn accent"><Ico icon={PlusIcon} weight="bold" size={18} /> {t('Добавить запчасть')}</Link>}
        </Empty>
      ) : (
        shown.map((it) => <ListingCard key={it.id} item={it} showStatus />)
      )}

      {me.isAdmin && (
        <>
          <div className="spacer" />
          <Link href="/admin" className="btn secondary"><Ico icon={GearSixIcon} size={18} /> Админ-панель</Link>
        </>
      )}

      {mode === 'web' && (
        <>
          <div className="spacer" />
          <InstallHint t={t} compact />
        </>
      )}
    </Page>
  );
}
