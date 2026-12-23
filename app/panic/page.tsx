'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import { CameraIcon, CheckCircleIcon, FileArrowUpIcon, GiftIcon, ShoppingCartIcon, StethoscopeIcon, WarningIcon, WrenchIcon, XCircleIcon, ChatCircleIcon } from '@phosphor-icons/react';
import { Page, Loader, Ico, AppIcon } from '@/components/ui';
import { useApp, useT } from '@/components/AppProvider';
import { api, alertMsg, haptic, ago, price, openLink, compressImage } from '@/lib/client';

type Offer = { id: string; title: string; price: number; company: string; city: string; inStock: boolean };
type Result = {
  reportId: number | null;
  model: string | null;
  product: string | null;
  ios: string | null;
  recognized: boolean;
  text: string;
  findings: { cause: string; reasons: string[]; steps: string[] }[];
  parts: string[];
  solder: 'yes' | 'maybe' | 'no';
  offers: Offer[];
  links: { search: string | null; wanted: string | null; masters: string | null };
  tokens: { balance: number | null; used: boolean; line: string } | null;
  consult: boolean;
  photo?: { modelBy: string | null; readable: string; note: string };
  unknownHint: string | null;
};
type Report = { id: number; model: string | null; ios: string | null; codes: string[]; recognized: boolean; fixes: string[]; feedback: number | null; note: string | null; source: string; created_at: string };
type Info = { allowed: boolean; admin: boolean; photo: boolean; consult: boolean; limit: number; tokens: number | null; refTokens: number; reports: Report[] };

