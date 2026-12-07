-- RTO Pincode Sales (ported from Techwheels' admin_rto_pincode_report, 20261119160000 … 20261119190000).
-- --------------------------------------------------------------------------
-- How many cars were registered in each pin code and district (with area and city), which dealers sold
-- them and which models. One call per view, already aggregated; the breakdown inside a row is fetched
-- only when the row is opened:
--   p_group = 'pincode' | 'district' | 'model' | 'dealer' | 'pincode_model'
--             'pin_detail' | 'district_detail' | 'model_detail' | 'dealer_detail' (with p_focus_*)
-- List groups return {totals, cols, rows} with rows as compact arrays; '' means "not recorded".
--
-- Differences from Techwheels:
--   * RTO data is lost_sales_rto (the monthly RTO dumps uploaded on Lost to Competition), cars only.
--     The dumps have no pin code column, so the pin code is the last 6-digit number in the owner's
--     address (pin_code, a generated column). Maker is the cleaned brand ("Maruti Suzuki").
--   * The dumps have no ex-showroom price; sale amount is the dump's sale amount.
--   * Taxi = a commercial (T-series) number plate, e.g. RJ14TA1234.
-- Module: rpt_rto_pincode (Reporting).

insert into app_modules (key, group_key, label, path, sort_order, in_menu) values
  ('rpt_rto_pincode', 'reporting', 'RTO Pincode Sales', '/reports/rto-pincode-sales', 97, true)
on conflict (key) do nothing;

select seed_role_rights(r, 'rpt_rto_pincode', array['view'])
from unnest(array['Outlet Head', 'Head Customer Relations', 'Team Leader']) r;

alter table lost_sales_rto
  add column if not exists pin_code text
  generated always as (substring(address from '.*\m([1-8][0-9]{5})\M')) stored;
alter table lost_sales_rto
  add column if not exists reg_year integer
  generated always as (extract(year from reg_date)::integer) stored;
create index if not exists lost_sales_rto_reg_year on lost_sales_rto (reg_year) where is_car;
create index if not exists lost_sales_rto_pin_code on lost_sales_rto (pin_code) where is_car;
create index if not exists lost_sales_rto_brand_lower on lost_sales_rto (lower(brand)) where is_car;

-- Filtered base rows. Internal: only the SECURITY DEFINER report function calls it.
create or replace function _rto_pincode_report_base(
  p_reg_years integer[],
  p_makers text[],
  p_models text[],
  p_pincodes text[],
  p_taxi_filter text,
  p_min_sale_amount bigint,
  p_max_sale_amount bigint
)
returns table(pin text, maker text, model text, dealer text, amt bigint)
language sql
stable
set search_path = public
as $$
  select
    coalesce(a.pin_code, '')                                              as pin,
    coalesce(nullif(btrim(a.brand), ''), nullif(btrim(a.maker), ''), '')  as maker,
    coalesce(nullif(btrim(a.model), ''), '')                              as model,
    coalesce(nullif(btrim(a.dealer), ''), '')                             as dealer,
    a.amount::bigint                                                      as amt
  from lost_sales_rto a
  where a.is_car
    and (p_reg_years is null or cardinality(p_reg_years) = 0 or a.reg_year = any(p_reg_years))
    and (p_makers is null or cardinality(p_makers) = 0
         or lower(a.brand) = any(array(select lower(x) from unnest(p_makers) x)))
    and (p_models is null or cardinality(p_models) = 0
         or lower(a.model) = any(array(select lower(x) from unnest(p_models) x)))
    and (p_pincodes is null or cardinality(p_pincodes) = 0 or a.pin_code = any(p_pincodes))
    and (
      p_taxi_filter is null
      or (p_taxi_filter = 'taxi' and a.reg_no ~ '^[A-Z]{2}[0-9]{1,2}T')
      or (p_taxi_filter = 'non_taxi' and a.reg_no !~ '^[A-Z]{2}[0-9]{1,2}T')
    )
    and (p_min_sale_amount is null or a.amount >= p_min_sale_amount)
    and (p_max_sale_amount is null or a.amount <= p_max_sale_amount);
$$;
revoke all on function _rto_pincode_report_base(integer[], text[], text[], text[], text, bigint, bigint) from public, anon, authenticated;

-- Dropdown lookups (Techwheels reuses the RTO Data page's admin_rto_data_distinct_* RPCs).
create or replace function rto_pincode_distinct_reg_years()
returns table(reg_year integer)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not has_right('rpt_rto_pincode', 'view') then raise exception 'You may not open RTO Pincode Sales.'; end if;
  return query select distinct a.reg_year from lost_sales_rto a where a.is_car and a.reg_year is not null order by 1 desc;
end;
$$;

create or replace function rto_pincode_distinct_makers()
returns table(maker_name text)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not has_right('rpt_rto_pincode', 'view') then raise exception 'You may not open RTO Pincode Sales.'; end if;
  return query select distinct btrim(a.brand) from lost_sales_rto a where a.is_car and nullif(btrim(a.brand), '') is not null order by 1;
end;
$$;

create or replace function rto_pincode_distinct_models(p_makers text[] default null)
returns table(model_name text)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not has_right('rpt_rto_pincode', 'view') then raise exception 'You may not open RTO Pincode Sales.'; end if;
  return query
  select distinct btrim(a.model) from lost_sales_rto a
  where a.is_car and nullif(btrim(a.model), '') is not null
    and (p_makers is null or cardinality(p_makers) = 0
         or lower(a.brand) = any(array(select lower(x) from unnest(p_makers) x)))
  order by 1;
end;
$$;

create or replace function rto_pincode_distinct_pincodes()
returns table(pin_code text)
language plpgsql stable security definer
set search_path = public
as $$
begin
  if not has_right('rpt_rto_pincode', 'view') then raise exception 'You may not open RTO Pincode Sales.'; end if;
  return query select distinct a.pin_code from lost_sales_rto a where a.is_car and a.pin_code is not null order by 1;
end;
$$;

-- The report: the Techwheels function body, unchanged apart from the access check.
create or replace function admin_rto_pincode_report(
  p_group text,
  p_reg_years integer[] DEFAULT NULL::integer[],
  p_makers text[] DEFAULT NULL::text[],
  p_models text[] DEFAULT NULL::text[],
  p_pincodes text[] DEFAULT NULL::text[],
  p_taxi_filter text DEFAULT NULL::text,
  p_min_sale_amount bigint DEFAULT NULL::bigint,
  p_max_sale_amount bigint DEFAULT NULL::bigint,
  p_focus_pin text DEFAULT NULL::text,
  p_focus_maker text DEFAULT NULL::text,
  p_focus_model text DEFAULT NULL::text,
  p_focus_dealer text DEFAULT NULL::text,
  p_focus_district text DEFAULT NULL::text,
  p_focus_state text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_taxi text;
  v_group text := lower(btrim(coalesce(p_group, '')));
  v_result jsonb;
BEGIN
  IF NOT public.has_right('rpt_rto_pincode', 'view') THEN
    RAISE EXCEPTION 'You may not open RTO Pincode Sales.';
  END IF;

  v_taxi := NULLIF(lower(btrim(coalesce(p_taxi_filter, ''))), '');
  IF v_taxi IS NOT NULL AND v_taxi NOT IN ('taxi', 'non_taxi') THEN
    RAISE EXCEPTION 'invalid_taxi_filter: expected taxi, non_taxi or null';
  END IF;

  IF coalesce(cardinality(p_reg_years), 0) = 0
     AND coalesce(cardinality(p_makers), 0) = 0
     AND coalesce(cardinality(p_models), 0) = 0
     AND coalesce(cardinality(p_pincodes), 0) = 0 THEN
    RAISE EXCEPTION 'Select at least a registration year, maker, model or pin code.';
  END IF;

  IF v_group = 'pincode' THEN
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
    ),
    p AS (
      SELECT pin, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
             coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am,
             count(DISTINCT (maker, model)) nm,
             count(DISTINCT dealer) FILTER (WHERE dealer <> '') nd,
             count(*) FILTER (WHERE dealer <> '') du
      FROM f GROUP BY pin
    ),
    pm AS (SELECT pin, maker, model, count(*) u FROM f GROUP BY 1, 2, 3),
    topm AS (SELECT DISTINCT ON (pin) pin, maker, model, u FROM pm ORDER BY pin, u DESC, model),
    pd AS (SELECT pin, dealer, count(*) u FROM f WHERE dealer <> '' GROUP BY 1, 2),
    topd AS (SELECT DISTINCT ON (pin) pin, dealer, u FROM pd ORDER BY pin, u DESC, dealer)
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object(
                   'units', count(*), 'priced', count(*) FILTER (WHERE amt > 0),
                   'amount', coalesce(sum(amt) FILTER (WHERE amt > 0), 0),
                   'pins', count(DISTINCT pin) FILTER (WHERE pin <> ''),
                   'dealer_units', count(*) FILTER (WHERE dealer <> '')) FROM f),
      'cols', jsonb_build_array('pin','city','district','state','units','priced','amount','models','dealers','dealer_units',
                                'top_maker','top_model','top_model_units','top_dealer','top_dealer_units','area'),
      'rows', coalesce(jsonb_agg(jsonb_build_array(
                p.pin, d.city, d.district, d.state, p.u, p.pu, p.am, p.nm, p.nd, p.du,
                tm.maker, tm.model, tm.u, td.dealer, td.u, d.area) ORDER BY p.u DESC, p.pin), '[]'::jsonb)
    ) INTO v_result
    FROM p
    LEFT JOIN topm tm ON tm.pin = p.pin
    LEFT JOIN topd td ON td.pin = p.pin
    LEFT JOIN public.pincode_directory d ON d.pin_code = p.pin;

  ELSIF v_group = 'model' THEN
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
    ),
    g AS (
      SELECT maker, model, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
             coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am,
             count(DISTINCT pin) FILTER (WHERE pin <> '') np
      FROM f GROUP BY 1, 2
    )
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object(
                   'units', count(*), 'priced', count(*) FILTER (WHERE amt > 0),
                   'amount', coalesce(sum(amt) FILTER (WHERE amt > 0), 0),
                   'pins', count(DISTINCT pin) FILTER (WHERE pin <> ''),
                   'dealer_units', count(*) FILTER (WHERE dealer <> '')) FROM f),
      'cols', jsonb_build_array('maker','model','units','priced','amount','pins'),
      'rows', coalesce(jsonb_agg(jsonb_build_array(maker, model, u, pu, am, np) ORDER BY u DESC, model), '[]'::jsonb)
    ) INTO v_result FROM g;

  ELSIF v_group = 'dealer' THEN
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
    ),
    g AS (
      SELECT dealer, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
             coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am,
             count(DISTINCT pin) FILTER (WHERE pin <> '') np,
             count(DISTINCT (maker, model)) nm
      FROM f GROUP BY 1
    ),
    dp AS (SELECT dealer, pin, count(*) u FROM f WHERE pin <> '' GROUP BY 1, 2),
    topp AS (SELECT DISTINCT ON (dealer) dealer, pin, u FROM dp ORDER BY dealer, u DESC, pin)
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object(
                   'units', count(*), 'priced', count(*) FILTER (WHERE amt > 0),
                   'amount', coalesce(sum(amt) FILTER (WHERE amt > 0), 0),
                   'pins', count(DISTINCT pin) FILTER (WHERE pin <> ''),
                   'dealer_units', count(*) FILTER (WHERE dealer <> '')) FROM f),
      'cols', jsonb_build_array('dealer','units','priced','amount','pins','models','top_pin','top_pin_city','top_pin_units'),
      'rows', coalesce(jsonb_agg(jsonb_build_array(g.dealer, g.u, g.pu, g.am, g.np, g.nm, tp.pin, d.city, tp.u)
                ORDER BY (g.dealer = ''), g.u DESC, g.dealer), '[]'::jsonb)
    ) INTO v_result
    FROM g
    LEFT JOIN topp tp ON tp.dealer = g.dealer
    LEFT JOIN public.pincode_directory d ON d.pin_code = tp.pin;

  ELSIF v_group = 'pincode_model' THEN
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
    ),
    g AS (
      SELECT pin, maker, model, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
             coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am
      FROM f GROUP BY 1, 2, 3
    )
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object(
                   'units', count(*), 'priced', count(*) FILTER (WHERE amt > 0),
                   'amount', coalesce(sum(amt) FILTER (WHERE amt > 0), 0),
                   'pins', count(DISTINCT pin) FILTER (WHERE pin <> ''),
                   'dealer_units', count(*) FILTER (WHERE dealer <> '')) FROM f),
      'cols', jsonb_build_array('pin','city','district','maker','model','units','priced','amount','area'),
      'rows', coalesce(jsonb_agg(jsonb_build_array(g.pin, d.city, d.district, g.maker, g.model, g.u, g.pu, g.am, d.area)
                ORDER BY g.u DESC, g.pin, g.model), '[]'::jsonb)
    ) INTO v_result
    FROM g
    LEFT JOIN public.pincode_directory d ON d.pin_code = g.pin;

  ELSIF v_group = 'pin_detail' THEN
    IF p_focus_pin IS NULL THEN
      RAISE EXCEPTION 'focus_required: p_focus_pin';
    END IF;
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
      WHERE pin = btrim(p_focus_pin)
    )
    SELECT jsonb_build_object(
      'models', (SELECT coalesce(jsonb_agg(jsonb_build_array(maker, model, u, pu, am) ORDER BY u DESC, model), '[]'::jsonb)
                 FROM (SELECT maker, model, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                              coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1, 2) x),
      'dealers', (SELECT coalesce(jsonb_agg(jsonb_build_array(dealer, u, pu, am) ORDER BY (dealer = ''), u DESC, dealer), '[]'::jsonb)
                  FROM (SELECT dealer, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                               coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1) x)
    ) INTO v_result;

  ELSIF v_group = 'model_detail' THEN
    IF p_focus_model IS NULL THEN
      RAISE EXCEPTION 'focus_required: p_focus_model';
    END IF;
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
      WHERE model = btrim(p_focus_model) AND maker = btrim(coalesce(p_focus_maker, ''))
    )
    SELECT jsonb_build_object(
      'pins', (SELECT coalesce(jsonb_agg(jsonb_build_array(x.pin, d.city, d.district, x.u, x.pu, x.am, d.area) ORDER BY x.u DESC, x.pin), '[]'::jsonb)
               FROM (SELECT pin, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                            coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1) x
               LEFT JOIN public.pincode_directory d ON d.pin_code = x.pin),
      'dealers', (SELECT coalesce(jsonb_agg(jsonb_build_array(dealer, u, pu, am) ORDER BY (dealer = ''), u DESC, dealer), '[]'::jsonb)
                  FROM (SELECT dealer, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                               coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1) x)
    ) INTO v_result;

  ELSIF v_group = 'dealer_detail' THEN
    IF p_focus_dealer IS NULL THEN
      RAISE EXCEPTION 'focus_required: p_focus_dealer';
    END IF;
    WITH f AS MATERIALIZED (
      SELECT * FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount)
      WHERE dealer = btrim(p_focus_dealer)
    )
    SELECT jsonb_build_object(
      'pins', (SELECT coalesce(jsonb_agg(jsonb_build_array(x.pin, d.city, d.district, x.u, x.pu, x.am, d.area) ORDER BY x.u DESC, x.pin), '[]'::jsonb)
               FROM (SELECT pin, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                            coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1) x
               LEFT JOIN public.pincode_directory d ON d.pin_code = x.pin),
      'models', (SELECT coalesce(jsonb_agg(jsonb_build_array(maker, model, u, pu, am) ORDER BY u DESC, model), '[]'::jsonb)
                 FROM (SELECT maker, model, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                              coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1, 2) x)
    ) INTO v_result;

  ELSIF v_group = 'district' THEN
    WITH f AS MATERIALIZED (
      SELECT b.*, coalesce(d.district, '') AS dist, coalesce(d.state, '') AS st, d.city
      FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount) b
      LEFT JOIN public.pincode_directory d ON d.pin_code = b.pin
    ),
    g AS (
      SELECT dist, st, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
             coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am,
             count(DISTINCT pin) FILTER (WHERE pin <> '') np,
             count(DISTINCT city) FILTER (WHERE city IS NOT NULL) nc,
             count(DISTINCT dealer) FILTER (WHERE dealer <> '') nd,
             count(*) FILTER (WHERE dealer <> '') du
      FROM f GROUP BY 1, 2
    ),
    dd AS (SELECT dist, st, dealer, count(*) u FROM f WHERE dealer <> '' GROUP BY 1, 2, 3),
    topd AS (SELECT DISTINCT ON (dist, st) dist, st, dealer, u FROM dd ORDER BY dist, st, u DESC, dealer),
    dm AS (SELECT dist, st, maker, model, count(*) u FROM f GROUP BY 1, 2, 3, 4),
    topm AS (SELECT DISTINCT ON (dist, st) dist, st, maker, model, u FROM dm ORDER BY dist, st, u DESC, model),
    dp AS (SELECT dist, st, pin, count(*) u FROM f WHERE pin <> '' GROUP BY 1, 2, 3),
    topp AS (SELECT DISTINCT ON (dist, st) dist, st, pin, u FROM dp ORDER BY dist, st, u DESC, pin)
    SELECT jsonb_build_object(
      'totals', (SELECT jsonb_build_object(
                   'units', count(*), 'priced', count(*) FILTER (WHERE amt > 0),
                   'amount', coalesce(sum(amt) FILTER (WHERE amt > 0), 0),
                   'pins', count(DISTINCT pin) FILTER (WHERE pin <> ''),
                   'dealer_units', count(*) FILTER (WHERE dealer <> '')) FROM f),
      'cols', jsonb_build_array('district','state','units','priced','amount','pins','cities','dealers','dealer_units',
                                'top_dealer','top_dealer_units','top_maker','top_model','top_model_units',
                                'top_pin','top_pin_area','top_pin_units'),
      'rows', coalesce(jsonb_agg(jsonb_build_array(
                g.dist, g.st, g.u, g.pu, g.am, g.np, g.nc, g.nd, g.du,
                td.dealer, td.u, tm.maker, tm.model, tm.u,
                tp.pin, pdir.area, tp.u) ORDER BY (g.dist = ''), g.u DESC, g.dist), '[]'::jsonb)
    ) INTO v_result
    FROM g
    LEFT JOIN topd td ON td.dist = g.dist AND td.st = g.st
    LEFT JOIN topm tm ON tm.dist = g.dist AND tm.st = g.st
    LEFT JOIN topp tp ON tp.dist = g.dist AND tp.st = g.st
    LEFT JOIN public.pincode_directory pdir ON pdir.pin_code = tp.pin;

  ELSIF v_group = 'district_detail' THEN
    IF p_focus_district IS NULL THEN
      RAISE EXCEPTION 'focus_required: p_focus_district';
    END IF;
    WITH f AS MATERIALIZED (
      SELECT b.*, d.city, d.district, d.area
      FROM public._rto_pincode_report_base(p_reg_years, p_makers, p_models, p_pincodes, v_taxi, p_min_sale_amount, p_max_sale_amount) b
      LEFT JOIN public.pincode_directory d ON d.pin_code = b.pin
      WHERE coalesce(d.district, '') = btrim(p_focus_district)
        AND coalesce(d.state, '') = btrim(coalesce(p_focus_state, ''))
    )
    SELECT jsonb_build_object(
      'pins', (SELECT coalesce(jsonb_agg(jsonb_build_array(pin, city, district, u, pu, am, area) ORDER BY u DESC, pin), '[]'::jsonb)
               FROM (SELECT pin, max(city) city, max(district) district, max(area) area, count(*) u,
                            count(*) FILTER (WHERE amt > 0) pu,
                            coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY pin) x),
      'dealers', (SELECT coalesce(jsonb_agg(jsonb_build_array(dealer, u, pu, am) ORDER BY (dealer = ''), u DESC, dealer), '[]'::jsonb)
                  FROM (SELECT dealer, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                               coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1) x),
      'models', (SELECT coalesce(jsonb_agg(jsonb_build_array(maker, model, u, pu, am) ORDER BY u DESC, model), '[]'::jsonb)
                 FROM (SELECT maker, model, count(*) u, count(*) FILTER (WHERE amt > 0) pu,
                              coalesce(sum(amt) FILTER (WHERE amt > 0), 0) am FROM f GROUP BY 1, 2) x)
    ) INTO v_result;

  ELSE
    RAISE EXCEPTION 'invalid_group: expected pincode, district, model, dealer, pincode_model, pin_detail, district_detail, model_detail or dealer_detail';
  END IF;

  RETURN v_result;
END;
$$;

revoke all on function admin_rto_pincode_report(text, integer[], text[], text[], text[], text, bigint, bigint, text, text, text, text, text, text) from public, anon;
grant execute on function admin_rto_pincode_report(text, integer[], text[], text[], text[], text, bigint, bigint, text, text, text, text, text, text) to authenticated;
revoke all on function rto_pincode_distinct_reg_years() from public, anon;
revoke all on function rto_pincode_distinct_makers() from public, anon;
revoke all on function rto_pincode_distinct_models(text[]) from public, anon;
revoke all on function rto_pincode_distinct_pincodes() from public, anon;
grant execute on function rto_pincode_distinct_reg_years() to authenticated;
grant execute on function rto_pincode_distinct_makers() to authenticated;
grant execute on function rto_pincode_distinct_models(text[]) to authenticated;
grant execute on function rto_pincode_distinct_pincodes() to authenticated;
