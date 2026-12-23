-- TauAppAll — реферальная система.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.
-- Сама система включается переменной REFERRALS_ENABLED=true на Vercel (по умолчанию выключена).

-- Кто пригласил пользователя (заполняется один раз — при первом входе по ссылке)
alter table public.users add column if not exists referred_by bigint references public.users(id) on delete set null;
create index if not exists users_referred_by_idx on public.users (referred_by);

-- Выданные награды. unique (invitee_id, kind) — за одного приглашённого награда выдаётся только один раз.
create table if not exists public.referral_rewards (
  id          uuid primary key default gen_random_uuid(),
  inviter_id  bigint not null references public.users(id) on delete cascade,
  invitee_id  bigint not null references public.users(id) on delete cascade,
  kind        text not null check (kind in ('master', 'supplier')),
  bonus       integer not null default 0,   -- сколько публикаций получил пригласивший
  created_at  timestamptz not null default now(),
  unique (invitee_id, kind)
);
create index if not exists referral_rewards_inviter_idx on public.referral_rewards (inviter_id, created_at desc);

-- Атомарно добавить бесплатные публикации
create or replace function public.add_free_publications(p_user bigint, p_amount integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  update users set free_left = free_left + greatest(p_amount, 0) where id = p_user;
end $$;

-- Безопасность: доступ только через сервер приложения
alter table public.referral_rewards enable row level security;
revoke execute on function public.add_free_publications(bigint, integer) from public, anon, authenticated;
