-- TauAppAll — кнопка WhatsApp и подписки на поиск.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Мастер сам разрешил показывать кнопку «WhatsApp» со своим подтверждённым номером.
-- По умолчанию выключено: номер телефона — персональные данные, без согласия его не показываем.
alter table public.users add column if not exists show_phone boolean not null default false;

-- Подписки на поиск: «сообщите, когда появится плата на iPhone 14 Pro в Алматы».
-- Пустое поле (null) = «любой».
create table if not exists public.search_alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       bigint not null references public.users(id) on delete cascade,
  brand         text,
  model         text,
  part          text,
  city          text,
  created_at    timestamptz not null default now(),
  last_sent_at  timestamptz
);
create unique index if not exists search_alerts_uniq
  on public.search_alerts (user_id, coalesce(brand, ''), coalesce(model, ''), coalesce(part, ''), coalesce(city, ''));
create index if not exists search_alerts_brand_idx on public.search_alerts (brand);
create index if not exists search_alerts_user_idx on public.search_alerts (user_id);

-- Безопасность: доступ только через сервер приложения
alter table public.search_alerts enable row level security;

notify pgrst, 'reload schema';
