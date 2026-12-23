'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CameraPlusIcon, ChatCircleIcon, CheckCircleIcon, CircleNotchIcon, ClockIcon, ListMagnifyingGlassIcon, MapPinIcon, MegaphoneIcon, XIcon } from '@phosphor-icons/react';
import { AppIcon, Ico, titleOf } from './ui';
import { useT } from './AppProvider';
import { api, alertMsg, haptic, compressImage, price, ago } from '@/lib/client';
import { currentLang } from '@/lib/i18n';

/** Запрос «Ищу» в ленте (кто ищет — не показываем). */
export type WantedT = {
  id: string;
  title: string;
  brand: string;
  model: string;
  part: string;
  quality: string | null;
  budget: number | null;
  city: string | null;
  note: string | null;
  photo: string | null;
  status: string;
  active: boolean;
  offers: number;
  views: number;
  expires_at: string;
  created_at: string;
  mine?: boolean;
  offered?: boolean;
};

/** «ещё 2 дн» / «ещё 5 ч» / «срок вышел» */
export function timeLeft(iso: string, t: (s: string, v?: Record<string, string | number>) => string) {
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  if (s <= 0) return t('срок вышел');
  const kk = currentLang() === 'kk';
  if (s < 3600) return kk ? `тағы ${Math.max(1, Math.round(s / 60))} мин` : `ещё ${Math.max(1, Math.round(s / 60))} мин`;
  if (s < 86400) return kk ? `тағы ${Math.round(s / 3600)} сағ` : `ещё ${Math.round(s / 3600)} ч`;
  return kk ? `тағы ${Math.ceil(s / 86400)} күн` : `ещё ${Math.ceil(s / 86400)} дн`;
}

/** Статус запроса для автора: «Ищу», «Нашёл», «Срок вышел», «Скрыт модератором». */
export function wantedStatus(w: { status: string; active: boolean }, t: (s: string) => string) {
  if (w.status === 'blocked') return t('Скрыт модератором');
  if (w.status === 'found') return t('Нашёл');
  return w.active ? t('Ищу') : t('Срок вышел');
}

/** Карточка запроса в ленте «Ищут» и в «Моих запросах». */
export function WantedCard({ w, showStatus }: { w: WantedT; showStatus?: boolean }) {
  const { t } = useT();
  return (
    <Link href={`/wanted/${w.id}`} className="card listing-card v2 wanted-card" onClick={() => haptic()}>
      <div className="listing-main">
        <div className="thumb">
          {w.photo ? <img src={w.photo} alt="" loading="lazy" /> : <AppIcon icon={ListMagnifyingGlassIcon} tone="tint" />}
        </div>
        <div className="listing-body">
          <div className="wanted-kicker small">{t('Ищу')}</div>
          <div className="listing-title">{titleOf(w.part, w.model, t)}</div>
          <div className="badges">
            <span className="bdg">{w.quality ? t(w.quality) : t('Любое качество')}</span>
            {w.budget && <span className="bdg lime">{t('до {sum}', { sum: price(w.budget) })}</span>}
            {w.offered && (
              <span className="bdg teal">
                <Ico icon={CheckCircleIcon} size={12} weight="fill" /> {t('Вы предложили')}
              </span>
            )}
            {w.mine && !showStatus && <span className="bdg">{t('Ваш запрос')}</span>}
          </div>
          {w.note && <div className="small clamp2 wanted-note">{w.note}</div>}
        </div>
      </div>
      <div className="listing-foot wrap">
        <span><Ico icon={MapPinIcon} size={13} /> {w.city ? t(w.city) : t('Весь Казахстан')} · {ago(w.created_at)}</span>
        {showStatus ? (
          <b className={w.active ? 'ok-text' : 'warn'}>{wantedStatus(w, t)}</b>
        ) : (
          <span><Ico icon={ClockIcon} size={13} /> {timeLeft(w.expires_at, t)}</span>
        )}
        {showStatus && w.active && <span><Ico icon={ClockIcon} size={13} /> {timeLeft(w.expires_at, t)}</span>}
        <span className={w.offers ? 'wanted-offers-on' : ''}>
          <Ico icon={ChatCircleIcon} size={13} /> {t('Предложений: {n}', { n: w.offers })}
        </span>
      </div>
    </Link>
  );
}

/** Главная (Запчасти): «Ищу запчасть» + «Запросы мастеров · N». Нет таблицы — блок не показываем. */
export function WantedEntry({ brand, model, part, city }: { brand: string; model: string; part: string; city: string | null }) {
  const { t } = useT();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (city === null) return;
    const p = new URLSearchParams({ count: '1' });
    if (city) p.set('city', city);
    api<{ count: number }>(`/api/wanted?${p}`)
      .then((r) => setCount(r.count))
      .catch(() => setCount(null));
  }, [city]);
  if (count === null) return null;
  return (
    <div className="wanted-row">
      <Link href={wantedNewHref({ brand, model, part, city })} className="btn small" onClick={() => haptic()}>
        <Ico icon={MegaphoneIcon} size={16} /> {t('Ищу запчасть')}
      </Link>
      <Link href="/wanted" className="btn small secondary" onClick={() => haptic()}>
        <Ico icon={ListMagnifyingGlassIcon} size={16} /> {t('Ищут')} {count > 0 && <span className="count-pill">{count}</span>}
      </Link>
    </div>
  );
}

/** Ссылка на форму «Ищу» с уже выбранными фильтрами. */
export function wantedNewHref(v: { brand?: string; model?: string; part?: string; city?: string | null; note?: string }) {
  const p = new URLSearchParams();
  if (v.brand) p.set('brand', v.brand);
  if (v.model) p.set('model', v.model);
  if (v.part) p.set('part', v.part);
  if (v.city) p.set('city', v.city);
  if (v.note) p.set('note', v.note.slice(0, 100));
  const s = p.toString();
  return `/wanted/new${s ? `?${s}` : ''}`;
}

/** Фото к запросу или предложению (необязательно, до max штук). */
export function PhotoPicker({ photos, setPhotos, max, uploading, setUploading }: {
  photos: string[];
  setPhotos: (fn: (p: string[]) => string[]) => void;
  max: number;
  uploading: number;
  setUploading: (fn: (n: number) => number) => void;
}) {
  const { t } = useT();
  const fileRef = useRef<HTMLInputElement>(null);
  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, max - photos.length);
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const blob = await compressImage(f);
        const form = new FormData();
        form.append('file', blob, 'photo.jpg');
        const { url } = await api<{ url: string }>('/api/upload', { form });
        setPhotos((p) => [...p, url].slice(0, max));
      } catch (e) {
        alertMsg((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  }
  return (
    <>
      <div className="photos">
        {photos.map((url) => (
          <div key={url} className="photo-slot">
            <img src={url} alt="" />
            <button className="photo-del" onClick={() => setPhotos((p) => p.filter((x) => x !== url))} aria-label={t('Удалить фото')}><Ico icon={XIcon} weight="bold" size={13} /></button>
          </div>
        ))}
        {Array.from({ length: uploading }).map((_, i) => (
          <div key={`u${i}`} className="photo-slot"><Ico icon={CircleNotchIcon} weight="bold" size={20} className="spin" /></div>
        ))}
        {photos.length + uploading < max && (
          <div className="photo-slot add" onClick={() => fileRef.current?.click()}><Ico icon={CameraPlusIcon} size={22} /></div>
        )}
      </div>
      <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
    </>
  );
}
