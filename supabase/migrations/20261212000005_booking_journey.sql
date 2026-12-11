-- Brief 06: one Booking page and an RM board (docs/ui-briefs/06-booking-docket.md).
--
-- booking_journey(b)    the 13 steps from Booked to Delivered, each done / pending (and on whom) /
--                       todo (not possible yet) / na, with the current step, how long it has waited
--                       and whether it is past its SLA. The page's stepper and the RM board both read it.
-- booking_page(id)      everything the Booking page shows in one call.
-- booking_activity(id)  every event on a booking, newest first: status changes, holds, notes, customer
--                       requests, documents, payments, allotment, billing, finance, PDI, slot, gate pass.
-- rm_board(rm, outlet)  open bookings with their current step, for the board's columns.
--
-- Additive: no table changes. The existing rules stay where they are (send_for_billing already refuses
-- without a complete Welcome Docket; bookings_log_status already writes a booking event per status change).

-- Who may open a booking: the same people the bookings RLS policies let see it, plus RM-console and
-- booking-report users of that branch. Security definer functions below call this instead of
-- can_access_booking(), which only works under the caller's RLS.
create or replace function public.booking_viewable(b bookings)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $$
  select coalesce(
    can_access_employee_data(current_employee_id(), b.employee_id)
    or b.rm_employee_id = current_employee_id()
    or current_employee_role_rank() <= 1
    or ((is_accounts() or is_finance_executive() or is_crm_back_office()) and b.outlet_id = current_employee_outlet_id())
    or ((has_right('rm_console', 'view') or has_right('rpt_bookings', 'view') or has_right('booking_docs', 'view'))
        and ops_branch_ok(b.outlet_id)),
    false);
$$;

create or replace function public.booking_journey(p_booking_id uuid)
returns table(seq int, step text, label text, status text, detail text, waiting_on text, done_at timestamptz,
              since timestamptz, sla_days int, is_current boolean, overdue boolean)
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  b bookings%rowtype;
  wd welcome_dockets%rowtype;
  fc finance_cases%rowtype;
  al allotments%rowtype;
  veh vehicles%rowtype;
  br billing_requests%rowtype;
  ds delivery_slots%rowtype;
  dl deliveries%rowtype;
  hd booking_holds%rowtype;
  o record;
  v_steps jsonb := '[]';
  v_groups int;
  v_groups_done int;
  v_missing text;
  v_to_review int;
  v_billed boolean;
  v_gate_done boolean := false;
  v_financier text;
  v_rejected text;
