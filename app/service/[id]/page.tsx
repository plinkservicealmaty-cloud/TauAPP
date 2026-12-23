'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ChatCircleIcon, EyeIcon, EyeSlashIcon, GlobeIcon, MapPinIcon, PencilSimpleIcon, QuestionIcon, ShieldCheckIcon, TrashIcon, WhatsappLogoIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, TrustBadge, ComplaintButton, Seller, AppIcon, Ico, UserAvatar } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { SECTION_ICON, servicePrice } from '@/components/ServiceBits';
import { ShareButton } from '@/components/Share';
import { ReviewsBlock, ReviewsSummary } from '@/components/Reviews';
import { api, alertMsg, confirmMsg, haptic, openLink, ago, sinceText } from '@/lib/client';
import { serviceSection } from '@/lib/catalog';

type Data = {
  service: {
    id: string; section: string; subcategory: string; title: string; description: string | null; price_from: number | null;
    city: string; remote: boolean; photos: string[]; status: string; views: number; contacts: number; created_at: string;
  };
  provider: Seller & { services: number; whatsapp: boolean };
  isOwner: boolean;
  isAdmin: boolean;
};

export default function ServicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { setBackTarget } = useApp();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/services/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Открыли из уведомления: «Назад» — в Аутсорс
  useEffect(() => {
    setBackTarget('/outsource');
    return () => setBackTarget(null);
  }, [setBackTarget]);

  async function contact(via: 'telegram' | 'whatsapp') {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; phone: string | null }>(`/api/services/${id}/contact`, { body: { via } });
      haptic('success');
      if (r.url) openLink(r.url);
      else if (r.phone) alertMsg(t('У мастера нет username в Telegram.\nТелефон: {phone}\n\nМы также отправили мастеру ваш контакт.', { phone: r.phone }));
      else alertMsg(t('Мы отправили мастеру ваш контакт — он напишет вам в Telegram.'));
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function patch(action: string) {
    setBusy(true);
    try {
      await api(`/api/services/${id}`, { method: 'PATCH', body: { action } });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmMsg(t('Удалить услугу?')))) return;
    try {
      await api(`/api/services/${id}`, { method: 'DELETE' });
      haptic('success');
      router.replace('/outsource');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/outsource" className="btn">{t('К Аутсорсу')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const { service: s, provider, isOwner } = data;
  const sec = serviceSection(s.section);
  const Glyph = SECTION_ICON[s.section];

  return (
    <Page nav={false}>
      {s.photos.length > 0 ? (
        <div className="gallery">
          {s.photos.map((p) => (
            <img key={p} src={p} alt="" onClick={() => openLink(p)} />
          ))}
        </div>
      ) : (
        <div className="gallery-empty">
          <AppIcon icon={Glyph} size="xl" tone="tint" />
        </div>
      )}

      <div className="card">
        <h1>{s.title}</h1>
        <div className="price-big">{servicePrice(s.price_from, t)}</div>
        <div className="tags">
          {sec && <span className="tag">{t(sec.name)}</span>}
          <span className="tag gold">{t(s.subcategory)}</span>
        </div>
        <div className="muted small meta-line">
          <span className="inline"><Ico icon={MapPinIcon} size={13} /> {t(s.city)}</span>
          {s.remote && <span className="inline"><Ico icon={GlobeIcon} size={13} /> {t('Работаю удалённо')}</span>}
          <span>{ago(s.created_at)}</span>
          <span className="inline"><Ico icon={EyeIcon} size={13} /> {s.views}</span>
        </div>
        {s.status !== 'active' && (
          <p className="warn small" style={{ marginTop: 8 }}>{s.status === 'blocked' ? t('Скрыто модератором') : t('Скрыта — её не видят другие мастера')}</p>
        )}
        {s.description && <p style={{ marginTop: 10, whiteSpace: 'pre-wrap' }}>{s.description}</p>}
        {sec?.rules && (
          <p className="small muted inline" style={{ marginTop: 8, gap: 6 }}>
            <Ico icon={ShieldCheckIcon} size={15} /> {t('Исполнитель подтвердил правила: только законный владелец с документами, без краденых устройств и смены IMEI.')}
          </p>
        )}
      </div>

      <Link href={`/seller/${provider.id}`} className="card seller-card">
        <UserAvatar name={provider.name} src={provider.avatar} />
        <div>
          <div style={{ fontWeight: 600 }}>{provider.name}</div>
          <TrustBadge verified={provider.verified} phone={provider.phone_verified} />
          <ReviewsSummary rating={provider.rating} />
          <div className="muted small" style={{ marginTop: 4 }}>
            {t('На площадке с {date}', { date: sinceText(provider.created_at) })} · {t('услуг: {n}', { n: provider.services })}
          </div>
        </div>
      </Link>

      {isOwner ? (
        <div className="btn-list">
          <div className="muted small inline"><Ico icon={ChatCircleIcon} size={13} /> {t('Обращений: {n}', { n: s.contacts })}</div>
          {s.status !== 'blocked' && (
            <Link href={`/service/edit/${s.id}`} className="btn secondary"><Ico icon={PencilSimpleIcon} size={18} /> {t('Редактировать')}</Link>
          )}
          {s.status === 'active' && (
            <button className="btn secondary" disabled={busy} onClick={() => patch('hide')}><Ico icon={EyeSlashIcon} size={18} /> {t('Скрыть')}</button>
          )}
          {s.status === 'hidden' && (
            <button className="btn" disabled={busy} onClick={() => patch('show')}><Ico icon={EyeIcon} size={18} /> {t('Показать снова')}</button>
          )}
          {s.status === 'active' && <ShareButton kind="service" id={s.id} title={s.title} priceText={servicePrice(s.price_from, t)} />}
          <button className="btn ghost danger-text" onClick={remove}><Ico icon={TrashIcon} size={18} /> {t('Удалить')}</button>
        </div>
      ) : (
        <div className="btn-list">
          {s.status === 'active' && (
            <button className="btn" disabled={busy} onClick={() => contact('telegram')}><Ico icon={ChatCircleIcon} size={18} /> {t('Написать мастеру')}</button>
          )}
          {s.status === 'active' && provider.whatsapp && (
            <button className="btn wa" disabled={busy} onClick={() => contact('whatsapp')}><Ico icon={WhatsappLogoIcon} size={20} /> {t('Написать в WhatsApp')}</button>
          )}
          {s.status === 'active' && <ShareButton kind="service" id={s.id} title={s.title} priceText={servicePrice(s.price_from, t)} />}
          <ComplaintButton targetUserId={provider.id} />
        </div>
      )}

      {/* Отзывы о мастере */}
      <ReviewsBlock user={provider.id} />

      {data.isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          {s.status === 'blocked' ? (
            <button className="btn secondary" onClick={() => patch('unblock')}>Вернуть услугу</button>
          ) : (
            <button className="btn danger" onClick={() => patch('block')}>Скрыть услугу</button>
          )}
          {!isOwner && <button className="btn ghost danger-text" style={{ marginTop: 8 }} onClick={remove}>Удалить</button>}
        </div>
      )}
    </Page>
  );
}
