-- Free-of-cost (FOC) kits and accessories in TKM schemes.
--
-- A scheme line marked is_foc is a kit or accessory the customer gets free (TGA, LE kit, Camry
-- Elegant / Sprint Edition kit, Vellfire floor mat). calculate_price now charges it at its value
-- (type foc_item) and gives the same amount back as "<label> (FOC)" (type foc), instead of taking
-- it off the vehicle price. So the ex-showroom after discounts, TCS and the on-road total do not
-- move; foc_amount is returned, and the margin floor counts the dealer's share of the item as a
-- cost. The website's "You save" figure includes FOC items.
-- save_scheme_revision / update_scheme_revision take is_foc on each line (default false).
-- Functions are the live definitions (which have moved on from the files) with only these edits.

alter table scheme_line_items add column if not exists is_foc boolean not null default false;

CREATE OR REPLACE FUNCTION public.calculate_price(selections jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_variant_id uuid := nullif(selections->>'variant_id','')::uuid;
  v_color_id uuid := nullif(selections->>'color_id','')::uuid;
  v_state text := selections->>'state';
  v_rto_category_id uuid := nullif(selections->>'rto_category_id','')::uuid;
  v_as_of_date date := coalesce((selections->>'as_of_date')::date, current_date);
  v_has_exchange boolean := coalesce((selections->>'has_exchange')::boolean, false);
  v_has_scrap boolean := coalesce((selections->>'has_scrap')::boolean, false);
  v_scrap jsonb := selections->'scrap';
  v_insurance_plan_id uuid := nullif(selections->>'insurance_plan_id','')::uuid;
  v_insurance_addon_ids uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(selections->'insurance_addon_ids','[]'::jsonb)) x), '{}');
  v_accessory_ids uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(selections->'accessory_ids','[]'::jsonb)) x), '{}');
  v_vas_ids uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(selections->'vas_product_ids','[]'::jsonb)) x), '{}');
  v_selected_scheme_ids uuid[] := coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(selections->'selected_scheme_line_item_ids','[]'::jsonb)) x), '{}');
  v_list_type text := coalesce(nullif(selections->>'list_type',''), 'private');
  v_insurance_option text := nullif(selections->>'insurance_option','');
  v_include_ew boolean := coalesce((selections->>'include_extended_warranty')::boolean, false);
  v_dealer_discount numeric := coalesce(nullif(selections->>'dealer_discount','')::numeric, 0);
  v_model_year text := coalesce(nullif(selections->>'model_year',''), 'current');
  v_provider_id uuid := nullif(selections->>'insurance_provider_id','')::uuid;
  v_tp_type text := nullif(selections->>'insurance_tp_type','');
  v_rto_type text := upper(coalesce(nullif(selections->>'rto_type',''), 'NORMAL'));
  v_ceramic_id uuid := nullif(selections->>'ceramic_coating_id','')::uuid;
  v_ceramic_amount numeric := 0;
  v_coupon numeric := coalesce(nullif(selections->>'coupon_amount','')::numeric, 0);
  v_coupon_cap numeric;
  v_apply_mr boolean := coalesce((selections->>'apply_mr_discount')::boolean, false);
  v_mr numeric := 0;
  v_rule discount_rules_variant%rowtype;
  v_tkm_selected numeric := 0;
  v_foc_amount numeric := 0;
  v_foc_dealer numeric := 0;
  v_margin_available numeric;
  v_margin_used numeric;
  v_rto jsonb;
  v_ins jsonb;
  v_pl price_list%rowtype;
  v_fastag_amount numeric := 0;
  v_ew_amount numeric := 0;
  v_model_id uuid;
  v_suffix text;
  v_ex_showroom numeric;
  v_color_extra numeric := 0;
  v_scheme_discount numeric := 0;
  v_dealer_margin numeric := 0;
  v_tcs_rate numeric;
  v_tcs_amount numeric;
  v_rto_amount numeric;
  v_scrap_amount numeric := 0;
  v_insurance_amount numeric := 0;
  v_accessories_amount numeric := 0;
  v_vas_amount numeric := 0;
  v_total numeric;
  v_line_items jsonb := '[]'::jsonb;
  v_idv numeric;
  v_dup_group text;
  v_basis text;
  v_base_rate numeric;
  v_coverage_type text;
  v_dep numeric;
  v_base_premium numeric;
  v_variant_premium numeric;
  rec record;
