import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { loadPreview } from '@/lib/publicPreview';

export const dynamic = 'force-dynamic';

/**
 * Превью ссылки в Telegram / WhatsApp: фото, название, цена и город.
 * Имени мастера и названия сервиса здесь нет — они видны только после регистрации.
 */
export async function generateMetadata({ params }: { params: Promise<{ kind: string; id: string }> }): Promise<Metadata> {
  const { kind, id } = await params;
  const p = await loadPreview(kind, id).catch(() => null);
  if (!p) return { title: 'TauAppAll', description: 'Запчасти и услуги для мастеров по ремонту телефонов' };
  const priceText = p.price == null ? 'договорная' : `${p.priceFrom ? 'от ' : ''}${Number(p.price).toLocaleString('ru-RU')} ₸`;
  const title = `${p.title} — ${priceText}`;
  const description = `${p.label} · ${p.city}. Смотрите в TauAppAll — площадка для мастеров по ремонту телефонов.`;
  const image = p.photos[0];
  return {
    title,
    description,
    openGraph: { title, description, type: 'website', siteName: 'TauAppAll', ...(image ? { images: [{ url: image }] } : {}) },
    twitter: { card: image ? 'summary_large_image' : 'summary', title, description, ...(image ? { images: [image] } : {}) },
  };
}

export default function PreviewLayout({ children }: { children: ReactNode }) {
  return children;
}
