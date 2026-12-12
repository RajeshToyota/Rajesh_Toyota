-- Yard, transfers and stock planning (docs/ui-briefs/13): one list of branch and dealer transfers with
-- what each person can do next, and one exceptions inbox for the stock team.

-- ---------- transfers ----------
-- Branch transfers (requested → approved → received) and dealer transfers (requested → approved →
-- dispatched / received → CTDMS done) side by side, each with who may act on it now. "Open" also keeps
-- transfers closed in the last 7 days, so the team sees what just finished.
create or replace function transfers_board(p_open_only boolean default true)
returns table (
  id uuid, kind text, vehicle_id uuid, vin text, car text, from_label text, to_label text, our_outlet text,
  customer_name text, booking_id uuid, reason text, status text, transfer_order_no text,
  requested_by text, requested_at timestamptz, decided_by text, decided_at timestamptz, decision_note text,
  dispatched_at timestamptz, received_at timestamptz, ctdms_done_at timestamptz, last_step_at timestamptz,
  can_approve boolean, can_move boolean, can_cancel boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select t.id, t.direction, v.id, coalesce(v.vin, t.inward_vin), concat_ws(' · ', mo.name, va.name, co.name),
         case t.direction when 'inward' then d.name else fo.name end,
         case t.direction when 'outward' then d.name else tt.name end,
         case t.direction when 'inward' then tt.name when 'outward' then fo.name else null end,
         b.customer_name, b.id, t.reason, t.status, t.transfer_order_no,
         rq.name, t.requested_at, dc.name, t.decided_at, t.decision_note, t.dispatched_at, t.received_at, t.ctdms_done_at,
         greatest(t.requested_at, t.decided_at, t.dispatched_at, t.received_at, t.ctdms_done_at),
         t.status = 'requested' and case t.direction when 'branch' then ops_can('stock_transfers', 'approve', t.from_outlet_id)
                                                     else ops_can('stock_transfers', 'approve', coalesce(t.from_outlet_id, t.to_outlet_id)) end,
         case
           when t.direction = 'branch' then t.status = 'approved' and ops_can('stock_transfers', 'edit', t.to_outlet_id)
           when t.status = 'approved' then ops_can('stock_transfers', 'edit', coalesce(t.from_outlet_id, t.to_outlet_id))
           when t.status in ('dispatched', 'received') then ops_can('stock_transfers', 'edit', coalesce(t.from_outlet_id, t.to_outlet_id))
           else false end,
         t.status in ('requested', 'approved')
           and (t.requested_by = current_employee_id() or ops_can('stock_transfers', 'approve', coalesce(t.from_outlet_id, t.to_outlet_id)))
  from stock_transfers t
  left join vehicles v on v.id = t.vehicle_id
  left join outlets fo on fo.id = t.from_outlet_id
  left join outlets tt on tt.id = t.to_outlet_id
  left join other_dealers d on d.id = t.other_dealer_id
  left join variants va on va.id = coalesce(v.variant_id, t.inward_variant_id)
  left join models mo on mo.id = va.model_id
  left join colors co on co.id = coalesce(v.color_id, t.inward_color_id)
  left join bookings b on b.id = t.booking_id
  left join employees rq on rq.id = t.requested_by
  left join employees dc on dc.id = t.decided_by
  where (case when t.direction = 'branch'
              then has_right('stock_transfers', 'view') and (ops_branch_ok(t.from_outlet_id) or ops_branch_ok(t.to_outlet_id))
              else has_right('dealer_transfers', 'view') and ops_branch_ok(coalesce(t.from_outlet_id, t.to_outlet_id)) end)
    and (not p_open_only
         or (t.direction = 'branch' and t.status in ('requested', 'approved'))
         or (t.direction <> 'branch' and t.status in ('requested', 'approved', 'dispatched', 'received'))
         or greatest(t.decided_at, t.received_at, t.ctdms_done_at) > now() - interval '7 days')
  order by t.requested_at desc;
$$;

-- ---------- exceptions inbox ----------
-- Everything on the stock side that needs someone to act, one row per car and problem:
-- battery approvals for old allotted cars, missing Form 22 / CNG forms, cars with no yard, job cards
-- open over 3 days, transit cars past their ETA, and cars sent to other dealers still in TKM's report.
create or replace function stock_exceptions(p_outlet_id uuid default null)
returns table (kind text, vehicle_id uuid, vin text, car text, outlet text, outlet_id uuid, detail text, status text,
               age_days int, ref_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date d),
  car as (
    select v.id, v.vin, v.outlet_id, o.name outlet, concat_ws(' · ', mo.name, va.name, co.name) car, v.location, v.source, v.status,
           v.missing_from_report, v.first_seen_at, v.tkm_invoice_date
    from vehicles v
    join outlets o on o.id = v.outlet_id
    left join variants va on va.id = v.variant_id
    left join models mo on mo.id = va.model_id
    left join colors co on co.id = v.color_id
    where has_right('vehicle_location', 'view') and ops_branch_ok(v.outlet_id) and (p_outlet_id is null or v.outlet_id = p_outlet_id)
  )
  select * from (
    select 'battery'::text kind, b.vehicle_id, b.vin, b.car, b.outlet, c.outlet_id,
           format('Allotted to %s; TKM invoice %s days old — battery change needs TKM approval', b.customer_name, b.age_days) detail, b.status,
           b.age_days, null::uuid ref_id
    from battery_change_list(p_outlet_id) b join car c on c.id = b.vehicle_id
    where b.status <> 'done'
    union all
    select 'form22', f.vehicle_id, f.vin, f.car, f.outlet, c.outlet_id,
           concat_ws(' and ', case when not f.has_form22 then 'Form 22' end, case when f.needs_cng and not f.has_cng then 'CNG form' end) || ' missing'
             || coalesce(' · for ' || f.customer_name, ''), f.status,
           ((select d from today) - coalesce(c.tkm_invoice_date, c.first_seen_at::date))::int, null
    from form22_pending(p_outlet_id) f join car c on c.id = f.vehicle_id
    union all
    select 'no_location', c.id, c.vin, c.car, c.outlet, c.outlet_id,
           coalesce('Last noted: ' || c.location, 'No location ever recorded'), c.status,
           ((select d from today) - c.first_seen_at::date)::int, null
    from car c
    where c.source = 'physical' and c.status <> 'billed' and not c.missing_from_report
      and not exists (select 1 from yards y where y.outlet_id = c.outlet_id and y.name = c.location and y.is_active)
      and coalesce(c.location, '') not like 'In transfer to %' and coalesce(c.location, '') not like 'Sent to %'
    union all
    select 'job_card', c.id, c.vin, c.car, c.outlet, c.outlet_id,
           concat_ws(' · ', 'Job card ' || j.jc_no, j.note), 'open', ((select d from today) - j.opened_on)::int, j.id
    from vehicle_job_cards j join car c on c.id = j.vehicle_id
    where j.closed_on is null and j.opened_on < (select d from today) - 3
    union all
    select 'transit_late', c.id, c.vin, c.car, c.outlet, c.outlet_id,
           concat_ws(' · ', 'Expected ' || to_char(td.expected_arrival, 'DD Mon'), td.current_location, td.transporter), 'transit',
           ((select d from today) - td.expected_arrival)::int, null
    from car c join vehicle_transit_details td on td.vin = c.vin
    where c.source = 'transit' and c.status <> 'billed' and not c.missing_from_report and td.expected_arrival < (select d from today)
    union all
    select 'outward_in_report', c.id, c.vin, c.car, c.outlet, c.outlet_id,
           'Sent to ' || od.name || ' but still in the TKM stock report — finish the transfer in CTDMS', t.status,
           ((select d from today) - t.dispatched_at::date)::int, t.id
    from stock_transfers t join car c on c.id = t.vehicle_id join other_dealers od on od.id = t.other_dealer_id
    where t.direction = 'outward' and t.status in ('dispatched', 'ctdms_done') and not c.missing_from_report
  ) x
  order by array_position(array['battery', 'outward_in_report', 'transit_late', 'no_location', 'job_card', 'form22'], x.kind), x.age_days desc nulls last;
$$;

grant execute on function transfers_board(boolean), stock_exceptions(uuid) to authenticated;
revoke execute on function transfers_board(boolean), stock_exceptions(uuid) from anon;

-- One "Yard & stock" screen: the yard, transit, transfers, ordering, exceptions and other dealers' stock.
update app_modules set path = '/yard/map', label = 'Yard' where key = 'vehicle_location';
update app_modules set path = '/yard/transfers', label = 'Transfers' where key = 'stock_transfers';
update app_modules set path = '/yard/transfers', label = 'Dealer transfers', in_menu = false where key = 'dealer_transfers';
update app_modules set path = '/yard/ordering', label = 'Ordering' where key = 'stock_planning';
update app_modules set path = '/yard/exceptions', label = 'Stock exceptions' where key = 'stock_monitor';
update app_modules set path = '/yard/other-dealers', label = 'Other dealers' where key = 'other_dealers';