begin
  select * into b from bookings where id = p_booking_id;
  if b.id is null then
    return;
  end if;
  select * into wd from welcome_dockets w where w.booking_id = b.id;
  select * into hd from booking_holds h where h.booking_id = b.id and h.resumed_at is null order by h.held_at desc limit 1;
  select * into al from allotments a where a.booking_id = b.id and a.released_at is null;
  if al.id is not null then
    select * into veh from vehicles v where v.id = al.vehicle_id;
  end if;
  select * into br from billing_requests r where r.booking_id = b.id and r.status in ('pending', 'invoiced');
  v_billed := br.status = 'invoiced';
  select * into ds from delivery_slots s where s.booking_id = b.id and s.status = 'booked' order by s.slot_date desc limit 1;
  select * into dl from deliveries d where d.booking_id = b.id order by d.created_at desc limit 1;

  -- 1. Booked
  v_steps := v_steps || jsonb_build_object('step', 'booked', 'label', 'Booked', 'status', 'done', 'sla', 0,
    'detail', coalesce('Order ' || coalesce(b.ctdms_order_booking_no, b.order_booking_no), 'Booked'),
    'done_at', coalesce(b.ctdms_order_date::timestamptz, b.created_at));

  -- 2. Docs: the Welcome Docket and every document group the deal needs (RTO and delivery papers come
  --    after the invoice, so they are not counted here).
  select count(*)::int, (count(*) filter (where g.complete))::int, string_agg(case when not g.complete then g.label end, ', ')
    into v_groups, v_groups_done, v_missing
  from required_doc_groups(b.id) g where g.grp not in ('rto', 'delivery');
  select count(*)::int into v_to_review from booking_documents d where d.booking_id = b.id and d.status = 'pending';
  v_steps := v_steps || jsonb_build_array(case
    when wd.status = 'complete' and v_groups_done = v_groups then
      jsonb_build_object('status', 'done', 'detail', 'Docket complete · ' || v_groups || ' of ' || v_groups || ' document groups', 'done_at', wd.completed_at)
    when wd.id is null or wd.status <> 'complete' then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Sales Consultant',
        'detail', 'Welcome Docket ' || case when wd.id is null then 'not started' else 'in progress' end
                  || coalesce(' (reopened: ' || wd.reopened_reason || ')', '')
                  || ' · ' || v_groups_done || ' of ' || v_groups || ' document groups')
    when v_to_review > 0 then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Back office', 'detail', v_to_review || ' document' || case when v_to_review > 1 then 's' else '' end || ' to review')
    else
      jsonb_build_object('status', 'pending', 'waiting_on', 'Customer', 'detail', 'Missing: ' || coalesce(v_missing, '—'))
  end || jsonb_build_object('step', 'docs', 'label', 'Docs', 'sla', 3));

  -- 3. Finance: the lead loan file, if there is one.
  select * into fc from finance_cases f where f.id = booking_lead_finance_case_id(b.id);
  if fc.id is not null then
    select name into v_financier from financiers where id = fc.financier_id;
  else
    select f.rejection_reason into v_rejected from finance_cases f where f.booking_id = b.id and f.status = 'rejected' order by f.updated_at desc limit 1;
  end if;
  v_steps := v_steps || jsonb_build_array(case
    when fc.id is null and v_rejected is not null then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Finance Executive', 'detail', 'Loan rejected: ' || v_rejected)
    when fc.id is null then
      jsonb_build_object('status', 'na', 'detail', 'No loan file: cash, or finance not started')
    when fc.status in ('do_received', 'disbursed') then
      jsonb_build_object('status', 'done', 'detail', concat_ws(' · ', v_financier, case fc.status when 'disbursed' then 'Disbursed' else 'DO received' end, fc.do_number),
        'done_at', coalesce(fc.disbursed_date::timestamptz, fc.do_date::timestamptz, fc.updated_at))
    when fc.finance_type = 'own' then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Customer', 'detail', concat_ws(' · ', v_financier, 'Own finance: waiting for the DO'))
    else
      jsonb_build_object('status', 'pending', 'waiting_on', case when fc.status = 'docs_pending' then 'Customer' else 'Finance Executive' end,
        'detail', concat_ws(' · ', v_financier, initcap(replace(fc.status, '_', ' '))))
  end || jsonb_build_object('step', 'finance', 'label', 'Finance', 'sla', 7));

  -- 4. Car allotted
  v_steps := v_steps || jsonb_build_array(case
    when al.id is not null then
      jsonb_build_object('status', 'done', 'detail', veh.vin || case when veh.source = 'physical' then ' · in the yard' else ' · in transit' end, 'done_at', al.allotted_at)
    else
      jsonb_build_object('status', 'pending', 'waiting_on', 'Stock team', 'detail', 'No car allotted yet')
  end || jsonb_build_object('step', 'car', 'label', 'Car allotted', 'sla', 21));

  -- 5. Billed
  v_steps := v_steps || jsonb_build_array(case
    when v_billed then
      jsonb_build_object('status', 'done', 'detail', 'Invoice ' || br.invoice_no, 'done_at', br.invoiced_at)
    when br.status = 'pending' then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Accounts', 'detail', 'Sent for billing ' || to_char(br.requested_at at time zone 'Asia/Kolkata', 'DD Mon') || '; waiting for the invoice')
    when al.id is null then
      jsonb_build_object('status', 'todo', 'detail', 'Allot a car first')
    when wd.status is distinct from 'complete' then
      jsonb_build_object('status', 'todo', 'detail', 'The Welcome Docket must be complete first')
    when veh.source <> 'physical' then
      jsonb_build_object('status', 'todo', 'detail', 'The car is still in transit')
    else
      jsonb_build_object('status', 'pending', 'waiting_on', 'Outlet Head', 'detail', 'Ready to send for billing')
  end || jsonb_build_object('step', 'billed', 'label', 'Billed', 'sla', 3));

  -- 6-12. The desks after billing (from ops_stage_status), with the delivery slot before the gate pass.
  for o in select s.stage, s.status, s.detail, s.done_at from ops_stage_status(b.id) s where s.stage <> 'billing' loop
    if o.stage = 'gate_pass' then
      v_steps := v_steps || jsonb_build_array(case
        when ds.id is not null then
          jsonb_build_object('status', 'done', 'detail', to_char(ds.slot_date, 'DD Mon') || ' ' || ds.slot_time || coalesce(' · bay ' || ds.bay_no, ''), 'done_at', ds.booked_at)
        when br.id is null then
          jsonb_build_object('status', 'todo', 'detail', 'Book once the car is sent for billing')
        else
          jsonb_build_object('status', 'pending', 'waiting_on', 'Relationship Manager', 'detail', 'Book a delivery slot with the customer')
      end || jsonb_build_object('step', 'slot', 'label', 'Slot', 'sla', 3));
      v_gate_done := o.status = 'done';
    end if;
    if o.status = 'na' and o.stage in ('scheme', 'scrap') then
      continue;  -- only shown when the deal has them
    end if;
    v_steps := v_steps || jsonb_build_object(
      'step', o.stage,
      'label', case o.stage when 'accounts' then 'Accounts' when 'insurance' then 'Insurance' when 'rto' then 'RTO'
                            when 'accessories' then 'Accessories' when 'scheme' then 'Scheme claim' when 'scrap' then 'Scrap'
                            when 'pdi' then 'PDI' else 'Gate pass' end,
      'sla', case o.stage when 'accounts' then 3 when 'insurance' then 2 when 'rto' then 7 when 'accessories' then 3
                          when 'scheme' then 7 when 'scrap' then 7 when 'pdi' then 2 else 1 end,
      'done_at', o.done_at,
      'detail', case when o.status in ('done', 'na') then o.detail
                     when o.stage = 'pdi' and al.id is null then 'Once a car is allotted'
                     when o.stage = 'pdi' then o.detail
                     when not coalesce(v_billed, false) then 'After billing'
                     else o.detail end,
      'status', case when o.status in ('done', 'na') then o.status
                     when o.stage = 'pdi' then case when al.id is null then 'todo' else 'pending' end
                     when o.stage = 'gate_pass' then case when o.status = 'blocked' then 'todo' else 'pending' end
                     when not coalesce(v_billed, false) then 'todo'
                     else 'pending' end,
      'waiting_on', case o.stage when 'accounts' then 'Accounts' when 'insurance' then 'Insurance desk' when 'rto' then 'RTO desk'
                                 when 'accessories' then 'Accessories desk' when 'scheme' then 'Accounts' when 'scrap' then 'Back office'
                                 when 'pdi' then 'PDI team' else 'Outlet Head' end);
  end loop;

  -- 13. Delivered
  v_steps := v_steps || jsonb_build_array(case
    when b.status = 'delivered' or dl.status = 'delivered' then
      jsonb_build_object('status', 'done', 'detail', 'Delivered', 'done_at', coalesce(dl.delivered_at, b.updated_at))
    when v_gate_done then
      jsonb_build_object('status', 'pending', 'waiting_on', 'Relationship Manager', 'detail', 'Hand over the car')
    else
      jsonb_build_object('status', 'todo', 'detail', 'After the gate pass')
  end || jsonb_build_object('step', 'delivered', 'label', 'Delivered', 'sla', 1));

  return query
  with s as (
    select e.ord::int as seq, e.j->>'step' as step, e.j->>'label' as label, e.j->>'status' as status, e.j->>'detail' as detail,
           e.j->>'waiting_on' as waiting_on, (e.j->>'done_at')::timestamptz as done_at, (e.j->>'sla')::int as sla
    from jsonb_array_elements(v_steps) with ordinality as e(j, ord)
  ),
  cur as (
    select min(s.seq) as seq from s where s.status in ('pending', 'todo') and b.status <> 'cancelled'
  ),
  t as (
    select s.*, s.seq = cur.seq as is_cur,
           case when s.seq = cur.seq then
             greatest(coalesce((select max(p.done_at) from s p where p.seq < s.seq and p.status = 'done'), b.created_at),
                      coalesce(hd.held_at, '-infinity'::timestamptz))
           end as since
    from s cross join cur
  )
  select t.seq, t.step, t.label,
         case when b.status = 'cancelled' and t.status in ('pending', 'todo') then 'na' else t.status end,
         case when t.is_cur and hd.id is not null then 'On hold: ' || hd.reason || coalesce(' (back ' || to_char(hd.expected_resume_date, 'DD Mon') || ')', '')
              else t.detail end,
         case when t.is_cur and hd.id is not null then 'On hold'
              when t.status = 'pending' then t.waiting_on end,
         t.done_at, t.since, t.sla, coalesce(t.is_cur, false),
         coalesce(t.is_cur and hd.id is null and now() - t.since > make_interval(days => t.sla), false)
  from t
  order by t.seq;
