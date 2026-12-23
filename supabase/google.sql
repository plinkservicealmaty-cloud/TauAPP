-- Вход через Google на сайте tauappall.kz.
-- Мастер с Telegram-аккаунтом привязывает Google в профиле и потом входит им с любого устройства.
-- Новый человек без Telegram получает «веб-аккаунт» с номером от 900 000 000 000 001 (у Telegram таких номеров нет).
-- Запускать один раз в Supabase → SQL Editor. Повторный запуск безопасен.

create table if not exists public.auth_identities (
  provider   text not null,                     -- 'google'
  subject    text not null,                     -- постоянный номер аккаунта у Google (sub)
  user_id    bigint not null references public.users(id) on delete cascade,
  email      text,
  created_at timestamptz not null default now(),
  primary key (provider, subject)
);
create index if not exists auth_identities_user on public.auth_identities (user_id);
alter table public.auth_identities enable row level security;

-- Номера веб-аккаунтов (без Telegram). Не пересекаются с номерами Telegram.
create sequence if not exists public.web_user_seq start with 900000000000001 minvalue 900000000000001;
create or replace function public.new_web_user_id()
returns bigint language sql security definer set search_path = public as $$
  select nextval('public.web_user_seq')
$$;
revoke execute on function public.new_web_user_id() from public, anon, authenticated;

notify pgrst, 'reload schema';
