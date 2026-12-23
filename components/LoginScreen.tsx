'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleNotchIcon, PaperPlaneTiltIcon } from '@phosphor-icons/react';
import BrandMark from './BrandMark';
import GoogleG from './GoogleG';
import InstallHint from './InstallHint';
import { api, haptic, isIOS, isMobile, isStandalone } from '@/lib/client';
import type { Lang } from '@/lib/i18n';

type TFn = (s: string, vars?: Record<string, string | number>) => string;
type Start = { code: string; link: string; app: string; google?: boolean; at: number };

const POLL_MS = 2500;
const CODE_FRESH_MS = 9 * 60 * 1000; // код живёт 10 минут — берём с запасом

/**
 * Экран входа вне Telegram: «Войти через Telegram» → бот присылает кнопку «✅ Войти» →
 * приложение само узнаёт о подтверждении и получает сессию.
 */
export default function LoginScreen({
  t,
  lang,
  setLang,
  onLogin,
  onCancel,
}: {
  t: TFn;
  lang: Lang;
  setLang: (l: Lang) => void;
  onLogin: (token: string) => void;
  /** Пришли с карточки по ссылке «Поделиться» — можно вернуться к ней без входа */
  onCancel?: () => void;
}) {
  const [start, setStart] = useState<Start | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [iosBrowser, setIosBrowser] = useState(false);
  // Вход по коду доступа — для проверяющих Google Play / App Store (REVIEW_LOGIN_CODE в Vercel)
  const [codeOpen, setCodeOpen] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const done = useRef(false);

  // Код готовим заранее: тогда по нажатию кнопки Telegram открывается сразу (браузеры не любят переходы после ожидания)
  const prepare = useCallback(async () => {
    try {
      const r = await api<Omit<Start, 'at'>>('/api/auth/start', { method: 'POST' });
      const s = { ...r, at: Date.now() };
      setStart(s);
      setErr(null);
      return s;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    }
  }, []);

  const stop = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  const poll = useCallback(
    async (code: string) => {
      if (done.current) return;
      try {
        const r = await api<{ status: 'waiting' | 'expired' | 'ok'; token?: string }>(`/api/auth/poll?code=${encodeURIComponent(code)}`);
        if (r.status === 'ok' && r.token) {
          done.current = true;
          stop();
          haptic('success');
          onLogin(r.token);
        } else if (r.status === 'expired') {
          stop();
          setWaiting(false);
          setStart(null);
          setErr(t('Ссылка для входа устарела. Нажмите «Войти через Telegram» ещё раз.'));
          prepare();
        }
      } catch {
        /* нет сети — попробуем в следующий раз */
      }
    },
    [onLogin, prepare, t],
  );

  useEffect(() => {
    setIosBrowser(isIOS() && !isStandalone());
    prepare();
    return stop;
  }, [prepare]);

  // Вернулись из Telegram — проверяем сразу, не дожидаясь таймера
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && waiting && start) poll(start.code);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [waiting, start, poll]);

  function openTelegram(s: Start) {
    if (isMobile()) window.location.href = s.app;
    else window.open(s.link, '_blank', 'noopener');
    setWaiting(true);
    stop();
    timer.current = setInterval(() => poll(s.code), POLL_MS);
  }

  async function login() {
    haptic();
    setErr(null);
    if (start && Date.now() - start.at < CODE_FRESH_MS) return openTelegram(start);
    // Код устарел или не получен — готовим новый; Telegram откроется по второй кнопке
    await prepare();
  }

  // Вход через Google: сервер готовит ссылку и cookie, браузер уходит на Google и возвращается на /auth/google
  async function loginByGoogle() {
    if (googleBusy) return;
    haptic();
    setGoogleBusy(true);
    setErr(null);
    try {
      const r = await api<{ url: string }>('/api/auth/google/start', { method: 'POST', body: { mode: 'login' } });
      window.location.href = r.url;
    } catch (e) {
      setErr((e as Error).message);
      setGoogleBusy(false);
    }
  }

  async function loginByCode() {
    if (!accessCode.trim() || codeBusy) return;
    setCodeBusy(true);
    setErr(null);
    try {
      const r = await api<{ token: string }>('/api/auth/review', { method: 'POST', body: { code: accessCode.trim() } });
      done.current = true;
      stop();
      onLogin(r.token);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setCodeBusy(false);
    }
  }

  const fresh = start && Date.now() - start.at < CODE_FRESH_MS;

  return (
    <main className="page center-screen login-screen">
      <BrandMark size={88} />
      <h1 className="login-title">TauAppAll</h1>
      <p className="muted" style={{ marginTop: 0 }}>{t('Запчасти для мастеров по ремонту телефонов')}</p>

      {iosBrowser && (
        <>
          <p className="small login-note">{t('Сначала добавьте TauAppAll на экран «Домой», потом войдите уже в приложении — так вход сохранится.')}</p>
          <InstallHint t={t} compact />
        </>
      )}

      <button type="button" className="btn login-btn" onClick={login} disabled={!start && !err}>
        <PaperPlaneTiltIcon size={20} weight="fill" /> {t('Войти через Telegram')}
      </button>

      {start?.google && !(isIOS() && isStandalone()) && (
        <button type="button" className="btn google-btn" onClick={loginByGoogle} disabled={googleBusy}>
          <GoogleG /> {googleBusy ? t('Открываем Google…') : t('Войти через Google')}
        </button>
      )}

      {waiting && start && (
        <div className="card login-wait">
          <div className="inline">
            <CircleNotchIcon size={18} weight="bold" className="spin" /> <b>{t('Ждём подтверждения в Telegram…')}</b>
          </div>
          <p className="small muted" style={{ margin: '6px 0 8px' }}>
            {t('Откроется бот TauAppAll. Нажмите «Старт» и подтвердите вход кнопкой «Войти», затем вернитесь сюда.')}
          </p>
          {fresh && (
            <a className="small link" href={start.link} target="_blank" rel="noopener noreferrer">
              {t('Telegram не открылся? Открыть по ссылке')}
            </a>
          )}
        </div>
      )}

      {err && <p className="small error-text">{err}</p>}

      <p className="small muted login-foot">
        {start?.google
          ? t('Публиковать объявления можно после входа через Telegram — через него вам пишут покупатели.')
          : t('Нужен Telegram: через него вы входите и переписываетесь с продавцами.')}
      </p>

      {onCancel && (
        <button type="button" className="btn ghost" style={{ width: 'auto' }} onClick={onCancel}>
          {t('Назад к объявлению')}
        </button>
      )}

      {codeOpen ? (
        <div className="card login-wait">
          <input
            className="input"
            placeholder={t('Код доступа')}
            value={accessCode}
            autoComplete="off"
            onChange={(e) => setAccessCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loginByCode()}
          />
          <div className="spacer" />
          <button type="button" className="btn secondary" onClick={loginByCode} disabled={codeBusy || !accessCode.trim()}>
            {codeBusy ? t('Проверяем…') : t('Войти по коду')}
          </button>
        </div>
      ) : null}

      <div className="legal-links small">
        <a className="link" href="/privacy">{t('Политика конфиденциальности')}</a>
        {!codeOpen && (
          <button type="button" className="link" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', cursor: 'pointer' }} onClick={() => setCodeOpen(true)}>
            {t('Вход по коду доступа')}
          </button>
        )}
      </div>

      <div className="chips login-lang">
        {(
          [
            ['ru', 'Русский'],
            ['kk', 'Қазақша'],
          ] as const
        ).map(([code, label]) => (
          <button key={code} type="button" className={`chip ${lang === code ? 'active' : ''}`} onClick={() => setLang(code)}>
            {label}
          </button>
        ))}
      </div>
    </main>
  );
}

