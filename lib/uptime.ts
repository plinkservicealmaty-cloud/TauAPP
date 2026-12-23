import tls from 'node:tls';
import { db, env, esc, notifyAdmins } from './server';

/**
 * Проверка сайта tauappall.kz (сервер в Казахстане перед Vercel).
 * /api/health/kz каждые 5 минут вызывает внешний планировщик (cron-job.org) — напрямую на адрес Vercel,
 * чтобы проверка работала, даже когда казахстанский сервер лежит. Плюс раз в день — из /api/cron/daily.
 * Две неудачи подряд → админам «🔴 не открывается»; пока лежит — напоминание раз в 2 часа; поднялся → «🟢 снова работает».
 * Состояние — в app_state (supabase/growth.sql).
 */

const KEY = 'uptime_kz';
const MIN_GAP_MS = 50_000; // чаще раза в ~минуту не проверяем (защита от лишних вызовов)
const REMIND_MS = 2 * 3600_000;
const FAILS_TO_ALERT = 2;

type State = { status: 'up' | 'down'; fails: number; since: string | null; lastCheck: string | null; lastAlert: string | null; lastError: string | null };
const EMPTY: State = { status: 'up', fails: 0, since: null, lastCheck: null, lastAlert: null, lastError: null };

/** Адрес, который проверяем: APP_URL, если это не сам Vercel. */
export function siteToCheck(): string | null {
  const app = env.appUrl();
  if (!app.startsWith('https://')) return null;
  const host = new URL(app).host;
  return host.endsWith('.vercel.app') ? null : app;
}

async function loadState(): Promise<State | null> {
  const { data, error } = await db().from('app_state').select('value').eq('key', KEY).maybeSingle();
  if (error) return null; // нет таблицы
  return { ...EMPTY, ...((data?.value as Partial<State>) ?? {}) };
}

const saveState = (s: State) => db().from('app_state').upsert({ key: KEY, value: s, updated_at: new Date().toISOString() });

/** Один запрос к сайту: открывается ли /api/version через казахстанский сервер. */
async function probe(site: string): Promise<{ ok: boolean; error: string | null; ms: number }> {
  const t0 = Date.now();
  try {
    const res = await fetch(`${site}/api/version`, {
      cache: 'no-store',
      redirect: 'manual',
      headers: { 'user-agent': 'TauAppAll-uptime' },
      signal: AbortSignal.timeout(12_000),
    });
    const ms = Date.now() - t0;
    if (!res.ok) return { ok: false, error: `ответ ${res.status}`, ms };
    const j: any = await res.json().catch(() => null);
    return j?.version ? { ok: true, error: null, ms } : { ok: false, error: 'вместо приложения пришла другая страница', ms };
  } catch (e: any) {
    const msg = e?.name === 'TimeoutError' ? 'нет ответа 12 секунд' : String(e?.cause?.code || e?.message || e).slice(0, 120);
    return { ok: false, error: msg, ms: Date.now() - t0 };
  }
}

const minutes = (from: string | null) => (from ? Math.max(1, Math.round((Date.now() - new Date(from).getTime()) / 60_000)) : 0);

export async function checkSite(force = false) {
  const site = siteToCheck();
  if (!site) return { ok: true, skipped: 'APP_URL — адрес Vercel, проверять нечего' };
  const st = await loadState();
  if (!st) return { ok: false, error: 'Нет таблицы app_state — выполните supabase/growth.sql' };
  if (!force && st.lastCheck && Date.now() - new Date(st.lastCheck).getTime() < MIN_GAP_MS) {
    return { ok: st.status === 'up', status: st.status, cached: true };
  }

  const p = await probe(site);
  const now = new Date().toISOString();
  const vercel = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').replace(/^https?:\/\//, '');
  const host = new URL(site).host;

  if (p.ok) {
    if (st.status === 'down') {
      await notifyAdmins(`🟢 <b>${esc(host)} снова работает</b>\nНе открывался около ${minutes(st.since)} мин.`).catch(() => null);
    }
    await saveState({ ...EMPTY, lastCheck: now });
    return { ok: true, status: 'up', ms: p.ms };
  }

  const next: State = { ...st, fails: st.fails + 1, lastCheck: now, lastError: p.error };
  const alertText = () =>
    `🔴 <b>${esc(host)} не открывается</b> (${esc(p.error || 'ошибка')}).\n\n` +
    'Проверьте сервер в ps.kz (VPS запущен?) и nginx. ' +
    (vercel ? `Пока мастера могут заходить через бота или по старому адресу https://${esc(vercel)} — он работает.` : 'Бот при этом работает.');
  if (st.status === 'up' && next.fails >= FAILS_TO_ALERT) {
    next.status = 'down';
    next.since = st.lastCheck && st.fails > 0 ? st.lastCheck : now;
    next.lastAlert = now;
    await notifyAdmins(alertText()).catch(() => null);
  } else if (st.status === 'down' && (!st.lastAlert || Date.now() - new Date(st.lastAlert).getTime() > REMIND_MS)) {
    next.lastAlert = now;
    await notifyAdmins(`${alertText()}\n\nНе открывается уже около ${minutes(st.since)} мин.`).catch(() => null);
  }
  await saveState(next);
  return { ok: false, status: next.status, error: p.error };
}

/** Сколько дней до конца сертификата HTTPS (Let's Encrypt продлевается сам; если сломалось — предупредим за 14 дней). */
export function certDaysLeft(host: string): Promise<number | null> {
  return new Promise((resolve) => {
    const sock = tls.connect({ host, port: 443, servername: host, timeout: 10_000 }, () => {
      const cert = sock.getPeerCertificate();
      sock.end();
      const end = cert?.valid_to ? new Date(cert.valid_to).getTime() : NaN;
      resolve(Number.isFinite(end) ? Math.floor((end - Date.now()) / 86400_000) : null);
    });
    sock.on('error', () => resolve(null));
    sock.on('timeout', () => {
      sock.destroy();
      resolve(null);
    });
  });
}

export async function checkCert() {
  const site = siteToCheck();
  if (!site) return { skipped: true };
  const host = new URL(site).host;
  const days = await certDaysLeft(host);
  if (days !== null && days < 14) {
    await notifyAdmins(
      `⚠️ <b>Сертификат HTTPS ${esc(host)} заканчивается через ${days} дн.</b>\n` +
        'Обычно он продлевается сам. Зайдите на сервер и выполните: <code>sudo certbot renew</code>, затем <code>sudo systemctl reload nginx</code>.',
    ).catch(() => null);
  }
  return { days };
}
