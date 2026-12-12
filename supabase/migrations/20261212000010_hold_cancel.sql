-- Brief 11 (docs/ui-briefs/11-hold-cancel-refund.md): hold, cancellation and refunds as one workspace.
-- What a hold or a cancel would do to a booking, before anyone confirms it; the queues with their age
-- and the 7-working-day refund promise; proof of payment on refunds; free cars to win a held
-- customer back. The rules stay in hold_booking, request_cancellation, decide_cancellation, pay_refund.

-- Proof of a refund payment (bank advice, cheque copy), kept with the booking.
alter table refunds add column if not exists proof_path text;
alter table excess_refunds add column if not exists proof_path text;

-- A refund paid shows on the booking's history.
alter table booking_events drop constraint if exists booking_events_kind_check;
alter table booking_events add constraint booking_events_kind_check
  check (kind = any (array['status', 'hold', 'resume', 'cancel_requested', 'cancel_approved', 'cancel_rejected', 'refund_paid']));

-- A win-back offer on WhatsApp is logged like the other sends.
alter table whatsapp_send_log drop constraint if exists whatsapp_send_log_context_check;
alter table whatsapp_send_log add constraint whatsapp_send_log_context_check
  check (context = any (array['finance_queue', 'vna', 'allotted', 'delivery', 'booking', 'winback', 'other']));

