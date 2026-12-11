-- Brief 07: stock and allotment (docs/ui-briefs/07-stock-allotment.md).
--
-- stock_matrix(outlet)          model → variant × colour: free / in transit / CTDMS-blocked / allotted
--                               cars, customers waiting (and mine), and the ageing of the free cars.
-- stock_queue_rows(variant, colour)  internal: every open booking of one variant + colour in the order
--                               the pool serves them, with readiness and a plain "why this order".
-- stock_queue(variant, colour)  the queue page: cars (oldest first) and customers in order.
-- my_waiting_customers()        a consultant's bookings still waiting for a car, with their place.
--
-- Additive. The pool rules themselves (pool_recompute, allot_vehicle, pool_fast_track …) are unchanged:
-- these functions only read and explain them.

-- Days since TKM invoiced the car, as of today in India (the stock statement gives it as of its date).
create or replace function public.vehicle_age_days(v vehicles)
returns int
language sql
stable
set search_path to 'public'
as $$
  select coalesce(((now() at time zone 'Asia/Kolkata')::date - v.tkm_invoice_date)::int, v.days_since_invoice);
$$;

create or replace function public.stock_matrix(p_outlet_id uuid default null)
returns table(model_id uuid, model text, variant_id uuid, variant text, color_id uuid, color text,
              free int, in_transit int, blocked int, allotted int, waiting int, my_waiting int,
              age_0_30 int, age_31_60 int, age_61_90 int, age_90 int, oldest_days int)
language plpgsql
stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
begin
  if not has_right('stock_free', 'view') then
    raise exception 'You do not have access to stock';
  end if;
  return query
  with cars as (
    select v.variant_id, v.color_id, v.source::text as source, v.ctdms_block_status::text as ctdms_block_status, vehicle_age_days(v) as age,
           vehicle_allotable(v) as free_ok,
           exists (select 1 from allotments a where a.vehicle_id = v.id and a.released_at is null)
             and not exists (select 1 from billing_requests r where r.vehicle_id = v.id and r.status = 'invoiced') as allotted_ok
    from vehicles v
    where v.variant_id is not null and v.color_id is not null
      and (p_outlet_id is null or v.outlet_id = p_outlet_id)
  ),
  c as (
    select variant_id, color_id,
           count(*) filter (where free_ok)::int as free,
           count(*) filter (where free_ok and source = 'transit')::int as in_transit,
           count(*) filter (where free_ok and coalesce(ctdms_block_status, '') in ('Blocked', 'Alloted'))::int as blocked,
           count(*) filter (where allotted_ok)::int as allotted,
           count(*) filter (where free_ok and coalesce(age, 0) <= 30)::int as a1,
           count(*) filter (where free_ok and age between 31 and 60)::int as a2,
           count(*) filter (where free_ok and age between 61 and 90)::int as a3,
           count(*) filter (where free_ok and age > 90)::int as a4,
           max(age) filter (where free_ok)::int as oldest
    from cars group by 1, 2
  ),
  w as (
    select b.variant_id, b.color_id, count(*)::int as waiting,
           count(*) filter (where b.employee_id = current_employee_id())::int as mine
    from bookings b
    where b.status = 'booked' and b.variant_id is not null and b.color_id is not null and booking_allotable(b.id)
      and (p_outlet_id is null or b.outlet_id = p_outlet_id)
    group by 1, 2
  ),
  k as (
    select coalesce(c.variant_id, w.variant_id) as variant_id, coalesce(c.color_id, w.color_id) as color_id,
           coalesce(c.free, 0) as free, coalesce(c.in_transit, 0) as in_transit, coalesce(c.blocked, 0) as blocked,
           coalesce(c.allotted, 0) as allotted, coalesce(w.waiting, 0) as waiting, coalesce(w.mine, 0) as mine,
           coalesce(c.a1, 0) as a1, coalesce(c.a2, 0) as a2, coalesce(c.a3, 0) as a3, coalesce(c.a4, 0) as a4, c.oldest
    from c full join w on w.variant_id = c.variant_id and w.color_id = c.color_id
  )
  select mo.id, mo.name, va.id, va.name, co.id, co.name, k.free, k.in_transit, k.blocked, k.allotted, k.waiting, k.mine,
         k.a1, k.a2, k.a3, k.a4, k.oldest
  from k
  join variants va on va.id = k.variant_id
  join models mo on mo.id = va.model_id
  join colors co on co.id = k.color_id
  where k.free + k.allotted + k.waiting > 0
  order by mo.name, va.name, co.name;