end;
$$;

-- Internal: booking_page() and rm_board() call it after their own access check.
revoke execute on function public.booking_journey(uuid) from public, anon, authenticated;

create or replace function public.booking_page(p_booking_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  b bookings%rowtype;
  wd welcome_dockets%rowtype;
begin
  select * into b from bookings where id = p_booking_id;
  if b.id is null or not booking_viewable(b) then
    raise exception 'Booking not found';
  end if;
  select * into wd from welcome_dockets w where w.booking_id = b.id;
  return jsonb_build_object(
    'booking', (
      select jsonb_build_object(
        'id', b.id, 'customer_name', b.customer_name, 'mobile', coalesce(c.mobile, b.customer_mobile), 'email', c.email,
        'order_no', coalesce(b.ctdms_order_booking_no, b.order_booking_no), 'ctdms_order_no', b.ctdms_order_booking_no,
        'status', b.status, 'booked_on', coalesce(b.ctdms_order_date, b.created_at::date), 'created_at', b.created_at,
        'outlet', o.name, 'outlet_id', b.outlet_id, 'consultant', e.name, 'consultant_phone', e.phone,
        'rm', rm.name, 'rm_employee_id', b.rm_employee_id,
        'model', mo.name, 'variant', va.name, 'color', co.name, 'interior', ic.name,
        'mode_of_purchase', b.mode_of_purchase, 'is_company_purchase', b.is_company_purchase, 'company_name', b.company_name,
        'total_amount', b.total_amount, 'received_amount', b.received_amount, 'imported_from_ctdms', b.imported_from_ctdms,
        'likely_delivery_date', b.likely_delivery_date, 'quote_id', b.quote_id, 'enquiry_id', b.enquiry_id,
        'rto_type', b.pricing_extras->>'rto_type')
      from outlets o
      left join customers c on c.id = b.customer_id
      left join employees e on e.id = b.employee_id
      left join employees rm on rm.id = b.rm_employee_id
      left join variants va on va.id = b.variant_id
      left join models mo on mo.id = va.model_id
      left join colors co on co.id = b.color_id
      left join interior_colors ic on ic.id = b.interior_color_id
      where o.id = b.outlet_id),
    'steps', (select coalesce(jsonb_agg(to_jsonb(j) order by j.seq), '[]') from booking_journey(b.id) j),
    'hold', (select jsonb_build_object('reason', h.reason, 'since', h.held_at, 'expected_resume', h.expected_resume_date, 'by', e.name)
             from booking_holds h left join employees e on e.id = h.held_by
             where h.booking_id = b.id and h.resumed_at is null order by h.held_at desc limit 1),
    'cancellation', (select jsonb_build_object('status', x.status, 'reason', x.reason, 'requested_at', x.requested_at)
                     from booking_cancellations x where x.booking_id = b.id and x.revived_at is null
                     order by x.requested_at desc limit 1),
    'account', (select to_jsonb(a) from booking_account(b.id) a),
    'docket', case when wd.id is null then null else jsonb_build_object(
      'id', wd.id, 'status', wd.status, 'completed_at', wd.completed_at, 'reopened_reason', wd.reopened_reason,
      'pdf_storage_path', wd.pdf_storage_path, 'missing', welcome_docket_missing(wd.id),
      'registration_address', wd.registration_address, 'hypothecated_to', wd.hypothecated_to,
      'insurance_coverage', wd.insurance_coverage, 'delivery_at', wd.delivery_at, 'delivery_place', wd.delivery_place,
      'accessories_total', wd.accessories_total) end,
    'finance', (select jsonb_build_object('id', f.id, 'status', f.status, 'finance_type', f.finance_type, 'financier', fi.name,
                  'loan_amount', f.loan_amount, 'tenure_months', f.tenure_months, 'emi', f.emi, 'application_no', f.application_no,
                  'do_number', f.do_number, 'do_amount', f.do_amount, 'do_date', f.do_date,
                  'disbursed_amount', f.disbursed_amount, 'disbursed_date', f.disbursed_date, 'assigned_to', ae.name)
                from finance_cases f left join financiers fi on fi.id = f.financier_id left join employees ae on ae.id = f.assigned_to
                where f.id = booking_lead_finance_case_id(b.id)),
    'vehicle', (select jsonb_build_object('vin', v.vin, 'engine_no', v.engine_no, 'source', v.source, 'location', v.location,
                  'allotted_at', al.allotted_at, 'method', al.method, 'yard_outlet', vo.name)
                from allotments al join vehicles v on v.id = al.vehicle_id left join outlets vo on vo.id = v.outlet_id
                where al.booking_id = b.id and al.released_at is null),
    'price_difference', (select to_jsonb(p) from booking_price_difference(b.id) p where coalesce(p.difference, 0) <> 0),
    'billing', (select jsonb_build_object('status', r.status, 'requested_at', r.requested_at, 'invoice_no', r.invoice_no,
                  'invoice_date', r.invoice_date, 'invoice_amount', r.invoice_amount)
                from billing_requests r where r.booking_id = b.id and r.status in ('pending', 'invoiced')),
    'slot', (select jsonb_build_object('date', ds.slot_date, 'time', ds.slot_time, 'bay', ds.bay_no)
             from delivery_slots ds where ds.booking_id = b.id and ds.status = 'booked' order by ds.slot_date desc limit 1),
    'requests', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'detail', q.detail, 'status', q.status,
                   'resolution', q.resolution, 'created_at', q.created_at, 'created_by', cb.name) order by q.created_at desc), '[]')
                 from booking_customer_requests q left join employees cb on cb.id = q.created_by where q.booking_id = b.id),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'due_at', t.due_at, 'status', t.status,
                'assigned_to', a.name) order by t.status = 'open' desc, t.due_at), '[]')
              from tasks t join employees a on a.id = t.assigned_to where t.booking_id = b.id),
    'can', jsonb_build_object(
      'assign_rm', has_right('rm_assign', 'edit') and ops_branch_ok(b.outlet_id),
      'work', can_work_booking_rm(b))
  );