/** Разбор panic-full в приложении: загрузите файл или фото — ответ как в боте, плюс кнопки «Искать», «Ищу», мастера по платам. */
export default function PanicPage() {
  const { t } = useT();
  const { me } = useApp();
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<'file' | 'photo' | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [fb, setFb] = useState<{ good: boolean | null; note: string; sent: boolean }>({ good: null, note: '', sent: false });
  const fileRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      setInfo(await api<Info>('/api/panic'));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function upload(kind: 'file' | 'photo', e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBusy(kind);
    setResult(null);
    setFb({ good: null, note: '', sent: false });
    try {
      const form = new FormData();
      if (kind === 'photo') {
        // Сжимаем до 1280 px — ИИ читает текст и на такой картинке, а грузится быстрее
        const blob = await compressImage(f);
        form.append('file', blob, 'panic.jpg');
      } else form.append('file', f, f.name || 'panic-full.ips');
      const r = await api<Result>('/api/panic', { form });
      haptic('success');
      setResult(r);
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      load();
    } catch (er) {
      haptic('error');
      alertMsg((er as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function feedback(good: boolean) {
    if (!result?.reportId) return;
    try {
      await api('/api/panic', { method: 'PATCH', body: { id: result.reportId, good } });
      haptic('success');
      setFb((s) => ({ ...s, good }));
    } catch (er) {
      alertMsg((er as Error).message);
    }
  }
  async function sendNote() {
    if (!result?.reportId || !fb.note.trim()) return;
    try {
      await api('/api/panic', { method: 'PATCH', body: { id: result.reportId, note: fb.note } });
      haptic('success');
      setFb((s) => ({ ...s, sent: true }));
      load();
    } catch (er) {
      alertMsg((er as Error).message);
    }
  }
  async function invite() {
    try {
      const r = await api<{ invite: string | null }>('/api/panic', { method: 'PATCH', body: { id: result?.reportId ?? 0, invite: true } });
      if (!r.invite) return alertMsg(t('Не получилось сделать ссылку-приглашение. Попробуйте позже.'));
      if (navigator.share) await navigator.share({ text: r.invite }).catch(() => {});
      else {
        await navigator.clipboard?.writeText(r.invite).catch(() => {});
        alertMsg(t('Текст приглашения скопирован — отправьте его коллеге.'));
      }
    } catch (er) {
      alertMsg((er as Error).message);
    }
  }

  const botLink = me?.bot ? `https://t.me/${me.bot}` : null;

  return (
    <Page>
      <h1>{t('Разбор panic-full')}</h1>
      {err && <p className="muted">{err}</p>}
      {!info && !err && <Loader />}
      {info && !info.allowed && (
        <div className="card">
          <p className="muted">{t('Разбор panic-full пока недоступен. Скоро включим для всех.')}</p>
        </div>
      )}
      {info && info.allowed && (
        <>
          <div className="card stack">
            <div className="banner">
              <AppIcon icon={StethoscopeIcon} tone="tint" />
              <div className="banner-text">
                <b>{t('Загрузите файл — узнаете, что менять')}</b>
                <span className="muted small">
                  {info.tokens !== null
                    ? t('Токенов: {n}. 1 токен — за разбор, где ошибка найдена; не нашли — бесплатно.', { n: info.tokens })
                    : t('До {n} разборов в сутки.', { n: info.limit })}
                </span>
              </div>
            </div>
            <input ref={fileRef} type="file" accept=".ips,.txt,.json,text/plain,application/json" hidden onChange={(e) => upload('file', e)} />
            <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => upload('photo', e)} />
            <button className="btn accent" disabled={!!busy} onClick={() => fileRef.current?.click()}>
              <Ico icon={FileArrowUpIcon} size={18} /> {busy === 'file' ? t('Разбираем…') : t('Выбрать файл panic-full')}
            </button>
            {info.photo && (
              <button className="btn secondary" disabled={!!busy} onClick={() => photoRef.current?.click()}>
                <Ico icon={CameraIcon} size={18} /> {busy === 'photo' ? t('Читаем фото, до 20 секунд…') : t('Фото или скриншот экрана')}
              </button>
            )}
            <details>
              <summary className="muted small" style={{ cursor: 'pointer' }}>{t('Где взять файл на iPhone')}</summary>
              <p className="muted small" style={{ marginTop: 8 }}>
                {t('Настройки → Конфиденциальность и безопасность → Аналитика и улучшения → Данные аналитики → файл panic-full-… (самый свежий) → «Поделиться» → «Сохранить в Файлы». Потом выберите его здесь.')}
                {botLink && (
                  <>
                    {' '}
                    {t('Проще из Telegram: отправьте файл боту')}{' '}
                    <a href={botLink} onClick={(e) => { e.preventDefault(); openLink(botLink); }} style={{ color: 'var(--link)' }}>@{me?.bot}</a>.
                  </>
                )}
              </p>
            </details>
          </div>

          {result && (
            <div ref={resultRef} className="card stack" style={{ marginTop: 12 }}>
              <div>
                <div className="label">{t('Результат')}</div>
                <h2 style={{ margin: 0 }}>{result.model ?? (result.product ? `${result.product} — ${t('пока нет в базе')}` : t('Модель не определена'))}</h2>
                {result.ios && <div className="muted small">{result.ios}</div>}
              </div>
              {result.photo?.note && (
                <div className="price-hint-search"><Ico icon={WarningIcon} size={16} /> <span className="small">{result.photo.note}</span></div>
              )}
              {result.findings.length > 0 && (
                <div className="stack">
                  {result.findings.map((f, i) => (
                    <div key={i} className="card" style={{ background: 'var(--field-bg)' }}>
                      <div style={{ fontWeight: 700, marginBottom: 6 }}>❗ {f.cause}</div>
                      {f.reasons.length > 0 && (
                        <>
                          <div className="muted small">{t('Возможные причины:')}</div>
                          <ul className="small" style={{ margin: '4px 0 8px 18px', padding: 0 }}>{f.reasons.map((r, j) => <li key={j}>{r}</li>)}</ul>
                        </>
                      )}
                      {f.steps.length > 0 && (
                        <>
                          <div className="muted small">{t('Что делать:')}</div>
                          <ol className="small" style={{ margin: '4px 0 0 18px', padding: 0 }}>{f.steps.map((s, j) => <li key={j}>{s}</li>)}</ol>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {result.unknownHint && <p className="small warn">{result.unknownHint}</p>}
              {result.recognized && result.parts.length > 0 && (
                <div>
                  <Ico icon={WrenchIcon} size={16} /> <b>{t('Что менять:')}</b> {result.parts.join(', ')}
                  {result.solder === 'yes' && <div className="warn small" style={{ marginTop: 4 }}>⚠️ {t('Нужна пайка — ремонт платы')}</div>}
                  {result.solder === 'maybe' && <div className="warn small" style={{ marginTop: 4 }}>⚠️ {t('Возможна пайка — если замена деталей не помогла')}</div>}
                </div>
              )}
              {result.offers.length > 0 && (
                <div>
                  <div className="label"><Ico icon={ShoppingCartIcon} size={14} /> {t('Есть у поставщиков TauAppAll')}</div>
                  <div className="btn-list">
                    {result.offers.slice(0, 4).map((o) => (
                      <Link key={o.id} href={`/product/${o.id}`} className="btn secondary" style={{ justifyContent: 'space-between' }} onClick={() => haptic()}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}>{o.title}<br /><span className="muted small">{o.company}, {o.city}{o.inStock ? '' : ` · ${t('под заказ')}`}</span></span>
                        <b style={{ flex: 'none', color: 'var(--price)' }}>{price(o.price)}</b>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
              {result.offers.length === 0 && result.parts.length > 0 && (
                <p className="muted small">{t('У поставщиков TauAppAll этой детали пока нет — нажмите «Ищу запчасть», продавцы пришлют цены.')}</p>
              )}
              <div className="btn-list">
                {result.links.search && <Link href={result.links.search} className="btn" onClick={() => haptic()}>🔎 {t('Искать в TauAppAll')}</Link>}
                {result.links.wanted && <Link href={result.links.wanted} className="btn secondary" onClick={() => haptic()}>📣 {t('Ищу запчасть')}</Link>}
                {result.links.masters && <Link href={result.links.masters} className="btn secondary" onClick={() => haptic()}>🛠 {t('Мастера по ремонту плат')}</Link>}
                {result.consult && botLink && (
                  <button className="btn secondary" onClick={() => openLink(botLink)}>
                    <Ico icon={ChatCircleIcon} size={18} /> {t('Консультация специалиста — в боте')}
                  </button>
                )}
              </div>
              {result.reportId && (
                <div className="card" style={{ background: 'var(--field-bg)' }}>
                  <div className="label">{t('Разбор верный?')}</div>
                  <div className="row">
                    <button className={`btn small ${fb.good === true ? 'accent' : 'secondary'}`} onClick={() => feedback(true)}><Ico icon={CheckCircleIcon} size={16} /> {t('Верно')}</button>
                    <button className={`btn small ${fb.good === false ? 'danger' : 'secondary'}`} onClick={() => feedback(false)}><Ico icon={XCircleIcon} size={16} /> {t('Не то')}</button>
                  </div>
                  {fb.good !== null && !fb.sent && (
                    <div style={{ marginTop: 10 }}>
                      <input className="input" placeholder={t('Что заменили в итоге? Например: поменял нижний шлейф')} value={fb.note} onChange={(e) => setFb((s) => ({ ...s, note: e.target.value.slice(0, 300) }))} />
                      <button className="btn secondary small" onClick={sendNote} disabled={!fb.note.trim()}>{t('Отправить')}</button>
                    </div>
                  )}
                  {fb.sent && <p className="muted small" style={{ marginTop: 8 }}>🙏 {t('Спасибо! Записали — по таким ответам специалист уточняет базу.')}</p>}
                </div>
              )}
              {result.tokens && (
                <div className="muted small">
                  🪙 {result.tokens.line}
                  <button type="button" className="btn ghost small" style={{ width: 'auto', display: 'inline-flex', marginLeft: 6, padding: '2px 8px' }} onClick={invite}>
                    <Ico icon={GiftIcon} size={14} /> +{info.refTokens} {t('за коллегу')}
                  </button>
                </div>
              )}
              <p className="muted small" style={{ margin: 0 }}>{t('Подсказка по базе мастеров, не гарантия. Проверьте деталь перед заменой.')}</p>
            </div>
          )}

          {info.reports.length > 0 && (
            <>
              <div className="section-title">{t('Мои разборы')}</div>
              <div className="stack">
                {info.reports.map((r) => (
                  <div key={r.id} className="card">
                    <div className="row" style={{ alignItems: 'baseline' }}>
                      <b>№{r.id} · {r.model ?? t('модель?')}</b>
                      <span className="muted small" style={{ flex: 'none' }}>{ago(r.created_at)}{r.source === 'app' ? '' : ` · ${t('бот')}`}</span>
                    </div>
                    <div className="small" style={{ marginTop: 4 }}>
                      {r.recognized ? r.fixes.join('; ') : <span className="muted">{t('не распознано')}</span>}
                    </div>
                    {r.codes.length > 0 && <div className="muted small">{r.codes.join(', ')}</div>}
                    {(r.feedback || r.note) && (
                      <div className="muted small" style={{ marginTop: 4 }}>
                        {r.feedback === 1 ? '✅' : r.feedback === -1 ? '❌' : ''} {r.note ? `«${r.note}»` : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </Page>
  );
}