-- The consequences of a hold or a cancellation, shown before the person confirms it.
create or replace function hold_cancel_preview(p_booking_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b bookings%rowtype;
  h booking_holds%rowtype;
  c booking_cancellations%rowtype;
  v_vin text;
  v_car text;
  v_invoiced boolean;
  v_billing boolean;
  v_customer numeric;
  v_uncleared numeric;
  v_fin jsonb;
  v_cases jsonb;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  select * into b from bookings where id = p_booking_id;
  if b.id is null or not can_access_booking(b.id) then raise exception 'Booking not found'; end if;
  select * into h from booking_holds where booking_id = b.id and resumed_at is null order by held_at desc limit 1;
  select * into c from booking_cancellations where booking_id = b.id and status = 'pending' order by requested_at desc limit 1;
  select v.vin, concat_ws(' · ', mo.name, va.name, co.name) into v_vin, v_car
  from allotments a join vehicles v on v.id = a.vehicle_id
  left join variants va on va.id = v.variant_id left join models mo on mo.id = va.model_id left join colors co on co.id = v.color_id
  where a.booking_id = b.id and a.released_at is null;
  v_invoiced := exists (select 1 from billing_requests where booking_id = b.id and status = 'invoiced');
  v_billing := exists (select 1 from billing_requests where booking_id = b.id and status = 'pending');
  -- The same split decide_cancellation() makes: financier money back to the financier, the rest to the customer.
  select coalesce(jsonb_agg(jsonb_build_object('name', x.name, 'amount', x.amount) order by x.name), '[]'::jsonb) into v_fin
  from (select f.name, sum(p.amount) as amount from payment_receipts p
        join finance_cases fc on fc.id = p.finance_case_id join financiers f on f.id = fc.financier_id
        where p.booking_id = b.id and p.mode = 'finance_disbursement' and p.clearance_status = 'cleared'
        group by f.name) x;
  select coalesce(sum(amount), 0) into v_customer from payment_receipts
  where booking_id = b.id and mode <> 'finance_disbursement' and clearance_status = 'cleared';
  select coalesce(sum(amount), 0) into v_uncleared from payment_receipts
  where booking_id = b.id and clearance_status = 'pending';
  select coalesce(jsonb_agg(jsonb_build_object('financier', f.name, 'status', fc.status)), '[]'::jsonb) into v_cases
  from finance_cases fc join financiers f on f.id = fc.financier_id
  where fc.booking_id = b.id and fc.status not in ('disbursed', 'rejected');

  return jsonb_build_object(
    'booking_id', b.id,
    'customer_name', b.customer_name,
    'status', b.status,
    'hold', case when h.id is null then null else jsonb_build_object('id', h.id, 'reason', h.reason, 'since', h.held_at, 'expected_resume_date', h.expected_resume_date) end,
    'cancellation', case when c.id is null then null else jsonb_build_object('id', c.id, 'reason_category', c.reason_category, 'reason', c.reason,
      'requested_at', c.requested_at, 'request_path', c.request_storage_path,
      'requested_by', (select name from employees where id = c.requested_by)) end,
    'car', case when v_vin is null then null else jsonb_build_object('vin', v_vin, 'name', v_car) end,
    'billing_pending', v_billing,
    'invoiced', v_invoiced,
    'finance_open', v_cases,
    'refund', jsonb_build_object('customer', v_customer, 'financiers', v_fin,
      'total', v_customer + coalesce((select sum((x->>'amount')::numeric) from jsonb_array_elements(v_fin) x), 0),
      'uncleared', v_uncleared, 'due', add_working_days(v_today, 7)),
    'can_handle', can_handle_booking(b),
    'hold_blocked', case
      when b.status in ('delivered', 'cancelled') then 'This booking is ' || b.status
      when b.status = 'ready_to_invoice' then 'The car has been sent for billing; pull the billing request back first'
      when h.id is not null then 'Already on hold' end,
    'cancel_blocked', case
      when b.status in ('delivered', 'cancelled') then 'This booking is ' || b.status
      when v_invoiced then 'The car has been invoiced; a cancellation now is a sales return, handled by Accounts'
      when c.id is not null then 'A cancellation is already waiting for approval' end,
    'can_decide', can_decide_for_outlet(b.outlet_id)
  );
end;
$$;

-- Cancellations waiting for the Outlet Head, with what approving them would refund.
create or replace function cancellation_requests()
returns table (
  cancellation_id uuid, booking_id uuid, customer_name text, customer_mobile text, ctdms_order_no text, outlet text,
  consultant text, car text, vin text, reason_category text, reason text, request_path text, requested_by text,
  requested_at timestamptz, age_days int, customer_refund numeric, financier_refund numeric, financiers text, can_decide boolean
)
language sql stable security definer set search_path = public as $$
  select c.id, b.id, b.customer_name, b.customer_mobile, b.ctdms_order_booking_no, o.name, e.name,
         concat_ws(' · ', mo.name, va.name, co.name),
         (select v.vin from allotments a join vehicles v on v.id = a.vehicle_id where a.booking_id = b.id and a.released_at is null),
         c.reason_category, c.reason, c.request_storage_path, rq.name, c.requested_at,
         ((now() at time zone 'Asia/Kolkata')::date - (c.requested_at at time zone 'Asia/Kolkata')::date)::int,
         (select coalesce(sum(amount), 0) from payment_receipts where booking_id = b.id and mode <> 'finance_disbursement' and clearance_status = 'cleared'),
         (select coalesce(sum(amount), 0) from payment_receipts where booking_id = b.id and mode = 'finance_disbursement' and clearance_status = 'cleared'),
         (select string_agg(distinct f.name, ', ') from payment_receipts p join finance_cases fc on fc.id = p.finance_case_id
            join financiers f on f.id = fc.financier_id where p.booking_id = b.id and p.mode = 'finance_disbursement' and p.clearance_status = 'cleared'),
         can_decide_for_outlet(b.outlet_id)
  from booking_cancellations c
  join bookings b on b.id = c.booking_id
  join outlets o on o.id = b.outlet_id
  left join employees e on e.id = b.employee_id
  left join employees rq on rq.id = c.requested_by
  left join variants va on va.id = b.variant_id left join models mo on mo.id = va.model_id left join colors co on co.id = b.color_id
  where c.status = 'pending' and has_right('cancellations', 'view') and can_access_booking(b.id)
  order by c.requested_at;
$$;

-- Refunds still to pay, cancellation and excess-amount alike, oldest promise first. Bank details only
-- for Accounts and those with Refunds: view (never the consultant).
create or replace function refunds_to_pay()
returns table (
  kind text, id uuid, booking_id uuid, customer_name text, customer_mobile text, outlet text, payee text, payee_name text,
  amount numeric, original_amount numeric, adjust_reason text, reason text, raised_at timestamptz, due_date date, days_left int,
  account_holder text, account_number text, ifsc text, bank_name text, cheque_path text, can_pay boolean, can_adjust boolean
)
language sql stable security definer set search_path = public as $$
  with today as (select (now() at time zone 'Asia/Kolkata')::date d)
  select 'cancellation', r.id, b.id, b.customer_name, b.customer_mobile, o.name, r.payee, r.payee_name, r.amount, r.original_amount,
         r.adjust_reason, (select c.reason from booking_cancellations c where c.id = r.cancellation_id), r.created_at, r.due_date,
         (r.due_date - (select d from today))::int,
         bd.account_holder, bd.account_number, bd.ifsc, bd.bank_name, bd.cancelled_cheque_path,
         is_branch_accounts(r.outlet_id), can_decide_for_outlet(r.outlet_id)
  from refunds r
  join bookings b on b.id = r.booking_id
  join outlets o on o.id = r.outlet_id
  left join refund_bank_details bd on bd.refund_id = r.id
  where r.status = 'pending' and (has_right('refunds', 'view') or is_branch_accounts(r.outlet_id))
  union all
  select 'excess', x.id, b.id, b.customer_name, b.customer_mobile, o.name, 'customer', x.account_holder, x.amount, null, null, x.reason,
         x.requested_at, add_working_days((x.requested_at at time zone 'Asia/Kolkata')::date, 7),
         (add_working_days((x.requested_at at time zone 'Asia/Kolkata')::date, 7) - (select d from today))::int,
         x.account_holder, x.account_number, x.ifsc, x.bank_name, x.cancelled_cheque_path,
         is_branch_accounts(x.outlet_id), false
  from excess_refunds x
  join bookings b on b.id = x.booking_id
  join outlets o on o.id = x.outlet_id
  where x.status = 'pending' and (has_right('refunds', 'view') or is_branch_accounts(x.outlet_id))
  order by 15, 13;
$$;

-- Free cars a held customer could be offered: same variant, their colour first.
create or replace function hold_winback(p_booking_id uuid)
returns table (vehicle_id uuid, vin text, colour text, same_colour boolean, location text, outlet text, days_in_stock int)
language sql stable security definer set search_path = public as $$
  select v.id, v.vin, coalesce(co.name, v.ext_color_desc), v.color_id = b.color_id, v.location, o.name, v.days_since_invoice
  from bookings b
  join vehicles v on v.variant_id = b.variant_id and v.status = 'available'
  left join colors co on co.id = v.color_id
  left join outlets o on o.id = v.outlet_id
  where b.id = p_booking_id and can_access_booking(b.id)
    and not exists (select 1 from stock_controls sc where sc.vehicle_id = v.id and sc.cleared_at is null)
  order by v.color_id = b.color_id desc, v.days_since_invoice desc nulls last
  limit 20;
$$;

-- Paying a refund now takes the proof (bank advice or cheque copy) with it.
drop function if exists pay_refund(uuid, text, text, date, text);
create or replace function pay_refund(p_refund_id uuid, p_mode text, p_reference text, p_paid_on date, p_bank_name text default null,
                                      p_proof_path text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  r refunds%rowtype;
begin
  select * into r from refunds where id = p_refund_id for update;
  if r.id is null or not is_branch_accounts(r.outlet_id) then
    raise exception 'Only Accounts of the branch can record refunds';
  end if;
  if r.status <> 'pending' then
    raise exception 'This refund is %', r.status;
  end if;
  if p_mode not in ('cheque', 'neft', 'rtgs', 'imps', 'upi') then
    raise exception 'Pay by cheque, NEFT, RTGS, IMPS or UPI';
  end if;
  if nullif(btrim(p_reference), '') is null or p_paid_on is null then
    raise exception 'Enter the % and the date', case when p_mode = 'cheque' then 'cheque number' else 'UTR / reference' end;
  end if;
  if p_paid_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The refund date cannot be in the future';
  end if;
  if p_mode <> 'cheque' and r.payee = 'customer' and not exists (select 1 from refund_bank_details where refund_id = r.id) then
    raise exception 'Record the customer''s bank details and cancelled cheque first';
  end if;
  if p_proof_path is not null and storage_booking_id(p_proof_path) is distinct from r.booking_id then
    raise exception 'The proof must be stored under this booking';
  end if;
  update refunds set status = 'paid', payment_mode = p_mode, payment_reference = btrim(p_reference),
    cheque_no = case when p_mode = 'cheque' then btrim(p_reference) end, paid_on = p_paid_on,
    bank_name = nullif(btrim(p_bank_name), ''), paid_by = current_employee_id(), proof_path = p_proof_path
  where id = r.id;
  insert into booking_events (booking_id, kind, note)
  values (r.booking_id, 'refund_paid', to_char(r.amount, 'FM99,99,99,999') || ' to ' || coalesce(r.payee_name, r.payee) || ' by ' || upper(p_mode) || ' ' || btrim(p_reference));
end;
$$;

drop function if exists pay_excess_refund(uuid, text, text, date);
create or replace function pay_excess_refund(p_id uuid, p_mode text, p_reference text, p_paid_on date, p_proof_path text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  x excess_refunds%rowtype;
begin
  select * into x from excess_refunds where id = p_id for update;
  if x.id is null or not is_branch_accounts(x.outlet_id) then
    raise exception 'Only Accounts of the branch can record refunds';
  end if;
  if x.status <> 'pending' then
    raise exception 'This refund is %', x.status;
  end if;
  if p_mode not in ('cheque', 'neft', 'rtgs', 'imps', 'upi') or nullif(btrim(p_reference), '') is null or p_paid_on is null then
    raise exception 'Enter how it was paid, the reference and the date';
  end if;
  if p_paid_on > (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'The refund date cannot be in the future';
  end if;
  if p_proof_path is not null and storage_booking_id(p_proof_path) is distinct from x.booking_id then
    raise exception 'The proof must be stored under this booking';
  end if;
  update excess_refunds set status = 'paid', payment_mode = p_mode, payment_reference = btrim(p_reference), paid_on = p_paid_on,
    paid_by = current_employee_id(), proof_path = p_proof_path where id = x.id;
end;
$$;

revoke execute on function hold_cancel_preview(uuid), cancellation_requests(), refunds_to_pay(), hold_winback(uuid),
  pay_refund(uuid, text, text, date, text, text), pay_excess_refund(uuid, text, text, date, text) from public, anon;
grant execute on function hold_cancel_preview(uuid), cancellation_requests(), refunds_to_pay(), hold_winback(uuid),
  pay_refund(uuid, text, text, date, text, text), pay_excess_refund(uuid, text, text, date, text) to authenticated;

-- One "Hold & cancel" screen: each queue is a tab, each still behind its own module.
update app_modules set path = '/hold-cancel/hold', label = 'On hold' where key = 'hold_customers';
update app_modules set path = '/hold-cancel/requests', label = 'Cancellation requests' where key = 'cancellations';
update app_modules set path = '/hold-cancel/refunds', label = 'Refunds to pay' where key = 'refunds';
update app_modules set path = '/hold-cancel/closed', label = 'Cancelled' where key = 'cancelled_customers';
