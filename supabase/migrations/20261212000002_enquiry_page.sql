-- Brief 03 (enquiry follow-up): one page per enquiry, the consultant's day and the Team Leader's board.
--
--   crm_followups       also returns the owner's id, so the team board groups by person, not by name.
--   enquiry_detail      everything the enquiry page shows in one call: the customer, the enquiry, the
--                       Day 1 / 4 / 7 cadence and a timeline of every touch (walk-ins, calls, test drives,
--                       quotes, website requests and prices seen, bookings, tasks, CTDMS, lost).

-- ===== crm_followups with the owner's id =====
drop function if exists crm_followups(text, uuid);
create function crm_followups(p_when text default 'today', p_employee_id uuid default null)
returns table (
  enquiry_id uuid, customer_name text, mobile text, model text, temperature text, stage text, source text,
  assigned_to text, enquiry_date date,
  d1_due date, d1_done_at timestamptz, d4_due date, d4_done_at timestamptz, d7_due date, d7_done_at timestamptz,
  current_day int, current_due date, next_followup_at timestamptz,
  last_outcome text, last_note text, followups int, assigned_employee_id uuid
)
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select e.id, c.name cname, c.mobile, m.name mname, e.temperature, e.stage, e.mode, emp.name ename,
           (e.created_at at time zone 'Asia/Kolkata')::date edate, e.next_followup_at, e.assigned_employee_id,
           lf.outcome, lf.note, coalesce(fs.n, 0) n, fs.f1, fs.f2, fs.f3
    from enquiries e
    join customers c on c.id = e.customer_id
    left join models m on m.id = e.model_id
    left join employees emp on emp.id = e.assigned_employee_id
    left join lateral (
      select count(*)::int n,
             (array_agg(f.created_at order by f.created_at))[1] f1,
             (array_agg(f.created_at order by f.created_at))[2] f2,
             (array_agg(f.created_at order by f.created_at))[3] f3
      from enquiry_followups f where f.enquiry_id = e.id
    ) fs on true
    left join lateral (select f.outcome, f.note from enquiry_followups f where f.enquiry_id = e.id order by f.created_at desc limit 1) lf on true
    where e.stage in ('open', 'quoted')
      and (p_employee_id is null or e.assigned_employee_id = p_employee_id)
  ), slots as (
    select b.*, case when n = 0 then 1 when n = 1 then 4 when n = 2 then 7 end cur
    from base b
  ), rows as (
    select s.*, s.edate + s.cur cdue, (now() at time zone 'Asia/Kolkata')::date today
    from slots s
  )
  select id, cname, mobile, mname, temperature, stage, mode, ename, edate,
         edate + 1, f1, edate + 4, f2, edate + 7, f3,
         cur, cdue, next_followup_at, outcome, note, n, assigned_employee_id
  from rows
  where case p_when
          when 'overdue'  then cdue < today
          when 'today'    then cdue <= today
          when 'upcoming' then cdue <= today + 7
          when 'day1'     then cur = 1
          when 'day4'     then cur = 4
          when 'day7'     then cur = 7
          when 'done'     then cur is null
          else true
        end
  order by cdue nulls last, temperature = 'HOT' desc, edate;
$$;
revoke execute on function crm_followups(text, uuid) from public, anon;
grant execute on function crm_followups(text, uuid) to authenticated;

