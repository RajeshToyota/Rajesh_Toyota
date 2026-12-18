-- TRC registration with a hand-entered amount.
--
-- When the TRC registration is chosen (rto_type 'TRC', or the rto_category named TRC, which is what
-- the mobile app sends), calculate_price no longer prices Normal RTO from the price list. It takes
-- trc_amount from the selections (stored on the quote / booking in pricing_extras) and shows it as
-- a "TRC" line in place of "RTO & Registration". A missing or zero amount stops pricing with
-- "Enter the TRC amount for this vehicle". Every other registration type is unchanged.
-- The function is the live definition with only these edits.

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
  v_trc_amount numeric := nullif(selections->>'trc_amount','')::numeric;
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
  -- Picking the TRC registration category is the same as rto_type TRC (the mobile app sends the category).
  if v_rto_type = 'NORMAL' and v_rto_category_id is not null
     and exists (select 1 from rto_categories where id = v_rto_category_id and upper(name) = 'TRC') then
    v_rto_type := 'TRC';
  end if;
  v_tcs_amount := round((v_ex_showroom + v_color_extra - v_scheme_discount - v_dealer_discount - v_coupon - v_mr) * v_tcs_rate / 100, 2);
  v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','tax','label', format('TCS @ %s%%', v_tcs_rate), 'amount', v_tcs_amount));
  if v_rto_type not in ('NORMAL', 'BH', 'SCRAP', 'TRANSFER', 'TRC') then
    raise exception 'Unknown registration type %', v_rto_type;
  end if;
  if v_rto_type = 'TRC' then
    -- TRC: the amount is entered by hand on the quote and replaces the RTO figure.
    if v_trc_amount is null or v_trc_amount <= 0 then
      raise exception 'Enter the TRC amount for this vehicle';
    end if;
    v_rto_amount := v_trc_amount;
  elsif v_rto_type <> 'NORMAL' then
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
  v_line_items := v_line_items || jsonb_build_array(jsonb_build_object('type','rto','label', case when v_rto_type = 'NORMAL' then 'RTO & Registration' when v_rto_type = 'TRC' then 'TRC' else format('RTO & Registration (%s)', v_rto_type) end,'amount',v_rto_amount));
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

