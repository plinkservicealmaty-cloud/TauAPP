-- TauAppAll — разбор panic-full в боте и консультации специалиста.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.
-- Нужен уже выполненный schema.sql. Саму базу кодов загружают в админке: Админ-панель → Panic → «Загрузить Excel».

-- 1. База кодов (из листа «База для бота» в Panic_обработанная.xlsx). При загрузке Excel заменяется целиком.
create table if not exists public.panic_rules (
  id        bigserial primary key,
  models    text[] not null default '{}',   -- модели как в приложении: «iPhone 13 mini»
  general   boolean not null default false, -- общее правило для всех моделей
  code      text not null,                  -- 0x400000 или признак: ANS2, mic1, DCP PANIC…
  ctype     text not null check (ctype in ('HEX', 'текст')),
  cause     text not null,
  fix       text not null default '',       -- что менять
  category  text not null default '',
  keywords  text not null default '',       -- слова для поиска запчасти у поставщиков
  solder    boolean not null default false, -- нужна пайка
  note      text,
  src       text,
  advice    text                            -- советы мастеру от автора базы (через «;»)
);
-- Если таблица создана раньше (без советов) — добавляем колонку. Файл можно выполнить повторно.
alter table public.panic_rules add column if not exists advice text;

-- Модель телефона по коду из файла: iPhone14,7 → iPhone 14 (лист «Модели»)
create table if not exists public.panic_models (
  product text primary key,
  model   text not null
);

-- Когда и кем загружена база
create table if not exists public.panic_imports (
  id         bigserial primary key,
  admin_id   bigint,
  file_name  text,
  rules      integer not null default 0,
  models     integer not null default 0,
  created_at timestamptz not null default now()
);

-- 2. Разборы: модель, iOS, коды и ответ бота. Сам файл — в Telegram-группе архива (см. ниже).
create table if not exists public.panic_reports (
  id            bigserial primary key,
  user_id       bigint not null references public.users(id) on delete cascade,
  product       text,
  model         text,
  ios           text,
  initiator     text,
  first_line    text,
  codes         text[] not null default '{}',
  result        jsonb not null default '{}',
  recognized    boolean not null default false,
  feedback      smallint check (feedback in (-1, 1)), -- ✅ 1 / ❌ -1
  feedback_note text,                                  -- «что оказалось на самом деле»
  feedback_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists panic_reports_created_idx on public.panic_reports (created_at desc);
create index if not exists panic_reports_user_idx    on public.panic_reports (user_id, created_at desc);

-- Архив паник: файлы лежат в закрытой Telegram-группе (PANIC_ARCHIVE_CHAT_ID), здесь — file_id и номер сообщения.
-- source: bot — из бота, archive — из «Проверки архива» в админке. Файл можно выполнить повторно.
alter table public.panic_reports add column if not exists file_id text;
alter table public.panic_reports add column if not exists archive_msg_id bigint;
alter table public.panic_reports add column if not exists source text not null default 'bot';
alter table public.panic_reports add column if not exists rechecked_at timestamptz;

-- 3. Консультации: бот пересылает вопросы мастера в группу специалистов и ответы обратно — без имени специалиста
create table if not exists public.consults (
  id          bigserial primary key,
  user_id     bigint not null references public.users(id) on delete cascade,
  report_id   bigint references public.panic_reports(id) on delete set null,
  status      text not null default 'open' check (status in ('open', 'closed')),
  root_msg_id integer,          -- первое сообщение в группе специалистов
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists consults_user_idx on public.consults (user_id, status);

-- Какое сообщение в группе к какой консультации относится (специалист отвечает реплаем)
create table if not exists public.consult_msgs (
  msg_id     integer primary key,
  consult_id bigint not null references public.consults(id) on delete cascade
);

-- 4. Токены разбора: каждому 7 на старте; 1 токен — за разбор, где ошибка найдена (не нашли — бесплатно).
--    Пригласившему +2 токена, когда приглашённый коллега пришлёт свой первый panic-full.
alter table public.users add column if not exists panic_tokens integer not null default 7;
alter table public.users add column if not exists panic_ref_paid boolean not null default false;
alter table public.users add column if not exists referred_by bigint references public.users(id) on delete set null;

-- Списать 1 токен. Возвращает остаток или -1, если токенов нет.
create or replace function public.use_panic_token(p_user bigint)
returns integer language plpgsql security definer set search_path = public as $$
declare rest integer;
begin
  update users set panic_tokens = panic_tokens - 1 where id = p_user and panic_tokens > 0 returning panic_tokens into rest;
  return coalesce(rest, -1);
end $$;

-- Добавить токены (за приглашение или вручную из админки). Возвращает новый остаток.
create or replace function public.add_panic_tokens(p_user bigint, p_amount integer)
returns integer language plpgsql security definer set search_path = public as $$
declare rest integer;
begin
  update users set panic_tokens = greatest(panic_tokens + p_amount, 0) where id = p_user returning panic_tokens into rest;
  return coalesce(rest, -1);
end $$;

revoke execute on function public.use_panic_token(bigint) from public, anon, authenticated;
revoke execute on function public.add_panic_tokens(bigint, integer) from public, anon, authenticated;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.panic_rules   enable row level security;
alter table public.panic_models  enable row level security;
alter table public.panic_imports enable row level security;
alter table public.panic_reports enable row level security;
alter table public.consults      enable row level security;
alter table public.consult_msgs  enable row level security;

notify pgrst, 'reload schema';
