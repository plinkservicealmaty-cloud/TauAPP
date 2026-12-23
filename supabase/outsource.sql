-- TauAppAll — раздел «Аутсорс»: услуги мастеров друг другу (ремонт, программисты, реселлеры программаторов).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

create table if not exists public.services (
  id                uuid primary key default gen_random_uuid(),
  user_id           bigint not null references public.users(id) on delete cascade,
  section           text not null check (section in ('repair', 'software', 'tools')),
  subcategory       text not null,
  title             text not null,
  description       text,
  price_from        integer check (price_from is null or price_from >= 0),   -- null = «договорная»
  city              text not null,
  remote            boolean not null default false,                          -- работает удалённо / по всему Казахстану
  photos            text[] not null default '{}',
  search_text       text not null default '',
  -- active — видна всем, hidden — скрыта самим мастером, blocked — скрыта администратором
  status            text not null default 'active' check (status in ('active', 'hidden', 'blocked')),
  rules_accepted_at timestamptz,                                             -- согласие с правилами раздела «Программисты»
  views             integer not null default 0,
  contacts          integer not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists services_feed_idx   on public.services (status, section, created_at desc);
create index if not exists services_user_idx   on public.services (user_id);
create index if not exists services_search_idx on public.services using gin (search_text gin_trgm_ops);

-- Счётчики просмотров и обращений
create or replace function public.inc_service(p_id uuid, p_field text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_field = 'views' then
    update services set views = views + 1 where id = p_id;
  elsif p_field = 'contacts' then
    update services set contacts = contacts + 1 where id = p_id;
  end if;
end $$;

-- Безопасность: доступ только через сервер приложения
alter table public.services enable row level security;
revoke execute on function public.inc_service(uuid, text) from public, anon, authenticated;

notify pgrst, 'reload schema';
