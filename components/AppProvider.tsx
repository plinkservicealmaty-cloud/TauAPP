'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { CircleNotchIcon, PaperPlaneTiltIcon, XIcon } from '@phosphor-icons/react';
import { api, tg, inTelegram, getSession, setSession, clearSession, haptic } from '@/lib/client';
import { Lang, translate, setCurrentLang } from '@/lib/i18n';
import LoginScreen from './LoginScreen';
import BrandMark from './BrandMark';
import PwaNotice from './PwaNotice';
import CitySheet from './CitySheet';
import { rememberInstallPrompt } from './InstallHint';

export type Me = {
  user: {
    id: number;
    name: string;
    username: string | null;
    phone_verified: boolean;
    show_phone?: boolean;
    display_name?: string | null;
    tg_name?: string;
    avatar?: string | null;
    seen_notices?: string[];
    phone_hint?: string | null;
    city: string | null;
    verified: boolean;
    under_review: boolean;
    free_left: number;
    created_at: string;
    /** Привязанный Google (почта частично скрыта) и вошёл ли мастер только через Google (без Telegram) */
    google?: string | null;
    web_user?: boolean;
    /** Не присылать заявки «Ищу запчасть» (supabase/growth.sql) */
    wanted_off?: boolean;
  };
  isAdmin: boolean;
  /** Чаты с непрочитанным — значок на вкладке «Чаты» (supabase/chats.sql) */
  unread_chats?: number;
  google_enabled?: boolean;
  bot?: string | null;
  channel?: string | null;
  verification?: { status: 'pending' | 'approved' | 'rejected'; reject_reason: string | null } | null;
  stats: { active: number; total: number; views: number; contacts: number };
  supplier: { id: string; status: 'pending' | 'approved' | 'rejected' | 'blocked'; company: string } | null;
};

/** tg — внутри Telegram; web — браузер или приложение на экране телефона (PWA). */
export type Mode = 'tg' | 'web';
/** Оформление: auto — как в Telegram (вне Telegram — как в телефоне), или всегда светлое / тёмное. */
export type ThemePref = 'auto' | 'light' | 'dark';

type TFn = (s: string, vars?: Record<string, string | number>) => string;
type Ctx = {
  me: Me | null;
  error: string | null;
  reload: () => Promise<void>;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: TFn;
  mode: Mode | null;
  logout: () => void;
  /** «Назад»: по истории внутри приложения, а если экран открыт сразу (из сообщения бота) — на понятный родительский экран. */
  goBack: () => void;
  /** Экран может подсказать, куда вести «Назад», если истории нет (например, своё объявление → Кабинет). */
  setBackTarget: (path: string | null) => void;
  /** Гость: открыл ссылку «Поделиться» в браузере и не вошёл — видит только фото, цену и город. */
  guest: boolean;
  /** Окно «Зарегистрируйтесь»; после входа вернём на returnTo. */
  requestLogin: (returnTo?: string) => void;
  /** Выбор оформления и то, что сейчас на экране */
  theme: ThemePref;
  setTheme: (p: ThemePref) => void;
  scheme: 'light' | 'dark';
};
const AppCtx = createContext<Ctx>({
  me: null,
  error: null,
  reload: async () => {},
  lang: 'ru',
  setLang: () => {},
  t: (s, v) => translate('ru', s, v),
  mode: null,
  logout: () => {},
  goBack: () => {},
  setBackTarget: () => {},
  guest: false,
  requestLogin: () => {},
  theme: 'auto',
  setTheme: () => {},
  scheme: 'dark',
});
export const useApp = () => useContext(AppCtx);
/** Перевод интерфейса: const { t, lang, setLang } = useT(); t('Поиск') */
export const useT = () => {
  const { t, lang, setLang } = useContext(AppCtx);
  return { t, lang, setLang };
};

const LANG_KEY = 'pp_lang';
const THEME_KEY = 'pp_theme'; // читает и скрипт в app/layout.tsx — до первой отрисовки