end;
$$;
grant execute on function public.booking_page(uuid) to authenticated;

create or replace function public.booking_activity(p_booking_id uuid)
returns table(at timestamptz, kind text, title text, detail text, who text)
language plpgsql
stable security definer
set search_path to 'public'
as $$
declare
  b bookings%rowtype;
begin
  select * into b from bookings where id = p_booking_id;
  if b.id is null or not booking_viewable(b) then
    raise exception 'Booking not found';
  end if;
  return query
  select x.at, x.kind, x.title, x.detail, x.who from (
    select b.created_at as at, 'status' as kind, 'Booking created' as title,
           case when b.imported_from_ctdms then 'Imported from CTDMS' end as detail, null::text as who
    union all
    select ev.created_at, case ev.kind when 'status' then 'status' else 'hold' end,
           case ev.kind
             when 'status' then 'Status: ' || initcap(replace(coalesce(ev.status_from, '—'), '_', ' ')) || ' → ' || initcap(replace(ev.status_to, '_', ' '))
             when 'hold' then 'Put on hold' when 'resume' then 'Resumed'
             when 'cancel_requested' then 'Cancellation requested' when 'cancel_approved' then 'Cancellation approved'
             else 'Cancellation rejected' end,
           ev.note, e.name
    from booking_events ev left join employees e on e.id = ev.by_employee_id where ev.booking_id = b.id
    union all
    select n.created_at, 'note', initcap(n.kind), n.body, e.name
    from booking_notes n left join employees e on e.id = n.author_id where n.booking_id = b.id
    union all
    select q.created_at, 'request', 'Customer request: ' || initcap(replace(q.kind, '_', ' ')), q.detail, e.name
    from booking_customer_requests q left join employees e on e.id = q.created_by where q.booking_id = b.id
    union all
    select q.resolved_at, 'request', 'Request ' || q.status || ': ' || initcap(replace(q.kind, '_', ' ')), q.resolution, e.name
    from booking_customer_requests q left join employees e on e.id = q.resolved_by where q.booking_id = b.id and q.resolved_at is not null
    union all
    select d.uploaded_at, 'document', 'Document uploaded: ' || coalesce(t.label, d.doc_type),
           case when d.provided_by = 'customer' then 'By the customer' end, e.name
    from booking_documents d left join booking_document_types t on t.code = d.doc_type
    left join employees e on e.id = d.uploaded_by where d.booking_id = b.id
    union all
    select d.reviewed_at, 'document', 'Document ' || d.status || ': ' || coalesce(t.label, d.doc_type), d.rejection_reason, e.name
    from booking_documents d left join booking_document_types t on t.code = d.doc_type
    left join employees e on e.id = d.reviewed_by where d.booking_id = b.id and d.reviewed_at is not null
    union all
    select w.completed_at, 'document', 'Welcome Docket completed', null, e.name
    from welcome_dockets w left join employees e on e.id = w.completed_by where w.booking_id = b.id and w.completed_at is not null
    union all
    select r.created_at, 'payment', 'Payment ' || coalesce(r.receipt_no, '') || ': ₹' || to_char(round(r.amount), 'FM99,99,99,999'),
           concat_ws(' · ', initcap(replace(r.mode, '_', ' ')), r.clearance_status, r.cancel_reason), e.name
    from payment_receipts r left join employees e on e.id = r.recorded_by where r.booking_id = b.id
    union all
    select a.allotted_at, 'car', 'Car allotted: ' || v.vin, initcap(replace(a.method, '_', ' ')), e.name
    from allotments a join vehicles v on v.id = a.vehicle_id left join employees e on e.id = a.allotted_by where a.booking_id = b.id
    union all
    select a.released_at, 'car', 'Car released: ' || v.vin, a.release_reason, e.name
    from allotments a join vehicles v on v.id = a.vehicle_id left join employees e on e.id = a.released_by
    where a.booking_id = b.id and a.released_at is not null
    union all
    select r.requested_at, 'billing', 'Sent for billing', null, e.name
    from billing_requests r left join employees e on e.id = r.requested_by where r.booking_id = b.id
    union all
    select r.invoiced_at, 'billing', 'Invoiced: ' || r.invoice_no, null, e.name
    from billing_requests r left join employees e on e.id = r.invoiced_by where r.booking_id = b.id and r.invoiced_at is not null
    union all
    select f.created_at, 'finance', 'Loan file opened' || coalesce(': ' || fi.name, ''), initcap(replace(f.status, '_', ' ')) || ' now', e.name
    from finance_cases f left join financiers fi on fi.id = f.financier_id left join employees e on e.id = f.created_by where f.booking_id = b.id
    union all
    select s.done_at, 'desk', initcap(replace(s.stage, '_', ' ')) || ': ' || case s.status when 'na' then 'not needed' else s.status end,
           concat_ws(' · ', s.ref_no, s.note), e.name
    from booking_ops_stages s left join employees e on e.id = s.done_by where s.booking_id = b.id and s.done_at is not null
    union all
    select coalesce(p.inspected_at, p.created_at), 'pdi', 'PDI ' || p.status, p.remarks, e.name
    from pdi_inspections p left join employees e on e.id = coalesce(p.inspected_by, p.scheduled_by) where p.booking_id = b.id
    union all
    select s.booked_at, 'delivery', 'Delivery slot ' || s.status || ': ' || to_char(s.slot_date, 'DD Mon') || ' ' || s.slot_time,
           coalesce(s.cancelled_reason, s.note), e.name
    from delivery_slots s left join employees e on e.id = s.booked_by where s.booking_id = b.id
    union all
    select g.issued_at, 'delivery', 'Gate pass ' || g.gate_pass_no, g.void_reason, e.name
    from gate_passes g left join employees e on e.id = g.issued_by where g.booking_id = b.id
    union all
    select d.delivered_at, 'delivery', 'Delivered', d.override_reason, e.name
    from deliveries d left join employees e on e.id = d.delivered_by where d.booking_id = b.id and d.delivered_at is not null
  ) x
  where x.at is not null
  order by x.at desc;
