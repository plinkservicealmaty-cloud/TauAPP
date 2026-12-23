-- TauAppAll — загрузка товаров поставщика из прайса Kaspi (XML).
-- Выполнить ОДИН раз: Supabase → SQL Editor → New query → вставить всё → Run.

-- Артикул (sku) из прайса: по нему повторная загрузка обновляет цену и наличие, а не создаёт дубли.
alter table public.supplier_products add column if not exists sku text;
create unique index if not exists supplier_products_sku_uniq on public.supplier_products (supplier_id, sku);

notify pgrst, 'reload schema';
