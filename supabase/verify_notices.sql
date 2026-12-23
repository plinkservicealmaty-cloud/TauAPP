-- TauAppAll — заявки на галочку «Проверенный мастер» и одноразовые объявления в приложении.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Заявки на галочку: адрес сервиса, карточка 2ГИС, ИП/ТОО и БИН/ИИН, фото вывески
create table if not exists public.verification_requests (
  id             uuid primary key default gen_random_uuid(),
  user_id        bigint not null references public.users(id) on delete cascade,
  company        text not null,            -- ИП «…» / ТОО «…»
  bin            text not null,            -- БИН/ИИН, 12 цифр
  city           text not null,
  address        text not null,
  gis_url        text not null,            -- ссылка на карточку в 2ГИС
  photos         text[] not null default '{}',
  show_public    boolean not null default true,  -- показывать адрес и 2ГИС в профиле после одобрения
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason  text,
  created_at     timestamptz not null default now(),
  reviewed_at    timestamptz
);
create index if not exists verification_requests_status_idx on public.verification_requests (status, created_at desc);
create index if not exists verification_requests_user_idx on public.verification_requests (user_id, created_at desc);
-- Одна активная заявка на человека
create unique index if not exists verification_requests_one_pending on public.verification_requests (user_id) where status = 'pending';

-- Публичные данные проверенного сервиса (показываются в профиле, если мастер разрешил)
alter table public.users add column if not exists shop_address text;
alter table public.users add column if not exists shop_gis_url text;

-- Какие одноразовые объявления пользователь уже видел (например, «приложение можно установить на телефон»)
alter table public.users add column if not exists seen_notices text[] not null default '{}';

-- Безопасность: доступ только через сервер приложения
alter table public.verification_requests enable row level security;

notify pgrst, 'reload schema';
