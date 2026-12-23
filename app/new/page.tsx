'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CameraPlusIcon, CircleNotchIcon, XIcon } from '@phosphor-icons/react';
import { Page, Chips, Ico } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import PriceHint from '@/components/PriceHint';
import { api, alertMsg, haptic, compressImage } from '@/lib/client';
import { BRANDS, PARTS, CONDITIONS, QUALITIES, CITIES, OTHER_BRAND, OTHER_MODEL, WARRANTIES } from '@/lib/catalog';

export default function NewListingPage() {
  const router = useRouter();
  const { me, reload } = useApp();
  const { t } = useT();
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [part, setPart] = useState('');
  const [condition, setCondition] = useState('');
  const [quality, setQuality] = useState('');
  const [tested, setTested] = useState(false);
  const [warranty, setWarranty] = useState(0);
  const [priceStr, setPriceStr] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (me?.user.city && !city) setCity(me.user.city);
  }, [me, city]);

  const models = useMemo(() => BRANDS.find((b) => b.name === brand)?.models ?? [], [brand]);
  const needCustomModel = brand === OTHER_BRAND || model === OTHER_MODEL;
  const finalModel = needCustomModel ? customModel.trim() : model;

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
    const missing = !brand
      ? 'бренд'
      : finalModel.length < 2
        ? 'модель'
        : !part
          ? 'деталь'
          : !condition
            ? 'состояние'
            : !quality
              ? 'качество'
              : !priceStr || !Number.isFinite(price)
                ? 'цену'
                : !city
                  ? 'город'
                  : null;
    if (missing) {
      haptic('error');
      return alertMsg(t(`Укажите ${missing}`));
    }
    if (uploading > 0) return alertMsg(t('Дождитесь загрузки фото'));
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>('/api/listings', {
        body: { brand, model: needCustomModel ? OTHER_MODEL : model, customModel, part, condition, quality, tested, warranty, price, city, description, photos },
      });
      haptic('success');
      reload();
      router.replace(`/listing/${id}`);
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const freeLeft = me?.user.free_left ?? 0;

  return (
    <Page>
      <h1>{t('Новая запчасть')}</h1>
      {me && (
        <p className="muted small">
          {freeLeft > 0 ? t('Бесплатных публикаций осталось: {n}. Объявление активно 30 дней.', { n: freeLeft }) : t('Бесплатные публикации закончились — пригласите коллегу, чтобы получить ещё (Профиль → «Пригласить коллегу»).')}
        </p>
      )}
      {me?.user.under_review && <p className="badge red" style={{ marginBottom: 12 }}>{t('Аккаунт на проверке — публикация временно недоступна')}</p>}

      <div className="card">
        <div className="field">
          <div className="label">{t('Бренд')}</div>
          <select
            className="input"
            value={brand}
            onChange={(e) => {
              setBrand(e.target.value);
              setModel('');
            }}
          >
            <option value="">{t('Выберите бренд')}</option>
            {BRANDS.map((b) => (
              <option key={b.name} value={b.name}>{t(b.name)}</option>
            ))}
          </select>
        </div>

        {brand && brand !== OTHER_BRAND && (
          <div className="field">
            <div className="label">{t('Модель')}</div>
            <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">{t('Выберите модель')}</option>
              {models.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
              <option value={OTHER_MODEL}>{t(OTHER_MODEL)}…</option>
            </select>
          </div>
        )}

        {needCustomModel && (
          <div className="field">
            <div className="label">{brand === OTHER_BRAND ? t('Бренд и модель') : t('Название модели')}</div>
            <input
              className="input"
              maxLength={60}
              placeholder={brand === OTHER_BRAND ? t('Например: Tecno Spark 20') : t('Например: Galaxy A72')}
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
            />
          </div>
        )}

        <div className="field">
          <div className="label">{t('Деталь')}</div>
          <select className="input" value={part} onChange={(e) => setPart(e.target.value)}>
            <option value="">{t('Выберите деталь')}</option>
            {PARTS.map((p) => (
              <option key={p.name} value={p.name}>{t(p.name)}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="card">
        <div className="label">{t('Состояние')}</div>
        <Chips options={CONDITIONS} value={condition} onChange={setCondition} />
        <div className="label">{t('Качество')}</div>
        <Chips options={QUALITIES} value={quality} onChange={setQuality} />
        <label className="toggle">
          <span>{t('Проверен, рабочий')}</span>
          <input type="checkbox" checked={tested} onChange={(e) => setTested(e.target.checked)} />
        </label>
        <div className="label">{t('Гарантия')}</div>
        <div className="chips">
          {WARRANTIES.map((w) => (
            <button type="button" key={w} className={`chip ${warranty === w ? 'active' : ''}`} onClick={() => { haptic(); setWarranty(w); }}>
              {w ? t('{n} дней', { n: w }) : t('Без гарантии')}
            </button>
          ))}
        </div>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{t('С гарантией покупают охотнее, а в поиске есть фильтр «С гарантией».')}</p>
      </div>

      <div className="card">
        <div className="field">
          <div className="label">{t('Цена, ₸')}</div>
          <input
            className="input"
            inputMode="numeric"
            placeholder="35 000"
            value={priceStr}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setPriceStr(digits ? Number(digits).toLocaleString('ru-RU') : '');
            }}
          />
          <PriceHint model={finalModel} part={part} />
        </div>
        <div className="field">
          <div className="label">{t('Город')}</div>
          <select className="input" value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t('Выберите город')}</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>{t(c)}</option>
            ))}
          </select>
        </div>
        <div className="label">{t('Описание (необязательно)')}</div>
        <textarea
          className="input"
          rows={3}
          maxLength={500}
          placeholder={t('Например: снят с рабочего телефона, без полос и пятен, True Tone работает')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="card">
        <div className="label">{t('Фото (до 5) — объявления с фото находят чаще')}</div>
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
          {photos.length + uploading < 5 && (
            <div className="photo-slot add" onClick={() => fileRef.current?.click()}><Ico icon={CameraPlusIcon} size={22} /></div>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>

      <button className="btn accent" disabled={busy || !me || me.user.under_review} onClick={submit}>
        {busy ? t('Публикуем…') : t('Опубликовать')}
      </button>
    </Page>
  );
}
