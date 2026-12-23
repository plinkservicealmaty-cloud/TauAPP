'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CameraPlusIcon, CircleNotchIcon, DeviceMobileIcon, XIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico } from './ui';
import { useApp, useT } from './AppProvider';
import { ServiceRules, SECTION_ICON } from './ServiceBits';
import { api, alertMsg, haptic, compressImage } from '@/lib/client';
import { CITIES, SERVICE_SECTIONS } from '@/lib/catalog';

/** Форма «Разместить услугу» / «Редактировать услугу» (Аутсорс). */
export default function ServiceForm({ editId }: { editId?: string }) {
  const router = useRouter();
  const { me } = useApp();
  const { t } = useT();
  const [loaded, setLoaded] = useState(!editId);
  const [section, setSection] = useState('');
  const [sub, setSub] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priceStr, setPriceStr] = useState('');
  const [city, setCity] = useState('');
  const [remote, setRemote] = useState(false);
  const [rules, setRules] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Новая услуга: раздел из Аутсорса и город мастера
  useEffect(() => {
    if (editId) return;
    try {
      const s = sessionStorage.getItem('pp_service_section');
      if (s && SERVICE_SECTIONS.some((x) => x.key === s)) setSection(s);
    } catch {
      /* приватный режим */
    }
  }, [editId]);
  useEffect(() => {
    if (!editId && me && !city) setCity(me.user.city || '');
  }, [me, city, editId]);

  // Редактирование: загружаем услугу
  useEffect(() => {
    if (!editId) return;
    api<{ service: any; isOwner: boolean }>(`/api/services/${editId}`)
      .then((r) => {
        if (!r.isOwner) throw new Error(t('Это не ваша услуга'));
        const s = r.service;
        setSection(s.section);
        setSub(s.subcategory);
        setTitle(s.title);
        setDescription(s.description || '');
        setPriceStr(s.price_from === null ? '' : String(s.price_from));
        setCity(s.city);
        setRemote(!!s.remote);
        setPhotos(s.photos || []);
        setRules(true);
        setLoaded(true);
      })
      .catch((e) => {
        alertMsg((e as Error).message);
        router.replace('/outsource');
      });
  }, [editId, router, t]);

  const sec = SERVICE_SECTIONS.find((s) => s.key === section) ?? null;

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
    const missing = !section ? t('Выберите раздел') : !sub ? t('Выберите подраздел') : title.trim().length < 3 ? t('Напишите название услуги') : !city ? t('Выберите город') : sec?.rules && !rules ? t('Подтвердите правила раздела') : null;
    if (missing) return alertMsg(missing);
    setBusy(true);
    const body = { section, subcategory: sub, title, description, price_from: priceStr.trim() || null, city, remote, photos, rules };
    try {
      if (editId) {
        await api(`/api/services/${editId}`, { method: 'PATCH', body: { action: 'edit', ...body } });
        haptic('success');
        router.replace(`/service/${editId}`);
      } else {
        const r = await api<{ id: string }>('/api/services', { body });
        haptic('success');
        router.replace(`/service/${r.id}`);
      }
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me || !loaded) return <Page nav={false}><Loader /></Page>;

  // Размещать услуги могут мастера с подтверждённым телефоном
  if (!me.user.phone_verified) {
    return (
      <Page nav={false}>
        <Empty icon={DeviceMobileIcon} text={t('Чтобы размещать услуги в Аутсорсе, подтвердите телефон в Кабинете.')}>
          <Link href="/me" className="btn">{t('Перейти в Кабинет')}</Link>
        </Empty>
      </Page>
    );
  }

  return (
    <Page nav={false}>
      <h1>{editId ? t('Редактировать услугу') : t('Разместить услугу')}</h1>
      <p className="muted small" style={{ marginTop: -4 }}>{t('Бесплатно. Мастера увидят услугу в разделе «Аутсорс».')}</p>

      <div className="card">
        <div className="label">{t('Раздел')}</div>
        <div className="section-tiles" style={{ marginBottom: 6 }}>
          {SERVICE_SECTIONS.map((s) => {
            const Glyph = SECTION_ICON[s.key];
            const on = section === s.key;
            return (
              <button
                key={s.key}
                type="button"
                className={`card section-tile ${on ? 'on' : ''}`}
                onClick={() => {
                  haptic();
                  setSection(s.key);
                  if (section !== s.key) setSub('');
                }}
              >
                <span className={`app-icon ${on ? 'accent' : 'tint'}`}>
                  <Glyph size={26} weight="fill" />
                </span>
                <span className="small">{t(s.name)}</span>
              </button>
            );
          })}
        </div>
        {sec && (
          <>
            <div className="label">{t('Подраздел')}</div>
            <div className="chips">
              {sec.subs.map((s) => (
                <button key={s} type="button" className={`chip ${sub === s ? 'active' : ''}`} onClick={() => { haptic(); setSub(s); }}>
                  {t(s)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <div className="field">
          <div className="label">{t('Название услуги')}</div>
          <input className="input" maxLength={80} placeholder={t('Например: Переклейка стекла iPhone за 1 день')} value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Описание: модели, сроки, гарантия')}</div>
          <textarea className="input" rows={4} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Цена от, ₸ (пусто — договорная)')}</div>
          <input className="input" inputMode="numeric" value={priceStr} onChange={(e) => setPriceStr(e.target.value.replace(/\D/g, '').slice(0, 8))} />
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
        <label className="toggle">
          <span>{t('Работаю удалённо / принимаю по всему Казахстану')}</span>
          <input type="checkbox" checked={remote} onChange={(e) => setRemote(e.target.checked)} />
        </label>
      </div>

      <div className="card">
        <div className="label">{t('Фото работ (до 5, необязательно)')}</div>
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

      {sec?.rules && (
        <>
          <ServiceRules compact />
          <label className="toggle card" style={{ marginBottom: 12 }}>
            <span><b>{t('Соблюдаю правила раздела')}</b></span>
            <input type="checkbox" checked={rules} onChange={(e) => setRules(e.target.checked)} />
          </label>
        </>
      )}

      <button className="btn accent" disabled={busy || uploading > 0 || me.user.under_review} onClick={submit}>
        {busy ? t('Сохраняем…') : editId ? t('Сохранить') : t('Опубликовать')}
      </button>
    </Page>
  );
}
