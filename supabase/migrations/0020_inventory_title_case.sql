-- ════════════════════════════════════════════════════════════════════════════
-- 0020 · Title-case inventory item names: "hand file 10 length 21" → "Hand File 10 Length 21"
-- Same rule as 0019 (only all-lower or all-upper names change; mixed case is kept).
-- Mirrors NAME_COLS in src/data/index.ts and titleCaseName() in src/lib/utils.ts.
-- ════════════════════════════════════════════════════════════════════════════

create or replace function app.title_item_name_trg() returns trigger language plpgsql as $$
begin
  new.name := app.title_name(new.name);
  return new;
end $$;

drop trigger if exists title_name on public.inventory_items;
create trigger title_name before insert or update of name on public.inventory_items for each row execute function app.title_item_name_trg();

-- backfill (only rows that change)
update public.inventory_items set name = app.title_name(name) where name is distinct from app.title_name(name);
