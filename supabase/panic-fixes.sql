-- Исправления специалистов из группы «Архив паник».
-- Специалист отвечает (reply) на файл паники в группе: «на самом деле шлейф зарядки, поменяли — заработало».
-- Бот сохраняет ответ сюда и ставит ✍. Потом по этим исправлениям пополняется база кодов (Excel + panic_rules).
-- Запускать один раз в Supabase → SQL Editor. Повторный запуск безопасен.

create table if not exists public.panic_fixes (
  id         bigserial primary key,
  report_id  bigint not null references public.panic_reports(id) on delete cascade,
  author_id  bigint,                 -- Telegram ID специалиста (не обязательно пользователь TauAppAll)
  author     text,                   -- имя специалиста
  text       text not null,          -- что написал специалист
  msg_id     bigint,                 -- номер его сообщения в группе архива
  status     text not null default 'new' check (status in ('new', 'added', 'rejected')),
  note       text,                   -- что сделали: «добавлено правило 0x800 для iPhone 14»
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists panic_fixes_status on public.panic_fixes (status, created_at desc);
create index if not exists panic_fixes_report on public.panic_fixes (report_id);
alter table public.panic_fixes enable row level security;

notify pgrst, 'reload schema';
