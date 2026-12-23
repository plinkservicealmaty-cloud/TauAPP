import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import AppProvider from '@/components/AppProvider';
import './globals.css';

// Шрифт Inter грузится в браузере (а не при сборке): если Google Fonts недоступен при сборке на Vercel,
// next/font валит всю сборку («An error occurred in next/font»). Без интернета — системный шрифт, приложение работает.
const FONT_URL = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';

export const metadata: Metadata = {
  title: 'TauAppAll',
  description: 'Запчасти для мастеров по ремонту телефонов',
  applicationName: 'TauAppAll',
  // Приложение на экране «Домой» iPhone: без адресной строки, со своей иконкой (app/apple-icon.png)
  appleWebApp: { capable: true, title: 'TauAppAll', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false },
  other: { 'apple-mobile-web-app-capable': 'yes' }, // для старых iPhone
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0f1115' },
    { media: '(prefers-color-scheme: light)', color: '#f4f5f7' },
  ],
};

// До первой отрисовки: тема (светлая/тёмная) и режим (Telegram или браузер), чтобы не было «мигания»
// Выбор «Светлая» / «Тёмная» из профиля (localStorage pp_theme) важнее темы Telegram и телефона.
const themeScript = `(function(){try{var w=window.Telegram&&window.Telegram.WebApp;var inTg=!!(w&&w.initData);var p=null;try{p=localStorage.getItem('pp_theme')}catch(e){}var s=(p==='light'||p==='dark')?p:(inTg&&w.colorScheme?w.colorScheme:(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'));var d=document.documentElement;d.setAttribute('data-theme',s);d.setAttribute('data-mode',inTg?'tg':'web');}catch(e){}})();`;

// Service worker (офлайн-страница, быстрый запуск) — регистрируем сразу при загрузке страницы, не дожидаясь React:
// так его видят проверки PWABuilder и Android-приложение. Внутри Telegram и на localhost не нужен.
const swScript = `(function(){try{var w=window.Telegram&&window.Telegram.WebApp;if(w&&w.initData)return;if(!('serviceWorker' in navigator))return;if(/^(localhost|127\\.0\\.0\\.1)$/.test(location.hostname))return;var r=function(){navigator.serviceWorker.register('/sw.js').catch(function(){})};if(document.readyState==='complete')r();else window.addEventListener('load',r);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={FONT_URL} />
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        <Script id="theme-init" strategy="beforeInteractive">{themeScript}</Script>
        <Script id="sw-register" strategy="beforeInteractive">{swScript}</Script>
      </head>
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
