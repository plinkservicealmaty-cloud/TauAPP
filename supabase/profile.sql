-- TauAppAll — название сервиса и аватарка в профиле мастера.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Своё имя или название сервисного центра (пусто — берётся имя из Telegram)
alter table public.users add column if not exists display_name text;
-- Аватарка / логотип сервиса (ссылка на загруженное фото)
alter table public.users add column if not exists avatar text;

notify pgrst, 'reload schema';
