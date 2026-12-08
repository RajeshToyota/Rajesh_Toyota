-- RTO Lost Sales: with all_rto_data at 325k rows, scanning a whole registration year (~186k rows) before
-- matching phones took ~16 s. Read our touches first (~22k rows, ~11k mobiles) and fetch only the RTO
-- registrations on those mobiles (index all_rto_data_mobile). Same result: the 15-registrations-per-phone
-- cut-off still counts every registration of that phone in the period.

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('rto_lost_sales_rto_base(integer, integer)'::regprocedure);
  if position('with rto_p as (' in v_def) = 0 or position('ev as materialized (
  select t.* from rto_lost_sales_touches() t
  where t.phone in (select distinct rto.mobile from rto)
)' in v_def) = 0 or position('where a.reg_date >= v_from and a.reg_date < v_to' in v_def) = 0 then
    raise exception 'rto_lost_sales_rto_base: expected text not found';
  end if;
  v_def := replace(v_def, 'with rto_p as (', 'with touch_all as materialized (
  select t.* from rto_lost_sales_touches() t where t.phone is not null
),
rto_p as (');
  v_def := replace(v_def, 'where a.reg_date >= v_from and a.reg_date < v_to',
    'where a.mobile in (select distinct touch_all.phone from touch_all)
    and a.reg_date >= v_from and a.reg_date < v_to');
  v_def := replace(v_def, 'ev as materialized (
  select t.* from rto_lost_sales_touches() t
  where t.phone in (select distinct rto.mobile from rto)
)', 'ev as materialized (
  select t.* from touch_all t
  where t.phone in (select distinct rto.mobile from rto)
)');
  execute v_def;
end;
$$;
