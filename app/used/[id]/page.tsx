'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ChatCircleIcon, EyeIcon, EyeSlashIcon, MapPinIcon, PencilSimpleIcon, QuestionIcon, TrashIcon, WhatsappLogoIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, TrustBadge, ComplaintButton, Seller, AppIcon, Ico, UserAvatar } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { REPAIR_ICON } from '@/components/RepairBits';
import { ShareButton } from '@/components/Share';
import { ReviewsSummary } from '@/components/Reviews';
import { api, alertMsg, confirmMsg, haptic, openLink, ago, sinceText, price } from '@/lib/client';

type Data = {
  item: {
    id: string; subcategory: string; title: string; description: string | null; price: number;
    city: string; photos: string[]; status: string; views: number; contacts: number; created_at: string;
  };
  seller: Seller & { whatsapp: boolean };
  isOwner: boolean;
  isAdmin: boolean;
};

/** Карточка б/у оборудования (Всё для ремонта → Оборудование → Б/у). */
export default function UsedPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { setBackTarget } = useApp();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/used/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Открыли из уведомления: «Назад» — во «Всё для ремонта»
  useEffect(() => {
    setBackTarget('/repair');
    return () => setBackTarget(null);
  }, [setBackTarget]);

  async function contact(via: 'telegram' | 'whatsapp') {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; phone: string | null }>(`/api/used/${id}/contact`, { body: { via } });
      haptic('success');
      if (r.url) openLink(r.url);
      else if (r.phone) alertMsg(t('У продавца нет username в Telegram.\nТелефон: {phone}\n\nМы также отправили продавцу ваш контакт.', { phone: r.phone }));
      else alertMsg(t('Мы отправили продавцу ваш контакт — он напишет вам в Telegram.'));
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function patch(action: string) {
    setBusy(true);
    try {
      await api(`/api/used/${id}`, { method: 'PATCH', body: { action } });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmMsg(t('Удалить объявление?')))) return;
    try {
      await api(`/api/used/${id}`, { method: 'DELETE' });
      haptic('success');
      router.replace('/repair');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/repair" className="btn">{t('Всё для ремонта')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const { item: u, seller, isOwner } = data;

  return (
    <Page nav={false}>
      {u.photos.length > 0 ? (
        <div className="gallery">
          {u.photos.map((p) => (
            <img key={p} src={p} alt="" onClick={() => openLink(p)} />
          ))}
        </div>
      ) : (
        <div className="gallery-empty">
          <AppIcon icon={REPAIR_ICON.equipment} size="xl" tone="tint" />
        </div>
      )}

      <div className="card">
        <h1>{u.title}</h1>
        <div className="price-big">{price(u.price)}</div>
        <div className="tags">
          <span className="tag amber">{t('Б/у')}</span>
          <span className="tag">{t(u.subcategory)}</span>
        </div>
        <div className="muted small meta-line">
          <span className="inline"><Ico icon={MapPinIcon} size={13} /> {t(u.city)}</span>
          <span>{ago(u.created_at)}</span>
          <span className="inline"><Ico icon={EyeIcon} size={13} /> {u.views}</span>
        </div>
        {u.status !== 'active' && (
          <p className="warn small" style={{ marginTop: 8 }}>{u.status === 'blocked' ? t('Скрыто модератором') : t('Скрыто — его не видят другие мастера')}</p>
        )}
        {u.description && <p style={{ marginTop: 10, whiteSpace: 'pre-wrap' }}>{u.description}</p>}
      </div>

      <Link href={`/seller/${seller.id}`} className="card seller-card">
        <UserAvatar name={seller.name} src={seller.avatar} />
        <div>
          <div style={{ fontWeight: 600 }}>{seller.name}</div>
          <TrustBadge verified={seller.verified} phone={seller.phone_verified} />
          <ReviewsSummary rating={seller.rating} />
          <div className="muted small" style={{ marginTop: 4 }}>{t('На площадке с {date}', { date: sinceText(seller.created_at) })}</div>
        </div>
      </Link>

      {isOwner ? (
        <div className="btn-list">
          <div className="muted small inline"><Ico icon={ChatCircleIcon} size={13} /> {t('Обращений: {n}', { n: u.contacts })}</div>
          {u.status !== 'blocked' && (
            <Link href={`/used/edit/${u.id}`} className="btn secondary"><Ico icon={PencilSimpleIcon} size={18} /> {t('Редактировать')}</Link>
          )}
          {u.status === 'active' && (
            <button className="btn secondary" disabled={busy} onClick={() => patch('hide')}><Ico icon={EyeSlashIcon} size={18} /> {t('Скрыть (продано)')}</button>
          )}
          {u.status === 'hidden' && (
            <button className="btn" disabled={busy} onClick={() => patch('show')}><Ico icon={EyeIcon} size={18} /> {t('Показать снова')}</button>
          )}
          {u.status === 'active' && <ShareButton kind="used" id={u.id} title={u.title} priceText={price(u.price)} />}
          <button className="btn ghost danger-text" onClick={remove}><Ico icon={TrashIcon} size={18} /> {t('Удалить')}</button>
        </div>
      ) : (
        <div className="btn-list">
          {u.status === 'active' && (
            <button className="btn" disabled={busy} onClick={() => contact('telegram')}><Ico icon={ChatCircleIcon} size={18} /> {t('Написать продавцу')}</button>
          )}
          {u.status === 'active' && seller.whatsapp && (
            <button className="btn wa" disabled={busy} onClick={() => contact('whatsapp')}><Ico icon={WhatsappLogoIcon} size={20} /> {t('Написать в WhatsApp')}</button>
          )}
          {u.status === 'active' && <ShareButton kind="used" id={u.id} title={u.title} priceText={price(u.price)} />}
          <ComplaintButton targetUserId={seller.id} />
        </div>
      )}

      {data.isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          {u.status === 'blocked' ? (
            <button className="btn secondary" onClick={() => patch('unblock')}>Вернуть объявление</button>
          ) : (
            <button className="btn danger" onClick={() => patch('block')}>Скрыть объявление</button>
          )}
          {!isOwner && <button className="btn ghost danger-text" style={{ marginTop: 8 }} onClick={remove}>Удалить</button>}
        </div>
      )}
    </Page>
  );
}
