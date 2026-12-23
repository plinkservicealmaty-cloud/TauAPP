-- TauAppAll — вход вне Telegram (приложение на экране телефона / браузер).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Одноразовые коды входа: приложение создаёт код, бот подтверждает его кнопкой «Войти».
create table if not exists public.login_codes (
  code          text primary key,
  device        text,                                              -- «iPhone · Safari» — показываем в боте
  user_id       bigint references public.users(id) on delete cascade, -- заполняется после подтверждения
  created_at    timestamptz not null default now(),
  confirmed_at  timestamptz
);
create index if not exists login_codes_created_idx on public.login_codes (created_at);

-- Безопасность: доступ только через сервер приложения
alter table public.login_codes enable row level security;

notify pgrst, 'reload schema';
