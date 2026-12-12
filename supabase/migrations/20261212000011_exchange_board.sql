-- Exchange & used cars (docs/ui-briefs/12): one board from request to sale, a car card with the
-- market guide for the deal panel, refurbishment work as line items, and a stock car page.

-- ---------- board ----------
-- Every open exchange car in one of seven stages. Closed cars (no deal, cancelled, returned) stay
-- for 30 days, sold cars for 60, so the board shows recent outcomes without growing for ever.
create or replace function exchange_board(p_outlet_id uuid default null)
returns table (
  id uuid, vehicle_id uuid, stage text, stage_since timestamptz, source text, outlet text,
  customer_name text, customer_mobile text, reg_no text, car text, mfg_year int, odometer_km int,
  booking_id uuid, booking_no text, booked_model text, consultant text, evaluator text,
  customer_expected numeric, evaluator_price numeric, offer_price numeric, asking_price numeric, final_price numeric,
  listed_price numeric, sold_price numeric, profit numeric, is_accidental boolean, inspection text, photos int,
  docs_done int, requested_at timestamptz, no_deal_reason text, utrust boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with x as (
    select e.*, u.id vid, u.status ustatus, u.procured_on, u.listed_price ulisted, u.sold_price usold, u.sold_on,
           u.updated_at uupdated, u.procurement_price, u.refurbishment_cost, utrust_eligible(e) ut,
           case
             when e.status = 'requested' then 'requested'
             when e.status in ('evaluated', 'negotiating') and e.deal_status in ('offered', 'negotiating') then 'offered'
             when e.status in ('evaluated', 'negotiating') then 'inspected'
             when e.status = 'accepted' then 'deal'
             when u.status in ('in_stock', 'refurbishing') then 'bought_in'
             when u.status = 'listed' then 'in_stock'
             when u.status = 'sold' then 'sold'
             else 'closed' end stg
    from used_car_evaluations e
    left join used_car_vehicles u on u.evaluation_id = e.id
    where can_see_evaluation(e) and (p_outlet_id is null or e.outlet_id = p_outlet_id)
  )
  select x.id, x.vid, x.stg,
         case x.stg
           when 'requested' then x.requested_at
           when 'inspected' then coalesce(x.evaluated_at, x.requested_at)
           when 'offered' then coalesce((select max(n.created_at) from used_car_negotiations n where n.evaluation_id = x.id), x.offer_communicated_at, x.evaluated_at)
           when 'deal' then x.decided_at
           when 'bought_in' then x.procured_on::timestamptz
           when 'in_stock' then x.uupdated
           when 'sold' then x.sold_on::timestamptz
           else coalesce(x.decided_at, x.uupdated, x.requested_at) end,
         x.source, o.name, x.customer_name, x.customer_mobile, x.reg_no, concat_ws(' ', x.make, x.model, x.variant), x.mfg_year, x.odometer_km,
         x.booking_id, b.order_booking_no, bm.name, rq.name, ev.name,
         x.customer_expected, x.evaluator_price, x.offer_price, x.asking_price, x.final_price,
         x.ulisted, x.usold, case when x.usold is not null then x.usold - x.procurement_price - x.refurbishment_cost end,
         x.is_accidental,
         case when i.evaluation_id is null then 'none' when i.is_draft then 'draft' else 'final' end,
         (coalesce(cardinality(x.photo_paths), 0)
          + coalesce((select count(*) from jsonb_each(i.checklist) c(k, v) where v ? 'photo'), 0)
          + coalesce((select count(*) from jsonb_each(i.interior) c(k, v) where v ? 'photo'), 0)
          + coalesce((select count(*) from jsonb_each(i.damage) c(k, v) where v ? 'photo'), 0))::int,
         case when x.vid is not null then (select count(*) from used_car_stock_documents d where d.vehicle_id = x.vid)::int end,
         x.requested_at, x.no_deal_reason, x.ut
  from x
  join outlets o on o.id = x.outlet_id
  left join bookings b on b.id = x.booking_id
  left join variants bv on bv.id = b.variant_id
  left join models bm on bm.id = bv.model_id
  left join employees rq on rq.id = x.requested_by
  left join employees ev on ev.id = x.evaluator_id
  left join used_car_inspections i on i.evaluation_id = x.id
  where (x.stg <> 'closed' or coalesce(x.decided_at, x.uupdated, x.requested_at) > now() - interval '30 days')
    and (x.stg <> 'sold' or x.sold_on > (now() at time zone 'Asia/Kolkata')::date - 60)
  order by 4;
$$;

-- ---------- market guide ----------
-- What similar cars (same make and model, within a year of age) were bought for and sold for over
-- the last 18 months, and a suggested value: the median buy price, less 10% if the inspection found
-- the car accidental and less the office's refurbishment estimate. A guide, never a rule.
create or replace function exchange_market(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e used_car_evaluations%rowtype;
  v_buy jsonb;
  v_sell jsonb;
  v_base numeric;
  v_basis text;
  v_adj jsonb := '[]';
  v_acc boolean;
  v_val numeric;
begin
  select * into e from used_car_evaluations where id = p_id;
  if e.id is null or not can_see_evaluation(e) then raise exception 'Evaluation not found'; end if;

  select jsonb_build_object('count', count(*), 'median', percentile_cont(0.5) within group (order by s.final_price),
                            'low', min(s.final_price), 'high', max(s.final_price),
                            'median_km', percentile_cont(0.5) within group (order by s.odometer_km))
    into v_buy
  from used_car_evaluations s
  where s.id <> e.id and s.final_price is not null and s.status in ('accepted', 'procured')
    and lower(s.make) = lower(e.make) and lower(s.model) = lower(e.model)
    and (e.mfg_year is null or s.mfg_year between e.mfg_year - 1 and e.mfg_year + 1)
    and s.decided_at > now() - interval '18 months';

  select jsonb_build_object('count', count(*), 'median', percentile_cont(0.5) within group (order by u.sold_price),
                            'median_profit', percentile_cont(0.5) within group (order by u.sold_price - u.procurement_price - u.refurbishment_cost))
    into v_sell
  from used_car_vehicles u
  join used_car_evaluations s on s.id = u.evaluation_id
  where u.status = 'sold' and s.id <> e.id
    and lower(s.make) = lower(e.make) and lower(s.model) = lower(e.model)
    and (e.mfg_year is null or s.mfg_year between e.mfg_year - 1 and e.mfg_year + 1)
    and u.sold_on > (now() at time zone 'Asia/Kolkata')::date - 548;

  if (v_buy->>'count')::int > 0 then
    v_base := round((v_buy->>'median')::numeric, -3);
    v_basis := format('Median buy price of %s similar car(s)', v_buy->>'count');
  elsif (v_sell->>'count')::int > 0 then
    v_base := round((v_sell->>'median')::numeric * 0.85, -3);
    v_basis := format('85%% of the median sale price of %s similar car(s)', v_sell->>'count');
  end if;

  if v_base is not null then
    v_val := v_base;
    select coalesce(i.computed_accidental and not i.accidental_override, e.is_accidental, false) into v_acc
    from (select 1) d left join used_car_inspections i on i.evaluation_id = e.id;
    if v_acc then
      v_adj := v_adj || jsonb_build_object('label', 'Accidental (inspection)', 'amount', -round(v_base * 0.10, -3));
      v_val := v_val - round(v_base * 0.10, -3);
    end if;
    if coalesce(e.refurb_estimate, 0) > 0 then
      v_adj := v_adj || jsonb_build_object('label', 'Refurbishment estimate', 'amount', -e.refurb_estimate);
      v_val := v_val - e.refurb_estimate;
    end if;
  end if;

  return jsonb_build_object('bought', v_buy, 'sold', v_sell, 'base', v_base, 'basis', v_basis,
                            'adjustments', v_adj, 'suggested', case when v_val is not null then greatest(v_val, 0) end);
end;
$$;

-- ---------- car card (deal panel and inspection) ----------
create or replace function exchange_card(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  e used_car_evaluations%rowtype;
  r jsonb;
begin
  select * into e from used_car_evaluations where id = p_id;
  if e.id is null or not can_see_evaluation(e) then raise exception 'Evaluation not found'; end if;
  select to_jsonb(e) - 'condition' || jsonb_build_object(
      'condition', e.condition,
      'outlet', o.name,
      'requested_by_name', rq.name,
      'evaluator_name', ev.name,
      'booking_no', b.order_booking_no,
      'booking_status', b.status,
      'booked_model', bm.name,
      'utrust', utrust_eligible(e),
      'inspection', (select to_jsonb(i) - 'evaluation_id' from used_car_inspections i where i.evaluation_id = e.id),
      'negotiations', coalesce((select jsonb_agg(jsonb_build_object('created_at', n.created_at, 'side', n.side, 'amount', n.amount,
                                                                   'note', n.note, 'by_name', x.name) order by n.created_at)
                                from used_car_negotiations n left join employees x on x.id = n.by_employee_id
                                where n.evaluation_id = e.id), '[]'),
      'vehicle', (select jsonb_build_object('id', u.id, 'status', u.status) from used_car_vehicles u where u.evaluation_id = e.id),
      'lead', (select jsonb_build_object('id', l.id, 'status', l.status, 'lead_source', l.lead_source, 'approved_price', l.approved_price)
               from used_car_outside_leads l where l.id = e.outside_lead_id),
      'market', exchange_market(e.id),
      'can_inspect', ops_can('used_car_evaluations', 'edit', e.outlet_id),
      'can_approve', ops_can('used_car_evaluations', 'approve', e.outlet_id),
      'can_approve_outside', ops_can('used_car_exchange', 'approve', e.outlet_id),
      'can_buy', ops_can('used_car_stock', 'create', e.outlet_id))
    into r
  from outlets o
  left join employees rq on rq.id = e.requested_by
  left join employees ev on ev.id = e.evaluator_id
  left join bookings b on b.id = e.booking_id
  left join variants bv on bv.id = b.variant_id
  left join models bm on bm.id = bv.model_id
  where o.id = e.outlet_id;
  return r;
end;
$$;

-- ---------- refurbishment work as line items ----------
create table if not exists used_car_refurb_items (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references used_car_vehicles(id) on delete cascade,
  work text not null,
  amount numeric not null check (amount > 0),
  by_employee_id uuid references employees(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_ucri_vehicle on used_car_refurb_items(vehicle_id);
create index if not exists idx_ucri_by on used_car_refurb_items(by_employee_id);
alter table used_car_refurb_items enable row level security;
drop policy if exists ucri_select on used_car_refurb_items;
create policy ucri_select on used_car_refurb_items for select to authenticated
  using (exists (select 1 from used_car_vehicles u where u.id = vehicle_id));

create or replace function add_used_car_refurbishment(p_vehicle_id uuid, p_work text, p_amount numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  u used_car_vehicles%rowtype;
begin
  select * into u from used_car_vehicles where id = p_vehicle_id for update;
  if u.id is null or not ops_can('used_car_stock', 'edit', u.outlet_id) then raise exception 'Car not found'; end if;
  if u.status in ('sold', 'returned') then raise exception 'This car has left stock'; end if;
  if nullif(btrim(p_work), '') is null or coalesce(p_amount, 0) <= 0 then raise exception 'Enter the work done and its cost'; end if;
  insert into used_car_refurb_items (vehicle_id, work, amount, by_employee_id) values (u.id, btrim(p_work), p_amount, current_employee_id());
  update used_car_vehicles set refurbishment_cost = refurbishment_cost + p_amount,
    status = case when status = 'in_stock' then 'refurbishing' else status end, updated_at = now()
  where id = u.id;
end;
$$;

-- ---------- stock list and car page ----------
drop function if exists used_car_stock_list(text);
create function used_car_stock_list(p_status text default null)
returns table (id uuid, evaluation_id uuid, outlet text, reg_no text, car text, mfg_year int, odometer_km int, status text,
               procurement_price numeric, refurbishment_cost numeric, refurb_estimate numeric, listed_price numeric, sold_price numeric,
               margin numeric, procured_on date, sold_on date, days_in_stock int, buyer_name text, sale_type text, utrust boolean,
               from_customer text, is_accidental boolean, docs_done int)
language sql
stable
set search_path = public
as $$
  select u.id, e.id, o.name, u.reg_no, concat_ws(' ', e.make, e.model, e.variant), e.mfg_year, e.odometer_km, u.status, u.procurement_price,
         u.refurbishment_cost, e.refurb_estimate, u.listed_price, u.sold_price,
         case when u.sold_price is not null then u.sold_price - u.procurement_price - u.refurbishment_cost end,
         u.procured_on, u.sold_on, (coalesce(u.sold_on, (now() at time zone 'Asia/Kolkata')::date) - u.procured_on)::int, u.buyer_name,
         u.sale_type, utrust_eligible(e), e.customer_name, e.is_accidental,
         (select count(*) from used_car_stock_documents d where d.vehicle_id = u.id)::int
  from used_car_vehicles u
  join used_car_evaluations e on e.id = u.evaluation_id
  join outlets o on o.id = u.outlet_id
  where p_status is null or u.status = p_status or (p_status = 'in_stock_all' and u.status in ('in_stock', 'refurbishing', 'listed'))
  order by u.status = 'sold', u.procured_on;
$$;

create or replace function used_car_page(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  u used_car_vehicles%rowtype;
  e used_car_evaluations%rowtype;
begin
  select * into u from used_car_vehicles where id = p_id;
  if u.id is null or not ops_can('used_car_stock', 'view', u.outlet_id) then raise exception 'Car not found'; end if;
  select * into e from used_car_evaluations where id = u.evaluation_id;
  return to_jsonb(u) || jsonb_build_object(
    'outlet', (select name from outlets where id = u.outlet_id),
    'car', concat_ws(' ', e.make, e.model, e.variant),
    'mfg_year', e.mfg_year, 'odometer_km', e.odometer_km, 'owners', e.owners, 'fuel', e.fuel, 'transmission', e.transmission,
    'colour', e.colour, 'insurance_valid_till', e.insurance_valid_till, 'hypothecated_to', e.hypothecated_to,
    'is_accidental', e.is_accidental, 'utrust', utrust_eligible(e), 'from_customer', e.customer_name, 'source', e.source,
    'booking_id', e.booking_id, 'booking_no', (select order_booking_no from bookings where id = e.booking_id),
    'evaluator_price', e.evaluator_price, 'refurb_estimate', e.refurb_estimate, 'refurb_work', e.refurb_work,
    'procured_by_name', (select name from employees where id = u.procured_by),
    'days_in_stock', (coalesce(u.sold_on, (now() at time zone 'Asia/Kolkata')::date) - u.procured_on),
    'documents', coalesce((select jsonb_agg(to_jsonb(d)) from used_car_document_status(u.id) d), '[]'),
    'refurb_items', coalesce((select jsonb_agg(jsonb_build_object('work', r.work, 'amount', r.amount, 'created_at', r.created_at, 'by_name', x.name)
                                               order by r.created_at)
                              from used_car_refurb_items r left join employees x on x.id = r.by_employee_id where r.vehicle_id = u.id), '[]'),
    'events', coalesce((select jsonb_agg(jsonb_build_object('event', s.event, 'reason', s.reason, 'created_at', s.created_at, 'by_name', x.name)
                                         order by s.created_at desc)
                        from used_car_stock_events s left join employees x on x.id = s.by_employee_id where s.vehicle_id = u.id), '[]'),
    'market', exchange_market(e.id),
    'can_edit', ops_can('used_car_stock', 'edit', u.outlet_id),
    'can_approve', ops_can('used_car_stock', 'approve', u.outlet_id));
end;
$$;

grant execute on function exchange_board(uuid), exchange_market(uuid), exchange_card(uuid), add_used_car_refurbishment(uuid, text, numeric),
  used_car_stock_list(text), used_car_page(uuid) to authenticated;
revoke execute on function exchange_board(uuid), exchange_market(uuid), exchange_card(uuid), add_used_car_refurbishment(uuid, text, numeric),
  used_car_stock_list(text), used_car_page(uuid) from anon;

-- The board replaces the evaluations list; the old "Deals" tab is now the deal panel on each card.
update app_modules set path = '/used-cars/exchange/board', label = 'Exchange board' where key = 'used_car_evaluations';
update app_modules set path = '/used-cars/exchange', label = 'Exchange' where key = 'used_car_exchange';
