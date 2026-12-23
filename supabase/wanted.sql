-- TauAppAll — «Ищу запчасть»: мастер пишет, что ищет, продавцы отвечают «Есть у меня» и ценой.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.
-- Нужен уже выполненный schema.sql.

-- 1. Запросы «Ищу». Живут 3 дня (expires_at), потом пропадают из ленты сами.
create table if not exists public.wanted_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     bigint not null references public.users(id) on delete cascade,
  brand       text not null,
  model       text not null,
  part        text not null,
  quality     text,                                   -- какое качество нужно; пусто — любое
  budget      integer check (budget is null or budget > 0), -- «до … ₸», необязательно
  city        text,                                   -- пусто — весь Казахстан
  note        text,
  photos      text[] not null default '{}',
  -- open — ищет, found — нашёл, blocked — скрыто администратором
  status      text not null default 'open' check (status in ('open', 'found', 'blocked')),
  offers      integer not null default 0,
  views       integer not null default 0,
  expires_at  timestamptz not null default now() + interval '3 days',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists wanted_requests_feed_idx on public.wanted_requests (status, expires_at desc, created_at desc);
create index if not exists wanted_requests_user_idx on public.wanted_requests (user_id, created_at desc);

-- 2. Предложения «Есть у меня»: одно от продавца на запрос (повторное — обновляет цену)
create table if not exists public.wanted_offers (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references public.wanted_requests(id) on delete cascade,
  seller_id   bigint not null references public.users(id) on delete cascade,
  price       integer not null check (price > 0),
  quality     text,
  condition   text,
  note        text,
  photos      text[] not null default '{}',
  contacts    integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (request_id, seller_id)
);

create index if not exists wanted_offers_request_idx on public.wanted_offers (request_id, price);
create index if not exists wanted_offers_seller_idx  on public.wanted_offers (seller_id, created_at desc);

-- Число предложений — прямо в запросе (для ленты)
create or replace function public.refresh_wanted_offers()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  rid uuid;
begin
  if tg_op = 'DELETE' then rid := old.request_id; else rid := new.request_id; end if;
  update wanted_requests set offers = (select count(*) from wanted_offers where request_id = rid) where id = rid;
  return null;
end $$;

drop trigger if exists wanted_offers_count on public.wanted_offers;
create trigger wanted_offers_count after insert or delete on public.wanted_offers
  for each row execute function public.refresh_wanted_offers();
-- Функция триггера: снаружи (через API) её вызывать не нужно
revoke execute on function public.refresh_wanted_offers() from public, anon, authenticated;

-- Счётчики просмотров запроса и обращений по предложению
create or replace function public.inc_wanted(p_id uuid, p_field text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_field = 'views' then
    update wanted_requests set views = views + 1 where id = p_id;
  elsif p_field = 'contacts' then
    update wanted_offers set contacts = contacts + 1 where id = p_id;
  end if;
end $$;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.wanted_requests enable row level security;
alter table public.wanted_offers   enable row level security;
revoke execute on function public.inc_wanted(uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
