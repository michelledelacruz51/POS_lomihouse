begin;

alter table public.orders
    add column if not exists created_at timestamptz;

update public.orders o
   set created_at = coalesce(
       nullif(to_jsonb(o)->>'confirmed_at', '')::timestamptz,
       now()
   )
 where o.created_at is null;

alter table public.orders
    alter column created_at set default now(),
    alter column created_at set not null;

notify pgrst, 'reload schema';

commit;