end;
$$;
grant execute on function public.stock_matrix(uuid) to authenticated;

-- Every open booking of one variant + colour, in the order the pool serves them (the same order as
-- pool_detail), after the ones that already have a car and before held bookings, with what each still needs and why it stands where it does.
create or replace function public.stock_queue_rows(p_variant_id uuid, p_color_id uuid)
returns table(booking_id uuid, employee_id uuid, customer_name text, customer_mobile text, ctdms_order_no text,
              outlet text, consultant text, booking_date date, place text, queue_position int, fast_tracked boolean,
              fast_track_reason text, completed_at timestamptz, win_path text, finance_status text, financier text,
              do_number text, cash_percent numeric, docket_complete boolean, price_diff_blocked boolean, hold_reason text,
              vin text, vehicle_id uuid, why text)
language plpgsql
stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  cfg pool_config%rowtype;
  v_free int;
  v_size int;
begin
  select * into cfg from pool_config;
  v_free := pool_free_count(p_variant_id, p_color_id);
  v_size := pool_target_size(v_free);
  return query
  with qrows as (
    select bk.id, bk.employee_id, bk.customer_name, coalesce(cu.mobile, bk.customer_mobile) as mobile, bk.ctdms_order_booking_no,
           o.name as outlet, e.name as consultant, booking_order_date(bk) as bdate, bk.created_at,
           case when h.id is not null then 'hold'
                when pm.status = 'allotted' or al.id is not null then 'allotted'
                when cfg.enabled and pm.status = 'active' and pm.completed_at is not null then 'winner'
                when cfg.enabled and pm.status = 'active' then 'member'
                else 'queue' end as place,
           coalesce(pm.fast_tracked and pm.status = 'active', false) as fast_tracked, pm.fast_track_reason,
           case when pm.status in ('active', 'allotted') then pm.completed_at end as completed_at,
           case when pm.status in ('active', 'allotted') then pm.win_path::text end as win_path,
           fc.status::text as finance_status, fi.name as financier, fc.do_number,
           (select case when ac.deal_amount > 0 then floor(ac.cleared * 100 / ac.deal_amount) end from booking_account(bk.id) ac) as cash_percent,
           exists (select 1 from welcome_dockets w where w.booking_id = bk.id and w.status = 'complete') as docket_complete,
           price_diff_blocked(bk.id) as pd_blocked,
           h.reason as hold_reason, h.expected_resume_date,
           v.vin, v.id as vehicle_id, al.allotted_at
    from bookings bk
    left join pool_members pm on pm.booking_id = bk.id
    left join allotments al on al.booking_id = bk.id and al.released_at is null
    left join vehicles v on v.id = al.vehicle_id
    left join booking_holds h on h.booking_id = bk.id and h.resumed_at is null
    left join customers cu on cu.id = bk.customer_id
    left join outlets o on o.id = bk.outlet_id
    left join employees e on e.id = bk.employee_id
    left join finance_cases fc on fc.id = booking_lead_finance_case_id(bk.id)
    left join financiers fi on fi.id = fc.financier_id
    where bk.variant_id = p_variant_id and bk.color_id = p_color_id
      and (
        (bk.status = 'booked' and booking_allotable(bk.id))
        or (bk.status = 'allocated' and al.id is not null
            and not exists (select 1 from billing_requests r where r.booking_id = bk.id and r.status = 'invoiced'))
        or (bk.status = 'booked' and h.id is not null)
      )
  ),
  ranked as (
    select r.*,
           case when r.place in ('hold', 'allotted') then null
                else (row_number() over (partition by r.place in ('hold', 'allotted')
                                         order by case r.place when 'allotted' then 0 when 'winner' then 1 when 'member' then 2 else 3 end,
                                                  r.completed_at nulls last, r.bdate, r.created_at, r.id))::int end as pos
    from qrows r
  )
  select r.id, r.employee_id, r.customer_name, r.mobile, r.ctdms_order_booking_no, r.outlet, r.consultant, r.bdate, r.place,
         r.pos, r.fast_tracked, r.fast_track_reason, r.completed_at, r.win_path, r.finance_status, r.financier, r.do_number,
         r.cash_percent, r.docket_complete, r.pd_blocked, r.hold_reason, r.vin, r.vehicle_id,
         case
           when r.place = 'hold' then
             'On hold' || coalesce(' (' || r.hold_reason || ')', '') || ': out of the queue. Comes back with its booking date of '
             || to_char(r.bdate, 'DD Mon') || ' when resumed.'
           when r.place = 'allotted' then
             'Has car ' || coalesce(r.vin, 'allotted') || coalesce(' since ' || to_char(r.allotted_at at time zone 'Asia/Kolkata', 'DD Mon'), '') || '.'
           when not cfg.enabled then
             'The pool is off: cars go by booking date (' || to_char(r.bdate, 'DD Mon') || ') through Match & Allot.'
           when r.place = 'winner' then
             case when r.fast_tracked then 'Fast-tracked' || coalesce(' by the Outlet Head (' || r.fast_track_reason || ')', '') || '. '
                  else 'Completed ' || case r.win_path when 'do' then 'the DO' when 'cash' then cfg.cash_payment_percentage || '% payment' else '' end
                       || ' on ' || to_char(r.completed_at at time zone 'Asia/Kolkata', 'DD Mon') || '. ' end
             || 'Whoever completes first gets the oldest free car'
             || case when v_free > 0 then '; this one is next.' else ', as soon as one comes in.' end
           when r.place = 'member' then
             'In the pool: the earliest ' || v_size || ' booking' || case when v_size = 1 then '' else 's' end
             || ' by date share ' || v_free || ' free car' || case when v_free = 1 then '' else 's' end
             || '. Booked ' || coalesce(to_char(r.bdate, 'DD Mon'), '—') || '. Gets a car once '
             || case when r.finance_status is not null then 'the DO arrives (finance now: ' || initcap(replace(r.finance_status, '_', ' ')) || ')'
                     else cfg.cash_payment_percentage || '% is paid (now ' || coalesce(r.cash_percent, 0) || '%)' end
             || case when r.pd_blocked then '. Blocked until the price difference is collected or waived.' else '.' end
           else
             case when v_free = 0 then 'No free car of this colour. Waiting by booking date ('
                  else 'Waiting outside the pool, which holds the earliest ' || v_size || ' by booking date (this one: ' end
             || to_char(r.bdate, 'DD Mon') || '). Moves up as cars arrive or earlier bookings are served.'
         end
  from ranked r
  order by r.place <> 'allotted', r.pos nulls last, r.bdate;
