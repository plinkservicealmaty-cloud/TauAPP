// Загрузка по адресу, который прислал пользователь (прайс поставщика, фото товара). Только сервер.
//
// Обычный fetch сам идёт по перенаправлениям — внешний сайт мог бы перенаправить запрос
// на внутренний адрес (SSRF). Здесь каждое перенаправление проверяется той же функцией,
// что и исходная ссылка: недопустимый адрес на любом шаге — отказ.

/** Только внешний http(s)-адрес: не localhost, не внутренние сети, без логина и пароля в ссылке. */
export function externalUrl(u: unknown): string | null {
  if (typeof u !== 'string') return null;
  try {
    const url = new URL(u.trim());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;
    const h = url.hostname.toLowerCase();
    if (!h.includes('.') || h.includes(':') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null; // localhost, IPv6
    if (/^(10|127|0)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)) return null; // внутренние сети
    return url.toString();
  } catch {
    return null;
  }
}

/** fetch с проверкой каждого шага перенаправления (не больше maxHops). Недопустимый адрес — исключение. */
export async function safeFetch(rawUrl: string, init: RequestInit = {}, maxHops = 4): Promise<Response> {
  let url = externalUrl(rawUrl);
  if (!url) throw new Error('недопустимый адрес');
  for (let hop = 0; hop <= maxHops; hop++) {
    const res = await fetch(url, { ...init, redirect: 'manual' });
    if (res.status < 300 || res.status >= 400) return res;
    const loc = res.headers.get('location');
    if (!loc) return res;
    const next = externalUrl(new URL(loc, url).toString());
    if (!next) throw new Error('перенаправление на недопустимый адрес');
    url = next;
  }
  throw new Error('слишком много перенаправлений');
}
