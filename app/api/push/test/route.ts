import { NextRequest } from 'next/server';
import { route, requireUser, HttpError } from '@/lib/server';
import { pushToUser } from '@/lib/push';

export const dynamic = 'force-dynamic';

// Проверочное уведомление на все устройства человека
export const POST = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const sent = await pushToUser(user.id, {
    title: 'TauAppAll',
    body: 'Уведомления работают ✅ Сюда придут сообщения о покупателях, заявках и новых объявлениях.',
    url: '/me/profile',
    tag: 'test',
  });
  if (!sent) throw new HttpError(502, 'Уведомление не дошло. Выключите и включите уведомления ещё раз.');
  return { sent };
});
