'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleNotchIcon, ImageSquareIcon, XIcon, XCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Ico, AppIcon } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, compressImage } from '@/lib/client';
import { CITIES } from '@/lib/catalog';

type Supplier = {
  company: string; contact_name: string; phone: string; city: string; description: string | null; logo: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'blocked'; reject_reason: string | null;
};

export default function ApplyPage() {
  const router = useRouter();
  const { me, reload } = useApp();
  const { t } = useT();
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<Supplier['status'] | null>(null);
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [company, setCompany] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ supplier: Supplier | null }>('/api/supplier/me')
      .then(({ supplier: s }) => {
        if (s) {
          setStatus(s.status);
          setRejectReason(s.reject_reason);
          setCompany(s.company);
          setContactName(s.contact_name);
          setPhone(s.phone);
          setCity(s.city);
          setDescription(s.description ?? '');
          setLogo(s.logo);
        }
      })
      .catch((e) => alertMsg(e.message))
      .finally(() => setLoaded(true));
  }, []);

  // Подставим город и имя из профиля для новой заявки
  useEffect(() => {
    if (!loaded || status || !me) return;
    if (!city && me.user.city) setCity(me.user.city);
    if (!contactName) setContactName(me.user.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, me]);

  async function onLogo(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const blob = await compressImage(f);
      const form = new FormData();
      form.append('file', blob, 'logo.jpg');
      const { url } = await api<{ url: string }>('/api/upload', { form });
      setLogo(url);
    } catch (e) {
      alertMsg((e as Error).message);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function submit() {
    const missing = company.trim().length < 2 ? 'название компании' : contactName.trim().length < 2 ? 'контактное лицо' : phone.replace(/\D/g, '').length < 10 ? 'телефон' : !city ? 'город' : null;
    if (missing) {
      haptic('error');
      return alertMsg(t(`Укажите ${missing}`));
    }
    if (uploading) return alertMsg(t('Дождитесь загрузки логотипа'));
    setBusy(true);
    try {
      await api('/api/supplier/me', { body: { company, contact_name: contactName, phone, city, description, logo } });
      haptic('success');
      await reload();
      router.replace('/supplier');
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <Page nav={false}><Loader /></Page>;
  if (status === 'blocked') {
    return (
      <Page nav={false}>
        <div className="card status-card">
          <AppIcon icon={XCircleIcon} tone="soft" />
          <div>
            <b>{t('Компания заблокирована')}</b>
            <p className="muted small">{t('Напишите администратору, если это ошибка.')}</p>
          </div>
        </div>
      </Page>
    );
  }

  const isEdit = status === 'approved' || status === 'pending';

  return (
    <Page nav={false}>
      <h1>{status === 'approved' ? t('Профиль компании') : status === 'pending' ? t('Заявка поставщика') : t('Стать поставщиком')}</h1>
      <p className="muted small">
        {status === 'approved'
          ? t('Эти данные видят покупатели на странице компании.')
          : t('После проверки администратором вы сможете выставлять товары. Размещение бесплатное.')}
      </p>

      {status === 'rejected' && (
        <div className="card">
          <span className="badge red">{t('Заявка отклонена')}</span>
          <p className="small" style={{ marginTop: 8 }}>
            {t('Причина: {r}', { r: rejectReason || t('не указана') })}
          </p>
          <p className="muted small">{t('Исправьте данные и отправьте заявку снова.')}</p>
        </div>
      )}

      <div className="card">
        <div className="label">{t('Логотип (необязательно)')}</div>
        <div className="row" style={{ marginBottom: 14 }}>
          <div className="photo-slot add logo-slot" style={{ flex: 'none' }} onClick={() => fileRef.current?.click()}>
            {uploading ? (
              <Ico icon={CircleNotchIcon} weight="bold" size={22} className="spin" />
            ) : logo ? (
              <img src={logo} alt="" />
            ) : (
              <Ico icon={ImageSquareIcon} size={28} />
            )}
            {logo && !uploading && (
              <button
                className="photo-del"
                aria-label={t('Удалить логотип')}
                onClick={(e) => {
                  e.stopPropagation();
                  setLogo(null);
                }}
              >
                <Ico icon={XIcon} weight="bold" size={13} />
              </button>
            )}
          </div>
          <span className="muted small">{t('Квадратная картинка смотрится лучше всего')}</span>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onLogo(e.target.files)} />

        <div className="field">
          <div className="label">{t('Название компании')}</div>
          <input className="input" maxLength={80} placeholder={t('Например: Mobile Parts KZ')} value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Контактное лицо')}</div>
          <input className="input" maxLength={60} placeholder={t('Имя и фамилия')} value={contactName} onChange={(e) => setContactName(e.target.value)} />
        </div>
        <div className="field">
          <div className="label">{t('Телефон')}</div>
          <input className="input" inputMode="tel" maxLength={20} placeholder="+7 701 123 45 67" value={phone} onChange={(e) => setPhone(e.target.value)} />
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
        <div className="label">{t('О компании (необязательно)')}</div>
        <textarea
          className="input"
          rows={4}
          maxLength={600}
          placeholder={t('Что поставляете, условия, доставка по Казахстану, оптовые скидки')}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <button className="btn" disabled={busy || uploading} onClick={submit}>
        {busy ? t('Сохраняем…') : isEdit ? t('Сохранить') : t('Отправить заявку')}
      </button>
    </Page>
  );
}
