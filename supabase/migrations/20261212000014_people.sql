-- People: HR, targets, incentives, payroll (docs/ui-briefs/15).
--
-- my_incentive_now: the signed-in consultant's month so far, worked out with the same scheme rules as
-- calculate_incentive_run (ca_rate, focus models, cap, gates), so "My incentive" can show target vs
-- achieved, what is earned and held, which gates are met, and what to do to earn more. Nothing is
-- written; the monthly run stays the only source of what is paid.
--
-- The HR and pay pages move under /people and /payroll; their modules point there.

create or replace function public.my_incentive_now(p_month date default null)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_me uuid := current_employee_id();
  v_month date := date_trunc('month', coalesce(p_month, (now() at time zone 'Asia/Kolkata')::date))::date;
  v_role text;
  v_outlet uuid;
  s incentive_schemes%rowtype;
  c employee_monthly_compliance%rowtype;
  v_units int := 0;
  v_focus numeric := 0;
  v_rate numeric;
  v_gross numeric;
  v_checks int;
  v_target int;
  v_next jsonb;
  v_models jsonb;
  v_focus_list jsonb;
  v_pipe int;
  v_days_left int;
begin
  if v_me is null then return null; end if;
  select r.name, e.outlet_id into v_role, v_outlet from employees e join roles r on r.id = e.role_id where e.id = v_me;
  s := incentive_scheme_for('ca_retail', v_month, v_outlet);

  create temp table if not exists t_my_retail on commit drop as select * from retail_units(v_month) limit 0;
  truncate t_my_retail;
  insert into t_my_retail select * from retail_units(v_month) r where r.employee_id = v_me;

  select count(*) into v_units from t_my_retail;
  select coalesce(jsonb_agg(jsonb_build_object('model', x.model, 'cars', x.cars) order by x.cars desc), '[]') into v_models
  from (select coalesce(m.name, 'Other') model, count(*)::int cars from t_my_retail t left join models m on m.id = t.model_id group by 1) x;

  select t.target_units into v_target from employee_monthly_targets t where t.employee_id = v_me and t.month = v_month and t.model_id is null;
  -- Bookings with a car allotted that are not billed yet: what could still count this month.
  select count(*)::int into v_pipe from bookings b
  where b.employee_id = v_me and b.status = 'allocated'
    and not exists (select 1 from billing_requests r where r.booking_id = b.id and r.status = 'invoiced');
  v_days_left := (v_month + interval '1 month')::date - (now() at time zone 'Asia/Kolkata')::date;

  if s.id is null then
    return jsonb_build_object('month', v_month, 'role', v_role, 'scheme', null, 'units', v_units, 'target', v_target,
                              'models', v_models, 'pipeline', v_pipe, 'days_left', greatest(v_days_left, 0));
  end if;

  select coalesce(sum((s.rules->'focus_models'->>t.model_id::text)::numeric), 0) into v_focus
  from t_my_retail t where s.rules->'focus_models' ? t.model_id::text;
  v_rate := ca_rate(s.rules, v_units);
  v_gross := v_units * v_rate + v_focus;
  if (s.rules->>'cap') is not null then v_gross := least(v_gross, (s.rules->>'cap')::numeric); end if;

  -- The next slab above what is reached, and what the month would be worth there.
  select jsonb_build_object('min_units', (x->>'min_units')::int, 'per_unit', (x->>'per_unit')::numeric,
                            'cars_to_go', (x->>'min_units')::int - v_units,
                            'gross_at', (x->>'min_units')::int * (x->>'per_unit')::numeric + v_focus)
    into v_next
  from jsonb_array_elements(coalesce(s.rules->'slabs', '[]')) x
  where (x->>'min_units')::int > v_units
  order by (x->>'min_units')::int
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object('model', m.name, 'bonus', (f.value)::numeric) order by m.name), '[]') into v_focus_list
  from jsonb_each_text(coalesce(s.rules->'focus_models', '{}')) f join models m on m.id::text = f.key;

  select * into c from employee_monthly_compliance where month = v_month and employee_id = v_me;
  v_checks := coalesce(c.lead_checks, (select count(distinct (f.created_at at time zone 'Asia/Kolkata')::date)
                                       from enquiry_followups f where f.employee_id = v_me
                                         and f.created_at >= v_month and f.created_at < v_month + interval '1 month'));

  return jsonb_build_object(
    'month', v_month,
    'role', v_role,
    'scheme', s.name,
    'units', v_units,
    'target', v_target,
    'models', v_models,
    'pipeline', v_pipe,
    'days_left', greatest(v_days_left, 0),
    'rate', v_rate,
    'base_rate', coalesce((s.rules->>'per_unit')::numeric, 0),
    'slabs', coalesce(s.rules->'slabs', '[]'),
    'focus_bonus', v_focus,
    'focus_models', v_focus_list,
    'cap', s.rules->'cap',
    'gross', v_gross,
    'release_now_pct', coalesce((s.rules->>'release_now_pct')::numeric, 100),
    'held_until', s.rules->>'held_until',
    'next', v_next,
    'gates', jsonb_build_object(
      'digital_checkin', jsonb_build_object('required', coalesce((s.rules->'gates'->>'digital_checkin')::boolean, false), 'met', coalesce(c.digital_checkin, false)),
      'lead_checks', jsonb_build_object('required', coalesce((s.rules->'gates'->>'lead_checks_min')::int, 0), 'done', v_checks, 'counted_from_followups', c.lead_checks is null),
      'assessment', jsonb_build_object('required', coalesce((s.rules->'gates'->>'assessment')::boolean, false), 'met', coalesce(c.assessment_passed, false))
    )
  );
end;
$$;

revoke all on function public.my_incentive_now(date) from public, anon;
grant execute on function public.my_incentive_now(date) to authenticated;

-- Menu: HR under /people, pay under /payroll.
update app_modules set path = '/people', label = 'People' where key = 'hr';
update app_modules set path = '/people/new', in_menu = false where key = 'hr_new';
update app_modules set path = '/payroll', label = 'Payroll' where key = 'payroll';
update app_modules set path = '/payroll/incentives', label = 'Incentive runs' where key = 'incentives';
update app_modules set path = '/payroll/targets', label = 'Targets' where key = 'targets';
update app_modules set path = '/payroll/schemes', label = 'Incentive schemes' where key = 'incentive_schemes';
update app_modules set path = '/payroll/bank-payouts', label = 'Bank payouts' where key = 'bank_payouts';
