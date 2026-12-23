import { NextRequest, NextResponse } from 'next/server';
import { tgApi, env, safeEqual } from '@/lib/server';
import { panicMode } from '@/lib/panic-db';

export const dynamic = 'force-dynamic';

// Одноразовая настройка бота: откройте в браузере
// https://ВАШ-АДРЕС/api/setup?key=ВАШ_BOT_WEBHOOK_SECRET
export async function GET(req: NextRequest) {
  const secret = process.env.BOT_WEBHOOK_SECRET;
  if (!safeEqual(req.nextUrl.searchParams.get('key'), secret)) {
    return NextResponse.json({ error: 'Неверный ключ' }, { status: 401 });
  }
  const app = env.appUrl();
  if (!app.startsWith('https://')) {
    return NextResponse.json({ error: 'APP_URL должен начинаться с https://' }, { status: 400 });
  }

  // Вебхук бота — напрямую на Vercel (а не через сервер tauappall.kz в Казахстане):
  // если казахстанский сервер перезагружается или недоступен, бот всё равно отвечает.
  const vercel = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  const hookBase = vercel ? `https://${vercel.replace(/^https?:\/\//, '')}` : app;

  const results = {
    webhook: await tgApi('setWebhook', {
      url: `${hookBase}/api/bot`,
      secret_token: secret,
      // callback_query — кнопки под сообщениями; inline_query — поиск в любом чате «@бот дисплей 15 pro»
      allowed_updates: ['message', 'callback_query', 'inline_query'],
      drop_pending_updates: true,
    }),
    menuButton: await tgApi('setChatMenuButton', {
      menu_button: { type: 'web_app', text: 'Открыть', web_app: { url: app } },
    }),
    // /panic — только когда разбор panic включён для всех (PANIC_ENABLED=true)
    commands: await tgApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Открыть TauAppAll' },
        ...(panicMode() === 'all'
          ? [
              { command: 'panic', description: 'Разбор panic-full: что сломано и что менять' },
              { command: 'invite', description: 'Пригласить коллегу — +2 токена разбора' },
            ]
          : []),
        { command: 'support', description: 'Написать администратору' },
      ],
    }),
    description: await tgApi('setMyShortDescription', {
      short_description: 'Запчасти для мастеров по ремонту телефонов. Найдите деталь у коллег в своём городе.',
    }),
  };
  const ok = Object.values(results).every((r: any) => r?.ok);
  // Поиск в любом чате работает, только если в @BotFather включён inline-режим (/setinline)
  const me: any = await tgApi('getMe', {}).catch(() => null);
  const inline = me?.result?.supports_inline_queries
    ? 'Поиск в чатах включён ✅'
    : 'Поиск в чатах выключен: @BotFather → /setinline → выберите бота → напишите подсказку, например «запчасть и модель…»';
  return NextResponse.json({ ok, message: ok ? 'Бот настроен ✅' : 'Есть ошибки, смотрите results', inline, app, webhook: `${hookBase}/api/bot`, results });
}
