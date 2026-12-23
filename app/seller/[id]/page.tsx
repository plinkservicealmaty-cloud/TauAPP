'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { MapPinIcon, MapTrifoldIcon, PackageIcon, QuestionIcon, StorefrontIcon, WarningIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, ListingCard, TrustBadge, ComplaintButton, Card, Seller, AppIcon, Ico, UserAvatar } from '@/components/ui';
import { api, openLink, sinceText } from '@/lib/client';
import { useT } from '@/components/AppProvider';
import { ReviewsBlock, ReviewsSummary } from '@/components/Reviews';

type Profile = { user: Seller & { under_review: boolean; activeListings: number; sold: number }; isMe: boolean };

export default function SellerPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useT();
  const [p, setP] = useState<Profile | null>(null);
  const [items, setItems] = useState<Card[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<Profile>(`/api/users/${id}`).then(setP).catch((e) => setErr(e.message));
    loadPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function loadPage(n: number) {
    try {
      const r = await api<{ items: Card[]; hasMore: boolean }>(`/api/listings?seller=${id}&page=${n}`);
      setItems((prev) => (n === 0 ? r.items : [...(prev ?? []), ...r.items]));
      setHasMore(r.hasMore);
      setPage(n);
    } catch {
      setItems((prev) => prev ?? []);
    }
  }

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/" className="btn">{t('К поиску')}</Link></Empty></Page>;
  if (!p) return <Page nav={false}><Loader /></Page>;
  const u = p.user;

  return (
    <Page nav={false}>
      <div className="card profile-head">
        <UserAvatar name={u.name} src={u.avatar} />
        <div>
          <h2 style={{ marginBottom: 4 }}>{u.name}</h2>
          <TrustBadge verified={u.verified} phone={u.phone_verified} />
          <ReviewsSummary rating={u.rating} />
          <div className="muted small meta-line" style={{ marginTop: 6 }}>
            {u.city && (
              <span className="inline">
                <Ico icon={MapPinIcon} size={13} /> {t(u.city)}
              </span>
            )}
            <span>{t('На площадке с {date}', { date: sinceText(u.created_at) })}</span>
          </div>
        </div>
      </div>

      {/* Проверенный сервис: адрес и карточка 2ГИС */}
      {u.shop && (
        <div className="card stack" style={{ gap: 8 }}>
          <div className="inline" style={{ gap: 8 }}>
            <Ico icon={StorefrontIcon} size={18} /> <b>{t('Сервисный центр')}</b>
          </div>
          <div className="small">{u.shop.address}</div>
          {u.shop.gis && (
            <button type="button" className="btn small secondary" onClick={() => openLink(u.shop!.gis!)}>
              <Ico icon={MapTrifoldIcon} size={16} /> {t('Открыть в 2ГИС')}
            </button>
          )}
        </div>
      )}

      {u.under_review && (
        <div className="card">
          <span className="badge red">
            <Ico icon={WarningIcon} size={13} /> {t('Продавец на проверке из-за жалоб')}
          </span>
        </div>
      )}

      <div className="stats">
        <div className="stat"><b>{u.activeListings}</b><span className="muted small">{t('Объявлений')}</span></div>
        <div className="stat"><b>{u.sold}</b><span className="muted small">{t('Продано')}</span></div>
      </div>

      {/* Отзывы о мастере: оставить может любой, кроме него самого */}
      <ReviewsBlock user={u.id} />

      <div className="section-title">{t('Объявления')}</div>
      {items === null ? (
        <Loader />
      ) : items.length === 0 ? (
        <Empty icon={PackageIcon} text={t('Активных объявлений нет')} />
      ) : (
        <>
          {items.map((it) => <ListingCard key={it.id} item={it} />)}
          {hasMore && <button className="btn secondary" onClick={() => loadPage(page + 1)}>{t('Показать ещё')}</button>}
        </>
      )}

      {!p.isMe && (
        <>
          <div className="spacer" />
          <ComplaintButton targetUserId={u.id} />
        </>
      )}
    </Page>
  );
}