-- ===== enquiry_detail =====
-- Who may open it: the same people who can read the enquiry (its owner's line, Business Head and Admin,
-- and the branch's CRM back office).
create or replace function enquiry_detail(p_enquiry_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := current_employee_id();
  e enquiries%rowtype;
  c customers%rowtype;
  v_edate date;
  v_slots timestamptz[];
  v_mine boolean;
  v_timeline jsonb;
begin
  select * into e from enquiries where id = p_enquiry_id;
  if e.id is null or v_me is null then raise exception 'Enquiry not found'; end if;
  v_mine := can_access_employee_data(v_me, e.assigned_employee_id);
  if not (v_mine or (is_crm_back_office() and e.outlet_id = (select outlet_id from employees where id = v_me))) then
    raise exception 'Enquiry not found';
  end if;
  select * into c from customers where id = e.customer_id;
  v_edate := (e.created_at at time zone 'Asia/Kolkata')::date;
  select coalesce(array_agg(f.created_at order by f.created_at), '{}') into v_slots
  from enquiry_followups f where f.enquiry_id = e.id;

  select coalesce(jsonb_agg(t order by t.at desc), '[]') into v_timeline from (
    -- the enquiry itself
    select e.created_at at, 'created' kind, 'Enquiry created' title,
           concat_ws(' · ', e.mode, e.source_desc, e.notes) detail, (select name from employees where id = e.created_by_employee_id) by_name,
           null::uuid ref
    union all
    -- showroom visits by this customer
    select w.visited_at, 'walkin', 'Showroom visit',
           concat_ws(' · ', w.visitors || case when w.visitors > 1 then ' people' else ' person' end, w.source, w.notes,
                     case w.status when 'left' then 'left: ' || coalesce(w.left_reason, '') end),
           (select name from employees where id = w.assigned_employee_id), w.id
    from showroom_walkins w where w.mobile = c.mobile
    union all
    -- follow-ups logged
    select f.created_at, 'followup', initcap(replace(f.channel, '_', ' ')) || ': ' || replace(f.outcome, '_', ' '),
           concat_ws(' · ', f.note, case f.temperature when 'HOT' then 'Hot' when 'WRM' then 'Warm' when 'CLD' then 'Cold' end),
           (select name from employees where id = f.employee_id), f.id
    from enquiry_followups f where f.enquiry_id = e.id
    union all
    -- test drives for this enquiry, or booked for the customer's number
    select coalesce(t.ended_at, t.started_at, t.scheduled_at), 'test_drive',
           'Test drive ' || replace(t.status, '_', ' '),
           concat_ws(' · ', v.reg_no, to_char(t.scheduled_at at time zone 'Asia/Kolkata', 'DD Mon HH24:MI'),
                     case when t.end_km is not null then (t.end_km - t.start_km) || ' km' end,
                     case when t.rating is not null then repeat('★', t.rating) end, t.feedback),
           (select name from employees where id = t.employee_id), t.id
    from test_drives t join test_drive_vehicles v on v.id = t.vehicle_id
    where t.enquiry_id = e.id or (t.enquiry_id is null and t.mobile = c.mobile)
    union all
    -- quotes for this enquiry, or made for the customer's number
    select q.created_at, 'quote', 'Quote ' || q.status,
           concat_ws(' · ', (select m.name || ' ' || va.name from variants va left join models m on m.id = va.model_id where va.id = q.variant_id),
                     case when q.total_amount is not null then '₹' || to_char(round(q.total_amount), 'FM99,99,99,999') end),
           (select name from employees where id = q.employee_id), q.id
    from quotes q where q.enquiry_id = e.id or (q.enquiry_id is null and q.customer_mobile = c.mobile)
    union all
    -- bookings
    select b.created_at, 'booking', 'Booked',
           concat_ws(' · ', b.order_booking_no, b.status), (select name from employees where id = b.employee_id), b.id
    from bookings b where b.enquiry_id = e.id
    union all
    -- requests from the website by this number
    select l.created_at, 'website', 'Website: ' || replace(l.kind, '_', ' '),
           concat_ws(' · ', l.model, l.message, l.status), (select name from employees where id = l.handled_by), l.id
    from website_leads l where l.mobile = c.mobile
    union all
    -- on-road prices the customer worked out on the website
    select l.quote_at, 'website_price', 'Saw on-road price on the website',
           concat_ws(' · ', l.quote->>'variant', l.quote->>'colour',
                     case when l.quote ? 'total' then '₹' || to_char(round((l.quote->>'total')::numeric), 'FM99,99,99,999') end),
           null, l.id
    from website_leads l where l.mobile = c.mobile and l.quote_at is not null
    union all
    -- tasks about this enquiry
    select coalesce(k.done_at, k.created_at), 'task', 'Task: ' || k.title,
           concat_ws(' · ', k.status, k.done_note), (select name from employees where id = k.assigned_to), k.id
    from tasks k where k.enquiry_id = e.id
    union all
    -- Toyota CRM (CTDMS)
    select e.crm_marked_done_at, 'ctdms', 'Entered in Toyota CRM', e.ctdms_enquiry_no,
           (select name from employees where id = e.crm_marked_done_by), null
    where e.crm_marked_done_at is not null
    union all
    select e.lost_at, 'lost', 'Marked lost', e.lost_reason, null, null
    where e.stage = 'lost' and e.lost_at is not null
  ) t where t.at is not null;

  return jsonb_build_object(
    'enquiry', jsonb_build_object(
      'id', e.id, 'created_at', e.created_at, 'stage', e.stage, 'lost_reason', e.lost_reason, 'lost_at', e.lost_at,
      'temperature', e.temperature, 'purpose', e.purpose_of_visit, 'mode', e.mode, 'source', e.source_desc,
      'test_drive_given', e.test_drive_given, 'notes', e.notes, 'next_followup_at', e.next_followup_at,
      'ctdms_enquiry_no', e.ctdms_enquiry_no, 'crm_sync_status', e.crm_sync_status,
      'model_id', e.model_id, 'model', (select name from models where id = e.model_id),
      'fuel', (select name from fuel_types where id = e.fuel_type_id),
      'variant', (select name from variants where id = e.variant_id),
      'color', (select name from colors where id = e.color_id),
      'outlet_id', e.outlet_id, 'outlet', (select name from outlets where id = e.outlet_id),
      'owner_id', e.assigned_employee_id, 'owner', (select name from employees where id = e.assigned_employee_id)),
    'customer', jsonb_build_object('id', c.id, 'name', c.name, 'mobile', c.mobile, 'email', c.email,
                                   'address', c.address, 'pin', c.pin),
    'cadence', jsonb_build_array(
      jsonb_build_object('day', 1, 'due', v_edate + 1, 'done_at', v_slots[1]),
      jsonb_build_object('day', 4, 'due', v_edate + 4, 'done_at', v_slots[2]),
      jsonb_build_object('day', 7, 'due', v_edate + 7, 'done_at', v_slots[3])),
    'followups', coalesce(array_length(v_slots, 1), 0),
    'can_work', v_mine and e.stage in ('open', 'quoted'),
    'can_reassign', v_mine and coalesce(current_employee_role_rank() <= 4, false) and e.stage in ('open', 'quoted'),
    'timeline', v_timeline
  );
end;
$$;
revoke execute on function enquiry_detail(uuid) from public, anon;
grant execute on function enquiry_detail(uuid) to authenticated;
