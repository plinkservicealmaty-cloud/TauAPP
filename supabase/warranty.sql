-- TauAppAll — гарантия в объявлениях мастеров (0 — без гарантии, иначе дней).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run. Можно выполнить повторно.
alter table public.listings add column if not exists warranty_days integer not null default 0
  check (warranty_days >= 0 and warranty_days <= 365);
create index if not exists listings_warranty_idx on public.listings (warranty_days) where warranty_days > 0;

notify pgrst, 'reload schema';
