import { NextRequest, NextResponse, after } from 'next/server';
import { waVerifyToken, waVerifySignature, parseWebhook } from '@/lib/whatsapp';
import { handleInbound, handleStatus } from '@/lib/wa-wanted';
import { safeEqual } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // разбор ответа через ИИ + сообщения мастеру и поставщику

/**
 * Вебхук WhatsApp Cloud API (Meta). Адрес для настройки: https://ВАШ-АДРЕС/api/whatsapp
 *  GET  — подтверждение адреса при подключении (hub.verify_token должен совпасть с WA_VERIFY_TOKEN)
 *  POST — сообщения поставщиков и статусы доставки. Отвечаем 200 сразу, разбор — в after().
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const token = waVerifyToken();
  if (sp.get('hub.mode') === 'subscribe' && safeEqual(sp.get('hub.verify_token'), token)) {
    return new NextResponse(sp.get('hub.challenge') || '', { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  return NextResponse.json({ ok: false, error: token ? 'Неверный verify token' : 'Не задан WA_VERIFY_TOKEN' }, { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!waVerifySignature(raw, req.headers.get('x-hub-signature-256'))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let body: any = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const { messages, statuses } = parseWebhook(body);
  const work = async () => {
    for (const s of statuses) await handleStatus(s).catch((e) => console.error('wa status', e));
    for (const m of messages) await handleInbound(m).catch((e) => console.error('wa inbound', e));
  };
  if (messages.length || statuses.length) {
    if (typeof after === 'function') after(work);
    else await work();
  }
  return NextResponse.json({ ok: true });
}
