-- TauAppAll — рост и надёжность: заявки «Ищу» продавцам, первые шаги для новичков, push-уведомления,
-- проверка сервера tauappall.kz и статистика активности.
-- Запускать один раз в Supabase → SQL Editor. Повторный запуск безопасен.

-- 1. Заявки «Ищу запчасть» приходят продавцам с такой деталью. Кнопка «Не присылать заявки» → wanted_off.
alter table public.users add column if not exists wanted_off boolean not null default false;

-- Кому уже отправили заявку (без повторов и не больше N заявок в сутки одному продавцу)
create table if not exists public.wanted_notified (
  request_id uuid not null references public.wanted_requests(id) on delete cascade,
  user_id    bigint not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (request_id, user_id)
);
create index if not exists wanted_notified_user on public.wanted_notified (user_id, created_at desc);

-- 2. Первые шаги для новичков: какое сообщение уже отправлено (0 — ничего, 9 — всё, больше не писать).
alter table public.users add column if not exists onboard_step smallint not null default 0;
-- Тем, кто пришёл до запуска, первые шаги не присылаем — только новым мастерам.
update public.users set onboard_step = 9 where onboard_step = 0 and created_at < '2026-10-19 00:00+05';

-- 3. Push-уведомления на сайте и в Android-приложении (подписка браузера на этом устройстве)
create table if not exists public.push_subs (
  endpoint   text primary key,
  user_id    bigint not null references public.users(id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  ua         text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  fails      integer not null default 0
);
create index if not exists push_subs_user on public.push_subs (user_id);

-- 4. Служебное состояние (например, работает ли tauappall.kz и когда последний раз писали админам)
create table if not exists public.app_state (
  key        text primary key,
  value      jsonb not null default '{}',
  updated_at timestamptz not null default now()
);

-- 5. Активность: в какие дни мастер открывал приложение (для админ-статистики — сколько активны за день и неделю)
create table if not exists public.user_days (
  day     date not null,
  user_id bigint not null references public.users(id) on delete cascade,
  primary key (day, user_id)
);
create index if not exists user_days_user on public.user_days (user_id, day desc);

-- 6. Админ-статистика одним запросом: по дням (время Казахстана, UTC+5) и итоги
create or replace function public.admin_growth(p_days integer default 30)
returns jsonb language sql stable set search_path = public as $$
  with
  today as (select ((now() at time zone 'UTC') + interval '5 hours')::date as d),
  days as (
    select generate_series((select d from today) - (p_days - 1), (select d from today), interval '1 day')::date as day
  ),
  since as (select now() - make_interval(days => p_days + 1) as t),
  nu as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n from users where created_at > (select t from since) group by 1),
  ac as (select day, count(*) n from user_days where day >= (select min(day) from days) group by 1),
  li as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n from listings where created_at > (select t from since) group by 1),
  wr as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n from wanted_requests where created_at > (select t from since) group by 1),
  wo as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n from wanted_offers where created_at > (select t from since) group by 1),
  pr as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n from panic_reports where created_at > (select t from since) group by 1),
  sl as (select ((created_at at time zone 'UTC') + interval '5 hours')::date as day, count(*) n, count(*) filter (where found > 0) f from search_log where created_at > (select t from since) group by 1)
  select jsonb_build_object(
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', days.day,
        'new_users', coalesce(nu.n, 0), 'active', coalesce(ac.n, 0), 'listings', coalesce(li.n, 0),
        'wanted', coalesce(wr.n, 0), 'offers', coalesce(wo.n, 0), 'panics', coalesce(pr.n, 0),
        'searches', coalesce(sl.n, 0), 'found', coalesce(sl.f, 0)
      ) order by days.day)
      from days
      left join nu on nu.day = days.day left join ac on ac.day = days.day left join li on li.day = days.day
      left join wr on wr.day = days.day left join wo on wo.day = days.day left join pr on pr.day = days.day
      left join sl on sl.day = days.day
    ),
    'totals', jsonb_build_object(
      'users', (select count(*) from users),
      'dau', (select count(*) from user_days where day = (select d from today)),
      'wau', (select count(distinct user_id) from user_days where day > (select d from today) - 7),
      'mau', (select count(distinct user_id) from user_days where day > (select d from today) - 30),
      'returning', (select count(*) from (select user_id from user_days where day > (select d from today) - 30 group by user_id having count(*) >= 2) r),
      'tracked_since', (select min(day) from user_days),
      'new_7', (select count(*) from users where created_at > now() - interval '7 days'),
      'sellers_30', (select count(distinct seller_id) from listings where created_at > now() - interval '30 days'),
      'with_city', (select count(*) from users where city is not null),
      'with_phone', (select count(*) from users where phone is not null),
      'referred', (select count(*) from users where referred_by is not null),
      'web_users', (select count(*) from users where id >= 900000000000000),
      'push_users', (select count(distinct user_id) from push_subs),
      'wanted_sent_30', (select count(*) from wanted_notified where created_at > now() - interval '30 days'),
      'onboard_active', (select count(*) from users where onboard_step < 9)
    ),
    'cities', (
      select coalesce(jsonb_agg(jsonb_build_object('city', city, 'n', n) order by n desc), '[]'::jsonb)
      from (select city, count(*) n from users where city is not null group by city order by count(*) desc limit 10) c
    )
  )
$$;
revoke execute on function public.admin_growth(integer) from public, anon, authenticated;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.wanted_notified enable row level security;
alter table public.push_subs       enable row level security;
alter table public.app_state       enable row level security;
alter table public.user_days       enable row level security;

notify pgrst, 'reload schema';