/** Главные вкладки — на них нет кнопки «Назад». */
export const ROOT_TABS = ['/', '/outsource', '/repair', '/suppliers', '/new', '/chats', '/me', '/supplier'];

/** Куда вести «Назад», если экран открыт сразу (по кнопке в сообщении бота) и истории внутри приложения нет. */
function parentOf(path: string): string {
  if (path.startsWith('/supplier/product/')) return '/supplier';
  if (path.startsWith('/supplier/apply')) return '/suppliers';
  if (path.startsWith('/suppliers/') || path.startsWith('/product/')) return '/suppliers';
  if (path.startsWith('/admin') || path.startsWith('/me/') || path.startsWith('/verify')) return '/me';
  if (path.startsWith('/service/')) return '/outsource';
  if (path.startsWith('/wanted/')) return '/wanted';
  if (path === '/privacy' || path === '/delete-account') return '/me/profile';
  return '/';
}

/** ?back=/me в ссылке из бота. Только внутренние пути — чтобы ссылка не увела на чужой сайт. */
function backParam(): string | null {
  const b = new URLSearchParams(window.location.search).get('back');
  return b && /^\/(?!\/)[A-Za-z0-9/_\-?=&]*$/.test(b) ? b : null;
}

/** Локальная разработка с ALLOW_DEV_LOGIN — без экрана входа. */
const isLocalDev = () => typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);

/** Страницы, которые открываются без входа: ссылки «Поделиться» /p/<вид>/<id>, политика и удаление аккаунта (нужны Google Play). */
const isPublicPath = (path: string | null) =>
  !!path && (path.startsWith('/p/') || path === '/privacy' || path === '/delete-account' || path === '/auth/google');
/** Куда вернуть после входа (сохраняем до перехода в Telegram — вкладка браузера может перезагрузиться). */
const AFTER_LOGIN_KEY = 'pp_after_login';

