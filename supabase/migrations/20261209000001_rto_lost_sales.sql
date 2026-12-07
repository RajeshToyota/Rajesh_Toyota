-- RTO Lost Sales (ported from Techwheels' RTO-first report, admin_rto_lost_sales_*).
-- --------------------------------------------------------------------------
-- Start from the RTO registrations of a period (registration year, optional month) that were sold by
-- OTHER dealers or brands, and keep the ones whose mobile number had touched Rajesh Toyota in the 365
-- days before the registration (up to 7 days after):
--   CTDMS enquiry (the uploaded enquiry dump; it has no date, so it counts for any registration),
--   CRM enquiry, showroom walk-in, test drive, quote, website lead, booking (any status).
-- Also flags whether the customer has a live booking with us now (booked / allocated / on hold).
--
-- Differences from Techwheels, because Rajesh Toyota keeps other data:
--   * RTO data is lost_sales_rto (the monthly RTO dumps uploaded on Lost to Competition), not all_rto_data.
--   * Techwheels' IVR, WhatsApp and campaign channels do not exist here; CTDMS enquiry, CRM enquiry and
--     test drive take their place. There is no "reached only by a campaign" split.
--   * "Other Tata dealer" is "Other Toyota dealer". Our own sales (a Toyota registered by a dealer named
--     Rajesh Motors / Rajesh Toyota) are never shown.
--   * Sales persons are employees (uuid); a CTDMS officer with no matching employee keeps the CTDMS name.
--     Drill-downs filter on the sales person's name.
-- Module: rpt_rto_lost_sales (Reporting), view for every role, as in Techwheels.

-- Menu entry and rights ------------------------------------------------------------
insert into app_modules (key, group_key, label, path, sort_order, in_menu) values
  ('rpt_rto_lost_sales', 'reporting', 'RTO Lost Sales', '/reports/rto-lost-sales', 96, true)
on conflict (key) do nothing;

select seed_role_rights(r.name, 'rpt_rto_lost_sales', array['view']) from roles r;

-- Helpers ------------------------------------------------------------------------------
-- Any free-text phone to a 10-digit Indian mobile, or null. Placeholder numbers (6+ repeated digits) are null.
create or replace function rto_norm_mobile(p_phone text)
returns text
language sql immutable parallel safe
set search_path = public
as $$
  select case
    when right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) ~ '^[6-9][0-9]{9}$'
     and right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10) !~ '([0-9])\1{5}'
    then right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
  end;
$$;

-- CTDMS / website model text ("URBAN CRUISER HYRYDER", "TOYOTA GLANZA", "INNOVA") to the catalogue name.
create or replace function rto_toyota_model_name(p_model text)
returns text
language sql immutable parallel safe
set search_path = public
as $$
  select case
    when p_model is null or btrim(p_model) = '' then null
    when p_model ~* 'hycross' then 'Innova Hycross'
    when p_model ~* 'innova|crysta' then 'Innova Crysta'
    when p_model ~* 'fortuner|legender' then 'Fortuner'
    when p_model ~* 'camry' then 'Camry Hybrid'
    when p_model ~* 'glanza' then 'Glanza'
    when p_model ~* 'rumion' then 'Rumion'
    when p_model ~* 'ebella' then 'Urban Cruiser Ebella'
    when p_model ~* 'hyryder' then 'Urban Cruiser Hyryder'
    when p_model ~* 'taisor' then 'Urban Cruiser Taisor'
    when p_model ~* 'vellfire' then 'Vellfire Hybrid'
    when p_model ~* 'land\s*cruiser|lc\s*300' then 'Land Cruiser 300'
    when p_model ~* 'hilux' then 'Hilux'
    else initcap(btrim(p_model))
  end;
$$;

