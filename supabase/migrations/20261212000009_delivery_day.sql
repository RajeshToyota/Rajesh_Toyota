-- Brief 10 (docs/ui-briefs/10-pdi-delivery-gate.md): PDI, delivery day and the gate.
-- One readiness list per car (what must be true before handover, ticking live), the day board's
-- cards with that readiness and the RM, the RM's handovers, and the gate's look-up / stop.
-- The rules themselves stay where they were: delivery_blockers(), complete_delivery(),
-- record_gate_exit(), pdi_stage().

-- Everything that must be true before the handover, grouped as the people who do it see it.
create or replace function delivery_readiness(p_booking_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b bookings%rowtype;
  d deliveries%rowtype;
  st record;
  v_out numeric;
  v_gp gate_passes%rowtype;
  v_slot delivery_slots%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_rule boolean := coalesce((select enabled from ops_config limit 1), false);
  v_vin text;
begin
  if p_booking_id is null then return null; end if;  -- an empty bay on the day board
  select * into b from bookings where id = p_booking_id;
  if b.id is null or not (can_access_booking(b.id) or is_branch_accounts(b.outlet_id)
                          or (ops_branch_ok(b.outlet_id) and (has_right('delivery_scheduler', 'view') or has_right('pdi_board', 'view')))) then
    raise exception 'Booking not found';
  end if;
  select * into d from deliveries where booking_id = b.id;
  select * into st from pdi_stage(b.id);
  select outstanding into v_out from booking_account(b.id);
  select * into v_gp from gate_passes where booking_id = b.id and voided_at is null;
  select * into v_slot from delivery_slots where booking_id = b.id and status in ('booked', 'done') order by slot_date desc limit 1;
  select v.vin into v_vin from allotments a join vehicles v on v.id = a.vehicle_id where a.booking_id = b.id and a.released_at is null;

  v_items := jsonb_build_array(
    -- Paperwork: the back office.
    jsonb_build_object('key', 'invoice', 'group', 'Paperwork', 'label', 'Invoiced',
      'done', exists (select 1 from billing_requests where booking_id = b.id and status = 'invoiced'),
      'detail', (select invoice_no from billing_requests where booking_id = b.id and status = 'invoiced')),
    jsonb_build_object('key', 'insurance', 'group', 'Paperwork', 'label', 'Insurance policy',
      'done', exists (select 1 from insurance_policies where booking_id = b.id and nullif(btrim(policy_no), '') is not null),
      'detail', (select policy_no from insurance_policies where booking_id = b.id)),
    jsonb_build_object('key', 'rto', 'group', 'Paperwork', 'label', 'Registration number',
      'done', exists (select 1 from rto_registrations where booking_id = b.id and coalesce(temp_reg_no, perm_reg_no) is not null),
      'detail', (select coalesce(perm_reg_no, temp_reg_no) from rto_registrations where booking_id = b.id)),
    jsonb_build_object('key', 'money', 'group', 'Paperwork', 'label', 'Fully paid',
      'done', coalesce(v_out, 0) <= 0,
      'detail', case when coalesce(v_out, 0) > 0 then 'Outstanding ₹' || to_char(round(v_out), 'FM99,99,99,999') end),
    jsonb_build_object('key', 'gate_pass', 'group', 'Paperwork', 'label', 'Gate pass issued',
      'done', v_gp.id is not null, 'detail', coalesce(v_gp.gate_pass_no, case when not v_rule then 'not required yet' end),
      'optional', not v_rule),
    -- The car: PDI team and yard.
    jsonb_build_object('key', 'pdi', 'group', 'Car', 'label', 'PDI passed', 'done', coalesce(d.pdi_done, false),
      'detail', case when not coalesce(d.pdi_done, false) then st.detail end),
    jsonb_build_object('key', 'bay', 'group', 'Car', 'label', 'At the delivery bay, washed', 'done', st.stage = 'ready' or b.status = 'delivered',
      'detail', case when st.stage <> 'ready' then st.detail end, 'optional', true),
    jsonb_build_object('key', 'accessories_fitted', 'group', 'Car', 'label', 'Accessories fitted and checked', 'done', coalesce(d.accessories_fitted, false)),
    jsonb_build_object('key', 'fastag_fitted', 'group', 'Car', 'label', 'FASTag fitted', 'done', coalesce(d.fastag_fitted, false)),
    -- The handover: RM / consultant with the customer.
    jsonb_build_object('key', 'documents_explained', 'group', 'Handover', 'label', 'Documents explained', 'done', coalesce(d.documents_explained, false)),
    jsonb_build_object('key', 'demo_done', 'group', 'Handover', 'label', 'Vehicle demo done', 'done', coalesce(d.demo_done, false)),
    jsonb_build_object('key', 'photo', 'group', 'Handover', 'label', 'Photo with the customer', 'done', d.handover_photo_path is not null),
    jsonb_build_object('key', 'signature', 'group', 'Handover', 'label', 'Customer signature', 'done', d.customer_signature_path is not null)
  );

  return jsonb_build_object(
    'booking_id', b.id,
    'customer_name', b.customer_name,
    'status', b.status,
    'vin', v_vin,
    'slot', case when v_slot.id is null then null else jsonb_build_object('date', v_slot.slot_date, 'time', v_slot.slot_time, 'bay_no', v_slot.bay_no) end,
    'items', v_items,
    'done', (select count(*) from jsonb_array_elements(v_items) x where (x->>'done')::boolean),
    'total', (select count(*) from jsonb_array_elements(v_items) x where not coalesce((x->>'optional')::boolean, false) or (x->>'done')::boolean),
    -- What complete_delivery() would still refuse for (delivery_blockers(), in this list's words).
    'blockers', case when b.status = 'delivered' then '[]'::jsonb else (
      select coalesce(jsonb_agg(coalesce(x->>'detail', x->>'label')) filter (where x->>'key' = 'money'), '[]'::jsonb)
             || coalesce(jsonb_agg(x->>'label') filter (where x->>'key' <> 'money'), '[]'::jsonb)
      from jsonb_array_elements(v_items) x
      where not (x->>'done')::boolean and not coalesce((x->>'optional')::boolean, false)) end,
    'delivery', case when d.id is null then null else jsonb_build_object(
      'handover_photo_path', d.handover_photo_path, 'customer_signature_path', d.customer_signature_path,
      'delivered_at', d.delivered_at, 'override_reason', d.override_reason, 'outstanding_at_delivery', d.outstanding_at_delivery) end,
    'can_handover', can_handle_booking(b),
    'can_override', coalesce(current_employee_role_rank() <= 1, false)
  );
end;
$$;

-- The day board's cars: the bay grid of delivery_day_board, plus RM, readiness and the slot's end.
create or replace function delivery_day_cards(p_outlet_id uuid, p_date date)
returns table (
  slot_time text, bay_no int, bay text, slot_id uuid, booking_id uuid, customer_name text, customer_mobile text,
  car text, consultant text, rm text, open_stages int, pdi_stage text, gate_pass_no text, delivered boolean,
  last_wa_sent timestamptz, wa_slot_changed boolean, ready_done int, ready_total int
)
language sql stable security definer set search_path = public as $$
  select g.slot_time, g.bay_no, g.bay, g.slot_id, g.booking_id, g.customer_name, g.customer_mobile, g.car, g.consultant,
         (select e.name from bookings b join employees e on e.id = b.rm_employee_id where b.id = g.booking_id),
         g.open_stages, g.pdi_stage, g.gate_pass_no, g.delivered, g.last_wa_sent, g.wa_slot_changed,
         case when g.booking_id is null then null else (r.j->>'done')::int end,
         case when g.booking_id is null then null else (r.j->>'total')::int end
  from delivery_day_board(p_outlet_id, p_date) g
  left join lateral (select delivery_readiness(g.booking_id) j where g.booking_id is not null) r on true;
$$;

-- Cars in billing with no handover booked yet, for the board's "to schedule" list.
create or replace function delivery_unscheduled(p_outlet_id uuid)
returns table (booking_id uuid, customer_name text, car text, consultant text, likely_delivery_date date, open_stages int)
language sql stable security definer set search_path = public as $$
  select b.id, b.customer_name, concat_ws(' · ', mo.name, va.name, co.name), e.name, b.likely_delivery_date,
         (select count(*)::int from ops_stage_status(b.id) x where x.status not in ('done', 'na'))
  from billing_requests br
  join bookings b on b.id = br.booking_id
  left join variants va on va.id = b.variant_id left join models mo on mo.id = va.model_id left join colors co on co.id = b.color_id
  left join employees e on e.id = b.employee_id
  where br.status in ('pending', 'invoiced') and b.status not in ('delivered', 'cancelled')
    and b.outlet_id = p_outlet_id and has_right('delivery_scheduler', 'view') and ops_branch_ok(p_outlet_id)
    and not exists (select 1 from delivery_slots s where s.booking_id = b.id and s.status = 'booked')
  order by b.likely_delivery_date nulls last, br.requested_at;
$$;

-- The handovers a person runs on a day: as RM or consultant, or every one at the branch for the
-- delivery coordinator (delivery_scheduler view).
create or replace function my_handovers(p_date date)
returns table (booking_id uuid, customer_name text, customer_mobile text, car text, outlet text, slot_time text, bay_no int,
               rm text, consultant text, delivered boolean, ready_done int, ready_total int)
language sql stable security definer set search_path = public as $$
  select b.id, b.customer_name, b.customer_mobile, concat_ws(' · ', mo.name, va.name, co.name), o.name, s.slot_time, s.bay_no,
         rm.name, e.name, b.status = 'delivered', (r.j->>'done')::int, (r.j->>'total')::int
  from delivery_slots s
  join bookings b on b.id = s.booking_id
  join outlets o on o.id = b.outlet_id
  left join variants va on va.id = b.variant_id left join models mo on mo.id = va.model_id left join colors co on co.id = b.color_id
  left join employees e on e.id = b.employee_id
  left join employees rm on rm.id = b.rm_employee_id
  cross join lateral (select delivery_readiness(b.id) j) r
  where s.slot_date = p_date and s.status in ('booked', 'done')
    and (b.rm_employee_id = current_employee_id() or b.employee_id = current_employee_id()
         or (has_right('delivery_scheduler', 'view') and ops_branch_ok(b.outlet_id)))
  order by s.slot_time, s.bay_no;
$$;

-- The gate: a stop is recorded, never silent.
create table if not exists gate_stops (
  id uuid primary key default gen_random_uuid(),
  gate_pass_id uuid references gate_passes(id),
  gate_pass_no text not null,
  reason text not null,
  stopped_by uuid references employees(id),
  stopped_at timestamptz not null default now()
);
alter table gate_stops enable row level security;
drop policy if exists gate_stops_select on gate_stops;
create policy gate_stops_select on gate_stops for select to authenticated using (has_right('gate_pass', 'view'));

-- What security sees for a gate pass number: the car, the customer, the handover photo, and whether
-- it may go. Anything but "go" says why.
create or replace function gate_lookup(p_no text)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  g gate_passes%rowtype;
  b bookings%rowtype;
  v_reason text;
  v_out numeric;
begin
  if not has_right('gate_pass', 'view') then raise exception 'You do not have access to the gate'; end if;
  select * into g from gate_passes where gate_pass_no = upper(btrim(p_no)) order by voided_at nulls first limit 1;
  if g.id is null then
    return jsonb_build_object('found', false, 'verdict', 'stop', 'reason', 'No gate pass with this number');
  end if;
  if not ops_branch_ok(g.outlet_id) then raise exception 'This gate pass is for another branch'; end if;
  select * into b from bookings where id = g.booking_id;
  select outstanding into v_out from booking_account(b.id);
  v_reason := case
    when g.voided_at is not null then 'Gate pass cancelled: ' || coalesce(g.void_reason, '')
    when g.exited_at is not null then 'Already left at ' || to_char(g.exited_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI')
    when b.status <> 'delivered' then 'Not handed over yet'
  end;
  return jsonb_build_object(
    'found', true,
    'verdict', case when v_reason is null then 'go' else 'stop' end,
    'reason', v_reason,
    'gate_pass_no', g.gate_pass_no,
    'issued_at', g.issued_at,
    'exited_at', g.exited_at,
    'booking_id', b.id,
    'customer_name', b.customer_name,
    'customer_mobile', b.customer_mobile,
    'outlet', (select name from outlets where id = g.outlet_id),
    'car', (select concat_ws(' · ', mo.name, va.name, co.name) from variants va join models mo on mo.id = va.model_id
              left join colors co on co.id = b.color_id where va.id = b.variant_id),
    'vin', (select vin from vehicles where id = g.vehicle_id),
    'reg_no', (select coalesce(perm_reg_no, temp_reg_no) from rto_registrations where booking_id = b.id),
    'photo_path', (select handover_photo_path from deliveries where booking_id = b.id),
    'outstanding', v_out,
    'stops', (select coalesce(jsonb_agg(jsonb_build_object('reason', s.reason, 'at', s.stopped_at) order by s.stopped_at desc), '[]'::jsonb)
              from gate_stops s where s.gate_pass_no = g.gate_pass_no),
    'can_act', ops_can('gate_pass', 'edit', g.outlet_id)
  );
end;
$$;

create or replace function gate_stop(p_no text, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  g gate_passes%rowtype;
begin
  if nullif(btrim(p_reason), '') is null then raise exception 'Say why the car is stopped'; end if;
  select * into g from gate_passes where gate_pass_no = upper(btrim(p_no)) order by voided_at nulls first limit 1;
  if g.id is not null and not ops_can('gate_pass', 'edit', g.outlet_id) then raise exception 'You cannot act at this gate'; end if;
  if g.id is null and not has_right('gate_pass', 'edit') then raise exception 'You cannot act at the gate'; end if;
  insert into gate_stops (gate_pass_id, gate_pass_no, reason, stopped_by)
  values (g.id, upper(btrim(p_no)), btrim(p_reason), current_employee_id());
end;
$$;

-- Cars handed over and not yet out: who security should expect at the gate.
create or replace function gate_expected()
returns table (gate_pass_no text, customer_name text, car text, vin text, delivered_at timestamptz, outlet text)
language sql stable security definer set search_path = public as $$
  select g.gate_pass_no, b.customer_name, concat_ws(' · ', mo.name, va.name, co.name), v.vin, d.delivered_at, o.name
  from gate_passes g
  join bookings b on b.id = g.booking_id
  join outlets o on o.id = g.outlet_id
  left join deliveries d on d.booking_id = b.id
  left join vehicles v on v.id = g.vehicle_id
  left join variants va on va.id = b.variant_id left join models mo on mo.id = va.model_id left join colors co on co.id = b.color_id
  where g.voided_at is null and g.exited_at is null and b.status = 'delivered'
    and has_right('gate_pass', 'view') and ops_branch_ok(g.outlet_id)
  order by d.delivered_at;
$$;

revoke execute on function delivery_readiness(uuid), delivery_day_cards(uuid, date), delivery_unscheduled(uuid), my_handovers(date),
  gate_lookup(text), gate_stop(text, text), gate_expected() from public, anon;
grant execute on function delivery_readiness(uuid), delivery_day_cards(uuid, date), delivery_unscheduled(uuid), my_handovers(date),
  gate_lookup(text), gate_stop(text, text), gate_expected() to authenticated;

update app_modules set label = 'PDI' where key = 'pdi_board';
update app_modules set label = 'Delivery Day' where key = 'delivery_scheduler';
update app_modules set label = 'Gate' where key = 'gate_pass';
