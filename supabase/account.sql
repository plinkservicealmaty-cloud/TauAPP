-- Удаление аккаунта по просьбе пользователя (требование Google Play и App Store).
-- Удаляются профиль и всё, что к нему привязано (объявления, заявки, отклики, услуги, отзывы, подписки) — каскадом.
-- Разборы panic остаются без привязки к человеку: они пополняют базу ошибок.
-- Запускать один раз в Supabase → SQL Editor. Повторный запуск безопасен.

-- 1. Разборы panic при удалении аккаунта не удаляются, а обезличиваются
alter table public.panic_reports alter column user_id drop not null;
alter table public.panic_reports drop constraint if exists panic_reports_user_id_fkey;
alter table public.panic_reports
  add constraint panic_reports_user_id_fkey foreign key (user_id) references public.users(id) on delete set null;

-- 2. Защита от злоупотреблений: удалил аккаунт → зарегистрировался заново → снова бесплатные публикации и токены.
--    Храним только хэш номера Telegram и остатки — без имени, телефона и прочих данных.
create table if not exists public.deleted_users (
  id_hash      text primary key,
  free_left    integer not null default 0,
  panic_tokens integer not null default 0,
  deleted_at   timestamptz not null default now()
);
alter table public.deleted_users enable row level security;

create or replace function public.deleted_hash(p_id bigint)
returns text language sql immutable as $$
  select encode(sha256(convert_to('tauappall-deleted:' || p_id::text, 'UTF8')), 'hex')
$$;

-- При повторной регистрации: остатки не больше, чем были при удалении; приглашение заново не засчитывается
create or replace function public.restore_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select * into d from deleted_users where id_hash = deleted_hash(new.id);
  if found then
    new.free_left    := least(new.free_left, d.free_left);
    new.panic_tokens := least(new.panic_tokens, d.panic_tokens);
    new.referred_by  := null;
    new.panic_ref_paid := true;
  end if;
  return new;
end $$;
drop trigger if exists users_restore_limits on public.users;
create trigger users_restore_limits before insert on public.users
  for each row execute function public.restore_limits();

-- 3. Удаление одним действием (всё или ничего). Возвращает 'deleted', 'blocked' или 'not_found'.
create or replace function public.delete_account(p_user bigint)
returns text language plpgsql security definer set search_path = public as $$
declare u record;
begin
  select * into u from users where id = p_user for update;
  if not found then return 'not_found'; end if;

  insert into deleted_users (id_hash, free_left, panic_tokens)
  values (deleted_hash(p_user), u.free_left, u.panic_tokens)
  on conflict (id_hash) do update
    set free_left    = least(deleted_users.free_left, excluded.free_left),
        panic_tokens = least(deleted_users.panic_tokens, excluded.panic_tokens),
        deleted_at   = now();

  update panic_reports set user_id = null, feedback_note = null where user_id = p_user;
  delete from users where id = p_user; -- остальное удаляется каскадом

  -- Заблокированный не должен вернуться «с чистого листа»: остаётся только номер и отметка о блокировке
  if u.blocked then
    insert into users (id, blocked, free_left, panic_tokens, broadcast_off) values (p_user, true, 0, 0, true);
    return 'blocked';
  end if;
  return 'deleted';
end $$;

revoke execute on function public.delete_account(bigint) from public, anon, authenticated;
revoke execute on function public.restore_limits() from public, anon, authenticated;
revoke execute on function public.deleted_hash(bigint) from public, anon, authenticated;

notify pgrst, 'reload schema';
