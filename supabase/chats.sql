-- TauAppAll — чаты между мастерами внутри приложения.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run. Повторный запуск безопасен.
--
-- Диалог — всегда между двумя людьми (a_id < b_id, чтобы не было двух чатов на одну пару).
-- Сообщения: текст и/или фото. Админ видит все чаты в Админке (об этом сказано в политике конфиденциальности).

create table if not exists public.chats (
  id          uuid primary key default gen_random_uuid(),
  a_id        bigint not null references public.users(id) on delete cascade,
  b_id        bigint not null references public.users(id) on delete cascade,
  -- Откуда начали: объявление / товар поставщика / заявка «Ищу» / разбор panic (для подписи «по объявлению …»)
  about_kind  text,
  about_id    text,
  about_title text,
  last_text   text,                               -- превью последнего сообщения для списка
  last_at     timestamptz not null default now(),
  last_from   bigint,
  a_read_at   timestamptz not null default now(), -- когда a последний раз открывал чат
  b_read_at   timestamptz not null default now(),
  a_deleted   boolean not null default false,     -- «удалил у себя»: скрыт в списке, пока не придёт новое
  b_deleted   boolean not null default false,
  flagged     boolean not null default false,     -- есть жалоба — админ посмотрит
  created_at  timestamptz not null default now(),
  constraint chats_pair_order check (a_id < b_id),
  constraint chats_pair_uniq unique (a_id, b_id)
);
create index if not exists chats_a_idx on public.chats (a_id, last_at desc);
create index if not exists chats_b_idx on public.chats (b_id, last_at desc);
create index if not exists chats_last_idx on public.chats (last_at desc);

create table if not exists public.chat_messages (
  id         bigserial primary key,
  chat_id    uuid not null references public.chats(id) on delete cascade,
  from_id    bigint not null references public.users(id) on delete cascade,
  text       text,
  photo      text,                                -- ссылка на фото в нашем хранилище
  deleted_by bigint,                              -- админ удалил сообщение (текст и фото скрыты, строка остаётся)
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_chat_idx on public.chat_messages (chat_id, id);

-- Жалобы на чат (кнопка «Пожаловаться» в переписке)
create table if not exists public.chat_reports (
  id          bigserial primary key,
  chat_id     uuid not null references public.chats(id) on delete cascade,
  reporter_id bigint not null,
  reason      text,
  status      text not null default 'open',       -- open / closed
  created_at  timestamptz not null default now()
);
create index if not exists chat_reports_open_idx on public.chat_reports (status, created_at desc);

-- Пользователь заблокировал собеседника (тот не может ему писать)
create table if not exists public.chat_blocks (
  user_id    bigint not null references public.users(id) on delete cascade,
  blocked_id bigint not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, blocked_id)
);

-- Сколько непрочитанных у пользователя (для значка в меню): чаты, где последнее сообщение не от него и новее его read_at
create or replace function public.chat_unread(p_user bigint)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.chats c
  where (c.a_id = p_user and not c.a_deleted and c.last_from is not null and c.last_from <> p_user and c.last_at > c.a_read_at)
     or (c.b_id = p_user and not c.b_deleted and c.last_from is not null and c.last_from <> p_user and c.last_at > c.b_read_at);
$$;
revoke all on function public.chat_unread(bigint) from public, anon, authenticated;

-- Разбор panic: откуда пришёл — bot / app / archive (раньше было только bot и archive)
alter table public.panic_reports add column if not exists source text;

alter table public.chats enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reports enable row level security;
alter table public.chat_blocks enable row level security;
