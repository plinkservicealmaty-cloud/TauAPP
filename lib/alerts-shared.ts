// Подписки на поиск — общие типы и подписи (используются и в приложении, и на сервере).

export type AlertFilter = { brand: string | null; model: string | null; part: string | null; city: string | null };
export type Alert = AlertFilter & { id: string; created_at?: string };

type TFn = (s: string, vars?: Record<string, string | number>) => string;
const same = (a: string | null | undefined, b: string | null | undefined) => (a || null) === (b || null);

export const sameAlert = (a: AlertFilter, b: AlertFilter) =>
  same(a.brand, b.brand) && same(a.model, b.model) && same(a.part, b.part) && same(a.city, b.city);

/** «Плата · iPhone 14 Pro · Алматы» */
export function alertTitle(a: AlertFilter, t: TFn = (s) => s) {
  return [a.part ? t(a.part) : t('Любые детали'), a.model || (a.brand ? t(a.brand) : ''), a.city ? t(a.city) : t('Весь Казахстан')]
    .filter(Boolean)
    .join(' · ');
}

/** Подходит ли объявление под подписку (пустое поле = «любой»). */
export function matches(a: AlertFilter, l: { brand: string; model: string; part: string; city: string }) {
  return (!a.brand || a.brand === l.brand) && (!a.model || a.model === l.model) && (!a.part || a.part === l.part) && (!a.city || a.city === l.city);
}