-- Our own registration: a Toyota sold by Rajesh Motors / Rajesh Toyota.
create or replace function rto_is_own_sale(p_is_toyota boolean, p_dealer text)
returns boolean
language sql immutable parallel safe
set search_path = public
as $$
  select coalesce(p_is_toyota, false) and coalesce(p_dealer, '') ~* 'rajesh\s*(motor|toyota)';
$$;

create index if not exists lost_sales_rto_reg_date on lost_sales_rto (reg_date);

create or replace function rto_lost_sales_access_pass()
returns boolean
language sql stable security definer
set search_path = public
as $$ select has_right('rpt_rto_lost_sales', 'view'); $$;

create or replace function rto_lost_sales_guard(p_year integer, p_month integer)
returns void
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not rto_lost_sales_access_pass() then
    raise exception 'You may not open RTO Lost Sales.';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2100 then
    raise exception 'Choose an RTO registration year.';
  end if;
  if p_month is not null and (p_month < 1 or p_month > 12) then
    raise exception 'Month must be 1-12 or empty.';
  end if;
end;
$$;

-- Every touch with us (all channels), one row per event. Internal.
-- prio: which channel's sales person / model wins (lower = stronger), as in Techwheels.
create or replace function rto_lost_sales_touches()
returns table(phone text, channel text, at timestamptz, sp_id uuid, sp_name text, model text, status text, prio int)
language sql stable
set search_path = public
as $$
  select rto_norm_mobile(coalesce(b.customer_mobile, c.mobile, ec.mobile)), 'booking',
         coalesce(b.ctdms_order_date::timestamptz, b.created_at), b.employee_id,
         nullif(btrim(b.ctdms_sales_officer), ''), m.name,
         case
           when b.status = 'cancelled' then 'cancelled'
           when exists (select 1 from booking_holds h where h.booking_id = b.id and h.resumed_at is null) then 'hold'
           when b.status = 'delivered' then 'delivered'
           else 'booked'
         end, 1
  from bookings b
  left join customers c on c.id = b.customer_id
  left join enquiries e on e.id = b.enquiry_id
  left join customers ec on ec.id = e.customer_id
  left join variants v on v.id = b.variant_id
  left join models m on m.id = v.model_id
  union all
  select rto_norm_mobile(w.mobile), 'walkin', w.visited_at, w.assigned_employee_id, null, m.name, null, 2
  from showroom_walkins w left join models m on m.id = w.model_id
  union all
  select rto_norm_mobile(t.mobile), 'test_drive', coalesce(t.started_at, t.scheduled_at, t.created_at), t.employee_id, null, m.name, t.status, 3
  from test_drives t
  left join enquiries e on e.id = t.enquiry_id
  left join models m on m.id = e.model_id
  union all
  select rto_norm_mobile(coalesce(q.customer_mobile, q.customer_phone)), 'quote', q.created_at, q.employee_id, null, m.name, q.status, 4
  from quotes q
  left join variants v on v.id = q.variant_id
  left join models m on m.id = v.model_id
  union all
  select rto_norm_mobile(c.mobile), 'enquiry', e.created_at, e.assigned_employee_id, null, m.name, e.stage, 5
  from enquiries e
  join customers c on c.id = e.customer_id
  left join models m on m.id = e.model_id
  union all
  select x.mobile, 'ctdms', x.enquiry_date::timestamptz, om.id,
         nullif(regexp_replace(initcap(btrim(x.officer)), '\s+', ' ', 'g'), ''),
         rto_toyota_model_name(coalesce(nullif(x.model, ''), x.grade)), null, 6
  from lost_sales_enquiries x  -- mobile is stored as a clean 10-digit number by the upload
  left join (
    -- CTDMS officer name -> employee (CTDMS name first, then name; active employees first)
    select distinct on (k.key) k.key, k.id
    from (
      select upper(btrim(e.ctdms_name)) as key, e.id, e.is_active, 0 as pref from employees e where nullif(btrim(e.ctdms_name), '') is not null
      union all
      select upper(btrim(e.name)), e.id, e.is_active, 1 from employees e
    ) k
    order by k.key, k.pref, k.is_active desc
  ) om on om.key = upper(btrim(x.officer))
  union all
  select rto_norm_mobile(l.mobile), 'web', l.created_at, l.handled_by, null, rto_toyota_model_name(l.model), l.kind, 7
  from website_leads l;
