'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowsClockwiseIcon, CameraIcon, ChatCircleIcon, ChatsCircleIcon, CheckCircleIcon, EyeIcon, MapPinIcon, PencilSimpleIcon, QuestionIcon, ShieldCheckIcon, TrashIcon, WhatsappLogoIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, TrustBadge, ComplaintButton, Card, Seller, AppIcon, Ico, titleOf, UserAvatar, warrantyText } from '@/components/ui';
import { WARRANTIES } from '@/lib/catalog';
import { useApp, useT } from '@/components/AppProvider';
import { ShareButton } from '@/components/Share';
import { ReviewsSummary } from '@/components/Reviews';
import { api, alertMsg, confirmMsg, haptic, openLink, price, ago, sinceText } from '@/lib/client';

type Data = {
  listing: Card & { description: string | null; photos: string[]; views: number; contacts: number; expired: boolean };
  seller: Seller & { activeListings: number; whatsapp?: boolean };
  isOwner: boolean;
  isAdmin: boolean;
};

export default function ListingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { reload, setBackTarget } = useApp();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newPrice, setNewPrice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/listings/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Открыли своё объявление из сообщения бота — «Назад» ведёт в Кабинет, а не закрывает приложение
  useEffect(() => {
    setBackTarget(data?.isOwner ? '/me' : null);
    return () => setBackTarget(null);
  }, [data?.isOwner, setBackTarget]);

  async function contact(via: 'telegram' | 'whatsapp' = 'telegram') {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; phone: string | null }>(`/api/listings/${id}/contact`, { method: 'POST', body: { via } });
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

  // Чат внутри приложения: открываем (или находим) диалог с продавцом по этому объявлению
  async function openChat() {
    setBusy(true);
    try {
      const r = await api<{ id: string }>('/api/chats/open', { body: { listing: id } });
      haptic('success');
      router.push(`/chats/${r.id}`);
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function ownerAction(action: 'sold' | 'renew') {
    setBusy(true);
    try {
      await api(`/api/listings/${id}`, { method: 'PATCH', body: { action } });
      haptic('success');
      await load();
      reload();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function savePrice() {
    if (!newPrice) return alertMsg(t('Укажите цену'));
    const n = Number(newPrice.replace(/\D/g, ''));
    try {
      await api(`/api/listings/${id}`, { method: 'PATCH', body: { action: 'price', price: n } });
      haptic('success');
      setNewPrice(null);
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function saveWarranty(w: number) {
    setBusy(true);
    try {
      await api(`/api/listings/${id}`, { method: 'PATCH', body: { action: 'warranty', warranty: w } });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmMsg(t('Удалить объявление насовсем?')))) return;
    try {
      await api(`/api/listings/${id}`, { method: 'DELETE' });
      haptic('success');
      reload();
      router.replace('/me');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function adminHide(hide: boolean) {
    try {
      await api('/api/admin', { body: { action: hide ? 'hide_listing' : 'unhide_listing', listing_id: id } });
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/" className="btn">{t('К поиску')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const { listing: l, seller, isOwner } = data;
  const inactive = l.status !== 'active' || l.expired;
  // Осталось 3 дня или меньше — можно продлить заранее (срок прибавится к текущему)
  const daysLeft = Math.ceil((new Date(l.expires_at).getTime() - Date.now()) / 86400_000);
  const soon = l.status === 'active' && !l.expired && daysLeft <= 3;

  return (
    <Page nav={false}>
      {l.photos.length ? (
        <div className="gallery">
          {l.photos.map((p) => (
            <img key={p} src={p} alt="" onClick={() => openLink(p)} />
          ))}
        </div>
      ) : (
        <div className="gallery-empty">
          <AppIcon icon={CameraIcon} size="xl" tone="soft" />
        </div>
      )}

      <div className="card">
        <h1>{titleOf(l.part, l.model, t)}</h1>
        <div className="price-big">{price(l.price)}</div>
        <div className="tags">
          <span className="tag">{t(l.quality)}</span>
          <span className="tag">{t(l.condition)}</span>
          {l.tested && (
            <span className="tag teal">
              <Ico icon={CheckCircleIcon} size={13} weight="fill" /> {t('Проверен')}
            </span>
          )}
          {!!l.warranty && (
            <span className="tag gold">
              <Ico icon={ShieldCheckIcon} size={13} /> {warrantyText(l.warranty, t)}
            </span>
          )}
        </div>
        <div className="muted small meta-line">
          <span className="inline">
            <Ico icon={MapPinIcon} size={13} /> {t(l.city)}
          </span>
          <span>{ago(l.created_at)}</span>
          <span className="inline">
            <Ico icon={EyeIcon} size={13} /> {l.views}
          </span>
        </div>
        {inactive && (
          <p className="warn small" style={{ marginTop: 8 }}>
            {l.status === 'sold' ? t('Продано') : l.status === 'hidden' ? t('Скрыто модератором') : t('Срок публикации истёк')}
          </p>
        )}
        {l.description && <p style={{ marginTop: 10, whiteSpace: 'pre-wrap' }}>{l.description}</p>}
      </div>

      <Link href={`/seller/${seller.id}`} className="card seller-card">
        <UserAvatar name={seller.name} src={seller.avatar} />
        <div>
          <div style={{ fontWeight: 600 }}>{seller.name}</div>
          <TrustBadge verified={seller.verified} phone={seller.phone_verified} />
          <ReviewsSummary rating={seller.rating} />
          <div className="muted small" style={{ marginTop: 4 }}>
            {t('На площадке с {date}', { date: sinceText(seller.created_at) })} · {t('объявлений: {n}', { n: seller.activeListings })}
          </div>
        </div>
      </Link>

      {isOwner ? (
        <div className="btn-list">
          <div className="muted small inline">
            <Ico icon={ChatCircleIcon} size={13} /> {t('Обращений: {n}', { n: l.contacts })}
          </div>
          {l.status === 'active' && !l.expired && (
            <button className="btn" disabled={busy} onClick={() => ownerAction('sold')}><Ico icon={CheckCircleIcon} size={18} /> {t('Отметить «Продано»')}</button>
          )}
          {isOwner && soon && (
            <>
              <p className="warn small" style={{ margin: 0 }}>{t('Снимется с публикации через {n} дн.', { n: Math.max(1, daysLeft) })}</p>
              <button className="btn" disabled={busy} onClick={() => ownerAction('renew')}>
                <Ico icon={ArrowsClockwiseIcon} weight="bold" size={18} /> {t('Продлить на 30 дней (1 публикация)')}
              </button>
            </>
          )}
          {l.status !== 'hidden' && (l.status === 'sold' || l.expired) && (
            <button className="btn" disabled={busy} onClick={() => ownerAction('renew')}>
              <Ico icon={ArrowsClockwiseIcon} weight="bold" size={18} /> {l.expired ? t('Продлить на 30 дней (1 публикация)') : t('Вернуть в продажу')}
            </button>
          )}
          {newPrice === null ? (
            <button className="btn secondary" onClick={() => setNewPrice(String(l.price))}><Ico icon={PencilSimpleIcon} size={18} /> {t('Изменить цену')}</button>
          ) : (
            <div className="row">
              <input
                className="input"
                inputMode="numeric"
                autoFocus
                value={newPrice}
                onChange={(e) => setNewPrice(e.target.value.replace(/\D/g, '').slice(0, 8))}
              />
              <button className="btn" style={{ flex: 'none', width: 'auto' }} onClick={savePrice}>{t('Сохранить')}</button>
            </div>
          )}
          {l.status !== 'hidden' && (
            <label className="pill-wrap warranty-pick">
              <Ico icon={ShieldCheckIcon} size={14} />
              <select value={l.warranty ?? 0} disabled={busy} onChange={(e) => saveWarranty(Number(e.target.value))}>
                {WARRANTIES.map((w) => (
                  <option key={w} value={w}>{w ? t('Гарантия {n} дн', { n: w }) : t('Без гарантии')}</option>
                ))}
              </select>
            </label>
          )}
          {!inactive && <ShareButton kind="listing" id={l.id} title={titleOf(l.part, l.model, t)} priceText={price(l.price)} />}
          <button className="btn ghost danger-text" onClick={remove}><Ico icon={TrashIcon} size={18} /> {t('Удалить')}</button>
        </div>
      ) : (
        <div className="btn-list">
          {!inactive && (
            <button className="btn" disabled={busy} onClick={openChat}><Ico icon={ChatsCircleIcon} size={18} /> {t('Написать в чат')}</button>
          )}
          {!inactive && (
            <button className="btn secondary" disabled={busy} onClick={() => contact('telegram')}><Ico icon={ChatCircleIcon} size={18} /> {t('Написать в Telegram')}</button>
          )}
          {!inactive && seller.whatsapp && (
            <button className="btn wa" disabled={busy} onClick={() => contact('whatsapp')}><Ico icon={WhatsappLogoIcon} size={20} /> {t('Написать в WhatsApp')}</button>
          )}
          {!inactive && <ShareButton kind="listing" id={l.id} title={titleOf(l.part, l.model, t)} priceText={price(l.price)} />}
          <ComplaintButton targetUserId={seller.id} listingId={l.id} />
        </div>
      )}

      {data.isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          {l.status === 'hidden' ? (
            <button className="btn secondary" onClick={() => adminHide(false)}>Вернуть объявление</button>
          ) : (
            <button className="btn danger" onClick={() => adminHide(true)}>Скрыть объявление</button>
          )}
        </div>
      )}
    </Page>
  );
}
