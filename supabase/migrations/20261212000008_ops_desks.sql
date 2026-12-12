-- Brief 09 (docs/ui-briefs/09-billing-ops-desks.md): billing and the post-billing desks.
-- One pipeline read for the manager board and every desk, the money on a booking with what still
-- blocks its gate pass, and the clearance queue. The stage rules stay in ops_stage_status().

-- Every car sent for billing with each stage's state and when it was done. Readable by anyone with
-- the board, a desk or the gate pass; branches as ops_board.
create or replace function ops_pipeline(p_outlet_id uuid default null)
returns table (
  request_id uuid, booking_id uuid, outlet_id uuid, outlet text, customer_name text, customer_mobile text,
  order_no text, consultant text, model text, variant text, color text, vin text, engine_no text,
  booked_price numeric, invoice_no text, invoice_date date, invoice_amount numeric,
  sent_at timestamptz, invoiced_at timestamptz, outstanding numeric, delivery_slot text,
  stages jsonb, pending_reversals int, can_invoice boolean
)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not (has_right('ops_billing', 'view') or has_right('gate_pass', 'view') or has_right('ops_crm_billing', 'view')
          or has_right('ops_accounts', 'view') or has_right('ops_insurance', 'view') or has_right('ops_rto', 'view')
          or has_right('ops_accessories', 'view') or has_right('ops_scheme', 'view') or has_right('ops_scrap', 'view')) then
    raise exception 'You do not have access to the billing desks';
  end if;
  return query
  select br.id, b.id, b.outlet_id, o.name, b.customer_name, coalesce(c.mobile, b.customer_mobile),
         coalesce(b.ctdms_order_booking_no, b.order_booking_no), e.name, mo.name, va.name, co.name, v.vin, v.engine_no,
         b.total_amount, br.invoice_no, br.invoice_date, br.invoice_amount, br.requested_at, br.invoiced_at,
         (select a.outstanding from booking_account(b.id) a),
         (select to_char(ds.slot_date, 'DD Mon') || ' ' || ds.slot_time from delivery_slots ds
           where ds.booking_id = b.id and ds.status = 'booked' limit 1),
         (select jsonb_object_agg(s.stage, jsonb_build_object('status', s.status, 'detail', s.detail, 'done_at', s.done_at, 'done_by', s.done_by))
            from ops_stage_status(b.id) s),
         (select count(*)::int from ops_stage_reversals r where r.booking_id = b.id and r.status = 'pending'),
         br.status = 'pending' and is_branch_accounts(b.outlet_id)
  from billing_requests br
  join bookings b on b.id = br.booking_id
  join outlets o on o.id = b.outlet_id
  left join customers c on c.id = b.customer_id
  left join employees e on e.id = b.employee_id
  left join variants va on va.id = b.variant_id
  left join models mo on mo.id = va.model_id
  left join colors co on co.id = b.color_id
  left join vehicles v on v.id = br.vehicle_id
  where br.status in ('pending', 'invoiced')
    and b.status not in ('delivered', 'cancelled')
    and ops_branch_ok(b.outlet_id)
    and (p_outlet_id is null or b.outlet_id = p_outlet_id)
  order by br.requested_at;
end;
$$;

