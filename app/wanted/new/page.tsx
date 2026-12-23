'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Page, Chips } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { PhotoPicker } from '@/components/WantedBits';
import PriceHint from '@/components/PriceHint';
import { api, alertMsg, haptic } from '@/lib/client';
import { BRANDS, PARTS, QUALITIES, CITIES, OTHER_BRAND, OTHER_MODEL } from '@/lib/catalog';

/** Новый запрос «Ищу запчасть»: бесплатно, до 5 в сутки, живёт 3 дня. */
export default function NewWantedPage() {
  const router = useRouter();
  const { me } = useApp();
  const { t } = useT();
  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [part, setPart] = useState('');
  const [quality, setQuality] = useState('');
  const [budgetStr, setBudgetStr] = useState('');
  const [city, setCity] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(0);
  const [busy, setBusy] = useState(false);

  // Пришли с главной или из пустого поиска — подставляем выбранное
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const b = BRANDS.find((x) => x.name === sp.get('brand'));
    if (b) {
      setBrand(b.name);
      const m = sp.get('model') || '';
      if (b.models.includes(m)) setModel(m);
    }
    const p = sp.get('part') || '';
    if (PARTS.some((x) => x.name === p)) setPart(p);
    const c = sp.get('city') || '';
    if (CITIES.includes(c)) setCity(c);
    const n = sp.get('note') || '';
    if (n) setNote(n.slice(0, 100));
  }, []);

  useEffect(() => {
    if (me && city === null) setCity(me.user.city || '');
  }, [me, city]);

  const models = useMemo(() => BRANDS.find((b) => b.name === brand)?.models ?? [], [brand]);
  const needCustomModel = brand === OTHER_BRAND || model === OTHER_MODEL;
  const finalModel = needCustomModel ? customModel.trim() : model;

  async function submit() {
    const missing = !brand ? 'бренд' : finalModel.length < 2 ? 'модель' : !part ? 'деталь' : null;
    if (missing) {
      haptic('error');
      return alertMsg(t(`Укажите ${missing}`));
    }
    if (uploading > 0) return alertMsg(t('Дождитесь загрузки фото'));
    setBusy(true);
    try {
      const { id, notified } = await api<{ id: string; notified?: number }>('/api/wanted', {
        body: {
          brand,
          model: needCustomModel ? OTHER_MODEL : model,
          customModel,
          part,
          quality,
          budget: budgetStr.replace(/\s/g, '') || null,
          city: city || '',
          note,
          photos,
        },
      });
      haptic('success');
      if (notified) alertMsg(t('Запрос отправлен продавцам, у которых есть такая деталь: {n}. Бот сообщит о каждом предложении.', { n: notified }));
      router.replace(`/wanted/${id}`);
    } catch (e) {
      haptic('error');
      alertMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page>
      <h1>{t('Ищу запчасть')}</h1>
      <p className="muted small">{t('Опишите, что нужно. Запрос сразу получат продавцы, у которых есть такая деталь, и он появится в разделе «Ищут». Бот сообщит о каждом предложении. Бесплатно, запрос живёт 3 дня.')}</p>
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
        <div className="label">{t('Качество (необязательно)')}</div>
        <Chips options={QUALITIES} value={quality} onChange={setQuality} />
        <div className="field">
          <div className="label">{t('Бюджет до, ₸ (необязательно)')}</div>
          <input
            className="input"
            inputMode="numeric"
            placeholder="30 000"
            value={budgetStr}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
              setBudgetStr(digits ? Number(digits).toLocaleString('ru-RU') : '');
            }}
          />
          <PriceHint model={finalModel} part={part} />
        </div>
        <div className="field">
          <div className="label">{t('Город')}</div>
          <select className="input" value={city ?? ''} onChange={(e) => setCity(e.target.value)}>
            <option value="">{t('Весь Казахстан (могут отправить)')}</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>{t(c)}</option>
            ))}
          </select>
        </div>
        <div className="label">{t('Комментарий (необязательно)')}</div>
        <textarea
          className="input"
          rows={3}
          maxLength={300}
          placeholder={t('Например: нужен с True Tone, срочно, заберу сегодня')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <div className="card">
        <div className="label">{t('Фото (необязательно, до 3) — например, маркировка детали')}</div>
        <PhotoPicker photos={photos} setPhotos={setPhotos} max={3} uploading={uploading} setUploading={setUploading} />
      </div>

      <button className="btn accent" disabled={busy || !me || me.user.under_review} onClick={submit}>
        {busy ? t('Публикуем…') : t('Разместить запрос')}
      </button>
    </Page>
  );
}
