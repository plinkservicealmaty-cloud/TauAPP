'use client';

import { useEffect, useRef, useState } from 'react';
import { CameraIcon, MegaphoneIcon, PaperPlaneTiltIcon, StopIcon, TrashIcon } from '@phosphor-icons/react';
import { Ico } from './ui';
import { api, alertMsg, confirmMsg, haptic, compressImage } from '@/lib/client';
import { CITIES } from '@/lib/catalog';

/** Рассылка по боту — вкладка админ-панели (только для админов, текст интерфейса на русском). */
type Segment = 'all' | 'city' | 'no_listings' | 'suppliers' | 'inactive' | 'no_city';
const SEGMENTS: { v: Segment; label: string }[] = [
  { v: 'all', label: 'Все' },
  { v: 'city', label: 'Город' },
  { v: 'no_listings', label: 'Без объявлений' },
  { v: 'suppliers', label: 'Поставщики' },
  { v: 'inactive', label: 'Не заходили 7+ дней' },
  { v: 'no_city', label: 'Без города' },
];
type Batch = { sent: number; blocked: number; failed: number; next: number; done: boolean; retryAfter?: number };
type Progress = { sent: number; blocked: number; failed: number; next: number; done: boolean };

const DRAFT_KEY = 'pp_broadcast_draft';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function AdminBroadcast() {
  const [segment, setSegment] = useState<Segment>('all');
  const [city, setCity] = useState('');
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [button, setButton] = useState(true);
  const [linkText, setLinkText] = useState('📢 Подписаться на канал');
  const [linkUrl, setLinkUrl] = useState('');
  const [count, setCount] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const stopRef = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Черновик переживает закрытие приложения
  useEffect(() => {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (d) {
        setText(d.text || '');
        setPhoto(d.photo || null);
        setButton(d.button !== false);
        if (d.linkText) setLinkText(d.linkText);
        setLinkUrl(d.linkUrl || '');
      }
    } catch {
      /* нет черновика */
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, photo, button, linkText, linkUrl }));
    } catch {
      /* приватный режим */
    }
  }, [text, photo, button, linkText, linkUrl]);

  // Сколько человек получит
  useEffect(() => {
    setProgress(null); // другая аудитория — прошлую рассылку не продолжаем
    if (segment === 'city' && !city) return setCount(null);
    setCount(null);
    const params = new URLSearchParams({ segment, city });
    api<{ count: number }>(`/api/admin/broadcast?${params}`)
      .then((r) => setCount(r.count))
      .catch((e) => alertMsg(e.message));
  }, [segment, city]);

  async function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setUploading(true);
    try {
      const blob = await compressImage(f);
      const form = new FormData();
      form.append('file', blob, 'photo.jpg');
      const { url } = await api<{ url: string }>('/api/upload', { form });
      setPhoto(url);
    } catch (err) {
      alertMsg((err as Error).message);
    } finally {
      setUploading(false);
    }
  }

  const body = (seg: Segment | 'test', after: number) => ({
    segment: seg,
    city,
    text,
    photo,
    button,
    link: linkUrl.trim() ? { text: linkText, url: linkUrl.trim() } : null,
    after,
  });
  const limit = photo ? 1000 : 3800;
  const tooLong = text.trim().length > limit;

  async function test() {
    if (!text.trim()) return alertMsg('Напишите текст рассылки');
    try {
      const r = await api<Batch>('/api/admin/broadcast', { body: body('test', 0) });
      haptic('success');
      alertMsg(r.sent ? 'Тест отправлен вам в бот — проверьте, как выглядит.' : 'Не получилось отправить: откройте бота и нажмите «Старт».');
    } catch (e) {
      alertMsg((e as Error).message);
    }
  }

  async function run(resume = false) {
    if (!text.trim()) return alertMsg('Напишите текст рассылки');
    if (!resume) {
      const who = SEGMENTS.find((s) => s.v === segment)!.label.toLowerCase();
      const ok = await confirmMsg(`Отправить рассылку: ${count ?? '?'} чел. (${segment === 'city' ? city : who})?\n\nОтменить отправленное будет нельзя. Сначала проверьте тестом себе.`);
      if (!ok) return;
    }
    stopRef.current = false;
    setRunning(true);
    let p: Progress = resume && progress ? { ...progress, done: false } : { sent: 0, blocked: 0, failed: 0, next: 0, done: false };
    setProgress(p);
    try {
      while (!p.done && !stopRef.current) {
        const r = await api<Batch>('/api/admin/broadcast', { body: body(segment, p.next) });
        p = { sent: p.sent + r.sent, blocked: p.blocked + r.blocked, failed: p.failed + r.failed, next: r.next, done: r.done };
        setProgress(p);
        if (r.retryAfter) await sleep(r.retryAfter * 1000 + 500);
      }
      if (p.done) {
        haptic('success');
        alertMsg(`Готово! Доставлено: ${p.sent}. Не доставлено: ${p.blocked + p.failed} (заблокировали бота или не запускали его).`);
      }
    } catch (e) {
      alertMsg(`Рассылка остановилась: ${(e as Error).message}\nМожно нажать «Продолжить».`);
    } finally {
      setRunning(false);
    }
  }

  const processed = progress ? progress.sent + progress.blocked + progress.failed : 0;
  const pct = progress && count ? Math.min(100, Math.round((processed / count) * 100)) : 0;
  const canResume = !!progress && !progress.done && !running;

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="card stack">
        <div className="label">Кому</div>
        <div className="chips" style={{ marginBottom: 0 }}>
          {SEGMENTS.map((s) => (
            <button key={s.v} type="button" className={`chip ${segment === s.v ? 'active' : ''}`} disabled={running} onClick={() => setSegment(s.v)}>
              {s.label}
            </button>
          ))}
        </div>
        {segment === 'city' && (
          <select className="input" value={city} disabled={running} onChange={(e) => setCity(e.target.value)}>
            <option value="" disabled>Выберите город</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        )}
        <span className="muted small">
          {segment === 'city' && !city ? 'Выберите город' : count === null ? 'Считаем получателей…' : `Получат: ${count} чел.`} Отписавшиеся и заблокированные не получат.
        </span>
      </div>

      <div className="card stack">
        <div className="label">Сообщение</div>
        <textarea
          className="input"
          rows={7}
          placeholder={'Например:\n**В TauAppAll уже 126 мастеров!** Выставьте деталь, которая лежит без дела — первые 10 публикаций бесплатно.'}
          value={text}
          disabled={running}
          onChange={(e) => setText(e.target.value)}
        />
        <span className={`small ${tooLong ? 'danger-text' : 'muted'}`}>
          {text.trim().length} / {limit} · **текст** — жирный шрифт
        </span>

        {photo ? (
          <div className="row" style={{ alignItems: 'center' }}>
            <img src={photo} alt="" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 12, flex: 'none' }} />
            <button type="button" className="btn small secondary" disabled={running} onClick={() => setPhoto(null)}>
              <Ico icon={TrashIcon} size={16} /> Убрать фото
            </button>
          </div>
        ) : (
          <button type="button" className="btn small secondary" disabled={uploading || running} onClick={() => fileRef.current?.click()}>
            <Ico icon={CameraIcon} size={16} /> {uploading ? 'Загружаем…' : 'Добавить фото (необязательно)'}
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={pickPhoto} />

        <div className="label">Кнопка-ссылка (необязательно) — например, на Telegram-канал</div>
        <input className="input" placeholder="Текст кнопки" maxLength={40} value={linkText} disabled={running} onChange={(e) => setLinkText(e.target.value)} />
        <input className="input" placeholder="https://t.me/ваш_канал" inputMode="url" value={linkUrl} disabled={running} onChange={(e) => setLinkUrl(e.target.value)} />

        <label className="toggle">
          <span>Кнопка «🔧 Открыть TauAppAll»</span>
          <input type="checkbox" checked={button} disabled={running} onChange={(e) => setButton(e.target.checked)} />
        </label>
        <span className="muted small">Под каждым сообщением также будет кнопка «🔕 Отписаться от рассылок».</span>
      </div>

      {progress && (
        <div className="card stack">
          <b>{progress.done ? 'Рассылка завершена' : running ? 'Идёт рассылка…' : 'Рассылка остановлена'}</b>
          <div style={{ height: 8, borderRadius: 4, background: 'var(--field-bg)', overflow: 'hidden' }}>
            <div style={{ width: `${progress.done ? 100 : pct}%`, height: '100%', background: 'var(--accent)', transition: 'width .3s' }} />
          </div>
          <span className="small muted">
            Доставлено: {progress.sent} · Заблокировали бота: {progress.blocked} · Ошибки: {progress.failed}
          </span>
        </div>
      )}

      <button type="button" className="btn secondary" disabled={running || tooLong} onClick={test}>
        <Ico icon={PaperPlaneTiltIcon} size={18} /> Тест — отправить себе
      </button>
      {running ? (
        <button type="button" className="btn secondary" onClick={() => (stopRef.current = true)}>
          <Ico icon={StopIcon} size={18} /> Остановить
        </button>
      ) : canResume ? (
        <button type="button" className="btn" onClick={() => run(true)}>
          <Ico icon={MegaphoneIcon} size={18} /> Продолжить рассылку
        </button>
      ) : (
        <button type="button" className="btn" disabled={tooLong || !text.trim() || !count} onClick={() => run(false)}>
          <Ico icon={MegaphoneIcon} size={18} /> Отправить {count ? `${count} чел.` : ''}
        </button>
      )}
      <p className="small muted" style={{ margin: 0 }}>
        Совет: не чаще 1–2 раз в неделю и только полезное — иначе мастера начнут блокировать бота и перестанут получать уведомления о покупателях.
      </p>
    </div>
  );
}
