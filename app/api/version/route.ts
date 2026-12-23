import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/version';

export const dynamic = 'force-dynamic';

// Какая версия сейчас на сайте — чтобы быстро проверить, дошёл ли деплой.
// Меняется при каждом обновлении (lib/version.ts): https://ВАШ-АДРЕС/api/version
export function GET() {
  return NextResponse.json({ version: APP_VERSION });
}
