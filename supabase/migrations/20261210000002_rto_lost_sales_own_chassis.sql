-- RTO Lost Sales: also leave out our own sales by chassis number, as Techwheels does (a registration whose
-- chassis is one of our vehicles is ours, whatever dealer name the RTO dump shows). all_rto_data keeps the
-- chassis since 20261210000001; some dumps add a "~MMYY" suffix, which is dropped before comparing.

create index if not exists vehicles_vin_upper on vehicles (upper(btrim(vin))) where vin is not null;

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('rto_lost_sales_rto_base(integer, integer)'::regprocedure);
  if v_def !~ 'and not rto_is_own_sale\(a\.is_toyota, a\.dealer\)' then
    raise exception 'rto_lost_sales_rto_base: own-sale filter not found';
  end if;
  v_def := replace(v_def, 'and not rto_is_own_sale(a.is_toyota, a.dealer)',
    'and not rto_is_own_sale(a.is_toyota, a.dealer)
    and not exists (select 1 from vehicles ov
                    where a.chassis_no is not null
                      and upper(btrim(ov.vin)) = upper(btrim(split_part(a.chassis_no, ''~'', 1))))');
  execute v_def;
end;
$$;
