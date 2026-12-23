-- TauAppAll — раздел «Всё для ремонта» (оборудование, инструменты, расходники).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.
-- Нужны уже выполненные schema.sql и suppliers.sql.

-- 1. Подраздел у товаров поставщиков («Паяльные станции…», «Пинцеты и лопатки», …)
alter table public.supplier_products add column if not exists subcategory text;
create index if not exists supplier_products_repair_idx
  on public.supplier_products (category, subcategory, status, created_at desc);

-- 2. Б/у оборудование — выкладывают только проверенные мастера (галочка)
create table if not exists public.used_equipment (
  id           uuid primary key default gen_random_uuid(),
  user_id      bigint not null references public.users(id) on delete cascade,
  subcategory  text not null,
  title        text not null,
  description  text,
  price        integer not null check (price >= 0),
  city         text not null,
  photos       text[] not null default '{}',            -- минимум одно фото (проверяет сервер)
  search_text  text not null default '',
  -- active — видно всем, hidden — скрыто владельцем, blocked — скрыто администратором
  status       text not null default 'active' check (status in ('active', 'hidden', 'blocked')),
  views        integer not null default 0,
  contacts     integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists used_equipment_feed_idx   on public.used_equipment (status, subcategory, created_at desc);
create index if not exists used_equipment_user_idx   on public.used_equipment (user_id, created_at desc);
create index if not exists used_equipment_search_idx on public.used_equipment using gin (search_text gin_trgm_ops);

-- Счётчики просмотров и обращений
create or replace function public.inc_used_equipment(p_id uuid, p_field text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_field = 'views' then
    update used_equipment set views = views + 1 where id = p_id;
  elsif p_field = 'contacts' then
    update used_equipment set contacts = contacts + 1 where id = p_id;
  end if;
end $$;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.used_equipment enable row level security;
revoke execute on function public.inc_used_equipment(uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