end;
$$;
grant execute on function public.booking_activity(uuid) to authenticated;

-- The RM board: open bookings, each in the column of its current step.
drop function if exists public.rm_board(text, uuid);
create function public.rm_board(p_rm text default null, p_outlet_id uuid default null)
returns table(booking_id uuid, customer_name text, mobile text, order_no text, booked_on date, outlet text, outlet_id uuid, consultant text,
              rm text, rm_employee_id uuid, model text, variant text, color text, step text, step_label text, waiting_on text,
              detail text, since timestamptz, sla_days int, overdue boolean, on_hold boolean, open_requests int,
              outstanding numeric, delivery_slot text, likely_delivery_date date)
language plpgsql
stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
begin
  if not has_right('rm_console', 'view') then
    raise exception 'You do not have access to the RM board';
  end if;
  return query
  select b.id, b.customer_name, coalesce(c.mobile, b.customer_mobile), coalesce(b.ctdms_order_booking_no, b.order_booking_no),
         coalesce(b.ctdms_order_date, b.created_at::date), o.name, b.outlet_id, e.name, rm.name, b.rm_employee_id, mo.name, va.name, co.name,
         j.step, j.label, j.waiting_on, j.detail, j.since, j.sla_days, j.overdue,
         exists (select 1 from booking_holds h where h.booking_id = b.id and h.resumed_at is null),
         (select count(*)::int from booking_customer_requests q where q.booking_id = b.id and q.status in ('open', 'in_progress')),
         (select a.outstanding from booking_account(b.id) a),
         (select to_char(ds.slot_date, 'DD Mon') || ' ' || ds.slot_time from delivery_slots ds where ds.booking_id = b.id and ds.status = 'booked' limit 1),
         b.likely_delivery_date
  from bookings b
  join outlets o on o.id = b.outlet_id
  left join customers c on c.id = b.customer_id
  left join employees e on e.id = b.employee_id
  left join employees rm on rm.id = b.rm_employee_id
  left join variants va on va.id = b.variant_id
  left join models mo on mo.id = va.model_id
  left join colors co on co.id = b.color_id
  left join lateral (select * from booking_journey(b.id) x where x.is_current) j on true
  where b.status not in ('delivered', 'cancelled')
    and (b.rm_employee_id = current_employee_id() or (has_right('rm_assign', 'view') and ops_branch_ok(b.outlet_id)))
    and (p_rm is null or (p_rm = 'none' and b.rm_employee_id is null) or (p_rm = 'me' and b.rm_employee_id = current_employee_id())
         or b.rm_employee_id::text = p_rm)
    and (p_outlet_id is null or b.outlet_id = p_outlet_id)
  order by j.overdue desc nulls last, j.since;
end;
$$;
grant execute on function public.rm_board(text, uuid) to authenticated;

-- The RM console is now a board.
update app_modules set label = 'RM Board' where key = 'rm_console';
