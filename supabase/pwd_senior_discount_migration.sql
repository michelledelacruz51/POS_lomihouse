alter table public.products
    add column if not exists discount_eligible boolean not null default false;

alter table public.orders
    add column if not exists subtotal_before_discount numeric(10,2) not null default 0,
    add column if not exists discount_type text,
    add column if not exists discount_amount numeric(10,2) not null default 0,
    add column if not exists senior_discount_amount numeric(10,2) not null default 0,
    add column if not exists pwd_discount_amount numeric(10,2) not null default 0,
    add column if not exists vat_exempt_sales numeric(10,2) not null default 0,
    add column if not exists vat_removed numeric(10,2) not null default 0,
    add column if not exists vat_amount numeric(10,2) not null default 0,
    add column if not exists discount_details jsonb not null default '[]'::jsonb;

do $$
begin
    if to_regprocedure(
        'public.confirm_restaurant_order_without_discounts(uuid,jsonb)'
    ) is null then
        if to_regprocedure(
            'public.confirm_restaurant_order(uuid,jsonb)'
        ) is null then
            raise exception 'Run supabase/schema.sql before this migration.';
        end if;
        execute
            'alter function public.confirm_restaurant_order(uuid, jsonb) '
            'rename to confirm_restaurant_order_without_discounts';
    end if;
end;
$$;

