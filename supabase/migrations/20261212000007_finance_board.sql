-- Brief 08: car finance (docs/ui-briefs/08-finance.md).
--
-- finance_stage_target(status)  days a case should spend at each stage before it is flagged.
-- finance_next_status(status)   the next forward stage.
-- finance_board(...)            the finance board: one card per case, with days at its stage, what is
--                               missing and the gate for its next step.
-- finance_case_page(case)       the case page in one call: the case, the booking, the stepper with each
--                               step's gate, every bank this booking is logged with, the documents
--                               checklist and the activity log.
--
-- Read-only and SECURITY INVOKER: finance_cases' own row security decides which cases a person sees.
-- Moving, editing and verifying stay with move_finance_case, update_finance_case and set_case_verified.

create or replace function public.finance_stage_target(p_status text)
returns int
language sql
immutable
set search_path to 'public'
as $$
  select case p_status when 'docs_pending' then 3 when 'logged_in' then 2 when 'credit_review' then 3
                       when 'sanctioned' then 3 when 'do_received' then 5 when 'on_hold' then 7 end;
$$;

create or replace function public.finance_next_status(p_status text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select case p_status when 'docs_pending' then 'logged_in' when 'logged_in' then 'credit_review'
                       when 'credit_review' then 'sanctioned' when 'sanctioned' then 'do_received'
                       when 'do_received' then 'disbursed' end;
$$;

create or replace function public.finance_board(p_outlet_id uuid default null, p_financier_id uuid default null,
                                                p_executive_id uuid default null, p_closed_days int default 30)
returns table(case_id uuid, booking_id uuid, customer_name text, customer_mobile text, model text, variant text, color text,
              outlet_id uuid, outlet text, financier_id uuid, financier text, executive_id uuid, executive text, consultant text,
              finance_type text, applicant_type text, status text, loan_amount numeric, do_amount numeric, emi numeric,
              since timestamptz, days_in_stage int, target_days int, overdue boolean, missing text[], next_status text,
              next_gate text, is_final boolean, verified boolean, other_banks int)
language sql
stable
set search_path to 'public'
as $$
  select c.id, b.id, b.customer_name, b.customer_mobile, mo.name, va.name, co.name,
         c.outlet_id, o.name, c.financier_id, f.name, c.assigned_to, ex.name, sc.name,
         c.finance_type, c.applicant_type, c.status, c.loan_amount, c.do_amount, c.emi,
         s.since,
         ((now() at time zone 'Asia/Kolkata')::date - (s.since at time zone 'Asia/Kolkata')::date)::int,
         finance_stage_target(c.status),
         coalesce(((now() at time zone 'Asia/Kolkata')::date - (s.since at time zone 'Asia/Kolkata')::date) > finance_stage_target(c.status), false),
         case when finance_status_rank(c.status) <= 2 then finance_missing_documents(c.id) else '{}'::text[] end,
         finance_next_status(c.status),
         case when finance_next_status(c.status) is not null then finance_case_gate(c, finance_next_status(c.status)) end,
         b.final_financier_id is not distinct from c.financier_id and c.status in ('do_received', 'disbursed'),
         c.verified,
         (select count(*)::int from finance_cases x where x.booking_id = c.booking_id and x.id <> c.id and x.status <> 'rejected')
  from finance_cases c
  join bookings b on b.id = c.booking_id
  join financiers f on f.id = c.financier_id
  left join outlets o on o.id = c.outlet_id
  left join employees ex on ex.id = c.assigned_to
  left join employees sc on sc.id = b.employee_id
  left join variants va on va.id = b.variant_id
  left join models mo on mo.id = va.model_id
  left join colors co on co.id = b.color_id
  cross join lateral (
    select coalesce((select max(e.created_at) from finance_case_events e where e.case_id = c.id and e.status_to = c.status), c.created_at) as since
  ) s
  where (p_outlet_id is null or c.outlet_id = p_outlet_id)
    and (p_financier_id is null or c.financier_id = p_financier_id)
    and (p_executive_id is null or c.assigned_to = p_executive_id)
    -- A Finance Executive sees only the banks they work, as on the Finance Desk.
    and (not is_finance_executive() or employee_can_work_financier(current_employee_id(), c.financier_id))
    and (c.status not in ('disbursed', 'rejected') or c.updated_at > now() - make_interval(days => coalesce(p_closed_days, 30)))
  order by s.since;
$$;
grant execute on function public.finance_board(uuid, uuid, uuid, int) to authenticated;

create or replace function public.finance_case_page(p_case_id uuid)
returns jsonb
language plpgsql
stable
set search_path to 'public'
as $$
declare
  c finance_cases%rowtype;
  b bookings%rowtype;
  v_rank int;
begin
  select * into c from finance_cases where id = p_case_id;
  if c.id is null then
    raise exception 'Finance case not found';
  end if;
  select * into b from bookings where id = c.booking_id;
  v_rank := finance_status_rank(c.status);
  return jsonb_build_object(
    'case', to_jsonb(c) || jsonb_build_object(
      'financier', (select name from financiers where id = c.financier_id),
      'outlet', (select name from outlets where id = c.outlet_id),
      'executive', (select name from employees where id = c.assigned_to),
      'verified_by_name', (select name from employees where id = c.verified_by),
      'branch', (select name from financier_branches where id = c.branch_id),
      'is_final', b.final_financier_id is not distinct from c.financier_id and c.status in ('do_received', 'disbursed')),
    'booking', jsonb_build_object(
      'id', b.id, 'customer_name', b.customer_name, 'mobile', b.customer_mobile, 'order_no', b.ctdms_order_booking_no,
      'booked_on', booking_order_date(b), 'total_amount', b.total_amount, 'status', b.status,
      'consultant', (select name from employees where id = b.employee_id),
      'model', (select mo.name from variants va join models mo on mo.id = va.model_id where va.id = b.variant_id),
      'variant', (select name from variants where id = b.variant_id),
      'color', (select name from colors where id = b.color_id)),
    'steps', (
      select jsonb_agg(jsonb_build_object(
               'status', s.st, 'label', s.label,
               'done', c.status not in ('rejected', 'on_hold') and finance_status_rank(s.st) <= v_rank,
               'current', s.st = c.status,
               'gate', case when finance_status_rank(s.st) > v_rank and c.status not in ('rejected') then finance_case_gate(c, s.st) end,
               'at', (select max(e.created_at) from finance_case_events e where e.case_id = c.id and e.status_to = s.st))
             order by s.n)
      from (values (1, 'docs_pending', 'Documents'), (2, 'logged_in', 'Logged in'), (3, 'credit_review', 'Credit review'),
                   (4, 'sanctioned', 'Sanctioned'), (5, 'do_received', 'DO received'), (6, 'disbursed', 'Disbursed')) s(n, st, label)),
    'banks', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'financier', f.name, 'status', x.status, 'loan_amount', x.loan_amount, 'roi_percent', x.roi_percent,
               'tenure_months', x.tenure_months, 'emi', x.emi, 'processing_fee', x.processing_fee, 'do_amount', x.do_amount,
               'do_date', x.do_date, 'rejection_reason', x.rejection_reason, 'this', x.id = c.id,
               'is_final', b.final_financier_id is not distinct from x.financier_id and x.status in ('do_received', 'disbursed'))
             order by x.created_at), '[]')
      from finance_cases x join financiers f on f.id = x.financier_id
      where x.booking_id = c.booking_id),
    'documents', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'type', t.id, 'label', t.label, 'required', c.applicant_type = any(t.required_for),
               'files', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'storage_path', d.storage_path, 'label', d.label,
                                                                      'on_paper', d.collected_on_paper, 'at', d.created_at)
                                                    order by d.created_at), '[]')
                         from finance_documents d where d.case_id = c.id and d.doc_type = t.id))
             order by c.applicant_type = any(t.required_for) desc, t.sort_order), '[]')
      from finance_document_types t
      where c.applicant_type = any(t.applicant_types)),
    'activity', (
      select coalesce(jsonb_agg(a order by a->>'at' desc), '[]')
      from (
        select jsonb_build_object('at', e.created_at, 'kind', 'status', 'from', e.status_from, 'to', e.status_to, 'note', e.note,
                                  'by', (select name from employees where id = e.by_employee_id)) a
        from finance_case_events e where e.case_id = c.id
        union all
        select jsonb_build_object('at', l.at, 'kind', l.action, 'note', l.reason, 'by', (select name from employees where id = l.by_employee_id))
        from finance_case_verification_log l where l.case_id = c.id
        union all
        select jsonb_build_object('at', d.created_at, 'kind', 'document', 'note',
                                  coalesce(t.label, d.doc_type) || case when d.collected_on_paper then ' (on paper)' else '' end,
                                  'by', (select name from employees where id = d.uploaded_by))
        from finance_documents d left join finance_document_types t on t.id = d.doc_type where d.case_id = c.id
      ) x),
    'can', jsonb_build_object(
      'work', can_work_finance(c.outlet_id),
      'approve', has_right('finance_cases', 'approve') or coalesce(current_employee_role_rank() <= 1, false),
      'open_case', can_work_finance(c.outlet_id) or can_access_employee_data(current_employee_id(), b.employee_id))
  );
end;
$$;
grant execute on function public.finance_case_page(uuid) to authenticated;

update app_modules set label = 'Month Close' where key = 'finance_claims';

-- The EMI comparison a consultant shows the customer: open to everyone who sells.
insert into app_modules (key, group_key, label, path, sort_order, in_menu) values
  ('finance_emi', 'sales', 'EMI Calculator', '/finance/emi', 44, true)
on conflict (key) do nothing;
select seed_role_rights(r, 'finance_emi', array['view'])
from unnest(array['Business Head', 'Outlet Head', 'Head Customer Relations', 'Team Leader', 'Sales Consultant', 'Finance Executive',
                  'Relationship Manager', 'Receptionist']) r;
