-- TauAppAll — «Что ищут, но не находят»: запросы мастеров, по которым у поставщиков ничего не нашлось.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Журнал поисков. Один мастер + один запрос + один день = одна строка (повторы не накручивают счётчик).
create table if not exists public.search_log (
  id          bigserial primary key,
  day         date not null default current_date,
  user_id     bigint not null references public.users(id) on delete cascade,
  source      text not null check (source in ('parts', 'repair')),  -- parts — поиск запчастей, repair — «Всё для ремонта»
  key         text not null,   -- запрос в одном написании — по нему считаем
  label       text not null,   -- как показать поставщику: «iPhone 14 Pro Max · Задняя крышка»
  city        text,
  found       integer not null default 0,  -- сколько товаров поставщиков нашлось
  created_at  timestamptz not null default now()
);

create unique index if not exists search_log_uniq on public.search_log (day, user_id, source, key);
create index if not exists search_log_day_idx on public.search_log (day desc);

-- Сводка: запросы за последние p_days дней, по которым за весь период ни разу ничего не нашлось.
-- users — сколько разных мастеров искали; cities — в каких городах.
create or replace function public.search_demand(
  p_days int default 7, p_city text default null, p_source text default null, p_limit int default 50, p_min_users int default 1
)
returns table (source text, key text, label text, users bigint, cities text[], last_day date)
language sql stable security definer set search_path = public as $$
  select l.source, l.key, max(l.label), count(distinct l.user_id),
         coalesce(array_agg(distinct l.city) filter (where l.city is not null), '{}'), max(l.day)
  from search_log l
  where l.day > current_date - greatest(p_days, 1)
    and (p_city is null or l.city = p_city)
    and (p_source is null or l.source = p_source)
  group by l.source, l.key
  having sum(l.found) = 0 and count(distinct l.user_id) >= greatest(p_min_users, 1)
  order by count(distinct l.user_id) desc, max(l.day) desc
  limit least(greatest(p_limit, 1), 200)
$$;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.search_log enable row level security;
revoke execute on function public.search_demand(int, text, text, int, int) from public, anon, authenticated;

notify pgrst, 'reload schema';
