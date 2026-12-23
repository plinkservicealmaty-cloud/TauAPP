'use client';

/* eslint-disable @typescript-eslint/no-explicit-any */
import { tr, currentLang } from './i18n';

export function tg(): any {
  if (typeof window === 'undefined') return undefined;
  const w = (window as any).Telegram?.WebApp;
  return w && w.initData !== undefined ? w : undefined;
}

/** Открыто внутри Telegram (есть подписанные данные пользователя). Иначе — браузер / приложение на экране телефона. */
export const inTelegram = () => !!tg()?.initData;

// ---------- Сессия вне Telegram ----------
const SESSION_KEY = 'pp_session';
export function getSession(): string {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}
export function setSession(token: string) {
  try {
    localStorage.setItem(SESSION_KEY, token);
  } catch {
    /* приватный режим */
  }
}
export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* приватный режим */
  }
}

// ---------- Устройство ----------
export const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
export const isMobile = () => typeof navigator !== 'undefined' && (isIOS() || /Android/i.test(navigator.userAgent));
/** Запущено как приложение с экрана «Домой» (без адресной строки браузера). */
export const isStandalone = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true);

export async function api<T = any>(
  path: string,
  opts: { method?: string; body?: unknown; form?: FormData } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  const initData = tg()?.initData;
  if (initData) headers['x-init-data'] = initData;
  else {
    const s = getSession();
    if (s) headers.authorization = `Bearer ${s}`;
  }
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(path, { method: opts.method || (body ? 'POST' : 'GET'), headers, body, cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Ответ не от нашего сервера (нет JSON с текстом ошибки) — показываем ещё и адрес запроса, чтобы найти, где сбой
    const where = path.split('?')[0].replace(/^\/api\//, '');
    const err = new Error(json.error ? tr(json.error) : `${tr('Ошибка сервера')} (${res.status} · ${where})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return json as T;
}

export function alertMsg(text: string) {
  const w = tg();
  if (w?.showAlert && w.platform !== 'unknown') w.showAlert(text);
  else window.alert(text);
}

export function confirmMsg(text: string): Promise<boolean> {
  const w = tg();
  if (w?.showConfirm && w.platform !== 'unknown') return new Promise((r) => w.showConfirm(text, (ok: boolean) => r(ok)));
  return Promise.resolve(window.confirm(text));
}

export function haptic(type: 'success' | 'error' | 'light' = 'light') {
  const h = inTelegram() ? tg()?.HapticFeedback : null;
  if (!h) return;
  try {
    if (type === 'light') h.impactOccurred('light');
    else h.notificationOccurred(type);
  } catch {
    /* старые версии Telegram */
  }
}

/** https://t.me/… → tg://… — на телефоне сразу открывает приложение Telegram, а не страницу в браузере. */
export function tmeToApp(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.hostname !== 't.me') return null;
  const q = (params: [string, string][]) => params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts[0] === 'share' && parts[1] === 'url') return `tg://msg_url?${q([...u.searchParams.entries()])}`;
  if (parts.length === 1 && /^[A-Za-z0-9_]{4,32}$/.test(parts[0])) {
    return `tg://resolve?${q([['domain', parts[0]], ...u.searchParams.entries()])}`;
  }
  return null;
}

export function openLink(url: string) {
  const w = tg();
  if (inTelegram()) {
    if (url.startsWith('https://t.me/') && w?.openTelegramLink) w.openTelegramLink(url);
    else if (w?.openLink) w.openLink(url);
    else window.open(url, '_blank');
    return;
  }
  // Браузер / приложение на экране телефона
  const app = isMobile() ? tmeToApp(url) : null;
  if (app) window.location.href = app;
  else window.open(url, '_blank', 'noopener');
}

export const price = (n: number) => `${Number(n).toLocaleString('ru-RU')} ₸`;

export function ago(iso: string) {
  const kk = currentLang() === 'kk';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} ${kk ? 'мин бұрын' : 'мин назад'}`;
  if (s < 86400) return `${Math.round(s / 3600)} ${kk ? 'сағ бұрын' : 'ч назад'}`;
  const d = Math.round(s / 86400);
  if (d < 30) return `${d} ${kk ? 'күн бұрын' : 'дн назад'}`;
  return new Date(iso).toLocaleDateString(kk ? 'kk-KZ' : 'ru-RU');
}

export function sinceText(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString(currentLang() === 'kk' ? 'kk-KZ' : 'ru-RU', { month: 'long', year: 'numeric' });
}

/** Сжимает фото на телефоне перед загрузкой (до 1280px, JPEG). */
export async function compressImage(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    return blob || file;
  } catch {
    return file;
  }
}
