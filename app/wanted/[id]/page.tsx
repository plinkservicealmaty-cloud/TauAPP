'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowClockwiseIcon, ChatCircleIcon, CheckCircleIcon, ClockIcon, EyeIcon, HandCoinsIcon, ListMagnifyingGlassIcon,
  MapPinIcon, PencilSimpleIcon, QuestionIcon, StorefrontIcon, TrashIcon, WhatsappLogoIcon,
} from '@phosphor-icons/react';
import { Page, Loader, Empty, TrustBadge, Seller, AppIcon, Ico, UserAvatar, Chips, titleOf } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { ReviewsSummary } from '@/components/Reviews';
import { PhotoPicker, WantedT, timeLeft, wantedStatus } from '@/components/WantedBits';
import { api, alertMsg, confirmMsg, haptic, openLink, ago, price } from '@/lib/client';
import { CONDITIONS, QUALITIES } from '@/lib/catalog';

type Offer = {
  id: string;
  price: number;
  quality: string | null;
  condition: string | null;
  note: string | null;
  photos: string[];
  created_at: string;
  updated_at: string;
  contacts?: number;
};
type OwnerOffer = Offer & {
  /** Продавец из приложения; null — предложение WhatsApp-поставщика (см. wa) */
  seller: (Seller & { whatsapp: boolean }) | null;
  supplier: { id: string; company: string } | null;
  /** Поставщик, ответивший боту в WhatsApp (lib/wa-wanted.ts) */
  wa: { company: string; city: string | null } | null;
};
type Data = {
  request: WantedT & { photos: string[] };
  offers?: OwnerOffer[];
  myOffer?: Offer | null;
  isOwner: boolean;
  isAdmin: boolean;
  owner?: Seller | null;
};

