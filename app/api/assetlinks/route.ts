import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * /.well-known/assetlinks.json (через rewrite в next.config.mjs) — подтверждает Android, что приложение из Google Play
 * принадлежит этому сайту. Тогда приложение открывается на весь экран, без адресной строки браузера.
 * Настройки в Vercel:
 *   ANDROID_PACKAGE — ID приложения в Google Play (например, kz.tauappall.app)
 *   ANDROID_SHA256  — отпечатки ключей подписи через запятую: из PWABuilder (signing key) и из Play Console
 *                     (Настройка → Целостность приложения → Подпись приложений → SHA-256)
 */
export function GET() {
  const pkg = (process.env.ANDROID_PACKAGE || '').trim();
  const prints = (process.env.ANDROID_SHA256 || '')
    .split(/[,\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
  const body =
    pkg && prints.length
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: prints },
          },
        ]
      : [];
  return NextResponse.json(body, { headers: { 'cache-control': 'public, max-age=300' } });
}
