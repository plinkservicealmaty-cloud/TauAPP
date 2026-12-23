/** Заявки на галочку «Проверенный мастер»: проверки полей. */

/**
 * Контрольная цифра казахстанского БИН/ИИН (12 цифр).
 * Не отклоняем заявку из-за неё, а подсвечиваем админу — вдруг опечатка.
 */
export function binChecksumOk(bin: string): boolean {
  if (!/^\d{12}$/.test(bin)) return false;
  const d = bin.split('').map(Number);
  const sum = (w: number[]) => w.reduce((a, k, i) => a + k * d[i], 0) % 11;
  let c = sum([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  if (c === 10) {
    c = sum([3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 2]);
    if (c === 10) return false;
  }
  return c === d[11];
}

/** Ссылка на карточку в 2ГИС (2gis.kz, 2gis.ru, go.2gis.com …). */
export function gisUrlOk(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)2gis\.(kz|ru|com|ae)$/i.test(u.hostname);
  } catch {
    return false;
  }
}
