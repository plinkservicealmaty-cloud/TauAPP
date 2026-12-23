'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowSquareOutIcon, CameraPlusIcon, CircleNotchIcon, EyeIcon, EyeSlashIcon, TrashIcon, XIcon } from '@phosphor-icons/react';
import { Page, Loader, Chips, Ico } from '@/components/ui';
import { api, alertMsg, confirmMsg, haptic, compressImage } from '@/lib/client';
import { BRANDS, OTHER_BRAND, OTHER_MODEL, SUPPLIER_CATEGORIES, UNITS, EQUIPMENT, repairSectionByCategory, repairSectionByKey } from '@/lib/catalog';
import { useT } from '@/components/AppProvider';

type Product = {
  id: string; category: string; brand: string | null; model: string | null; title: string; description: string | null;
  price: number; unit: string; min_order: number; in_stock: boolean; photos: string[]; status: string; subcategory?: string | null;
};

export default function ProductFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const { t } = useT();
  const router = useRouter();

  const [loaded, setLoaded] = useState(isNew);
  const [status, setStatus] = useState('active');
  const [category, setCategory] = useState('');
  const [sub, setSub] = useState('');
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [unit, setUnit] = useState('шт');
  const [minOrder, setMinOrder] = useState('1');
  const [inStock, setInStock] = useState(true);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const cat = SUPPLIER_CATEGORIES.find((c) => c.name === category);
  const repair = repairSectionByCategory(category);
  const isEquipment = category === EQUIPMENT.category;
  const models = useMemo(() => BRANDS.find((b) => b.name === brand)?.models ?? [], [brand]);

  // Новый товар из «Всё для ремонта» (?section=equipment&sub=…) или из «Что ищут, но не находят» (?title=…)
  useEffect(() => {
    if (!isNew) return;
    const sp = new URLSearchParams(window.location.search);
    const sec = repairSectionByKey(sp.get('section'));
    if (sec) {
      setCategory(sec.category);
      const s = sp.get('sub');
      if (s && sec.subs.includes(s)) setSub(s);
    }
    const tt = (sp.get('title') || '').trim();
    if (tt) setTitle(tt.slice(0, 100));
  }, [isNew]);

  useEffect(() => {
    if (isNew) return;
    api<{ product: Product }>(`/api/supplier/products/${id}`)
      .then(({ product: p }) => {
        setStatus(p.status);
        setCategory(p.category);
        setSub(p.subcategory ?? '');
        setBrand(p.brand ?? '');
        const known = BRANDS.find((b) => b.name === p.brand)?.models.includes(p.model ?? '');
        if (p.model && known) setModel(p.model);
        else if (p.model) {
          setModel(OTHER_MODEL);
          setCustomModel(p.model);
        }
        setTitle(p.title);
        setDescription(p.description ?? '');
        setPriceStr(Number(p.price).toLocaleString('ru-RU'));
        setUnit(p.unit);
        setMinOrder(String(p.min_order));
        setInStock(p.in_stock);
        setPhotos(p.photos ?? []);
        setLoaded(true);
      })
      .catch((e) => {
        alertMsg(e.message);
        router.replace('/supplier');
      });
  }, [id, isNew, router]);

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

  async function save() {
    const price = Number(priceStr.replace(/\s/g, ''));
    const min = Number(minOrder);
    const missing = !cat ? 'категорию' : repair && !repair.subs.includes(sub) ? 'подраздел' : title.trim().length < 3 ? 'название' : !priceStr || !Number.isFinite(price) ? 'цену' : !(min >= 1) ? 'минимальный заказ' : null;
    if (missing) {
      haptic('error');
      return alertMsg(t(`Укажите ${missing}`));
    }
    if (uploading > 0) return alertMsg(t('Дождитесь загрузки фото'));
    if (isEquipment && !photos.length) {
      haptic('error');
      return alertMsg(t('Для оборудования фото обязательно'));
    }
    const finalModel = cat?.parts && brand ? (brand === OTHER_BRAND || model === OTHER_MODEL ? customModel.trim() : model) : '';
    const body = {
      category, subcategory: repair ? sub : '', brand: cat?.parts ? brand : '', model: finalModel, title, description,
      price, unit, min_order: min, in_stock: inStock, photos,
    };
    setBusy(true);
    try {
      if (isNew) {
        const { id: newId } = await api<{ id: string }>('/api/supplier/products', { body });
        haptic('success');
        router.replace(`/product/${newId}`);
      } else {
        await api(`/api/supplier/products/${id}`, { method: 'PATCH', body });
        haptic('success');
        router.replace('/supplier');
      }
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleHidden() {
    try {
      await api(`/api/supplier/products/${id}`, { method: 'PATCH', body: { action: status === 'hidden' ? 'show' : 'hide' } });
      haptic('success');
      setStatus(status === 'hidden' ? 'active' : 'hidden');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function remove() {
    if (!(await confirmMsg(t('Удалить товар насовсем?')))) return;
    try {
      await api(`/api/supplier/products/${id}`, { method: 'DELETE' });
      haptic('success');
      router.replace('/supplier');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  if (!loaded) return <Page nav={false}><Loader /></Page>;

  return (
    <Page nav={false}>
      <h1>{isNew ? t('Новый товар') : t('Редактирование')}</h1>
      {status === 'blocked' && <p className="badge red" style={{ marginBottom: 12 }}>{t('Товар скрыт администратором')}</p>}
      {status === 'hidden' && <p className="badge" style={{ marginBottom: 12 }}>{t('Скрыт — покупатели его не видят')}</p>}

      <div className="card">
        <div className="label">{t('Категория')}</div>
        <Chips
          options={SUPPLIER_CATEGORIES.map((c) => c.name)}
          value={category}
          onChange={(v) => {
            if (v !== category) setSub('');
            setCategory(v);
          }}
        />

        {repair && (
          <>
            <div className="label">{t('Подраздел')}</div>
            <select className="input" value={sub} onChange={(e) => setSub(e.target.value)} style={{ marginBottom: 12 }}>
              <option value="" disabled>{t('Выберите подраздел')}</option>
              {repair.subs.map((s) => (
                <option key={s} value={s}>{t(s)}</option>
              ))}
            </select>
          </>
        )}

        {cat?.parts && (
          <>
            <div className="field">
              <div className="label">{t('Бренд (необязательно)')}</div>
              <select
                className="input"
                value={brand}
                onChange={(e) => {
                  setBrand(e.target.value);
                  setModel('');
                }}
              >
                <option value="">{t('Не указан / универсальный')}</option>
                {BRANDS.map((b) => (
                  <option key={b.name} value={b.name}>{t(b.name)}</option>
                ))}
              </select>
            </div>
            {brand && brand !== OTHER_BRAND && (
              <div className="field">
                <div className="label">{t('Модель (необязательно)')}</div>
                <select className="input" value={model} onChange={(e) => setModel(e.target.value)}>
                  <option value="">{t('Не указана')}</option>
                  {models.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                  <option value={OTHER_MODEL}>{t(OTHER_MODEL)}…</option>
                </select>
              </div>
            )}
            {brand && (brand === OTHER_BRAND || model === OTHER_MODEL) && (
              <div className="field">
                <div className="label">{t('Модель')}</div>
                <input className="input" maxLength={60} placeholder={t('Например: Galaxy A72')} value={customModel} onChange={(e) => setCustomModel(e.target.value)} />
              </div>
            )}
          </>
        )}

        <div className="field">
          <div className="label">{t('Название')}</div>
          <input
            className="input"
            maxLength={100}
            placeholder={cat?.parts ? t('Например: Дисплей iPhone 13 OLED оригинал') : t('Например: Клей B-7000, 50 мл')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="label">{t('Описание (необязательно)')}</div>
        <textarea
          className="input"
          rows={4}
          maxLength={1000}
          placeholder={t('Характеристики, гарантия, условия оптовой цены, доставка')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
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
        </div>
        <div className="label">{t('Цена указана')}</div>
        <Chips options={UNITS.map((u) => u.per)} value={UNITS.find((u) => u.value === unit)?.per ?? ''} onChange={(v) => v && setUnit(UNITS.find((u) => u.per === v)!.value)} />
        <div className="field">
          <div className="label">{t('Минимальный заказ, {unit}', { unit: t(UNITS.find((u) => u.value === unit)?.label ?? '') })}</div>
          <input className="input" inputMode="numeric" value={minOrder} onChange={(e) => setMinOrder(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </div>
        <label className="toggle">
          <span>{t('В наличии')}</span>
          <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} />
        </label>
        {!inStock && <p className="muted small" style={{ marginTop: 6 }}>{t('Покупатели увидят отметку «Под заказ».')}</p>}
      </div>

      <div className="card">
        <div className="label">{isEquipment ? t('Фото (обязательно, до 5)') : t('Фото (до 5)')}</div>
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

      <div className="btn-list">
        <button className="btn" disabled={busy || uploading > 0} onClick={save}>
          {busy ? t('Сохраняем…') : isNew ? t('Опубликовать') : t('Сохранить')}
        </button>
        {!isNew && (
          <>
            <Link href={`/product/${id}`} className="btn secondary">
              <Ico icon={ArrowSquareOutIcon} size={18} /> {t('Как видят покупатели')}
            </Link>
            {status !== 'blocked' && (
              <button className="btn secondary" onClick={toggleHidden}>
                <Ico icon={status === 'hidden' ? EyeIcon : EyeSlashIcon} size={18} /> {status === 'hidden' ? t('Вернуть в продажу') : t('Скрыть')}
              </button>
            )}
            <button className="btn ghost danger-text" onClick={remove}>
              <Ico icon={TrashIcon} size={18} /> {t('Удалить')}
            </button>
          </>
        )}
      </div>
    </Page>
  );
}
