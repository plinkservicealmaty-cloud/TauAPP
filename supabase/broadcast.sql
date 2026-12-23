-- TauAppAll — рассылки по боту.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Мастер нажал «🔕 Отписаться от рассылок» под сообщением рассылки.
-- Уведомления о покупателях и заявках при этом продолжают приходить.
alter table public.users add column if not exists broadcast_off boolean not null default false;

notify pgrst, 'reload schema';
