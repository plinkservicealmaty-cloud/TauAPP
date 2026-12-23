-- TauAppAll — отзывы о мастерах и поставщиках (оценка 1–5 и текст).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.
-- Нужны уже выполненные schema.sql и suppliers.sql.

create table if not exists public.reviews (
  id                  uuid primary key default gen_random_uuid(),
  target_user_id      bigint references public.users(id) on delete cascade,      -- отзыв о мастере
  target_supplier_id  uuid   references public.suppliers(id) on delete cascade,  -- отзыв о поставщике
  author_id           bigint not null references public.users(id) on delete cascade,
  rating              smallint not null check (rating between 1 and 5),
  text                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- ровно одна цель: мастер или поставщик
  check ((target_user_id is not null) <> (target_supplier_id is not null))
);

-- Один отзыв от человека на одного мастера / поставщика (повторный — обновляет старый)
create unique index if not exists reviews_author_user_uniq     on public.reviews (author_id, target_user_id)     where target_user_id is not null;
create unique index if not exists reviews_author_supplier_uniq on public.reviews (author_id, target_supplier_id) where target_supplier_id is not null;
create index if not exists reviews_user_idx     on public.reviews (target_user_id, created_at desc)     where target_user_id is not null;
create index if not exists reviews_supplier_idx on public.reviews (target_supplier_id, created_at desc) where target_supplier_id is not null;
create index if not exists reviews_author_idx   on public.reviews (author_id, created_at desc);

-- Средняя оценка и число отзывов — прямо у мастера и поставщика (для звёзд в карточках)
alter table public.users     add column if not exists rating_avg numeric(3,2), add column if not exists rating_count integer not null default 0;
alter table public.suppliers add column if not exists rating_avg numeric(3,2), add column if not exists rating_count integer not null default 0;

create or replace function public.refresh_rating()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  r public.reviews;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if r.target_user_id is not null then
    update users u
       set rating_count = s.c, rating_avg = s.a
      from (select count(*)::int as c, round(avg(rating)::numeric, 2) as a from reviews where target_user_id = r.target_user_id) s
     where u.id = r.target_user_id;
  else
    update suppliers p
       set rating_count = s.c, rating_avg = s.a
      from (select count(*)::int as c, round(avg(rating)::numeric, 2) as a from reviews where target_supplier_id = r.target_supplier_id) s
     where p.id = r.target_supplier_id;
  end if;
  return null;
end $$;

drop trigger if exists reviews_rating on public.reviews;
create trigger reviews_rating after insert or update or delete on public.reviews
  for each row execute function public.refresh_rating();
-- Функция триггера: снаружи (через API) её вызывать не нужно
revoke execute on function public.refresh_rating() from public, anon, authenticated;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.reviews enable row level security;

notify pgrst, 'reload schema';
