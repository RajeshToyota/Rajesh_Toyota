-- CRM Follow-ups: every open enquiry is followed up on Day 1, Day 4 and Day 7 after the enquiry date.
--
--   The Nth follow-up logged on an enquiry fills its Nth slot (Day 1, Day 4, Day 7). The slot due now is
--   the first one not yet done; its date is enquiry date (IST) + 1 / 4 / 7 days. Once all three are done
--   the enquiry shows as "Cadence done" and the consultant's own next date (next_followup_at) takes over.
--   New enquiries get their first follow-up date on Day 1, whatever the temperature.

update app_modules set label = 'CRM Follow-ups' where key = 'followups';

create or replace function enquiries_default_followup()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if NEW.next_followup_at is null and NEW.stage in ('open', 'quoted') then
    NEW.next_followup_at := now() + interval '1 day';
  end if;
  if NEW.stage in ('booked', 'lost') then
    NEW.next_followup_at := null;
  end if;
  return NEW;
end;
$$;

-- p_when: overdue, today, upcoming (next 7 days), day1, day4, day7 (the slot due now), done (all three
-- logged, still open) or all.
create or replace function crm_followups(p_when text default 'today', p_employee_id uuid default null)
returns table (
  enquiry_id uuid, customer_name text, mobile text, model text, temperature text, stage text, source text,
  assigned_to text, enquiry_date date,
  d1_due date, d1_done_at timestamptz, d4_due date, d4_done_at timestamptz, d7_due date, d7_done_at timestamptz,
  current_day int, current_due date, next_followup_at timestamptz,
  last_outcome text, last_note text, followups int
)
language sql
stable
security invoker
set search_path = public
as $$
  with base as (
    select e.id, c.name cname, c.mobile, m.name mname, e.temperature, e.stage, e.mode, emp.name ename,
           (e.created_at at time zone 'Asia/Kolkata')::date edate, e.next_followup_at,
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
         cur, cdue, next_followup_at, outcome, note, n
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

grant execute on function crm_followups(text, uuid) to authenticated;
