import type { MetadataRoute } from 'next';

// Манифест приложения: имя, иконки и запуск на весь экран, когда TauAppAll добавлен на экран телефона
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'TauAppAll — запчасти для мастеров',
    short_name: 'TauAppAll',
    description: 'Запчасти для мастеров по ремонту телефонов: б/у и новые детали у мастеров и поставщиков Казахстана',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0f1115',
    theme_color: '#0f1115',
    lang: 'ru',
    categories: ['business', 'shopping', 'utilities'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