create or replace function public.confirm_restaurant_order(
    p_user_id uuid,
    p_order jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    result_value jsonb;
    order_id_value bigint;
    subtotal_value numeric(10,2);
    final_total_value numeric(10,2);
    delivery_fee_value numeric(10,2);
    detail_discount_value numeric(10,2);
    detail_senior_value numeric(10,2);
    detail_pwd_value numeric(10,2);
    detail_expected_discount_value numeric(10,2);
    detail_exempt_sales_value numeric(10,2);
    detail_vat_removed_value numeric(10,2);
    detail_count integer;
    discount_type_value text := nullif(p_order->>'discount_type', '');
    discount_amount_value numeric(10,2) :=
        coalesce(nullif(p_order->>'discount_amount', '')::numeric, 0);
    senior_discount_value numeric(10,2) :=
        coalesce(nullif(p_order->>'senior_discount_amount', '')::numeric, 0);
    pwd_discount_value numeric(10,2) :=
        coalesce(nullif(p_order->>'pwd_discount_amount', '')::numeric, 0);
    vat_exempt_sales_value numeric(10,2) :=
        coalesce(nullif(p_order->>'vat_exempt_sales', '')::numeric, 0);
    vat_removed_value numeric(10,2) :=
        coalesce(nullif(p_order->>'vat_removed', '')::numeric, 0);
    vat_amount_value numeric(10,2) :=
        coalesce(nullif(p_order->>'vat_amount', '')::numeric, 0);
    discount_details_value jsonb :=
        coalesce(p_order->'discount_details', '[]'::jsonb);
begin
    if jsonb_typeof(p_order->'items') <> 'array'
       or jsonb_typeof(discount_details_value) <> 'array' then
        return jsonb_build_object(
            'success', false,
            'detail', 'The order or statutory discount details are invalid.'
        );
    end if;

    select coalesce(
        sum((value->>'price')::numeric * (value->>'quantity')::integer),
        0
    )::numeric(10,2)
      into subtotal_value
      from jsonb_array_elements(p_order->'items') as items(value);

    delivery_fee_value :=
        coalesce(nullif(p_order->>'delivery_fee', '')::numeric, 0);

    select
        count(*)::integer,
        coalesce(sum((value->>'discount_amount')::numeric), 0)::numeric(10,2),
        coalesce(sum((value->>'discount_amount')::numeric)
            filter (where value->>'type' = 'SC'), 0)::numeric(10,2),
        coalesce(sum((value->>'discount_amount')::numeric)
            filter (where value->>'type' = 'PWD'), 0)::numeric(10,2),
        coalesce(sum(round((value->>'vat_exempt_sales')::numeric * 0.20, 2)),
            0)::numeric(10,2),
        coalesce(sum((value->>'vat_exempt_sales')::numeric), 0)::numeric(10,2),
        coalesce(sum((value->>'vat_removed')::numeric), 0)::numeric(10,2)
      into detail_count,
           detail_discount_value,
           detail_senior_value,
           detail_pwd_value,
           detail_expected_discount_value,
           detail_exempt_sales_value,
           detail_vat_removed_value
      from jsonb_array_elements(discount_details_value) as details(value);

    if jsonb_typeof(discount_details_value) <> 'array'
       or discount_amount_value < 0
       or senior_discount_value < 0
       or pwd_discount_value < 0
       or vat_exempt_sales_value < 0
       or vat_removed_value < 0
       or vat_amount_value < 0
       or round(senior_discount_value + pwd_discount_value, 2)
            <> discount_amount_value
       or detail_discount_value <> discount_amount_value
       or detail_senior_value <> senior_discount_value
       or detail_pwd_value <> pwd_discount_value
       or detail_expected_discount_value <> discount_amount_value
       or detail_exempt_sales_value <> vat_exempt_sales_value
       or detail_vat_removed_value <> vat_removed_value
       or (discount_amount_value = 0 and detail_count > 0
           and vat_exempt_sales_value = 0 and vat_removed_value = 0) then
        return jsonb_build_object(
            'success', false,
            'detail', 'The statutory discount calculation is invalid.'
        );
    end if;

    if vat_exempt_sales_value + vat_removed_value > subtotal_value
       or discount_amount_value > vat_exempt_sales_value * 0.20 + detail_count * 0.01
       or vat_removed_value > subtotal_value then
        return jsonb_build_object(
            'success', false,
            'detail', 'The statutory discount exceeds the eligible purchase amount.'
        );
    end if;

    if p_order ? 'vat_amount'
       and vat_amount_value <>
            round(
                (subtotal_value - vat_exempt_sales_value - vat_removed_value)
                * 0.12 / 1.12,
                2
            ) then
        return jsonb_build_object(
            'success', false,
            'detail', 'The VAT amount does not match the exempt purchase calculation.'
        );
    end if;
    if subtotal_value - vat_removed_value - discount_amount_value
        + delivery_fee_value < 0 then
        return jsonb_build_object(
            'success', false,
            'detail', 'The calculated order total is invalid.'
        );
    end if;

    if not (p_order ? 'vat_amount') then
        vat_amount_value := round(
            (subtotal_value - vat_exempt_sales_value - vat_removed_value)
            * 0.12 / 1.12,
            2
        );
    end if;

    if discount_amount_value > 0
       and discount_type_value not in ('SC', 'PWD', 'Mixed') then
        return jsonb_build_object(
            'success', false,
            'detail', 'The statutory discount type is invalid.'
        );
    end if;

    result_value :=
        public.confirm_restaurant_order_without_discounts(p_user_id, p_order);
    if result_value->>'success' <> 'true' then
        return result_value;
    end if;

    order_id_value := (result_value->>'order_id')::bigint;

    select coalesce(sum(oi.total), 0)::numeric(10,2)
      into subtotal_value
      from public.order_items oi
     where oi.user_id = p_user_id
       and oi.order_id = order_id_value;

    select coalesce(o.delivery_fee, 0)::numeric(10,2)
      into delivery_fee_value
      from public.orders o
     where o.user_id = p_user_id
       and o.id = order_id_value;

    final_total_value := round(
        subtotal_value - vat_removed_value - discount_amount_value
            + delivery_fee_value,
        2
    );
    if final_total_value < 0 then
        return jsonb_build_object(
            'success', false,
            'detail', 'The calculated order total is invalid.'
        );
    end if;

    update public.orders
       set total = final_total_value,
           subtotal_before_discount = subtotal_value,
           discount_type = case
               when detail_count = 0 then null
               else discount_type_value
           end,
           discount_amount = discount_amount_value,
           senior_discount_amount = senior_discount_value,
           pwd_discount_amount = pwd_discount_value,
           vat_exempt_sales = vat_exempt_sales_value,
           vat_removed = vat_removed_value,
           vat_amount = vat_amount_value,
           discount_details = discount_details_value
     where user_id = p_user_id
       and id = order_id_value;

    update public.payments
       set amount = final_total_value
     where user_id = p_user_id
       and order_id = order_id_value
       and status = 'Paid';

    return result_value || jsonb_build_object(
        'total', final_total_value,
        'subtotal_before_discount', subtotal_value,
        'discount_type', case
            when detail_count = 0 then null
            else discount_type_value
        end,
        'discount_amount', discount_amount_value,
        'senior_discount_amount', senior_discount_value,
        'pwd_discount_amount', pwd_discount_value,
        'vat_exempt_sales', vat_exempt_sales_value,
        'vat_removed', vat_removed_value,
        'vat_amount', vat_amount_value,
        'discount_details', discount_details_value
    );
end;
$$;

revoke all on function public.confirm_restaurant_order(uuid, jsonb)
    from public, anon, authenticated;
grant execute on function public.confirm_restaurant_order(uuid, jsonb)
    to service_role;
