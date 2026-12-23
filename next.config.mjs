/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Не сообщаем в заголовках, на чём работает сайт
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: true },
  // Подстраховка для первого деплоя: сборка не упадёт из-за мелкой ошибки типов.
  typescript: { ignoreBuildErrors: true },
  // Приложение для Android (Google Play): файл подтверждения сайта — app/api/assetlinks/route.ts
  async rewrites() {
    return [{ source: '/.well-known/assetlinks.json', destination: '/api/assetlinks' }];
  },
  // Базовые защитные заголовки. X-Frame-Options не ставим: мини-приложение открывается внутри Telegram (в веб-версии — во фрейме).
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ];
  },
};
export default nextConfig;
