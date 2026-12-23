-- TauAppAll — напоминание «объявление скоро снимется» и отзыв после покупки.
-- Запускать один раз в Supabase → SQL Editor. Повторный запуск безопасен.

-- 1. Для какого срока объявления уже напомнили (после продления срок новый — напомним снова)
alter table public.listings add column if not exists expiry_reminded_for timestamptz;

-- 2. Обращения «Написать» / WhatsApp: через сутки бот спросит покупателя «Купили? Оцените продавца».
--    Одна строка на пару «покупатель — продавец» (мастер или поставщик).
create table if not exists public.contact_events (
  id                 bigserial primary key,
  buyer_id           bigint not null references public.users(id) on delete cascade,
  target_key         text not null,                                             -- 'u:<id мастера>' или 's:<id поставщика>'
  target_user_id     bigint references public.users(id) on delete cascade,
  target_supplier_id uuid references public.suppliers(id) on delete cascade,
  kind               text not null,                                             -- listing / product / service / used / offer
  title              text,
  first_at           timestamptz not null default now(),
  last_at            timestamptz not null default now(),
  asked_at           timestamptz,                                               -- когда спросили об отзыве
  asked_msg_id       bigint,                                                    -- сообщение бота с вопросом (ответ на него — текст отзыва)
  answer             smallint,                                                  -- 0 — не покупал, 1–5 — оценка
  unique (buyer_id, target_key)
);
create index if not exists contact_events_ask on public.contact_events (asked_at, last_at);
alter table public.contact_events enable row level security;

notify pgrst, 'reload schema';