end;
$$;
revoke execute on function public.stock_queue_rows(uuid, uuid) from public, anon, authenticated;

create or replace function public.stock_queue(p_variant_id uuid, p_color_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  v_all boolean := coalesce(current_employee_role_rank() <= 3, false);
  v_free int := pool_free_count(p_variant_id, p_color_id);
begin
  if not has_right('stock_free', 'view') then
    raise exception 'You do not have access to stock';
  end if;
  return jsonb_build_object(
    'variant', (select jsonb_build_object('id', va.id, 'name', va.name, 'model', mo.name, 'model_id', mo.id)
                from variants va join models mo on mo.id = va.model_id where va.id = p_variant_id),
    'color', (select jsonb_build_object('id', co.id, 'name', co.name) from colors co where co.id = p_color_id),
    'pool', (select jsonb_build_object('enabled', c.enabled, 'free', v_free, 'size', pool_target_size(v_free),
                                       'cash_percent', c.cash_payment_percentage) from pool_config c),
    'cars', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', v.id, 'vin', v.vin, 'source', v.source, 'location', v.location, 'yard', o.name, 'age', vehicle_age_days(v),
               'block', nullif(v.ctdms_block_status, 'Free'), 'in_pool', pool_vehicle_free(v), 'free', x.booking_id is null,
               'booking_id', x.booking_id, 'customer_name', x.customer_name, 'sent_for_billing', x.billing)
             order by x.booking_id is not null, v.source <> 'physical', vehicle_age_days(v) desc nulls last), '[]')
      from vehicles v
      left join outlets o on o.id = v.outlet_id
      left join lateral (
        select a.booking_id, b.customer_name,
               exists (select 1 from billing_requests r where r.booking_id = a.booking_id and r.status = 'pending') as billing
        from allotments a join bookings b on b.id = a.booking_id
        where a.vehicle_id = v.id and a.released_at is null
      ) x on true
      where v.variant_id = p_variant_id and v.color_id = p_color_id
        and (vehicle_allotable(v) or (x.booking_id is not null
             and not exists (select 1 from billing_requests r where r.vehicle_id = v.id and r.status = 'invoiced')))),
    'customers', (
      select coalesce(jsonb_agg(to_jsonb(q) - 'employee_id' || jsonb_build_object('mine', q.employee_id = current_employee_id())
                                order by q.place <> 'allotted', q.queue_position nulls last, q.booking_date), '[]')
      from stock_queue_rows(p_variant_id, p_color_id) q
      where v_all or q.employee_id = current_employee_id()),
    'hidden_customers', case when v_all then 0
                             else (select count(*) from stock_queue_rows(p_variant_id, p_color_id) q
                                   where q.employee_id is distinct from current_employee_id()) end,
    'other_colors', (
      select coalesce(jsonb_agg(jsonb_build_object('color_id', co.id, 'color', co.name, 'free', f.n) order by f.n desc), '[]')
      from (select v.color_id, count(*)::int as n from vehicles v
            where v.variant_id = p_variant_id and v.color_id <> p_color_id and vehicle_allotable(v) group by 1) f
      join colors co on co.id = f.color_id),
    'can', jsonb_build_object('see_all', v_all, 'allot', coalesce(current_employee_role_rank() <= 2, false))
  );
