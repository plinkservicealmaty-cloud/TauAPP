import { NextRequest } from 'next/server';
import { route, requireUser } from '@/lib/server';
import { listChats, unreadCount } from '@/lib/chat';

export const dynamic = 'force-dynamic';

/** Мои чаты: свежие сверху, с отметкой «не прочитано». */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser(req);
  const [chats, unread] = await Promise.all([listChats(user.id), unreadCount(user.id)]);
  return { chats, unread };
});