/** Запрос «Ищу»: автор видит предложения, продавец — кнопку «Есть у меня». */
export default function WantedPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { setBackTarget } = useApp();
  const { t } = useT();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/api/wanted/${id}`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  // Открыли из сообщения бота: «Назад» — в ленту «Ищут»
  useEffect(() => {
    setBackTarget('/wanted');
    return () => setBackTarget(null);
  }, [setBackTarget]);

  async function patch(action: string) {
    setBusy(true);
    try {
      await api(`/api/wanted/${id}`, { method: 'PATCH', body: { action } });
      haptic('success');
      await load();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmMsg(t('Удалить запрос вместе с предложениями?')))) return;
    try {
      await api(`/api/wanted/${id}`, { method: 'DELETE' });
      haptic('success');
      router.replace('/wanted');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function contact(offerId: string, via: 'telegram' | 'whatsapp') {
    setBusy(true);
    try {
      const r = await api<{ url: string | null; phone: string | null }>(`/api/wanted/${id}/contact`, { body: { offerId, via } });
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

  if (err) return <Page nav={false}><Empty icon={QuestionIcon} text={err}><Link href="/wanted" className="btn">{t('Ищут запчасти')}</Link></Empty></Page>;
  if (!data) return <Page nav={false}><Loader /></Page>;

  const { request: w, isOwner } = data;
  const lastDay = w.active && new Date(w.expires_at).getTime() - Date.now() < 24 * 3600 * 1000;

  return (
    <Page nav={false}>
      {w.photos.length > 0 ? (
        <div className="gallery">
          {w.photos.map((p) => (
            <img key={p} src={p} alt="" onClick={() => openLink(p)} />
          ))}
        </div>
      ) : null}

      <div className="card">
        <div className="wanted-kicker">{t('Ищу')}</div>
        <h1>{titleOf(w.part, w.model, t)}</h1>
        <div className="tags">
          <span className="tag">{w.quality ? t(w.quality) : t('Любое качество')}</span>
          {w.budget ? <span className="tag gold">{t('до {sum}', { sum: price(w.budget) })}</span> : null}
        </div>
        <div className="muted small meta-line">
          <span className="inline"><Ico icon={MapPinIcon} size={13} /> {w.city ? t(w.city) : t('Весь Казахстан')}</span>
          <span>{ago(w.created_at)}</span>
          <span className="inline"><Ico icon={EyeIcon} size={13} /> {w.views}</span>
          {w.active && <span className="inline"><Ico icon={ClockIcon} size={13} /> {timeLeft(w.expires_at, t)}</span>}
        </div>
        {!w.active && <p className="warn small" style={{ marginTop: 8 }}>{wantedStatus(w, t)}</p>}
        {w.note && <p style={{ marginTop: 10, whiteSpace: 'pre-wrap' }}>{w.note}</p>}
      </div>

      {isOwner ? (
        <>
          <div className="btn-list">
            {w.status === 'open' && w.active && (
              <button className="btn" disabled={busy} onClick={() => patch('found')}>
                <Ico icon={CheckCircleIcon} size={18} /> {t('Нашёл — закрыть запрос')}
              </button>
            )}
            {w.status !== 'blocked' && (!w.active || lastDay) && (
              <button className="btn secondary" disabled={busy} onClick={() => patch('extend')}>
                <Ico icon={ArrowClockwiseIcon} size={18} /> {w.status === 'found' ? t('Снова ищу (ещё 3 дня)') : t('Продлить на 3 дня')}
              </button>
            )}
            <button className="btn ghost danger-text" onClick={remove}><Ico icon={TrashIcon} size={18} /> {t('Удалить')}</button>
          </div>
          <OffersList offers={data.offers ?? []} busy={busy} onContact={contact} />
        </>
      ) : (
        <OfferForm requestId={w.id} active={w.active} offersCount={w.offers} myOffer={data.myOffer ?? null} onSaved={load} />
      )}

      {data.isAdmin && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="label">Админ</div>
          {data.owner && <p className="small muted">Автор: <Link href={`/seller/${data.owner.id}`}>{data.owner.name}</Link></p>}
          {!isOwner && <OffersList offers={data.offers ?? []} busy={busy} onContact={null} />}
          {w.status === 'blocked' ? (
            <button className="btn secondary" onClick={() => patch('unblock')}>Вернуть запрос</button>
          ) : (
            <button className="btn danger" onClick={() => patch('block')}>Скрыть запрос</button>
          )}
          {!isOwner && <button className="btn ghost danger-text" style={{ marginTop: 8 }} onClick={remove}>Удалить</button>}
        </div>
      )}
    </Page>
  );
}

/** Предложения продавцов — дешёвые сверху. Автор выбирает и пишет продавцу. */
function OffersList({ offers, busy, onContact }: { offers: OwnerOffer[]; busy: boolean; onContact: ((id: string, via: 'telegram' | 'whatsapp') => void) | null }) {
  const { t } = useT();
  return (
    <>
      <div className="section-title">{t('Предложения ({n})', { n: offers.length })}</div>
      {offers.length === 0 ? (
        <div className="card banner">
          <AppIcon icon={HandCoinsIcon} tone="tint" />
          <span className="small muted banner-text">
            {t('Пока нет предложений. Продавцы увидят запрос в разделе «Ищут» — бот сообщит, когда кто-то ответит.')}
          </span>
        </div>
      ) : (
        offers.map((o) => (
          <div key={o.id} className="card offer-card">
            {o.seller ? (
              <Link href={`/seller/${o.seller.id}`} className="offer-seller" onClick={() => haptic()}>
                <UserAvatar name={o.seller.name} src={o.seller.avatar} size="md" />
                <div style={{ minWidth: 0 }}>
                  <div className="offer-name">{o.seller.name}</div>
                  {o.supplier && <div className="small muted offer-company"><Ico icon={StorefrontIcon} size={13} /> {o.supplier.company}</div>}
                  <TrustBadge verified={o.seller.verified} phone={o.seller.phone_verified} />
                  <ReviewsSummary rating={o.seller.rating} />
                </div>
              </Link>
            ) : (
              // Ответил боту в WhatsApp — профиля в приложении нет, только компания
              <WaSellerHead company={o.wa?.company ?? o.supplier?.company ?? ''} supplierId={o.supplier?.id ?? null} />
            )}
            <div className="offer-price">{price(o.price)}</div>
            {(o.quality || o.condition) && (
              <div className="tags">
                {o.quality && <span className="tag">{t(o.quality)}</span>}
                {o.condition && <span className="tag">{t(o.condition)}</span>}
              </div>
            )}
            {o.note && <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px' }}>{o.note}</p>}
            {o.photos.length > 0 && (
              <div className="offer-photos">
                {o.photos.map((p) => (
                  <img key={p} src={p} alt="" onClick={() => openLink(p)} />
                ))}
              </div>
            )}
            <div className="muted small" style={{ marginBottom: onContact ? 10 : 0 }}>
              {(o.seller ? o.seller.city : o.wa?.city) ? `${t((o.seller ? o.seller.city : o.wa?.city) as string)} · ` : ''}{ago(o.updated_at || o.created_at)}
            </div>
            {onContact && (
              <div className="row">
                {o.seller ? (
                  <>
                    <button className="btn small" disabled={busy} onClick={() => onContact(o.id, 'telegram')}>
                      <Ico icon={ChatCircleIcon} size={16} /> {t('Написать')}
                    </button>
                    {o.seller.whatsapp && (
                      <button className="btn small wa" disabled={busy} onClick={() => onContact(o.id, 'whatsapp')}>
                        <Ico icon={WhatsappLogoIcon} size={18} /> WhatsApp
                      </button>
                    )}
                  </>
                ) : (
                  <button className="btn small wa" disabled={busy} onClick={() => onContact(o.id, 'whatsapp')}>
                    <Ico icon={WhatsappLogoIcon} size={18} /> {t('Написать в WhatsApp')}
                  </button>
                )}
              </div>
            )}
          </div>
        ))
      )}
    </>
  );
}

/** «Есть у меня»: цена, качество, состояние, комментарий, фото. Повторно — меняет своё предложение. */
function OfferForm({ requestId, active, offersCount, myOffer, onSaved }: {
  requestId: string;
  active: boolean;
  offersCount: number;
  myOffer: Offer | null;
  onSaved: () => Promise<void>;
}) {
  const { me } = useApp();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [priceStr, setPriceStr] = useState('');
  const [quality, setQuality] = useState('');
  const [condition, setCondition] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);

  function startEdit() {
    setPriceStr(myOffer ? Number(myOffer.price).toLocaleString('ru-RU') : '');
    setQuality(myOffer?.quality ?? '');
    setCondition(myOffer?.condition ?? '');
    setNote(myOffer?.note ?? '');
    setPhotos(myOffer?.photos ?? []);
    setOpen(true);
    haptic();
  }

  async function send() {
    const p = Number(priceStr.replace(/\s/g, ''));
    if (!priceStr || !Number.isFinite(p) || p <= 0) {
      haptic('error');
      return alertMsg(t('Укажите цену'));
    }
    if (uploading > 0) return alertMsg(t('Дождитесь загрузки фото'));
    setBusy(true);
    try {
      await api(`/api/wanted/${requestId}/offer`, { body: { price: p, quality, condition, note, photos } });
      haptic('success');
      setOpen(false);
      await onSaved();
      alertMsg(t('Готово! Покупатель увидит вашу цену и профиль и напишет вам сам.'));
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!(await confirmMsg(t('Отозвать ваше предложение?')))) return;
    setBusy(true);
    try {
      await api(`/api/wanted/${requestId}/offer`, { method: 'DELETE' });
      haptic('success');
      await onSaved();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!active) {
    return (
      <Empty icon={ListMagnifyingGlassIcon} text={t('Запрос уже закрыт — мастер нашёл деталь или срок вышел.')}>
        <Link href="/wanted" className="btn secondary">{t('Другие запросы')}</Link>
      </Empty>
    );
  }

  if (open) {
    return (
      <div className="card">
        <div className="section-title" style={{ marginTop: 0 }}>{myOffer ? t('Изменить предложение') : t('Есть у меня')}</div>
        <div className="field">
          <div className="label">{t('Ваша цена, ₸')}</div>
          <input
            className="input"
            inputMode="numeric"
            placeholder="25 000"
            value={priceStr}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setPriceStr(digits ? Number(digits).toLocaleString('ru-RU') : '');
            }}
          />
        </div>
        <div className="label">{t('Качество')}</div>
        <Chips options={QUALITIES} value={quality} onChange={setQuality} />
        <div className="label">{t('Состояние')}</div>
        <Chips options={CONDITIONS} value={condition} onChange={setCondition} />
        <div className="label">{t('Комментарий (необязательно)')}</div>
        <textarea
          className="input"
          rows={2}
          maxLength={300}
          placeholder={t('Например: есть в наличии, отправлю сегодня')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="label">{t('Фото (необязательно, до 3)')}</div>
        <PhotoPicker photos={photos} setPhotos={setPhotos} max={3} uploading={uploading} setUploading={setUploading} />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="btn secondary" onClick={() => setOpen(false)}>{t('Отмена')}</button>
          <button className="btn accent" disabled={busy} onClick={send}>{busy ? t('Отправка…') : t('Отправить')}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="btn-list">
      {myOffer ? (
        <div className="card banner">
          <AppIcon icon={HandCoinsIcon} tone="accent" />
          <div className="banner-text">
            <b>{t('Ваше предложение: {sum}', { sum: price(myOffer.price) })}</b>
            <span className="muted small">{t('Покупатель видит его. Если выберет — бот пришлёт вам его контакт.')}</span>
          </div>
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {offersCount > 0 ? t('Уже предложили: {n}. Назовите свою цену — покупатель сам выберет.', { n: offersCount }) : t('Пока никто не предложил — будьте первым.')}
        </p>
      )}
      {myOffer ? (
        <>
          <button className="btn secondary" disabled={busy} onClick={startEdit}><Ico icon={PencilSimpleIcon} size={18} /> {t('Изменить цену')}</button>
          <button className="btn ghost danger-text" disabled={busy} onClick={withdraw}><Ico icon={TrashIcon} size={18} /> {t('Отозвать предложение')}</button>
        </>
      ) : (
        <button className="btn accent" disabled={!me || me.user.under_review} onClick={startEdit}>
          <Ico icon={HandCoinsIcon} size={18} /> {t('Есть у меня — предложить цену')}
        </button>
      )}
    </div>
  );
}

/** Шапка предложения от поставщика, ответившего боту в WhatsApp: компания и бейдж, без профиля. */
function WaSellerHead({ company, supplierId }: { company: string; supplierId: string | null }) {
  const { t } = useT();
  const inner = (
    <>
      <UserAvatar name={company || 'W'} size="md" tone="accent" />
      <div style={{ minWidth: 0 }}>
        <div className="offer-name">{company || t('Поставщик')}</div>
        <div className="small muted offer-company">
          <Ico icon={WhatsappLogoIcon} size={13} /> {t('Поставщик · ответил в WhatsApp')}
        </div>
      </div>
    </>
  );
  return supplierId ? (
    <Link href={`/suppliers/${supplierId}`} className="offer-seller" onClick={() => haptic()}>{inner}</Link>
  ) : (
    <div className="offer-seller">{inner}</div>
  );
}