export default function AppProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLangState] = useState<Lang>('ru');
  const [mode, setMode] = useState<Mode | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false); // гость нажал «Зарегистрироваться»
  const [askOpen, setAskOpen] = useState(false); // окно «Зарегистрируйтесь, чтобы написать»
  const [theme, setThemeState] = useState<ThemePref>(() => {
    try {
      const s = typeof window !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
      return s === 'light' || s === 'dark' ? s : 'auto';
    } catch {
      return 'auto';
    }
  });
  const [scheme, setScheme] = useState<'light' | 'dark'>('dark');
  const pathname = usePathname();

  const setTheme = useCallback((p: ThemePref) => {
    setThemeState(p);
    try {
      if (p === 'auto') localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, p);
    } catch {
      /* приватный режим — выбор действует до закрытия */
    }
  }, []);
  const router = useRouter();

  const applyLang = useCallback((l: Lang) => {
    setCurrentLang(l);
    setLangState(l);
    document.documentElement.lang = l;
  }, []);

  const setLang = useCallback(
    (l: Lang) => {
      applyLang(l);
      try {
        localStorage.setItem(LANG_KEY, l);
      } catch {
        /* приватный режим */
      }
    },
    [applyLang],
  );

  const t = useCallback<TFn>((s, v) => translate(lang, s, v), [lang]);

  // Язык: сохранённый выбор → язык Telegram / телефона (kk) → русский
  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(LANG_KEY);
    } catch {
      /* приватный режим */
    }
    const deviceLang = tg()?.initDataUnsafe?.user?.language_code || navigator.language || '';
    applyLang(saved === 'kk' || saved === 'ru' ? saved : deviceLang.toLowerCase().startsWith('kk') ? 'kk' : 'ru');
  }, [applyLang]);

  const reload = useCallback(async () => {
    // Вне Telegram без сессии — сразу экран входа
    if (!inTelegram() && !getSession() && !isLocalDev()) {
      setNeedLogin(true);
      return;
    }
    try {
      setMe(await api<Me>('/api/me'));
      setError(null);
      setNeedLogin(false);
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 401 && !inTelegram()) {
        clearSession();
        setMe(null);
        setNeedLogin(true);
      } else setError(err.message);
    }
  }, []);

  const onLogin = useCallback((token: string) => {
    setSession(token);
    // Пришли по ссылке «Поделиться» — возвращаем на ту же карточку (уже полную)
    let next = '/';
    try {
      const r = localStorage.getItem(AFTER_LOGIN_KEY);
      localStorage.removeItem(AFTER_LOGIN_KEY);
      if (r && /^\/(?!\/)[A-Za-z0-9/_\-?=&]*$/.test(r)) next = r;
    } catch {
      /* приватный режим */
    }
    // Полная перезагрузка: все экраны заново загрузят данные уже под пользователем
    window.location.replace(next);
  }, []);

  const requestLogin = useCallback((returnTo?: string) => {
    try {
      if (returnTo) localStorage.setItem(AFTER_LOGIN_KEY, returnTo);
    } catch {
      /* приватный режим */
    }
    haptic();
    setAskOpen(true);
  }, []);

  const cancelLogin = useCallback(() => {
    setLoginOpen(false);
    try {
      localStorage.removeItem(AFTER_LOGIN_KEY);
    } catch {
      /* приватный режим */
    }
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setMe(null);
    setNeedLogin(true);
    router.replace('/');
  }, [router]);

  // Где запущены: Telegram или браузер / экран «Домой»
  useEffect(() => {
    const m: Mode = inTelegram() ? 'tg' : 'web';
    setMode(m);
    document.documentElement.setAttribute('data-mode', m);
    const w = tg();
    if (m === 'tg') {
      try {
        w?.ready();
        w?.expand();
        w?.disableVerticalSwipes?.();
      } catch {
        /* ignore */
      }
    }
    reload();

    if (m === 'web') {
      // Офлайн-страница и быстрый запуск с экрана телефона
      if ('serviceWorker' in navigator && !isLocalDev()) navigator.serviceWorker.register('/sw.js').catch(() => {});
      // Вернулись в приложение (например, после подтверждения телефона в боте) — обновим профиль
      const onVisible = () => {
        if (document.visibilityState === 'visible' && getSession()) reload();
      };
      document.addEventListener('visibilitychange', onVisible);
      window.addEventListener('beforeinstallprompt', rememberInstallPrompt);
      return () => {
        document.removeEventListener('visibilitychange', onVisible);
        window.removeEventListener('beforeinstallprompt', rememberInstallPrompt);
      };
    }
  }, [reload]);

  // Тема оформления: выбор в «Мой профиль» → «Оформление». «Как в Telegram» — по теме Telegram,
  // в браузере — по теме телефона; «Светлая» / «Тёмная» — всегда так, на этом устройстве.
  useEffect(() => {
    const w = inTelegram() ? tg() : null;
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const auto: 'light' | 'dark' = (w ? w.colorScheme === 'dark' : media?.matches) ? 'dark' : 'light';
      const scheme: 'light' | 'dark' = theme === 'auto' ? auto : theme;
      setScheme(scheme);
      document.documentElement.setAttribute('data-theme', scheme);
      const color = scheme === 'dark' ? '#0f1115' : '#f4f5f7';
      // Цвет строки состояния в браузере / приложении на экране телефона
      document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', color));
      try {
        w?.setHeaderColor?.(color);
        w?.setBackgroundColor?.(color);
        w?.setBottomBarColor?.(color);
      } catch {
        /* старые версии Telegram */
      }
    };
    apply();
    if (w) {
      w.onEvent?.('themeChanged', apply);
      return () => w.offEvent?.('themeChanged', apply);
    }
    media?.addEventListener?.('change', apply);
    return () => media?.removeEventListener?.('change', apply);
  }, [theme]);

  // История экранов внутри приложения. Если мастер открыл объявление прямо из сообщения бота,
  // истории нет — и router.back() закрыл бы мини-апп. Поэтому считаем экраны сами.
  const stack = useRef<string[]>([]);
  const replacing = useRef(false);
  const backTarget = useRef<string | null>(null);
  useEffect(() => {
    const s = stack.current;
    if (replacing.current && s.length) {
      replacing.current = false;
      s[s.length - 1] = pathname;
    } else if (!s.length) s.push(pathname);
    else if (s[s.length - 1] === pathname) return;
    else if (s.length >= 2 && s[s.length - 2] === pathname) s.pop();
    else s.push(pathname);
  }, [pathname]);

  const setBackTarget = useCallback((path: string | null) => {
    backTarget.current = path;
  }, []);

  const goBack = useCallback(() => {
    if (stack.current.length > 1) return router.back();
    const target = backParam() || backTarget.current || parentOf(pathname);
    replacing.current = true;
    router.replace(target);
  }, [pathname, router]);

  // Системная кнопка «Назад» Telegram (вне Telegram — своя кнопка в Page)
  useEffect(() => {
    const back = inTelegram() ? tg()?.BackButton : null;
    if (!back) return;
    if (ROOT_TABS.includes(pathname)) back.hide();
    else back.show();
    back.onClick(goBack);
    return () => back.offClick(goBack);
  }, [pathname, goBack]);

  // Ссылку «Поделиться» открыли в браузере без входа — показываем карточку в режиме гостя
  const publicPage = isPublicPath(pathname);
  const guest = needLogin && publicPage && !loginOpen;

  let content: ReactNode;
  if (mode === null) {
    // Первые миллисекунды: ещё не знаем, Telegram это или браузер
    content = (
      <main className="page center-screen">
        <CircleNotchIcon size={28} weight="bold" className="spin muted" />
      </main>
    );
  } else if (needLogin && !guest) {
    content = <LoginScreen t={t} lang={lang} setLang={setLang} onLogin={onLogin} onCancel={publicPage ? cancelLogin : undefined} />;
  } else {
    content = children;
  }

  return (
    <AppCtx.Provider value={{ me, error, reload, lang, setLang, t, mode, logout, goBack, setBackTarget, guest, requestLogin, theme, setTheme, scheme }}>
      {mode === 'web' && <div className="status-shield" aria-hidden="true" />}
      {content}
      {/* Одноразовое окно в Telegram: «приложение можно установить на телефон» */}
      {mode === 'tg' && !needLogin && <PwaNotice me={me} t={t} />}
      {/* Город при первом входе — если в профиле его нет */}
      {mode !== null && !needLogin && !publicPage && <CitySheet me={me} t={t} onSaved={reload} />}
      {/* Гость нажал «Написать»: просим зарегистрироваться */}
      {askOpen && (
        <div className="sheet-backdrop" onClick={() => setAskOpen(false)}>
          <div className="sheet register-sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="sheet-close" aria-label={t('Закрыть')} onClick={() => setAskOpen(false)}>
              <XIcon size={18} weight="bold" />
            </button>
            <BrandMark size={64} />
            <h2>{t('Зарегистрируйтесь, чтобы написать')}</h2>
            <p className="muted small">
              {t('Вход через Telegram — бесплатно и займёт минуту. После регистрации вы увидите имя продавца, название сервиса, описание и сможете ему написать.')}
            </p>
            <button
              type="button"
              className="btn login-btn"
              onClick={() => {
                setAskOpen(false);
                setLoginOpen(true);
              }}
            >
              <PaperPlaneTiltIcon size={20} weight="fill" /> {t('Зарегистрироваться через Telegram')}
            </button>
            <button type="button" className="btn ghost" onClick={() => setAskOpen(false)}>
              {t('Не сейчас')}
            </button>
          </div>
        </div>
      )}
    </AppCtx.Provider>
  );
}