begin
  if v_variant_id is null or v_color_id is null or v_state is null then
    raise exception 'variant_id, color_id, and state are required';
  end if;
  select model_id, suffix into v_model_id, v_suffix from variants where id = v_variant_id;
  if v_model_id is null then
    raise exception 'Unknown variant_id: %', v_variant_id;
  end if;
  if exists (select 1 from variants where sales_variant_id = v_variant_id) then
    v_suffix := coalesce((select c.suffix from variants c
                          join variant_interior_colors vic on vic.variant_id = c.id
                          where c.sales_variant_id = v_variant_id
                            and vic.interior_color_id = nullif(selections->>'interior_color_id', '')::uuid
                          order by c.is_active desc limit 1), v_suffix);
  end if;
  v_variant_id := sales_variant(v_variant_id);
  select * into v_pl
  from price_list
  where variant_id = v_variant_id and state = v_state and list_type = v_list_type
    and effective_from <= v_as_of_date and (effective_to is null or effective_to >= v_as_of_date)
  order by effective_from desc
  limit 1;
  v_ex_showroom := v_pl.ex_showroom_price;
  if v_ex_showroom is null then
    raise exception 'No active % price_list entry for variant % / color % / state % as of %', v_list_type, v_variant_id, v_color_id, v_state, v_as_of_date;
  end if;
  select extra_cost into v_color_extra from variant_colors where variant_id = v_variant_id and color_id = v_color_id;
  v_color_extra := coalesce(v_color_extra, 0);
  v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','base_price','label','Ex-Showroom Price','amount',v_ex_showroom));
  if v_color_extra <> 0 then
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','base_price_addon','label','Color Upcharge','amount',v_color_extra));
  end if;
  select mutually_exclusive_group into v_dup_group
  from scheme_conditions
  where scheme_line_item_id = any(v_selected_scheme_ids) and mutually_exclusive_group is not null
  group by mutually_exclusive_group
  having count(*) > 1
  limit 1;
  if v_dup_group is not null then
    raise exception 'Multiple mutually-exclusive scheme selections in group %', v_dup_group;
  end if;
  if exists (
    select 1 from scheme_conditions sc
    where sc.scheme_line_item_id = any(v_selected_scheme_ids) and sc.requires_exchange and not v_has_exchange
  ) then
    raise exception 'A selected scheme line item requires an exchange, but has_exchange was not set';
  end if;
  if exists (
    select 1 from scheme_conditions sc
    where sc.scheme_line_item_id = any(v_selected_scheme_ids) and sc.requires_scrap and not v_has_scrap
  ) then
    raise exception 'A selected scheme line item requires a scrap certificate, but has_scrap was not set';
  end if;
  if (select count(*) from scheme_line_items sli join scheme_master sm on sm.code = sli.scheme_master_code
      where sli.id = any(v_selected_scheme_ids) and sm.category = 'corporate') > 1 then
    raise exception 'Only one corporate scheme can be applied';
  end if;
  if (select count(*) from scheme_line_items sli join scheme_master sm on sm.code = sli.scheme_master_code
      where sli.id = any(v_selected_scheme_ids) and sm.category = 'loyalty') > 1 then
    raise exception 'Only one loyalty scheme can be applied';
  end if;
  if (select count(distinct sm.category) from scheme_line_items sli join scheme_master sm on sm.code = sli.scheme_master_code
      where sli.id = any(v_selected_scheme_ids) and sm.category in ('exchange', 'scrappage')) > 1 then
    raise exception 'An exchange scheme and a scrappage scheme cannot be combined';
  end if;
  if v_model_year not in ('current', 'previous') then
    raise exception 'model_year must be current or previous';
  end if;
  if exists (
    select 1 from unnest(v_selected_scheme_ids) sid
    where not exists (
      select 1 from scheme_line_items sli
      join schemes s on s.id = sli.scheme_id
      where sli.id = sid
        and s.model_id = v_model_id
        and (s.suffix_scope_list is null or v_suffix = any(s.suffix_scope_list))
        and s.valid_from <= v_as_of_date and s.valid_to >= v_as_of_date
    )
  ) then
    raise exception 'One or more selected scheme line items are not active for this variant as of %', v_as_of_date;
  end if;
  for rec in
    select sli.line_type,
           case when v_model_year = 'previous' then coalesce(sli.prev_my_tkm_share, sli.tkm_share) else sli.tkm_share end as tkm_share,
           case when v_model_year = 'previous' then coalesce(sli.prev_my_dealer_share, sli.dealer_share) else sli.dealer_share end as dealer_share,
           sli.is_customer_facing, sli.is_foc
    from scheme_line_items sli
    where sli.id = any(v_selected_scheme_ids)
  loop
    if rec.is_customer_facing and rec.is_foc then
      -- Free-of-cost kit / accessory: charged at its value, then given back as FOC. The vehicle
      -- price, TCS and total are unchanged; the dealer bears its dealer share of the item.
      v_foc_amount := v_foc_amount + rec.tkm_share + rec.dealer_share;
      v_foc_dealer := v_foc_dealer + rec.dealer_share;
      v_line_items := v_line_items || jsonb_build_array(
        jsonb_build_object('type','foc_item','label',rec.line_type,'amount', rec.tkm_share + rec.dealer_share),
        jsonb_build_object('type','foc','label',rec.line_type || ' (FOC)','amount', -(rec.tkm_share + rec.dealer_share)));
      v_dealer_margin := v_dealer_margin + rec.dealer_share;
    elsif rec.is_customer_facing then
      v_tkm_selected := v_tkm_selected + rec.tkm_share;
      v_scheme_discount := v_scheme_discount + rec.tkm_share + rec.dealer_share;
      v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','scheme_discount','label',rec.line_type,'amount', -(rec.tkm_share + rec.dealer_share)));
      v_dealer_margin := v_dealer_margin + rec.dealer_share;
    else
      v_dealer_margin := v_dealer_margin + rec.tkm_share + rec.dealer_share;
    end if;
  end loop;
  for rec in
    select sli.tkm_share, sli.dealer_share
    from scheme_line_items sli
    join schemes s on s.id = sli.scheme_id
    where sli.is_customer_facing = false
      and s.model_id = v_model_id
      and (s.suffix_scope_list is null or v_suffix = any(s.suffix_scope_list))
      and s.valid_from <= v_as_of_date and s.valid_to >= v_as_of_date
      and sli.id <> all(v_selected_scheme_ids)
  loop
    v_dealer_margin := v_dealer_margin + rec.tkm_share + rec.dealer_share;
  end loop;
  if v_dealer_discount < 0 then
    raise exception 'Dealer discount cannot be negative';
  end if;
  if v_dealer_discount > v_ex_showroom + v_color_extra - v_scheme_discount then
    raise exception 'Dealer discount is larger than the vehicle price';
  end if;
  if v_dealer_discount > 0 then
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','dealer_discount','label','Additional Dealer Discount','amount', -v_dealer_discount));
    v_dealer_margin := v_dealer_margin - v_dealer_discount;
  end if;
  select * into v_rule from discount_rules_variant where variant_id = v_variant_id;
  v_coupon_cap := coalesce(v_rule.coupon_cap, pricing_setting('coupon_cap_default'), 0);
  if v_coupon < 0 then
    raise exception 'Coupon cannot be negative';
  end if;
  if v_coupon > v_coupon_cap then
    raise exception 'Coupon of % is above this variant''s cap of %', v_coupon, v_coupon_cap;
  end if;
  if v_apply_mr then
    if coalesce(v_rule.mr_discount, 0) <= 0 or v_rule.mr_approved_by is null then
      raise exception 'This variant has no approved MR discount';
    end if;
    v_mr := v_rule.mr_discount;
  end if;
  if v_coupon > 0 then
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','coupon','label','Coupon','amount', -v_coupon));
  end if;
  if v_mr > 0 then
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','mr_discount','label','MR Discount','amount', -v_mr));
  end if;
  v_dealer_margin := v_dealer_margin - v_coupon - v_mr;
  if v_dealer_discount + v_coupon + v_mr > v_ex_showroom + v_color_extra - v_scheme_discount then
    raise exception 'Discounts are larger than the vehicle price';
  end if;
  select rate_percentage into v_tcs_rate
  from tax_config
  where name = 'TCS on sale of motor vehicle'
    and effective_from <= v_as_of_date and (effective_to is null or effective_to >= v_as_of_date)
  order by effective_from desc limit 1;
  if v_tcs_rate is null then
    raise exception 'No active tax_config entry for TCS as of %', v_as_of_date;
  end if;
  if v_pl.tcs_amount = 0 then
    v_tcs_rate := 0;
  end if;
  v_tcs_amount := round((v_ex_showroom + v_color_extra - v_scheme_discount - v_dealer_discount - v_coupon - v_mr) * v_tcs_rate / 100, 2);
  v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','tax','label', format('TCS @ %s%%', v_tcs_rate), 'amount', v_tcs_amount));
  if v_rto_type not in ('NORMAL', 'BH', 'SCRAP', 'TRANSFER') then
    raise exception 'Unknown registration type %', v_rto_type;
  end if;
  if v_rto_type <> 'NORMAL' then
    v_rto := rto_calc(v_variant_id, v_ex_showroom + v_color_extra, v_rto_type, v_list_type, v_pl.mv_tax_rate, v_pl.green_tax, v_pl.extra_rto_charges);
    v_rto_amount := (v_rto->>'total')::numeric;
    if v_rto_amount is null then
      raise exception 'Set the MV tax rate on this price-list row to price a % registration', v_rto_type;
    end if;
  else
    v_rto_amount := (rto_normal(v_variant_id, v_list_type, v_ex_showroom + v_color_extra, v_pl.mv_tax_rate, v_pl.green_tax, v_pl.extra_rto_charges)->>'total')::numeric;
    if v_rto_amount is null then
      v_rto_amount := v_pl.road_tax_registration;
    end if;
    if v_rto_amount is null then
      if v_rto_category_id is null then
        raise exception 'rto_category_id is required when the price list has no Road Tax & Registration amount';
      end if;
      select amount into v_rto_amount
      from rto_pricing
      where rto_category_id = v_rto_category_id and state = v_state
        and (variant_id = v_variant_id or (variant_id is null and model_id = v_model_id))
        and effective_from <= v_as_of_date and (effective_to is null or effective_to >= v_as_of_date)
      order by variant_id nulls last, effective_from desc
      limit 1;
    end if;
    if v_rto_amount is null then
      raise exception 'No active rto_pricing entry for category % / state % / variant % as of %', v_rto_category_id, v_state, v_variant_id, v_as_of_date;
    end if;
  end if;
  v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','rto','label', case when v_rto_type = 'NORMAL' then 'RTO & Registration' else format('RTO & Registration (%s)', v_rto_type) end,'amount',v_rto_amount));
  if v_scrap is not null and (v_scrap->>'source') = 'Rajesh Toyota' then
    v_scrap_amount := coalesce((v_scrap->>'amount')::numeric, 0);
    if v_scrap_amount <> 0 then
      v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','scrap','label','Scrap Certificate Bonus (Rajesh Toyota)','amount', -v_scrap_amount));
    end if;
  end if;
  if v_insurance_option is not null then
    v_base_premium := (v_pl.insurance_options->>v_insurance_option)::numeric;
    if v_base_premium is null then
      raise exception 'Insurance option % is not on this price list (available: %)', v_insurance_option,
        (select string_agg(k, ', ') from jsonb_object_keys(v_pl.insurance_options) k);
    end if;
    v_insurance_amount := v_base_premium;
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','insurance','label', format('Insurance (%s)', initcap(replace(replace(v_insurance_option, '_3plus3', ' 3+3'), '_', ' '))), 'amount', v_base_premium));
    if array_length(v_insurance_addon_ids, 1) > 0 then
      for rec in select name, price from insurance_addons where id = any(v_insurance_addon_ids) loop
        v_insurance_amount := v_insurance_amount + rec.price;
        v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','insurance_addon','label',rec.name,'amount',rec.price));
      end loop;
    end if;
  elsif v_insurance_plan_id is not null then
    select pricing_basis, base_rate, coverage_type into v_basis, v_base_rate, v_coverage_type
    from insurance_plans where id = v_insurance_plan_id;
    if v_basis is null then
      raise exception 'Unknown insurance_plan_id: %', v_insurance_plan_id;
    end if;
    select amount into v_variant_premium
    from insurance_pricing
    where insurance_plan_id = v_insurance_plan_id and state = v_state
      and (variant_id = v_variant_id or (variant_id is null and model_id = v_model_id))
      and effective_from <= v_as_of_date and (effective_to is null or effective_to >= v_as_of_date)
    order by variant_id nulls last, effective_from desc
    limit 1;
    if v_variant_premium is not null then
      v_base_premium := v_variant_premium;
    elsif v_basis = 'idv_percentage' then
      select depreciation_percentage into v_dep from idv_slabs where min_age_months <= 0 and max_age_months >= 0 limit 1;
      v_dep := coalesce(v_dep, 0);
      v_idv := (v_ex_showroom + v_color_extra) * (1 - v_dep / 100);
      v_base_premium := round(v_idv * v_base_rate / 100, 2);
    else
      v_base_premium := v_base_rate;
    end if;
    v_insurance_amount := v_base_premium;
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','insurance','label', format('Insurance (%s)', v_coverage_type), 'amount', v_base_premium));
    if array_length(v_insurance_addon_ids, 1) > 0 then
      for rec in select name, price from insurance_addons where id = any(v_insurance_addon_ids) loop
        v_insurance_amount := v_insurance_amount + rec.price;
        v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','insurance_addon','label',rec.name,'amount',rec.price));
      end loop;
    end if;
  elsif v_provider_id is not null then
    v_ins := insurance_premium(v_variant_id, v_provider_id, v_insurance_addon_ids, v_tp_type, v_ex_showroom + v_color_extra, v_as_of_date);
    if v_ins is null then
      raise exception 'This insurer cannot quote this variant (no rates, or no rate for a mandatory add-on)';
    end if;
    v_insurance_amount := (v_ins->>'premium')::numeric;
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','insurance','label', format('Insurance (%s, %s)', v_ins->>'provider', v_ins->>'tp_type'), 'amount', v_insurance_amount));
  end if;
  v_fastag_amount := coalesce(v_pl.fastag_amount, 0);
  if v_fastag_amount <> 0 then
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','fastag','label','FASTag','amount',v_fastag_amount));
  end if;
  if v_include_ew then
    v_ew_amount := v_pl.ew_5th_year_amount;
    if v_ew_amount is null then
      raise exception 'This price list has no extended warranty amount for the selected variant';
    end if;
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','extended_warranty','label','True Warranty (5th Year)','amount',v_ew_amount));
  end if;
  if array_length(v_accessory_ids, 1) > 0 then
    for rec in select name, price from accessories where id = any(v_accessory_ids) loop
      v_accessories_amount := v_accessories_amount + rec.price;
      v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','accessory','label',rec.name,'amount',rec.price));
    end loop;
  end if;
  if array_length(v_vas_ids, 1) > 0 then
    for rec in select name, price from vas_products where id = any(v_vas_ids) loop
      v_vas_amount := v_vas_amount + rec.price;
      v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','vas','label',rec.name,'amount',rec.price));
    end loop;
  end if;
  if v_ceramic_id is not null then
    select price into v_ceramic_amount from ceramic_coating_prices where id = v_ceramic_id and model_id = v_model_id and is_active;
    if v_ceramic_amount is null then
      raise exception 'That TGLOSS option is not offered on this model';
    end if;
    v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','ceramic_coating','label',(select case when name ilike 'tgloss%' then name else 'TGLOSS: ' || name end from ceramic_coating_prices where id = v_ceramic_id),'amount',v_ceramic_amount));
  end if;
  if v_pl.dealer_purchase_price is not null then
    v_margin_available := greatest(0, v_ex_showroom + v_color_extra - v_pl.dealer_purchase_price)
                          + v_tkm_selected - v_scheme_discount - v_foc_dealer - coalesce(pricing_setting('margin_buffer'), 0);
  end if;
  v_margin_used := v_dealer_discount + v_coupon + v_mr;
  v_total := v_ex_showroom + v_color_extra - v_scheme_discount - v_dealer_discount + v_tcs_amount + v_rto_amount - v_scrap_amount
             + v_insurance_amount + v_fastag_amount + v_ew_amount + v_accessories_amount + v_vas_amount
             + v_ceramic_amount - v_coupon - v_mr;
  return jsonb_build_object(
    'as_of_date', v_as_of_date,
    'ex_showroom_price', v_ex_showroom,
    'color_extra_cost', v_color_extra,
    'scheme_discount_customer_facing', v_scheme_discount,
    'foc_amount', v_foc_amount,
    'dealer_discount', v_dealer_discount,
    'tcs_rate_percentage', v_tcs_rate,
    'tcs_amount', v_tcs_amount,
    'rto_amount', v_rto_amount,
    'scrap_amount', v_scrap_amount,
    'list_type', v_list_type,
    'mv_tax_rate', v_pl.mv_tax_rate,
    'insurance_option', v_insurance_option,
    'insurance_amount', v_insurance_amount,
    'fastag_amount', v_fastag_amount,
    'extended_warranty_amount', v_ew_amount,
    'on_road_listed', v_pl.on_road_listed,
    'accessories_amount', v_accessories_amount,
    'vas_amount', v_vas_amount,
    'total_amount', v_total,
    'dealer_margin', v_dealer_margin,
    'line_items', v_line_items,
    'model_year', v_model_year,
    'rto_type', v_rto_type,
    'rto_breakdown', v_rto,
    'insurance_provider_id', v_provider_id,
    'insurance_breakdown', v_ins,
    'ceramic_amount', v_ceramic_amount,
    'coupon_amount', v_coupon,
    'coupon_cap', v_coupon_cap,
    'mr_discount', v_mr,
    'margin_available', v_margin_available,
    'margin_used', v_margin_used,
    'margin_floor_breached', coalesce(v_margin_used > 0 and v_margin_used > v_margin_available, false),
    'priced_as_of', now()
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_scheme_revision(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_model uuid := (p->>'model_id')::uuid;
  v_name text := nullif(trim(p->>'name'), '');
  v_from date := (p->>'valid_from')::date;
  v_to date := nullif(p->>'valid_to', '')::date;
  v_scope text[] := case when jsonb_typeof(p->'suffix_scope_list') = 'array'
                         then (select array_agg(x order by x) from jsonb_array_elements_text(p->'suffix_scope_list') x) end;
  v_id uuid;
  v_cover schemes%rowtype;
  v_next date;
  l jsonb;
  v_line uuid;
begin
  if not (is_master_data_admin() or has_right('schemes', 'edit')) then
    raise exception 'You need Schemes: edit';
  end if;
  if v_model is null or v_name is null or v_from is null then
    raise exception 'Model, scheme name and start date are required';
  end if;
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') = 0 then
    raise exception 'A scheme needs at least one line';
  end if;
  perform pg_advisory_xact_lock(hashtext('scheme:' || v_model || ':' || v_name));
  select id into v_id from schemes
  where model_id = v_model and name = v_name and suffix_scope_list is not distinct from v_scope and valid_from = v_from;
  if v_id is null then
    select * into v_cover from schemes
    where model_id = v_model and name = v_name and suffix_scope_list is not distinct from v_scope
      and valid_from < v_from and valid_to >= v_from
    order by valid_from desc limit 1;
    select min(valid_from) into v_next from schemes
    where model_id = v_model and name = v_name and suffix_scope_list is not distinct from v_scope and valid_from > v_from;
    v_to := coalesce(v_to, v_next - 1, v_cover.valid_to, date '2099-12-31');
    if v_next is not null and v_to >= v_next then
      raise exception 'The revision would overlap the one starting %', v_next;
    end if;
    if v_to < v_from then
      raise exception 'The end date is before the start date';
    end if;
    if v_cover.id is not null then
      update schemes set valid_to = v_from - 1 where id = v_cover.id;
    end if;
    insert into schemes (model_id, name, suffix_scope_list, valid_from, valid_to)
    values (v_model, v_name, v_scope, v_from, v_to) returning id into v_id;
  else
    if v_to is not null then
      select min(valid_from) into v_next from schemes
      where model_id = v_model and name = v_name and suffix_scope_list is not distinct from v_scope and valid_from > v_from;
      if v_next is not null and v_to >= v_next then
        raise exception 'The revision would overlap the one starting %', v_next;
      end if;
      update schemes set valid_to = v_to where id = v_id;
    end if;
    delete from scheme_line_items where scheme_id = v_id;
  end if;
  for l in select * from jsonb_array_elements(p->'lines') loop
    insert into scheme_line_items (scheme_id, line_type, scheme_master_code, tkm_share, dealer_share,
                                   prev_my_tkm_share, prev_my_dealer_share, is_customer_facing, is_foc)
    values (v_id, coalesce(nullif(l->>'line_type', ''), (select name from scheme_master where code = l->>'scheme_master_code')),
            nullif(l->>'scheme_master_code', ''), coalesce((l->>'tkm_share')::numeric, 0), coalesce((l->>'dealer_share')::numeric, 0),
            nullif(l->>'prev_my_tkm_share', '')::numeric, nullif(l->>'prev_my_dealer_share', '')::numeric,
            coalesce((l->>'is_customer_facing')::boolean, true), coalesce((l->>'is_foc')::boolean, false))
    returning id into v_line;
    if nullif(l->>'mutually_exclusive_group', '') is not null or coalesce((l->>'requires_exchange')::boolean, false)
       or coalesce((l->>'requires_scrap')::boolean, false) then
      insert into scheme_conditions (scheme_line_item_id, mutually_exclusive_group, requires_exchange, requires_scrap)
      values (v_line, nullif(l->>'mutually_exclusive_group', ''), coalesce((l->>'requires_exchange')::boolean, false),
              coalesce((l->>'requires_scrap')::boolean, false));
    end if;
  end loop;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_scheme_revision(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_id uuid := (p->>'id')::uuid;
  v_name text := nullif(trim(p->>'name'), '');
  v_from date := (p->>'valid_from')::date;
  v_to date := coalesce(nullif(p->>'valid_to', '')::date, date '2099-12-31');
  v_scope text[] := case when jsonb_typeof(p->'suffix_scope_list') = 'array'
                         then (select array_agg(x order by x) from jsonb_array_elements_text(p->'suffix_scope_list') x) end;
  v_model uuid;
  v_clash schemes%rowtype;
  v_keep uuid[];
  l jsonb;
begin
  if not (is_master_data_admin() or has_right('schemes', 'edit')) then
    raise exception 'You need Schemes: edit';
  end if;
  select model_id into v_model from schemes where id = v_id;
  if v_model is null then
    raise exception 'That scheme revision no longer exists';
  end if;
  if v_name is null or v_from is null then
    raise exception 'Scheme name and start date are required';
  end if;
  if v_to < v_from then
    raise exception 'The end date is before the start date';
  end if;
  if jsonb_typeof(p->'lines') <> 'array' or jsonb_array_length(p->'lines') = 0 then
    raise exception 'A scheme needs at least one line';
  end if;

  perform pg_advisory_xact_lock(hashtext('scheme:' || v_model || ':' || v_name));

  select * into v_clash from schemes
  where id <> v_id and model_id = v_model and name = v_name and suffix_scope_list is not distinct from v_scope
    and valid_from <= v_to and valid_to >= v_from
  order by valid_from limit 1;
  if v_clash.id is not null then
    raise exception 'The revision would overlap the one from % to %', v_clash.valid_from, v_clash.valid_to;
  end if;

  update schemes set name = v_name, suffix_scope_list = v_scope, valid_from = v_from, valid_to = v_to, updated_at = now()
  where id = v_id;

  -- Lines left out of p are removed, unless a claim document points at them.
  select coalesce(array_agg((x->>'id')::uuid), '{}') into v_keep
  from jsonb_array_elements(p->'lines') x where nullif(x->>'id', '') is not null;
  if exists (select 1 from scheme_claim_documents d join scheme_line_items i on i.id = d.scheme_line_item_id
             where i.scheme_id = v_id and i.id <> all (v_keep)) then
    raise exception 'A line you removed has claim documents; keep it or remove the documents first';
  end if;
  delete from scheme_line_items where scheme_id = v_id and id <> all (v_keep);

  for l in select * from jsonb_array_elements(p->'lines') loop
    if nullif(l->>'id', '') is not null then
      update scheme_line_items set
        line_type = coalesce(nullif(l->>'line_type', ''), (select name from scheme_master where code = l->>'scheme_master_code')),
        scheme_master_code = nullif(l->>'scheme_master_code', ''),
        tkm_share = coalesce((l->>'tkm_share')::numeric, 0),
        dealer_share = coalesce((l->>'dealer_share')::numeric, 0),
        prev_my_tkm_share = nullif(l->>'prev_my_tkm_share', '')::numeric,
        prev_my_dealer_share = nullif(l->>'prev_my_dealer_share', '')::numeric,
        is_customer_facing = coalesce((l->>'is_customer_facing')::boolean, true),
        is_foc = coalesce((l->>'is_foc')::boolean, false),
        updated_at = now()
      where id = (l->>'id')::uuid and scheme_id = v_id;
      if not found then
        raise exception 'A line of this revision no longer exists; reload and try again';
      end if;
    else
      insert into scheme_line_items (scheme_id, line_type, scheme_master_code, tkm_share, dealer_share,
                                     prev_my_tkm_share, prev_my_dealer_share, is_customer_facing, is_foc)
      values (v_id, coalesce(nullif(l->>'line_type', ''), (select name from scheme_master where code = l->>'scheme_master_code')),
              nullif(l->>'scheme_master_code', ''), coalesce((l->>'tkm_share')::numeric, 0), coalesce((l->>'dealer_share')::numeric, 0),
              nullif(l->>'prev_my_tkm_share', '')::numeric, nullif(l->>'prev_my_dealer_share', '')::numeric,
              coalesce((l->>'is_customer_facing')::boolean, true), coalesce((l->>'is_foc')::boolean, false));
    end if;
  end loop;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.website_price_compute(p_sel jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_variant_id uuid;
  v_color_id uuid;
  w record;
  v_color record;
  v_rto text := upper(coalesce(nullif(p_sel->>'rto_type', ''), 'NORMAL'));
  v_ins text := nullif(p_sel->>'insurance_option', '');
  v_ew boolean := coalesce((p_sel->>'extended_warranty')::boolean, false);
  v_exchange boolean := coalesce((p_sel->>'exchange')::boolean, false);
  v_corporate boolean := coalesce((p_sel->>'corporate')::boolean, false);
  v_loyalty boolean := coalesce((p_sel->>'loyalty')::boolean, false);
  v_scrap boolean;
  v_acc uuid[];
  v_schemes uuid[] := '{}';
  v_groups text[] := '{}';
  v_cats text[] := '{}';
  v_offers jsonb := '[]';
  o record;
  v_res jsonb;
  v_selections jsonb;
begin
  begin
    v_variant_id := (p_sel->>'variant_id')::uuid;
    v_color_id := (p_sel->>'color_id')::uuid;
  exception when invalid_text_representation then
    raise exception 'Please choose a variant and colour';
  end;
  if v_variant_id is null or v_color_id is null then raise exception 'Please choose a variant and colour'; end if;

  select * into w from website_price_variants(null, v_today) x where x.variant_id = v_variant_id;
  if w.variant_id is null then raise exception 'This variant is not available online. Please call us.'; end if;

  select c.id, c.name, coalesce(vc.extra_cost, 0) as extra into v_color
  from variant_colors vc join colors c on c.id = vc.color_id
  where vc.variant_id = v_variant_id and vc.color_id = v_color_id;
  if v_color.id is null then raise exception 'This colour is not available for the chosen variant'; end if;

  if v_rto not in ('NORMAL', 'BH', 'SCRAP') then raise exception 'Unknown registration type'; end if;
  if v_rto <> 'NORMAL' and w.mv_tax_rate is null then
    raise exception 'BH and scrap registrations are priced by our team for this variant. Please choose normal registration or call us.';
  end if;
  v_scrap := v_rto = 'SCRAP';

  if v_ins is null then
    v_ins := case when w.insurance_options ? 'premium' then 'premium'
                  else (select k from jsonb_object_keys(w.insurance_options) k order by k limit 1) end;
  elsif v_ins = 'none' then
    v_ins := null;
  elsif not w.insurance_options ? v_ins then
    raise exception 'That insurance option is not offered on this variant';
  end if;

  if v_ew and w.ew_amount is null then v_ew := false; end if;

  select coalesce(array_agg(a.id), '{}') into v_acc
  from website_price_accessories(w.model_id, w.variant_id) a
  where a.id::text in (select jsonb_array_elements_text(coalesce(p_sel->'accessory_ids', '[]'::jsonb)));

  -- Offers: the largest first; one per exclusive group, one corporate, one loyalty, and never an
  -- exchange and a scrappage offer together (calculate_price enforces the same rules).
  for o in
    select * from website_price_offers(w.model_id, w.suffix, v_today) x
    where (not x.requires_exchange or v_exchange) and (not x.requires_scrap or v_scrap)
      and (x.category <> 'exchange' or v_exchange) and (x.category <> 'scrappage' or v_scrap)
      and (x.category <> 'corporate' or v_corporate) and (x.category <> 'loyalty' or v_loyalty)
    order by x.amount desc, x.label
  loop
    continue when o.mutually_exclusive_group is not null and o.mutually_exclusive_group = any(v_groups);
    continue when o.category in ('corporate', 'loyalty') and o.category = any(v_cats);
    continue when o.category = 'exchange' and 'scrappage' = any(v_cats);
    continue when o.category = 'scrappage' and 'exchange' = any(v_cats);
    v_schemes := v_schemes || o.id;
    v_groups := v_groups || o.mutually_exclusive_group;
    v_cats := v_cats || o.category;
    v_offers := v_offers || jsonb_build_array(jsonb_build_object('label', o.label, 'category', o.category, 'amount', o.amount));
  end loop;

  v_selections := jsonb_build_object(
    'variant_id', v_variant_id, 'color_id', v_color_id, 'state', 'Rajasthan', 'list_type', 'private',
    'as_of_date', v_today, 'model_year', 'current', 'rto_type', v_rto,
    'has_exchange', v_exchange, 'has_scrap', v_scrap,
    'insurance_option', v_ins, 'include_extended_warranty', v_ew,
    'accessory_ids', to_jsonb(v_acc), 'selected_scheme_line_item_ids', to_jsonb(v_schemes),
    'dealer_discount', 0, 'coupon_amount', 0, 'apply_mr_discount', false);

  v_res := calculate_price(v_selections);

  return jsonb_build_object(
    'selections', v_selections,
    'customer_choices', jsonb_build_object('rto_type', v_rto, 'insurance_option', coalesce(v_ins, 'none'),
                                           'extended_warranty', v_ew, 'exchange', v_exchange,
                                           'corporate', v_corporate, 'loyalty', v_loyalty, 'accessory_ids', to_jsonb(v_acc)),
    'quote', jsonb_build_object(
      'model', (select name from models where id = w.model_id),
      'variant_id', v_variant_id, 'variant', w.name, 'fuel', w.fuel, 'transmission', w.transmission,
      'color_id', v_color_id, 'colour', v_color.name,
      'as_of', v_today,
      'line_items', (select coalesce(jsonb_agg(li), '[]') from jsonb_array_elements(v_res->'line_items') li
                     where li->>'type' in ('base_price', 'base_price_addon', 'scheme_discount', 'tax', 'rto', 'scrap',
                                           'insurance', 'insurance_addon', 'fastag', 'extended_warranty', 'accessory',
                                           'vas', 'ceramic_coating')),
      'offers', v_offers,
      'savings', (v_res->>'scheme_discount_customer_facing')::numeric + coalesce((v_res->>'foc_amount')::numeric, 0),
      'ex_showroom', (v_res->>'ex_showroom_price')::numeric + (v_res->>'color_extra_cost')::numeric,
      'total', (v_res->>'total_amount')::numeric,
      'registration', v_rto,
      'insurance_option', v_ins
    )
  );
end;
$function$;

-- December 2026 kits and accessories are FOC.
update scheme_line_items i set is_foc = true
from schemes s
where s.id = i.scheme_id and s.valid_from = date '2026-12-01'
  and i.line_type in ('TGA', 'LE kit', 'Elegant Edition kit', 'Sprint Edition kit', 'Floor mat TGA (100% fitment)');