$$;
revoke all on function rto_lost_sales_touches() from public, anon, authenticated;

-- Core dataset (internal) ------------------------------------------------------------
create or replace function rto_lost_sales_rto_base(p_year integer, p_month integer default null)
returns table(
  registration_no text,
  registration_date date,
  phone text,
  owner_name text,
  rto_maker text,
  rto_model text,
  rto_dealer text,
  rto_sale_amount bigint,
  outcome text,
  salesperson_id uuid,
  salesperson_name text,
  enquiry_model text,
  channels text[],
  first_touch_at timestamptz,
  last_touch_at timestamptz,
  ctdms_count integer,
  enquiry_count integer,
  walkin_count integer,
  test_drive_count integer,
  quote_count integer,
  quote_models text[],
  web_count integer,
  booking_count integer,
  booking_models text[],
  has_cancelled boolean,
  has_hold boolean,
  has_delivered boolean,
  live_booking_status text,
  live_booking_model text,
  days_to_buy integer
)
language plpgsql stable
set search_path = public
as $$
#variable_conflict use_column
declare
  v_from date := make_date(p_year, coalesce(p_month, 1), 1);
  v_to date := case when p_month is null then make_date(p_year, 1, 1) + interval '1 year'
                    else make_date(p_year, p_month, 1) + interval '1 month' end;
begin
return query
with rto_p as (
  select a.reg_no, a.reg_date, a.mobile, a.owner, a.brand, a.maker, a.model, a.dealer, a.amount, a.is_toyota,
         count(*) over (partition by a.mobile) as phone_rows
  from lost_sales_rto a
  where a.reg_date >= v_from and a.reg_date < v_to
    and a.is_car
    and a.mobile is not null
    and a.mobile !~ '([0-9])\1{5}'
    and not rto_is_own_sale(a.is_toyota, a.dealer)
),
rto as (select * from rto_p where rto_p.phone_rows <= 15),
ev as materialized (
  select t.* from rto_lost_sales_touches() t
  where t.phone in (select distinct rto.mobile from rto)
),
hit as (
  select
    r.reg_no,
    array_agg(distinct ev.channel order by ev.channel) as channels,
    min(ev.at) as first_touch_at,
    max(ev.at) as last_touch_at,
    count(*) filter (where ev.channel = 'ctdms')::integer as ctdms_count,
    count(*) filter (where ev.channel = 'enquiry')::integer as enquiry_count,
    count(*) filter (where ev.channel = 'walkin')::integer as walkin_count,
    count(*) filter (where ev.channel = 'test_drive')::integer as test_drive_count,
    count(*) filter (where ev.channel = 'quote')::integer as quote_count,
    array_agg(distinct ev.model) filter (where ev.channel = 'quote' and ev.model is not null) as quote_models,
    count(*) filter (where ev.channel = 'web')::integer as web_count,
    count(*) filter (where ev.channel = 'booking')::integer as booking_count,
    array_agg(distinct ev.model) filter (where ev.channel = 'booking' and ev.model is not null) as booking_models,
    coalesce(bool_or(ev.channel = 'booking' and ev.status = 'cancelled'), false) as has_cancelled,
    coalesce(bool_or(ev.channel = 'booking' and ev.status = 'hold'), false) as has_hold,
    coalesce(bool_or(ev.channel = 'booking' and ev.status = 'delivered'), false) as has_delivered,
    (array_agg(ev.sp_id order by ev.prio, ev.at desc nulls last) filter (where ev.sp_id is not null))[1] as sp_id,
    (array_agg(ev.sp_name order by ev.prio, ev.at desc nulls last) filter (where ev.sp_name is not null))[1] as sp_name,
    (array_agg(ev.model order by ev.prio, ev.at desc nulls last) filter (where ev.model is not null))[1] as enquiry_model
  from rto r
  join ev on ev.phone = r.mobile
   and (ev.at is null
        or (ev.at at time zone 'Asia/Kolkata')::date between r.reg_date - 365 and r.reg_date + 7)
  group by r.reg_no
),
live as (
  select distinct on (ev.phone) ev.phone, ev.status, ev.model
  from ev
  where ev.channel = 'booking' and ev.status in ('booked', 'hold')
  order by ev.phone, ev.at desc nulls last
)
select
  r.reg_no,
  r.reg_date,
  r.mobile,
  r.owner,
  coalesce(nullif(btrim(r.brand), ''), r.maker),
  r.model,
  r.dealer,
  r.amount::bigint,
  case when r.is_toyota then 'lost_toyota' else 'lost_brand' end,
  h.sp_id,
  coalesce(emp.name, h.sp_name),
  coalesce(h.enquiry_model, 'Unknown'),
  h.channels,
  h.first_touch_at,
  h.last_touch_at,
  h.ctdms_count,
  h.enquiry_count,
  h.walkin_count,
  h.test_drive_count,
  h.quote_count,
  coalesce(h.quote_models, array[]::text[]),
  h.web_count,
  h.booking_count,
  coalesce(h.booking_models, array[]::text[]),
  h.has_cancelled,
  h.has_hold,
  h.has_delivered,
  l.status,
  l.model,
  case when h.first_touch_at is null then null
       else greatest(0, r.reg_date - (h.first_touch_at at time zone 'Asia/Kolkata')::date) end