end;
$$;
grant execute on function public.stock_queue(uuid, uuid) to authenticated;

-- A consultant's bookings still waiting for a car, with their place in the queue for that car.
create or replace function public.my_waiting_customers()
returns table(booking_id uuid, customer_name text, model text, variant text, variant_id uuid, color text, color_id uuid,
              booking_date date, place text, queue_position int, queue_length int, free_cars int, why text)
language sql
stable security definer
set search_path to 'public'
as $$
  with mine as (
    select distinct b.variant_id, b.color_id from bookings b
    where b.employee_id = current_employee_id() and b.status = 'booked' and b.variant_id is not null and b.color_id is not null
  )
  select q.booking_id, q.customer_name, mo.name, va.name, va.id, co.name, co.id, q.booking_date, q.place, q.queue_position,
         (select count(*)::int from stock_queue_rows(m.variant_id, m.color_id) z where z.place in ('winner', 'member', 'queue')),
         pool_free_count(m.variant_id, m.color_id), q.why
  from mine m
  cross join lateral stock_queue_rows(m.variant_id, m.color_id) q
  join variants va on va.id = m.variant_id
  join models mo on mo.id = va.model_id
  join colors co on co.id = m.color_id
  where q.employee_id = current_employee_id() and q.place <> 'allotted'
  order by q.booking_date;
$$;
grant execute on function public.my_waiting_customers() to authenticated;

-- The menu names of the pages brief 07 turned into the overview and the allotment inbox.
update app_modules set label = 'Stock' where key = 'stock_free';
update app_modules set label = 'Allotment Inbox' where key = 'stock_match';
update app_modules set label = 'Waiting for Billing' where key = 'stock_allotted';
