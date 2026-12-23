import { db } from './server';

/** Номер для WhatsApp: только цифры в международном формате (Казахстан: 8 777… → 7 777…). */
export function waNumber(phone: string | null | undefined): string | null {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1);
  if (d.length === 10 && d.startsWith('7')) d = '7' + d; // 701 123 45 67 без кода страны
  return d.length >= 10 && d.length <= 15 ? d : null;
}

export const waLink = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;

/**
 * Разрешил ли мастер показывать свой номер (кнопка WhatsApp).
 * Если колонки ещё нет (не выполнен supabase/whatsapp_alerts.sql) — считаем, что нет.
 */
export async function showsPhone(userId: number): Promise<boolean> {
  const { data, error } = await db().from('users').select('show_phone').eq('id', userId).maybeSingle();
  if (error) return false;
  return !!data?.show_phone;
}
