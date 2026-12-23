'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CameraPlusIcon, CheckCircleIcon, CircleNotchIcon, DeviceMobileIcon, HourglassMediumIcon, SealCheckIcon, XCircleIcon, XIcon } from '@phosphor-icons/react';
import { Page, Loader, Empty, Ico, AppIcon } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, compressImage } from '@/lib/client';
import { CITIES } from '@/lib/catalog';

type Req = { status: 'pending' | 'approved' | 'rejected'; reject_reason: string | null; company: string; bin: string; city: string; address: string; gis_url: string; photos: string[]; show_public: boolean; created_at: string };

/** Заявка на галочку «Проверенный мастер»: ИП/ТОО, БИН, адрес сервиса, карточка 2ГИС, фото вывески. */
export default function VerifyPage() {
  const { me, reload } = useApp();
  const { t } = useT();
  const [req, setReq] = useState<Req | null | undefined>(undefined);
  const [company, setCompany] = useState('');
  const [bin, setBin] = useState('');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [gis, setGis] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [showPublic, setShowPublic] = useState(true);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ request: Req | null }>('/api/verification')
      .then((r) => {
        setReq(r.request);
        // После отказа — подставим прошлые данные, чтобы исправить и отправить снова
        if (r.request?.status === 'rejected') {
          const q = r.request;
          setCompany(q.company);
          setBin(q.bin);
          setCity(q.city);
          setAddress(q.address);
          setGis(q.gis_url);
          setPhotos(q.photos || []);
          setShowPublic(q.show_public);
        }
      })
      .catch((e) => {
        setReq(null);
        setErr((e as Error).message);
      });
  }, []);

  useEffect(() => {
    if (me && !city) setCity(me.user.city || '');
  }, [me, city]);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const list = Array.from(files).slice(0, 3 - photos.length);
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const blob = await compressImage(f);
        const form = new FormData();
        form.append('file', blob, 'photo.jpg');
        const { url } = await api<{ url: string }>('/api/upload', { form });
        setPhotos((p) => [...p, url].slice(0, 3));
      } catch (e) {
        alertMsg((e as Error).message);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function submit() {
    setBusy(true);
    try {
      await api('/api/verification', { body: { company, bin, city, address, gis_url: gis.trim(), photos, show_public: showPublic } });
      haptic('success');
      setReq({ status: 'pending', reject_reason: null, company, bin, city, address, gis_url: gis, photos, show_public: showPublic, created_at: new Date().toISOString() });
      reload();
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!me || req === undefined) return <Page nav={false}><Loader /></Page>;
  const u = me.user;

  if (u.verified) {
    return (
      <Page nav={false}>
        <Empty icon={SealCheckIcon} text={t('У вас есть галочка «Проверенный мастер». Покупатели видят её в ваших объявлениях.')}>
          <Link href="/me" className="btn">{t('В кабинет')}</Link>
        </Empty>
      </Page>
    );
  }
  if (!u.phone_verified) {
    return (
      <Page nav={false}>
        <Empty icon={DeviceMobileIcon} text={t('Сначала подтвердите телефон в Кабинете — потом можно подать заявку на галочку.')}>
          <Link href="/me" className="btn">{t('Перейти в Кабинет')}</Link>
        </Empty>
      </Page>
    );
  }
  if (req?.status === 'pending') {
    return (
      <Page nav={false}>
        <Empty icon={HourglassMediumIcon} text={t('Заявка на проверке. Обычно это занимает 1–2 дня — бот напишет, когда администратор её рассмотрит.')}>
          <Link href="/me" className="btn secondary">{t('В кабинет')}</Link>
        </Empty>
      </Page>
    );
  }

  return (
    <Page nav={false}>
      <div className="card banner">
        <AppIcon icon={SealCheckIcon} tone="accent" />
        <div className="banner-text">
          <b>{t('Галочка «Проверенный мастер»')}</b>
          <span className="muted small">{t('Покупатели больше доверяют проверенным сервисам. Заполните данные — администратор сверит их и выдаст галочку.')}</span>
        </div>
      </div>

      {req?.status === 'rejected' && (
        <div className="card">
          <span className="badge red inline"><Ico icon={XCircleIcon} size={13} /> {t('Прошлая заявка отклонена')}</span>
          {req.reject_reason && <p className="small" style={{ margin: '6px 0 0' }}>{t('Причина: {reason}', { reason: req.reject_reason })}</p>}
        </div>
      )}
      {err && <p className="small error-text">{err}</p>}

      <div className="card">
        <div className="field">
          <div className="label">{t('ИП или ТОО (как в документах)')}</div>
          <input className="input" maxLength={120} placeholder={t('Например: ИП «Иванов А.»')} value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('БИН / ИИН')}</div>
          <input className="input" inputMode="numeric" maxLength={12} placeholder="123456789012" value={bin} onChange={(e) => setBin(e.target.value.replace(/\D/g, '').slice(0, 12))} />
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
        <div className="field">
          <div className="label">{t('Адрес сервисного центра')}</div>
          <input className="input" maxLength={200} placeholder={t('Улица, дом, ТЦ, бутик')} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div className="field" style={{ marginBottom: 0 }}>
          <div className="label">{t('Ссылка на карточку в 2ГИС')}</div>
          <input className="input" inputMode="url" placeholder="https://2gis.kz/…" value={gis} onChange={(e) => setGis(e.target.value)} />
          <div className="muted small" style={{ marginTop: 4 }}>{t('В 2ГИС откройте карточку сервиса → «Поделиться» → «Скопировать ссылку».')}</div>
        </div>
      </div>

      <div className="card">
        <div className="label">{t('Фото вывески или рабочего места (до 3, желательно)')}</div>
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
          {photos.length + uploading < 3 && (
            <div className="photo-slot add" onClick={() => fileRef.current?.click()}><Ico icon={CameraPlusIcon} size={22} /></div>
          )}
        </div>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => onFiles(e.target.files)} />
      </div>

      <label className="toggle card" style={{ marginBottom: 12 }}>
        <span>{t('Показывать адрес и 2ГИС в моём профиле')}</span>
        <input type="checkbox" checked={showPublic} onChange={(e) => setShowPublic(e.target.checked)} />
      </label>
      <p className="muted small">{t('БИН/ИИН видит только администратор, покупателям он не показывается.')}</p>

      <button className="btn accent" disabled={busy || uploading > 0} onClick={submit}>
        <Ico icon={CheckCircleIcon} size={18} /> {busy ? t('Отправка…') : t('Отправить заявку')}
      </button>
    </Page>
  );
}
