-- TauAppAll — WhatsApp-канал к поставщикам для заявок «Ищу запчасть».
-- Бот (WhatsApp Cloud API от Meta) пишет поставщикам, которых нет в приложении: «Ищут дисплей iPhone 15 Pro Max — есть?»,
-- а их ответы («есть, 55000 ориг») превращает в предложения, которые мастер видит как обычные.
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run. Повторный запуск безопасен.
-- Нужны уже выполненные wanted.sql и suppliers.sql.

-- 1. Поставщики, с которыми бот общается в WhatsApp (добавляет админ)
create table if not exists public.wa_suppliers (
  id              uuid primary key default gen_random_uuid(),
  phone           text not null unique,              -- только цифры в международном формате: 77011234567
  company         text not null,
  contact_name    text,
  city            text,
  brands          text[] not null default '{}',      -- какие бренды возит; пусто — любые
  categories      text[] not null default '{}',      -- категории поставщика (Дисплеи, Аккумуляторы…); пусто — любые детали
  supplier_id     uuid references public.suppliers(id) on delete set null, -- та же компания в приложении (если есть)
  -- active — получает заявки, paused — временно не пишем, blocked — заблокирован админом
  status          text not null default 'active' check (status in ('active', 'paused', 'blocked')),
  opted_out       boolean not null default false,    -- ответил «Стоп»
  last_inbound_at timestamptz,                       -- последний ответ поставщика (24-часовое окно WhatsApp)
  last_sent_at    timestamptz,
  sent_count      integer not null default 0,
  reply_count     integer not null default 0,
  note            text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- 2. Журнал сообщений в обе стороны (для админки и для привязки ответов к заявкам)
create table if not exists public.wa_messages (
  id             bigserial primary key,
  wa_supplier_id uuid references public.wa_suppliers(id) on delete cascade,
  phone          text not null,
  request_id     uuid references public.wanted_requests(id) on delete set null,
  direction      text not null check (direction in ('in', 'out')),
  kind           text not null default 'text',       -- text | template | ack | ask | status
  wa_id          text unique,                        -- идентификатор сообщения в WhatsApp (wamid…)
  reply_to       text,                               -- на какое сообщение бота ответил поставщик
  text           text,
  status         text not null default 'sent',       -- out: sent / delivered / read / failed; in: received / handled / unknown
  error          text,
  parsed         jsonb,                              -- как бот понял ответ (цена, качество…)
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists wa_messages_supplier_idx on public.wa_messages (wa_supplier_id, created_at desc);
create index if not exists wa_messages_request_idx  on public.wa_messages (request_id);
create index if not exists wa_messages_phone_idx    on public.wa_messages (phone, created_at desc);
create index if not exists wa_messages_created_idx  on public.wa_messages (created_at desc);

-- 3. Какую заявку какому поставщику отправили (короткий код №A1B2 — чтобы понять, на что отвечают)
create table if not exists public.wa_dispatches (
  request_id     uuid not null references public.wanted_requests(id) on delete cascade,
  wa_supplier_id uuid not null references public.wa_suppliers(id) on delete cascade,
  code           text not null,
  wa_id          text,
  -- sent — отправлено, failed — не доставлено, offered — предложил цену, declined — ответил «нет»
  status         text not null default 'sent' check (status in ('sent', 'failed', 'offered', 'declined')),
  error          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  primary key (request_id, wa_supplier_id)
);
create index if not exists wa_dispatches_supplier_idx on public.wa_dispatches (wa_supplier_id, created_at desc);

-- 4. Предложения от WhatsApp-поставщиков: seller_id пуст, заполнен wa_supplier_id
alter table public.wanted_offers alter column seller_id drop not null;
alter table public.wanted_offers add column if not exists wa_supplier_id uuid references public.wa_suppliers(id) on delete cascade;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'wanted_offers_author_chk') then
    alter table public.wanted_offers add constraint wanted_offers_author_chk check (seller_id is not null or wa_supplier_id is not null);
  end if;
end $$;
create unique index if not exists wanted_offers_wa_uniq on public.wanted_offers (request_id, wa_supplier_id) where wa_supplier_id is not null;

-- Безопасность: как и остальные таблицы — доступ только через сервер приложения
alter table public.wa_suppliers  enable row level security;
alter table public.wa_messages   enable row level security;
alter table public.wa_dispatches enable row level security;

notify pgrst, 'reload schema';