from rto r
join hit h on h.reg_no = r.reg_no
left join employees emp on emp.id = h.sp_id
left join live l on l.phone = r.mobile;
end;
$$;
revoke all on function rto_lost_sales_rto_base(integer, integer) from public, anon, authenticated;

-- Summary: sales person x model ------------------------------------------------------
create or replace function admin_rto_lost_sales_summary(p_year integer, p_month integer default null)
returns table(
  salesperson_id uuid,
  salesperson_name text,
  enquiry_model text,
  vehicles integer,
  lost_toyota integer,
  lost_brand integer,
  ctdms integer,
  enquiry integer,
  walkin integer,
  test_drive integer,
  quoted integer,
  web integer,
  booked integer,
  on_hold integer,
  cancelled integer,
  live_booking integer,
  days_sum bigint,
  days_n integer
)
language plpgsql stable security definer
set search_path = public
as $$
begin
  perform rto_lost_sales_guard(p_year, p_month);
  return query
  select
    b.salesperson_id,
    coalesce(b.salesperson_name, 'Unassigned'),
    b.enquiry_model,
    count(*)::integer,
    count(*) filter (where b.outcome = 'lost_toyota')::integer,
    count(*) filter (where b.outcome = 'lost_brand')::integer,
    count(*) filter (where b.ctdms_count > 0)::integer,
    count(*) filter (where b.enquiry_count > 0)::integer,
    count(*) filter (where b.walkin_count > 0)::integer,
    count(*) filter (where b.test_drive_count > 0)::integer,
    count(*) filter (where b.quote_count > 0)::integer,
    count(*) filter (where b.web_count > 0)::integer,
    count(*) filter (where b.booking_count > 0)::integer,
    count(*) filter (where b.has_hold)::integer,
    count(*) filter (where b.has_cancelled)::integer,
    count(*) filter (where b.live_booking_status is not null)::integer,
    coalesce(sum(b.days_to_buy), 0)::bigint,
    count(b.days_to_buy)::integer
  from rto_lost_sales_rto_base(p_year, p_month) b
  group by 1, 2, 3;
end;
$$;

