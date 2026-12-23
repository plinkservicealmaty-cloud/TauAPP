-- TauAppAll — схема базы данных.
-- Выполнить один раз: Supabase → SQL Editor → New query → вставить всё → Run.

create extension if not exists pg_trgm;

-- Пользователи (id = Telegram ID)
create table if not exists public.users (
  id            bigint primary key,
  first_name    text,
  last_name     text,
  username      text,
  phone         text,                       -- заполняется ботом, когда мастер делится контактом
  city          text,
  verified      boolean not null default false,  -- «Проверенный мастер» (ставит админ)
  blocked       boolean not null default false,
  under_review  boolean not null default false,  -- много жалоб → объявления скрыты до проверки
  free_left     integer not null default 10,     -- оставшиеся бесплатные публикации
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);

-- Объявления
create table if not exists public.listings (
  id           uuid primary key default gen_random_uuid(),
  seller_id    bigint not null references public.users(id) on delete cascade,
  brand        text not null,
  model        text not null,
  part         text not null,
  condition    text not null,
  quality      text not null,
  tested       boolean not null default false,
  price        integer not null check (price >= 0),
  city         text not null,
  description  text,
  photos       text[] not null default '{}',
  search_text  text not null,
  status       text not null default 'active' check (status in ('active', 'sold', 'hidden')),
  views        integer not null default 0,
  contacts     integer not null default 0,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '30 days')
);

create index if not exists listings_feed_idx   on public.listings (status, expires_at, created_at desc);
create index if not exists listings_seller_idx on public.listings (seller_id);
create index if not exists listings_search_idx on public.listings using gin (search_text gin_trgm_ops);

-- Жалобы
create table if not exists public.complaints (
  id              uuid primary key default gen_random_uuid(),
  reporter_id     bigint not null references public.users(id) on delete cascade,
  target_user_id  bigint not null references public.users(id) on delete cascade,
  listing_id      uuid references public.listings(id) on delete set null,
  reason          text not null,
  comment         text,
  status          text not null default 'open' check (status in ('open', 'closed')),
  created_at      timestamptz not null default now(),
  unique (reporter_id, target_user_id)
);

-- Счётчики просмотров и обращений
create or replace function public.inc_listing(p_id uuid, p_field text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_field = 'views' then
    update listings set views = views + 1 where id = p_id;
  elsif p_field = 'contacts' then
    update listings set contacts = contacts + 1 where id = p_id;
  end if;
end $$;

-- Безопасность: доступ к данным только через сервер приложения (service role).
alter table public.users      enable row level security;
alter table public.listings   enable row level security;
alter table public.complaints enable row level security;
revoke execute on function public.inc_listing(uuid, text) from public, anon, authenticated;

-- Хранилище фото (публичное чтение, загрузка только через сервер)
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;
