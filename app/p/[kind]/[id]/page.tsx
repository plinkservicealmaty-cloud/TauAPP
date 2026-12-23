'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { CameraIcon, ChatCircleIcon, LockSimpleIcon, MapPinIcon, QuestionIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, AppIcon, Ico, titleOf } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import BrandMark from '@/components/BrandMark';
import { price } from '@/lib/client';

type Preview = {
  kind: 'listing' | 'service' | 'product' | 'used';
  id: string;
  title: string;
  price: number | null;
  priceFrom: boolean;
  city: string;
  photos: string[];
  label: string;
  part?: string;
  model?: string;
};

const FULL: Record<string, (id: string) => string> = {
  listing: (id) => `/listing/${id}`,
  service: (id) => `/service/${id}`,
  product: (id) => `/product/${id}`,
  used: (id) => `/used/${id}`,
};

/**
 * Ссылка «Поделиться»: /p/<вид>/<id>. Открывается в браузере без входа.
 * Гостю — только что это, фото, цена и город. Имя мастера, название сервиса, описание и контакты — после регистрации.
 * Вошедшего сразу переводим на полную карточку.
 */
export default function PublicPreviewPage() {
  const { kind, id } = useParams<{ kind: string; id: string }>();
  const router = useRouter();
  const { me, guest, requestLogin } = useApp();
  const { t } = useT();
  const [item, setItem] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const full = FULL[kind]?.(id) ?? null;

  // Уже вошёл (Telegram или сохранённый вход в браузере) — показываем полную карточку
  useEffect(() => {
    if (me && full) router.replace(full);
  }, [me, full, router]);

  useEffect(() => {
    if (!guest) return;
    fetch(`/api/public/${kind}/${id}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || t('Объявление снято с публикации'));
        setItem(j.item as Preview);
      })
      .catch((e) => setErr(t((e as Error).message)));
  }, [guest, kind, id, t]);

  if (!guest) return <Page nav={false}><Loader /></Page>;

  const register = () => requestLogin(full ?? '/');

  if (err) {
    return (
      <Page nav={false}>
        <Empty icon={QuestionIcon} text={err}>
          <button type="button" className="btn" onClick={register}>{t('Зарегистрироваться')}</button>
        </Empty>
      </Page>
    );
  }
  if (!item) return <Page nav={false}><Loader /></Page>;

  const title = item.kind === 'listing' && item.part && item.model ? titleOf(item.part, item.model, t) : item.title;
  const priceText = item.price == null ? t('Цена договорная') : item.priceFrom ? t('от {price}', { price: price(item.price) }) : price(item.price);
  const writeLabel = item.kind === 'service' ? t('Написать мастеру') : item.kind === 'product' ? t('Написать поставщику') : t('Написать продавцу');

  return (
    <Page nav={false}>
      {item.photos.length ? (
        <div className="gallery">
          {item.photos.map((p) => (
            <img key={p} src={p} alt="" />
          ))}
        </div>
      ) : (
        <div className="gallery-empty">
          <AppIcon icon={CameraIcon} size="xl" tone="soft" />
        </div>
      )}

      <div className="card">
        <h1>{title}</h1>
        <div className="price-big">{priceText}</div>
        <div className="tags">
          <span className="tag">{t(item.label)}</span>
        </div>
        <div className="muted small meta-line">
          <span className="inline">
            <Ico icon={MapPinIcon} size={13} /> {t(item.city)}
          </span>
        </div>
      </div>

      {/* Остальное — после регистрации */}
      <div className="card locked-card">
        <AppIcon icon={LockSimpleIcon} tone="tint" />
        <span className="small muted" style={{ flex: 1 }}>
          {t('Продавец, название сервиса, описание и контакты видны после регистрации.')}
        </span>
      </div>

      <div className="btn-list">
        <button type="button" className="btn" onClick={register}>
          <Ico icon={ChatCircleIcon} size={18} /> {writeLabel}
        </button>
      </div>

      <div className="guest-foot small muted">
        <BrandMark size={36} />
        <span>{t('TauAppAll — запчасти, оборудование и услуги для мастеров по ремонту телефонов.')}</span>
      </div>
    </Page>
  );
}