-- Where they went ---------------------------------------------------------------------
create or replace function admin_rto_lost_sales_competitors(p_year integer, p_month integer default null)
returns table(outcome text, rto_maker text, rto_dealer text, rto_model text, vehicles integer)
language plpgsql stable security definer
set search_path = public
as $$
begin
  perform rto_lost_sales_guard(p_year, p_month);
  return query
  select
    b.outcome,
    coalesce(nullif(btrim(b.rto_maker), ''), 'Unknown'),
    coalesce(nullif(btrim(b.rto_dealer), ''), 'Unknown dealer'),
    coalesce(nullif(btrim(b.rto_model), ''), 'Unknown'),
    count(*)::integer
  from rto_lost_sales_rto_base(p_year, p_month) b
  group by 1, 2, 3, 4
  order by 5 desc;
end;
$$;

-- Vehicle / customer drill-down (paged) -------------------------------------------------
create or replace function admin_rto_lost_sales_customers(
  p_year integer,
  p_month integer default null,
  p_salesperson_names text[] default null,
  p_models text[] default null,
  p_outcomes text[] default null,
  p_channels text[] default null,
  p_booking_flags text[] default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns table(
  registration_no text,
  registration_date date,
  phone text,
  owner_name text,
  rto_maker text,
  rto_model text,
  rto_dealer text,
  rto_sale_amount bigint,
  outcome text,
  salesperson_id uuid,
  salesperson_name text,
  enquiry_model text,
  channels text[],
  first_touch_at timestamptz,
  last_touch_at timestamptz,
  ctdms_count integer,
  enquiry_count integer,
  walkin_count integer,
  test_drive_count integer,
  quote_count integer,
  quote_models text[],
  web_count integer,
  booking_count integer,
  booking_models text[],
  has_cancelled boolean,
  has_hold boolean,
  has_delivered boolean,
  live_booking_status text,
  live_booking_model text,
  days_to_buy integer,
  total_count bigint
)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
begin
  perform rto_lost_sales_guard(p_year, p_month);
  return query
  select
    b.registration_no, b.registration_date, b.phone, b.owner_name,
    b.rto_maker, b.rto_model, b.rto_dealer, b.rto_sale_amount, b.outcome,
    b.salesperson_id, coalesce(b.salesperson_name, 'Unassigned'), b.enquiry_model,
    b.channels, b.first_touch_at, b.last_touch_at,
    b.ctdms_count, b.enquiry_count, b.walkin_count, b.test_drive_count, b.quote_count, b.quote_models,
    b.web_count, b.booking_count, b.booking_models,
    b.has_cancelled, b.has_hold, b.has_delivered, b.live_booking_status, b.live_booking_model, b.days_to_buy,
    count(*) over ()::bigint
  from rto_lost_sales_rto_base(p_year, p_month) b
  where (p_salesperson_names is null or cardinality(p_salesperson_names) = 0
         or coalesce(b.salesperson_name, 'Unassigned') = any(p_salesperson_names))
    and (p_models is null or cardinality(p_models) = 0 or b.enquiry_model = any(p_models))
    and (p_outcomes is null or cardinality(p_outcomes) = 0 or b.outcome = any(p_outcomes))
    and (p_channels is null or cardinality(p_channels) = 0 or b.channels && p_channels)
    and (
      p_booking_flags is null or cardinality(p_booking_flags) = 0
      or ('live' = any(p_booking_flags) and b.live_booking_status is not null)
      or ('hold' = any(p_booking_flags) and b.has_hold)
      or ('cancelled' = any(p_booking_flags) and b.has_cancelled)
      or ('delivered' = any(p_booking_flags) and b.has_delivered)
    )
    and (
      v_search is null
      or (v_digits <> '' and b.phone like '%' || v_digits || '%')
      or b.owner_name ilike '%' || v_search || '%'
      or b.registration_no ilike '%' || v_search || '%'
    )
  order by b.registration_date desc, b.registration_no
  limit greatest(1, least(coalesce(p_limit, 50), 5000))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

-- Enquiries and sold, per sales person / model ------------------------------------------
-- Enquiry = a distinct customer mobile that reached us in the period (CRM enquiry, walk-in, test drive,
-- quote, website, booking). CTDMS enquiries from the uploaded dump have no date, so they count in every
-- period. Each customer is credited to one sales person / model with the same priority as the lost
-- report. Sold = the customer has a booking in the period that is not cancelled and not on hold.
create or replace function admin_rto_lost_sales_enquiries(p_year integer, p_month integer default null)
returns table(salesperson_id uuid, salesperson_name text, enquiry_model text, enquiries integer, sold integer)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
begin
  perform rto_lost_sales_guard(p_year, p_month);
  v_from := make_timestamptz(p_year, coalesce(p_month, 1), 1, 0, 0, 0, 'Asia/Kolkata');
  v_to := v_from + case when p_month is null then interval '1 year' else interval '1 month' end;

  return query
  with ev as (
    select t.* from rto_lost_sales_touches() t
    where t.phone is not null and (t.at is null or (t.at >= v_from and t.at < v_to))
  ),
  cust as (
    select
      ev.phone,
      (array_agg(ev.sp_id order by ev.prio, ev.at desc nulls last) filter (where ev.sp_id is not null))[1] as sp_id,
      (array_agg(ev.sp_name order by ev.prio, ev.at desc nulls last) filter (where ev.sp_name is not null))[1] as sp_name,
      (array_agg(ev.model order by ev.prio, ev.at desc nulls last) filter (where ev.model is not null))[1] as model,
      coalesce(bool_or(ev.channel = 'booking' and ev.status in ('booked', 'delivered')), false) as is_sold
    from ev
    group by ev.phone
  )
  select
    cu.sp_id,
    coalesce(emp.name, cu.sp_name, 'Unassigned'),
    coalesce(cu.model, 'Unknown'),
    count(*)::integer,
    count(*) filter (where cu.is_sold)::integer
  from cust cu
  left join employees emp on emp.id = cu.sp_id
  group by 1, 2, 3;
end;
$$;

-- Customer journey for one mobile --------------------------------------------------------
create or replace function admin_rto_lost_sales_journey(p_phone text)
returns table(at timestamptz, channel text, title text, detail text, salesperson_name text, model text, status text)
language plpgsql stable security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_phone text := rto_norm_mobile(p_phone);
begin
  if not rto_lost_sales_access_pass() then
    raise exception 'You may not open RTO Lost Sales.';
  end if;
  if v_phone is null then
    raise exception 'Expected a 10-digit mobile number.';
  end if;

  return query
  with ev as (
    -- CTDMS enquiry dump (no date: shown first)
    select null::timestamptz as at, 'ctdms'::text as channel,
           'CTDMS enquiry' || coalesce(' — ' || nullif(x.name, ''), '') as title,
           nullif(concat_ws(' · ', nullif(x.grade, ''), f.file_name), '') as detail,
           nullif(initcap(btrim(x.officer)), '') as salesperson_name,
           rto_toyota_model_name(coalesce(nullif(x.model, ''), x.grade)) as model, null::text as status
    from lost_sales_enquiries x
    join lost_sales_files f on f.id = x.file_id
    where x.mobile = v_phone

    union all
    -- CRM enquiries
    select e.created_at, 'enquiry', 'Enquiry' || coalesce(' — ' || nullif(e.mode, ''), ''),
           nullif(concat_ws(' · ', nullif(e.source_desc, ''), e.temperature, e.ctdms_enquiry_no,
                            case when e.stage = 'lost' then 'lost: ' || e.lost_reason end), ''),
           emp.name, m.name, e.stage
    from enquiries e
    join customers c on c.id = e.customer_id
    left join employees emp on emp.id = e.assigned_employee_id
    left join models m on m.id = e.model_id
    where rto_norm_mobile(c.mobile) = v_phone

    union all
    -- Follow-ups on those enquiries
    select fu.created_at, 'enquiry', 'Follow-up' || coalesce(' — ' || nullif(fu.channel, ''), ''),
           nullif(concat_ws(' · ', nullif(fu.outcome, ''), left(nullif(btrim(fu.note), ''), 300)), ''),
           emp.name, m.name, fu.temperature
    from enquiry_followups fu
    join enquiries e on e.id = fu.enquiry_id
    join customers c on c.id = e.customer_id
    left join employees emp on emp.id = fu.employee_id
    left join models m on m.id = e.model_id
    where rto_norm_mobile(c.mobile) = v_phone

    union all
    -- Showroom walk-ins
    select w.visited_at, 'walkin', 'Showroom walk-in' || coalesce(' — ' || replace(nullif(w.purpose, ''), '_', ' '), ''),
           nullif(concat_ws(' · ', o.name,
                            case when w.has_exchange then 'exchange enquiry' end,
                            case when w.finance_required then 'finance required' end,
                            nullif(w.left_reason, ''), left(nullif(btrim(w.notes), ''), 300)), ''),
           emp.name, m.name, w.status
    from showroom_walkins w
    left join employees emp on emp.id = w.assigned_employee_id
    left join models m on m.id = w.model_id
    left join outlets o on o.id = w.outlet_id
    where rto_norm_mobile(w.mobile) = v_phone

    union all
    -- Test drives
    select coalesce(t.started_at, t.scheduled_at, t.created_at), 'test_drive', 'Test drive',
           nullif(concat_ws(' · ', nullif(t.location, ''),
                            case when t.rating is not null then 'rating ' || t.rating end,
                            left(nullif(btrim(t.feedback), ''), 300), nullif(t.cancel_reason, '')), ''),
           emp.name, m.name, t.status
    from test_drives t
    left join employees emp on emp.id = t.employee_id
    left join enquiries e on e.id = t.enquiry_id
    left join models m on m.id = e.model_id
    where rto_norm_mobile(t.mobile) = v_phone

    union all
    -- Quotes
    select q.created_at, 'quote', 'Quote made',
           nullif(concat_ws(' · ', v.name,
                            case when q.total_amount > 0 then '₹' || to_char(round(q.total_amount), 'FM99,99,99,999') end,
                            case when q.exchange_interest then 'has exchange car' end), ''),
           emp.name, m.name, q.status
    from quotes q
    left join employees emp on emp.id = q.employee_id
    left join variants v on v.id = q.variant_id
    left join models m on m.id = v.model_id
    where rto_norm_mobile(coalesce(q.customer_mobile, q.customer_phone)) = v_phone

    union all
    -- Website leads
    select l.created_at, 'web', 'Website — ' || replace(l.kind, '_', ' '),
           nullif(concat_ws(' · ', nullif(l.city, ''), left(nullif(btrim(l.message), ''), 300), nullif(l.page, '')), ''),
           emp.name, rto_toyota_model_name(l.model), l.status
    from website_leads l
    left join employees emp on emp.id = l.handled_by
    where l.mobile = v_phone

    union all
    -- Bookings: created
    select coalesce(b.ctdms_order_date::timestamptz, b.created_at), 'booking', 'Booking created',
           nullif(concat_ws(' · ', v.name,
                            case when coalesce(b.received_amount, b.payment_amount, 0) > 0
                                 then '₹' || to_char(coalesce(b.received_amount, b.payment_amount), 'FM99,99,99,999') || ' paid' end,
                            nullif(b.mode_of_purchase, ''), nullif(b.ctdms_order_booking_no, '')), ''),
           coalesce(emp.name, initcap(b.ctdms_sales_officer)), m.name,
           case when b.status = 'cancelled' then 'cancelled'
                when exists (select 1 from booking_holds h where h.booking_id = b.id and h.resumed_at is null) then 'hold'
                when b.status = 'delivered' then 'delivered'
                else 'booked' end
    from bookings b
    left join customers c on c.id = b.customer_id
    left join enquiries e on e.id = b.enquiry_id
    left join customers ec on ec.id = e.customer_id
    left join employees emp on emp.id = b.employee_id
    left join variants v on v.id = b.variant_id
    left join models m on m.id = v.model_id
    where rto_norm_mobile(coalesce(b.customer_mobile, c.mobile, ec.mobile)) = v_phone

    union all
    -- Bookings: put on hold / resumed
    select h.held_at, 'booking', 'Booking put on hold', nullif(h.reason, ''), null, m.name, 'hold'
    from booking_holds h
    join bookings b on b.id = h.booking_id
    left join customers c on c.id = b.customer_id
    left join variants v on v.id = b.variant_id
    left join models m on m.id = v.model_id
    where rto_norm_mobile(coalesce(b.customer_mobile, c.mobile)) = v_phone
    union all
    select h.resumed_at, 'booking', 'Booking released from hold', nullif(h.resume_note, ''), null, m.name, 'released'
    from booking_holds h
    join bookings b on b.id = h.booking_id
    left join customers c on c.id = b.customer_id
    left join variants v on v.id = b.variant_id
    left join models m on m.id = v.model_id
    where h.resumed_at is not null and rto_norm_mobile(coalesce(b.customer_mobile, c.mobile)) = v_phone

    union all
    -- Bookings: delivered
    select d.delivered_at, 'booking', 'Car delivered', null, null, m.name, 'delivered'
    from deliveries d
    join bookings b on b.id = d.booking_id
    left join customers c on c.id = b.customer_id
    left join variants v on v.id = b.variant_id
    left join models m on m.id = v.model_id
    where d.delivered_at is not null and rto_norm_mobile(coalesce(b.customer_mobile, c.mobile)) = v_phone

    union all
    -- RTO registrations on this mobile (any dealer)
    select a.reg_date::timestamptz, 'rto',
           case when rto_is_own_sale(a.is_toyota, a.dealer) then 'Registered with us — ' else 'Registered elsewhere — ' end || a.reg_no,
           nullif(concat_ws(' · ', a.model, a.dealer, coalesce(nullif(a.brand, ''), a.maker), a.office), ''),
           null, a.model,
           case when rto_is_own_sale(a.is_toyota, a.dealer) then 'ours' else 'other' end
    from lost_sales_rto a
    where a.mobile = v_phone
  )
  select ev.at, ev.channel, ev.title, ev.detail, ev.salesperson_name, ev.model, ev.status
  from ev
  order by ev.at asc nulls first
  limit 500;
end;
$$;

revoke all on function rto_lost_sales_guard(integer, integer) from public, anon, authenticated;
revoke all on function admin_rto_lost_sales_summary(integer, integer) from public, anon;
revoke all on function admin_rto_lost_sales_competitors(integer, integer) from public, anon;
revoke all on function admin_rto_lost_sales_customers(integer, integer, text[], text[], text[], text[], text[], text, integer, integer) from public, anon;
revoke all on function admin_rto_lost_sales_enquiries(integer, integer) from public, anon;
revoke all on function admin_rto_lost_sales_journey(text) from public, anon;
grant execute on function admin_rto_lost_sales_summary(integer, integer) to authenticated;
grant execute on function admin_rto_lost_sales_competitors(integer, integer) to authenticated;
grant execute on function admin_rto_lost_sales_customers(integer, integer, text[], text[], text[], text[], text[], text, integer, integer) to authenticated;
grant execute on function admin_rto_lost_sales_enquiries(integer, integer) to authenticated;
grant execute on function admin_rto_lost_sales_journey(text) to authenticated;
