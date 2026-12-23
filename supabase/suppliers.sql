-- TauAppAll — раздел «Поставщики».
-- Выполнить ОДИН раз (после schema.sql): Supabase → SQL Editor → New query → вставить всё → Run.
-- Существующие таблицы (users, listings, complaints) не меняются.

-- Поставщики: одна компания на одного пользователя Telegram
create table if not exists public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  owner_id       bigint not null unique references public.users(id) on delete cascade,
  company        text not null,
  contact_name   text not null,
  phone          text not null,
  city           text not null,
  description    text,
  logo           text,
  status         text not null default 'pending'
                 check (status in ('pending', 'approved', 'rejected', 'blocked')),
  reject_reason  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  approved_at    timestamptz
);

create index if not exists suppliers_status_idx on public.suppliers (status, company);

-- Товары поставщиков
create table if not exists public.supplier_products (
  id           uuid primary key default gen_random_uuid(),
  supplier_id  uuid not null references public.suppliers(id) on delete cascade,
  category     text not null,
  brand        text,
  model        text,
  title        text not null,
  description  text,
  price        integer not null check (price >= 0),
  unit         text not null default 'шт' check (unit in ('шт', 'кг', 'уп')),
  min_order    integer not null default 1 check (min_order >= 1),
  in_stock     boolean not null default true,
  photos       text[] not null default '{}',
  search_text  text not null default '',
  -- active — виден покупателям, hidden — скрыт самим поставщиком, blocked — скрыт администратором
  status       text not null default 'active' check (status in ('active', 'hidden', 'blocked')),
  views        integer not null default 0,
  contacts     integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists supplier_products_feed_idx   on public.supplier_products (supplier_id, status, created_at desc);
create index if not exists supplier_products_search_idx on public.supplier_products using gin (search_text gin_trgm_ops);

-- Счётчики просмотров и обращений по товарам
create or replace function public.inc_supplier_product(p_id uuid, p_field text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_field = 'views' then
    update supplier_products set views = views + 1 where id = p_id;
  elsif p_field = 'contacts' then
    update supplier_products set contacts = contacts + 1 where id = p_id;
  end if;
end $$;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения.
-- Сервер проверяет подпись Telegram и даёт поставщику менять только своё.
alter table public.suppliers         enable row level security;
alter table public.supplier_products enable row level security;
revoke execute on function public.inc_supplier_product(uuid, text) from public, anon, authenticated;
