'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CameraPlusIcon, CircleNotchIcon, SealCheckIcon, XIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from './ui';
import { useApp, useT } from './AppProvider';
import { api, alertMsg, haptic, compressImage } from '@/lib/client';
import { CITIES, EQUIPMENT } from '@/lib/catalog';

/** Форма «Продать б/у оборудование» / «Редактировать». Только для проверенных мастеров, фото обязательно. */
export default function UsedForm({ editId }: { editId?: string }) {
  const router = useRouter();
  const { me } = useApp();
  const { t } = useT();
  const [loaded, setLoaded] = useState(!editId);
  const [sub, setSub] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [city, setCity] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Новое объявление: подраздел из списка и город мастера
  useEffect(() => {
    if (editId) return;
    try {
      const s = sessionStorage.getItem('pp_used_sub');
      if (s && EQUIPMENT.subs.includes(s)) setSub(s);
    } catch {
      /* приватный режим */
    }
  }, [editId]);
  useEffect(() => {
    if (!editId && me && !city) setCity(me.user.city || '');
  }, [me, city, editId]);

  // Редактирование: загружаем объявление
  useEffect(() => {
    if (!editId) return;
    api<{ item: any; isOwner: boolean }>(`/api/used/${editId}`)
      .then((r) => {
        if (!r.isOwner) throw new Error(t('Это не ваше объявление'));
        const u = r.item;
        setSub(u.subcategory);
        setTitle(u.title);
        setDescription(u.description || '');
        setPriceStr(Number(u.price).toLocaleString('ru-RU'));
        setCity(u.city);
        setPhotos(u.photos || []);
        setLoaded(true);
      })
      .catch((e) => {
        alertMsg((e as Error).message);
        router.replace('/repair');
      });
  }, [editId, router, t]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 5 - photos.length);
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const blob = await compressImage(f);
        const form = new FormData();
        form.append('file', blob, 'photo.jpg');
        const { url } = await api<{ url: string }>('/api/upload', { form });
        setPhotos((p) => [...p, url].slice(0, 5));
      } catch (e) {
        alertMsg((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function submit() {
    const price = Number(priceStr.replace(/\s/g, ''));
    const missing = !sub
      ? t('Выберите подраздел')
      : title.trim().length < 3
        ? t('Напишите название: что за оборудование и модель')
        : !(price > 0)
          ? t('Укажите цену')
          : !city
            ? t('Выберите город')
            : !photos.length
              ? t('Для оборудования фото обязательно')
              : null;
    if (missing) {
      haptic('error');
      return alertMsg(missing);
    }
    if (uploading > 0) return alertMsg(t('Дождитесь загрузки фото'));
    setBusy(true);
    const body = { subcategory: sub, title, description, price, city, photos };
    try {
      if (editId) {
        await api(`/api/used/${editId}`, { method: 'PATCH', body: { action: 'edit', ...body } });
        haptic('success');
        router.replace(`/used/${editId}`);
      } else {
        const r = await api<{ id: string }>('/api/used', { body });
        haptic('success');
        router.replace(`/used/${r.id}`);
      }
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me || !loaded) return <Page nav={false}><Loader /></Page>;

  // Б/у оборудование выкладывают только проверенные мастера
  if (!me.user.verified) {
    return (
      <Page nav={false}>
        <Empty icon={SealCheckIcon} text={t('Б/у оборудование могут выкладывать только проверенные мастера. Получите галочку — это бесплатно.')}>
          <Link href="/verify" className="btn">{t('Получить галочку')}</Link>
        </Empty>
      </Page>
    );
  }

  return (
    <Page nav={false}>
      <h1>{editId ? t('Редактировать объявление') : t('Продать б/у оборудование')}</h1>
      <p className="muted small" style={{ marginTop: -4 }}>{t('Бесплатно. Мастера увидят его во «Всё для ремонта» → Оборудование → Б/у.')}</p>

      <div className="card">
        <div className="label">{t('Подраздел')}</div>
        <select className="input" value={sub} onChange={(e) => setSub(e.target.value)}>
          <option value="" disabled>{t('Выберите подраздел')}</option>
          {EQUIPMENT.subs.map((s) => (
            <option key={s} value={s}>{t(s)}</option>
          ))}
        </select>
      </div>

      <div className="card">
        <div className="field">
          <div className="label">{t('Название')}</div>
          <input className="input" maxLength={100} placeholder={t('Например: Паяльная станция Quick 861DW')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Описание: состояние, сколько работал, комплект')}</div>
          <textarea className="input" rows={4} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Цена, ₸')}</div>
          <input
            className="input"
            inputMode="numeric"
            placeholder="85 000"
            value={priceStr}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setPriceStr(digits ? Number(digits).toLocaleString('ru-RU') : '');
            }}
          />
        </div>
        <div className="field">
          <div className="label">{t('Город')}</div>
          <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="" disabled>{t('Выберите город')}</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>{t(c)}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="card">
        <div className="label">{t('Фото (обязательно, до 5)')}</div>
        <div className="photos">
          {photos.map((url) => (
            <div key={url} className="photo-slot">
              <img src={url} alt="" />
              <button className="photo-del" onClick={() => setPhotos((p) => p.filter((x) => x !== url))} aria-label={t('Удалить фото')}>
                <Ico icon={XIcon} weight="bold" size={13} />
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }).map((_, i) => (
            <div key={`u${i}`} className="photo-slot">
              <Ico icon={CircleNotchIcon} weight="bold" size={20} className="spin" />
            </div>
          ))}
          {photos.length + uploading < 5 && (
            <div className="photo-slot add" onClick={() => fileRef.current?.click()}>
              <Ico icon={CameraPlusIcon} size={22} />
            </div>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>

      <button className="btn accent" disabled={busy || uploading > 0 || me.user.under_review} onClick={submit}>
        {busy ? t('Сохраняем…') : editId ? t('Сохранить') : t('Опубликовать')}
      </button>
    </Page>
  );
}
