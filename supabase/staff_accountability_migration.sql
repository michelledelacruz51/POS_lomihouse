-- PART 7: STAFF ACCOUNTABILITY AND TRANSACTION HISTORY
-- Database support for tracing every transaction to a stable staff record.
--
-- The orders.staff_id / orders.staff_name columns already exist and are always
-- written server-side from the active staff clock session (see
-- confirm_restaurant_order). This migration adds the supporting indexes and a
-- guard so historical staff attribution cannot be lost.

begin;

-- Fast lookup of a transaction's staff attribution and of all transactions
-- belonging to one staff member (used by the accountability filters).
create index if not exists orders_staff_created_idx
    on public.orders (user_id, staff_id, created_at desc);

create index if not exists orders_transaction_lookup_idx
    on public.orders (user_id, order_number);

-- Void and manager-authorization audit lookups by order.
create index if not exists order_void_audit_order_idx
    on public.order_void_audit (user_id, order_id);

create index if not exists manager_authorization_audit_order_idx
    on public.manager_authorization_audit (user_id, related_order_id, created_at desc);

-- Preserve historical staff attribution: once a transaction is confirmed, it
-- can never be detached from the staff member who processed it. This closes the
-- case where a stray update clears staff_id/staff_name.
create or replace function public.guard_restaurant_order_staff_attribution()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if old.confirmed_at is not null then
        if new.staff_id is distinct from old.staff_id
           or new.staff_name is distinct from old.staff_name then
            raise exception 'A confirmed transaction retains its original staff attribution.';
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists orders_guard_staff_attribution on public.orders;
create trigger orders_guard_staff_attribution
before update on public.orders
for each row
execute function public.guard_restaurant_order_staff_attribution();

-- Backfill attribution for any legacy confirmed order that still references a
-- staff record by ID but is missing a denormalised name.
update public.orders o
   set staff_name = coalesce(o.staff_name, s.name)
  from public.staff s
 where o.staff_id = s.id
   and o.user_id = s.user_id
   and o.staff_name is null;

commit;
