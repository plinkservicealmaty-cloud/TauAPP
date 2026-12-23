import { db, tgApi, esc, displayName, notifyAdmins, HttpError } from './server';
import { archiveChatId } from './panic-archive';

/**
 * Удаление аккаунта по просьбе пользователя (требование Google Play и App Store).
 * Удаляются профиль, объявления, заявки и отклики, услуги, отзывы, подписки, фото.
 * Разборы panic остаются без привязки к человеку (supabase/account.sql), а в архивной группе
 * из подписи к файлу убирается имя мастера.
 */
export async function deleteAccount(userId: number): Promise<'deleted' | 'blocked'> {
  const { data: user } = await db().from('users').select('*').eq('id', userId).maybeSingle();
  if (!user) throw new HttpError(404, 'Аккаунт не найден');
  const name = displayName(user);

  // 1. Архив panic: подпись без имени мастера (лучше, чем ничего, если Telegram откажет — не мешаем удалению)
  await anonymizeArchive(userId).catch((e) => console.error('archive anonymize', e));

  // 1б. Исправления, которые человек писал в группе архива как специалист, — без имени (таблицы может ещё не быть)
  const { error: fxErr } = await db().from('panic_fixes').update({ author_id: null, author: null }).eq('author_id', userId);
  if (fxErr && !/panic_fixes/.test(fxErr.message)) console.error('panic fixes anonymize', fxErr.message);

  // 2. Фото пользователя в хранилище (объявления, заявки, аватарка) — папка photos/<id>/
  await removeUserPhotos(userId).catch((e) => console.error('photos remove', e));

  // 3. База: одним действием (supabase/account.sql). Если SQL ещё не выполнен — простое удаление каскадом.
  let result: 'deleted' | 'blocked' = 'deleted';
  const { data, error } = await db().rpc('delete_account', { p_user: userId });
  if (error) {
    console.error('delete_account rpc', error.message);
    const { error: delErr } = await db().from('users').delete().eq('id', userId);
    if (delErr) throw new HttpError(500, 'Не удалось удалить аккаунт. Попробуйте позже или напишите в поддержку.');
  } else if (data === 'blocked') result = 'blocked';

  await notifyAdmins(`🗑 Пользователь удалил аккаунт: ${esc(name)} (ID ${userId})${result === 'blocked' ? ' — был заблокирован, блокировка сохранена' : ''}`).catch(() => {});
  return result;
}

async function anonymizeArchive(userId: number) {
  const chat = archiveChatId();
  if (!chat) return;
  const { data } = await db()
    .from('panic_reports')
    .select('id,model,product,codes,result,archive_msg_id')
    .eq('user_id', userId)
    .not('archive_msg_id', 'is', null)
    .order('id', { ascending: false })
    .limit(60);
  for (const r of data ?? []) {
    const rules: any[] = [...((r.result as any)?.hex ?? []).flatMap((h: any) => (h.parts ?? []).flatMap((p: any) => p.rules ?? [])), ...((r.result as any)?.hits ?? [])];
    const fixes = [...new Set(rules.map((x) => x?.fix || x?.cause).filter(Boolean))].join('; ');
    const caption = [
      `📎 <b>Panic №${r.id}</b> · ${esc(String(r.model || r.product || 'модель?'))}`,
      `Коды: ${esc(((r.codes as string[]) ?? []).join(', ') || '—')}`,
      `Бот: ${esc(fixes || 'не распознал')}`,
      'Мастер удалил аккаунт',
    ]
      .join('\n')
      .slice(0, 1000);
    await tgApi('editMessageCaption', { chat_id: chat, message_id: Number(r.archive_msg_id), caption, parse_mode: 'HTML' }).catch(() => null);
  }
}

async function removeUserPhotos(userId: number) {
  const bucket = db().storage.from('photos');
  for (let i = 0; i < 20; i++) {
    const { data, error } = await bucket.list(String(userId), { limit: 1000 });
    if (error || !data?.length) return;
    const paths = data.filter((f) => f.name && f.id).map((f) => `${userId}/${f.name}`);
    if (!paths.length) return;
    const { error: rmErr } = await bucket.remove(paths);
    if (rmErr) return;
  }
}