-- The money on one booking: deal, what came in by source, the loan DO still to come, what is left,
-- and (once the car is in billing) which stages still stand between it and the gate pass.
create or replace function booking_money(p_booking_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b bookings%rowtype;
  a record;
  fc record;
  v_in_ops boolean;
  v_gp text;
begin
  select * into b from bookings where id = p_booking_id;
  if b.id is null or not can_access_booking(b.id) then
    raise exception 'Booking not found';
  end if;
  select * into a from booking_account(b.id);
  -- The loan: the final bank's case, else the furthest one along.
  select f.name as bank, c.status, c.loan_amount, c.do_amount, c.disbursed_amount
    into fc
  from finance_cases c join financiers f on f.id = c.financier_id
  where c.booking_id = b.id and c.status <> 'rejected'
  order by (c.financier_id = b.final_financier_id) desc nulls last, finance_status_rank(c.status) desc, c.created_at
  limit 1;
  v_in_ops := exists (select 1 from billing_requests r where r.booking_id = b.id and r.status in ('pending', 'invoiced'));
  select g.gate_pass_no into v_gp from gate_passes g where g.booking_id = b.id and g.voided_at is null;

  return jsonb_build_object(
    'deal', a.deal_amount,
    'vehicle', a.vehicle_amount,
    'accessories', a.accessories_amount,
    'cleared', a.cleared,
    'pending', a.pending,
    'outstanding', a.outstanding,
    'received', (
      select jsonb_build_object(
        'customer', coalesce(sum(r.amount) filter (where r.mode not in ('finance_disbursement', 'exchange', 'scrap')), 0),
        'finance', coalesce(sum(r.amount) filter (where r.mode = 'finance_disbursement'), 0),
        'exchange', coalesce(sum(r.amount) filter (where r.mode = 'exchange'), 0),
        'scrap', coalesce(sum(r.amount) filter (where r.mode = 'scrap'), 0))
      from payment_receipts r where r.booking_id = b.id and r.clearance_status = 'cleared'),
    'loan', case when fc.bank is null then null else jsonb_build_object(
      'bank', fc.bank, 'status', fc.status, 'loan_amount', fc.loan_amount, 'do_amount', fc.do_amount,
      'disbursed_amount', fc.disbursed_amount,
      -- A DO in hand but not yet paid by the bank: it covers that much of what is outstanding.
      'expected', case when fc.status = 'do_received' then coalesce(fc.do_amount, fc.loan_amount) else 0 end) end,
    'in_ops', v_in_ops,
    'gate_pass_no', v_gp,
    'gate_rule_on', coalesce((select enabled from ops_config limit 1), false),
    'blockers', case when v_in_ops and v_gp is null then (
      select coalesce(jsonb_agg(jsonb_build_object('stage', s.stage, 'status', s.status, 'detail', s.detail)), '[]'::jsonb)
      from ops_stage_status(b.id) s where s.stage <> 'gate_pass' and s.status not in ('done', 'na')) else '[]'::jsonb end,
    'can_record', is_branch_accounts(b.outlet_id) and b.status <> 'cancelled'
  );
end;
$$;

-- Cheques and drafts waiting to clear in the branches this person works, oldest first.
create or replace function receipt_clearance_queue()
returns table (
  receipt_id uuid, receipt_no text, booking_id uuid, customer_name text, order_no text, outlet text,
  mode text, instrument_no text, bank_name text, amount numeric, received_on date, days int, can_clear boolean
)
language sql stable security definer set search_path = public as $$
  select r.id, r.receipt_no, b.id, b.customer_name, coalesce(b.ctdms_order_booking_no, b.order_booking_no), o.name,
         r.mode, r.instrument_no, r.bank_name, r.amount, r.received_on,
         ((now() at time zone 'Asia/Kolkata')::date - r.received_on)::int, is_branch_accounts(r.outlet_id)
  from payment_receipts r
  join bookings b on b.id = r.booking_id
  join outlets o on o.id = r.outlet_id
  where r.clearance_status = 'pending'
    and (is_branch_accounts(r.outlet_id) or (ops_branch_ok(r.outlet_id) and (has_right('ops_receipts', 'view') or has_right('payments', 'view'))))
  order by r.received_on, r.created_at;
$$;

revoke execute on function ops_pipeline(uuid), booking_money(uuid), receipt_clearance_queue() from public, anon;
grant execute on function ops_pipeline(uuid), booking_money(uuid), receipt_clearance_queue() to authenticated;

-- The menu: one pipeline, one "My desks" page (a tab per desk the person has), Receipts, Gate Pass.
-- The desks keep their modules for rights, out of the menu.
update app_modules set label = 'Delivery Pipeline' where key = 'ops_billing';
update app_modules set label = 'Receipts' where key = 'ops_receipts';
update app_modules set label = 'Gate Pass' where key = 'gate_pass';
update app_modules set label = 'Billing desk', in_menu = false where key = 'ops_crm_billing';
update app_modules set path = '/ops-billing/desk/billing' where key = 'ops_crm_billing';
update app_modules set label = 'Accounts desk', in_menu = false where key = 'ops_accounts';
update app_modules set path = '/ops-billing/desk/accounts' where key = 'ops_accounts';
update app_modules set label = 'Insurance desk', in_menu = false where key = 'ops_insurance';
update app_modules set path = '/ops-billing/desk/insurance' where key = 'ops_insurance';
update app_modules set label = 'RTO desk', in_menu = false where key = 'ops_rto';
update app_modules set path = '/ops-billing/desk/rto' where key = 'ops_rto';
update app_modules set label = 'Accessories desk', in_menu = false where key = 'ops_accessories';
update app_modules set path = '/ops-billing/desk/accessories' where key = 'ops_accessories';
update app_modules set label = 'Scheme desk', in_menu = false where key = 'ops_scheme';
update app_modules set path = '/ops-billing/desk/scheme' where key = 'ops_scheme';
update app_modules set label = 'Scrap desk', in_menu = false where key = 'ops_scrap';
update app_modules set path = '/ops-billing/desk/scrap' where key = 'ops_scrap';
update app_modules set path = '/ops-billing/desk/billing' where key = 'stock_billing';
