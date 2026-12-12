-- Reports and insights (docs/ui-briefs/14).
--
-- sales_insights: one row per day x branch x person x model x enquiry source, with the sales events
-- that happened that day. The Insights pages slice it any way (funnel, by consultant / team / model /
-- source, trend) without a function per report. Like pipeline_activity it runs as the signed-in user
-- (security invoker), so row-level security keeps every number inside what that person may see:
-- a consultant their own, a team lead their team, an outlet head their branch, a business head all.
--
-- approvals_turnaround: approval requests raised in a period with how long each took, for the
-- Operations report.
--
-- The old report pages become tabs of /insights; their modules point there.

create or replace function public.sales_insights(p_from date, p_to date, p_outlet_id uuid default null)
returns table (
  day date, outlet_id uuid, employee_id uuid, model text, source text,
  enquiries int, test_drives int, quotes int, bookings int, billed int, delivered int, cancelled int, lost int
)
language sql stable
set search_path to 'public'
as $$
  with ev as (
    select ist_date(e.created_at) d, e.outlet_id o, e.assigned_employee_id emp, e.model_id mid, e.mode src, 'enquiry' k
      from enquiries e where ist_date(e.created_at) between p_from and p_to
    union all
    select ist_date(e.created_at), e.outlet_id, e.assigned_employee_id, e.model_id, e.mode, 'test_drive'
      from enquiries e where e.test_drive_given and ist_date(e.created_at) between p_from and p_to
    union all
    select ist_date(e.lost_at), e.outlet_id, e.assigned_employee_id, e.model_id, e.mode, 'lost'
      from enquiries e where e.stage = 'lost' and ist_date(e.lost_at) between p_from and p_to
    union all
    select ist_date(q.created_at), q.outlet_id, q.employee_id, v.model_id, e.mode, 'quote'
      from quotes q left join variants v on v.id = q.variant_id left join enquiries e on e.id = q.enquiry_id
      where ist_date(q.created_at) between p_from and p_to
    union all
    select booking_date(b), b.outlet_id, b.employee_id, v.model_id, e.mode, 'booking'
      from bookings b left join variants v on v.id = b.variant_id left join enquiries e on e.id = b.enquiry_id
      where booking_date(b) between p_from and p_to
    union all
    select coalesce(r.invoice_date, ist_date(r.invoiced_at)), b.outlet_id, b.employee_id, v.model_id, e.mode, 'billed'
      from billing_requests r join bookings b on b.id = r.booking_id
      left join variants v on v.id = b.variant_id left join enquiries e on e.id = b.enquiry_id
      where r.status = 'invoiced' and coalesce(r.invoice_date, ist_date(r.invoiced_at)) between p_from and p_to
    union all
    select ist_date(dl.delivered_at), b.outlet_id, b.employee_id, v.model_id, e.mode, 'delivered'
      from deliveries dl join bookings b on b.id = dl.booking_id
      left join variants v on v.id = b.variant_id left join enquiries e on e.id = b.enquiry_id
      where dl.status = 'delivered' and ist_date(dl.delivered_at) between p_from and p_to
    union all
    select ist_date(c.decided_at), b.outlet_id, b.employee_id, v.model_id, e.mode, 'cancelled'
      from booking_cancellations c join bookings b on b.id = c.booking_id
      left join variants v on v.id = b.variant_id left join enquiries e on e.id = b.enquiry_id
      where c.status = 'approved' and ist_date(c.decided_at) between p_from and p_to
  )
  select ev.d, ev.o, ev.emp, coalesce(m.name, 'Not mapped'), coalesce(nullif(btrim(ev.src), ''), 'Not given'),
    count(*) filter (where k = 'enquiry')::int,
    count(*) filter (where k = 'test_drive')::int,
    count(*) filter (where k = 'quote')::int,
    count(*) filter (where k = 'booking')::int,
    count(*) filter (where k = 'billed')::int,
    count(*) filter (where k = 'delivered')::int,
    count(*) filter (where k = 'cancelled')::int,
    count(*) filter (where k = 'lost')::int
  from ev
  left join models m on m.id = ev.mid
  where p_outlet_id is null or ev.o = p_outlet_id
  group by 1, 2, 3, 4, 5;
$$;

create or replace function public.approvals_turnaround(p_from date, p_to date, p_outlet_id uuid default null)
returns table (
  id uuid, stage text, status text, required_role text, requested_by text, approver text, outlet_id uuid,
  customer_name text, discount numeric, created_at timestamptz, decided_at timestamptz, hours numeric
)
language sql stable
set search_path to 'public'
as $$
  select a.id, a.stage, a.status, rr.name, rq.name, ap.name, coalesce(b.outlet_id, q.outlet_id),
    coalesce(b.customer_name, q.customer_name), a.requested_discount_amount, a.created_at, a.decided_at,
    round((extract(epoch from coalesce(a.decided_at, now()) - a.created_at) / 3600)::numeric, 1)
  from approvals a
  left join quotes q on q.id = a.quote_id
  left join bookings b on b.id = a.booking_id
  left join roles rr on rr.id = a.required_role_id
  left join employees rq on rq.id = a.requested_by_employee_id
  left join employees ap on ap.id = a.approver_employee_id
  where ist_date(a.created_at) between p_from and p_to
    and (p_outlet_id is null or coalesce(b.outlet_id, q.outlet_id) = p_outlet_id);
$$;

revoke all on function public.sales_insights(date, date, uuid) from public, anon;
revoke all on function public.approvals_turnaround(date, date, uuid) from public, anon;
grant execute on function public.sales_insights(date, date, uuid) to authenticated;
grant execute on function public.approvals_turnaround(date, date, uuid) to authenticated;

-- Menu: the reports are tabs of /insights now.
update app_modules set path = '/insights/sales', label = 'Sales funnel' where key = 'rpt_consultants';
update app_modules set path = '/insights/sales', in_menu = false where key = 'rpt_sources';
update app_modules set path = '/insights/sales', in_menu = false where key = 'rpt_walkins';
update app_modules set path = '/insights/lost', label = 'Lost sales' where key = 'rpt_rto_lost_sales';
update app_modules set path = '/insights/lost', in_menu = false where key = 'rpt_lost_sales';
update app_modules set path = '/insights/market', label = 'Market share' where key = 'rpt_rto_pincode';
update app_modules set path = '/insights/operations', label = 'Operations' where key = 'rpt_stock_ageing';
update app_modules set path = '/insights/operations', in_menu = false where key = 'rpt_followups';
update app_modules set path = '/insights/operations', in_menu = false where key = 'rpt_margin';
update app_modules set label = 'Overview' where key = 'pipeline';

-- The last registration date in the uploaded RTO dumps, so the Insights home can show lost-to-competition
-- for the latest month that has data (RTO dumps run a few months behind). Null without RTO access.
create or replace function public.rto_latest_date()
returns date
language plpgsql stable security definer
set search_path to 'public'
as $$
begin
  if not rto_lost_sales_access_pass() then
    return null;
  end if;
  return (select max(reg_date) from all_rto_data where reg_date <= current_date);
end;
$$;
revoke all on function public.rto_latest_date() from public, anon;
grant execute on function public.rto_latest_date() to authenticated;
