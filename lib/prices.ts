/**
 * Средние цены на детали по активным объявлениям мастеров: «Дисплей iPhone 15: от 22 до 65 тыс. ₸, обычно ~38 тыс.».
 * При 6+ объявлениях крайние цены отсекаем (берём от 15-й до 85-й процентили) — одно «за 1 ₸» или «за миллион» не портит картину.
 */
export type PriceSummary = { count: number; min: number; max: number; median: number };

const quantile = (sorted: number[], q: number) => {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/** Округление «по-человечески»: до сотен, от 10 000 — до тысяч. */
const nice = (n: number) => (n >= 10_000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100) || Math.round(n);

export function priceSummary(prices: number[]): PriceSummary | null {
  const p = prices.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!p.length) return null;
  const trim = p.length >= 6;
  return {
    count: p.length,
    min: nice(trim ? quantile(p, 0.15) : p[0]),
    max: nice(trim ? quantile(p, 0.85) : p[p.length - 1]),
    median: nice(quantile(p, 0.5)),
  };
}
