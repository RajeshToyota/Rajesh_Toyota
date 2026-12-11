-- Brief 05 (docs/ui-briefs/05-quotation-approvals.md): quotation and discount approvals with fewer
-- round trips. The staged quote stays as it is (Basic → company schemes → dealer discount → final, each
-- stage approved before the next); this adds:
--
-- 1. preview_quote_price also prices the schemes and dealer discount being chosen, so the one-screen
--    builder shows the whole deal before anything is saved.
-- 2. quote_scheme_options(variant): the customer-facing scheme lines for a variant today, with the
--    conditions that make them eligible (exchange, scrap certificate, one per group / category).
-- 3. request_quote_approval(quote, schemes, discount, note): one request for both. The schemes go to
--    the Team Leader; the dealer discount is kept on the quote and goes to the Outlet Head / Business
--    Head by itself once the schemes are approved (or at once when no schemes are chosen).
-- 4. counter_approval(approval, amount, comment): an approver gives a smaller dealer discount than
--    asked; the quote is re-priced at that amount and the stage is approved.
-- 5. approval_inbox(): pending requests the caller may decide, with the deal: customer, car, schemes,
--    asked discount, margin after it, the consultant's note.
-- 6. quote_list(search): every quote the caller can see with "waiting on whom" and since when.
-- 7. A share link per quote (quotes.share_token) and shared_quote(token) for the customer's page.

-- ---------------------------------------------------------------------------------------------------
-- Columns
alter table approvals add column if not exists request_note text;
alter table approvals add column if not exists counter_amount numeric(12,2);
alter table quotes add column if not exists planned_dealer_discount numeric(12,2) not null default 0;
alter table quotes add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists quotes_share_token_key on quotes (share_token);

-- ---------------------------------------------------------------------------------------------------
-- 1. Live price of the whole deal (schemes and dealer discount optional, as before when absent).
create or replace function preview_quote_price(p jsonb)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  arr text := '[]';
begin
  return calculate_price(build_pricing_selections(
    nullif(p->>'variant_id', '')::uuid, nullif(p->>'color_id', '')::uuid, nullif(p->>'outlet_id', '')::uuid,
    nullif(p->>'rto_category_id', '')::uuid, nullif(p->>'scrap_certificate_id', '')::uuid, nullif(p->>'insurance_plan_id', '')::uuid,
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'insurance_addon_ids', arr::jsonb)) x), '{}'),
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'accessory_ids', arr::jsonb)) x), '{}'),
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'vas_product_ids', arr::jsonb)) x), '{}'),
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'selected_scheme_line_item_ids', arr::jsonb)) x), '{}'),
    coalesce(nullif(p->>'price_list_type', ''), 'private'), nullif(p->>'insurance_option', ''),
    coalesce((p->>'include_extended_warranty')::boolean, false), coalesce(nullif(p->>'dealer_discount', '')::numeric, 0)
  ) || coalesce(p->'pricing_extras', '{}'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 2. Scheme lines a quote for this variant can pick today.
create or replace function quote_scheme_options(p_variant_id uuid)
returns table (id uuid, label text, category text, amount numeric, mutually_exclusive_group text,
               requires_exchange boolean, requires_scrap boolean, is_foc boolean)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.label, o.category, o.amount, o.mutually_exclusive_group, o.requires_exchange, o.requires_scrap,
         coalesce(sli.is_foc, false)
  from variants v
  cross join lateral website_price_offers(v.model_id, v.tkm_suffix_code, (now() at time zone 'Asia/Kolkata')::date) o
  join scheme_line_items sli on sli.id = o.id
  where v.id = p_variant_id and current_employee_id() is not null
  order by o.amount desc, o.label;
$$;

-- ---------------------------------------------------------------------------------------------------
-- The pending approval a stage just raised, and its requester and note.
create or replace function quote_tag_latest_approval(p_quote_id uuid, p_requester uuid, p_note text)
returns uuid
language sql
security definer
set search_path = public
as $$
  update approvals a set requested_by_employee_id = coalesce(p_requester, a.requested_by_employee_id),
         request_note = coalesce(nullif(btrim(p_note), ''), a.request_note)
  where a.id = (select v.approval_id from quote_versions v where v.quote_id = p_quote_id
                order by v.version_no desc limit 1)
    and a.status = 'pending'
  returning a.id;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 3. One request for schemes and dealer discount.
create or replace function request_quote_approval(p_quote_id uuid, p_scheme_line_item_ids uuid[] default null,
                                                  p_dealer_discount numeric default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  q quotes%rowtype;
  v_schemes uuid[] := coalesce(p_scheme_line_item_ids, '{}');
  v_discount numeric := greatest(coalesce(p_dealer_discount, 0), 0);
  v_res jsonb := '{}';
  v_state text;
begin
  select * into q from quotes where id = p_quote_id;
  if q.id is null or not can_access_employee_data(current_employee_id(), q.employee_id) then
    raise exception 'Quote not found';
  end if;
  if q.current_stage = 'final' then
    raise exception 'This quote is final; start a new quote to change it';
  end if;
  v_state := quote_stage_state(q.id);

  -- Schemes first, when chosen and not already the approved / pending selection.
  if cardinality(v_schemes) > 0
     and (q.current_stage = 'basic'
          or (select array_agg(x order by x) from unnest(v_schemes) x)
             is distinct from (select array_agg(x order by x) from unnest(q.selected_scheme_line_item_ids) x)
          or (q.current_stage = 'with_schemes' and v_state = 'rejected')) then
    if q.current_stage = 'with_dealer_discount' then
      raise exception 'The dealer discount stage has started; start a new quote to change the schemes';
    end if;
    v_res := submit_quote_stage(q.id, 'with_schemes', v_schemes, null);
    perform quote_tag_latest_approval(q.id, null, p_note);
    update quotes set planned_dealer_discount = v_discount where id = q.id;
    if coalesce((v_res->>'approval_required')::boolean, false) or v_discount = 0 then
      return v_res || jsonb_build_object('planned_dealer_discount', v_discount);
    end if;
  end if;

  if v_discount > 0 then
    v_res := submit_quote_stage(q.id, 'with_dealer_discount', null, v_discount);
    perform quote_tag_latest_approval(q.id, null, p_note);
    update quotes set planned_dealer_discount = 0 where id = q.id;
    return v_res || jsonb_build_object('planned_dealer_discount', 0);
  end if;

  if cardinality(v_schemes) = 0 then
    raise exception 'Choose a scheme or enter a dealer discount to ask for approval';
  end if;
  return v_res || jsonb_build_object('planned_dealer_discount', 0);
end;
$$;

-- When the schemes are approved, the planned dealer discount goes on by itself, asked by the consultant.
create or replace function approvals_chain_dealer_discount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  q quotes%rowtype;
  v_note text;
begin
  if NEW.stage <> 'with_schemes' or NEW.status <> 'approved' or OLD.status <> 'pending' or NEW.quote_id is null then
    return NEW;
  end if;
  select * into q from quotes where id = NEW.quote_id;
  if q.id is null or q.current_stage <> 'with_schemes' or q.planned_dealer_discount <= 0 then
    return NEW;
  end if;
  v_note := NEW.request_note;
  perform submit_quote_stage(q.id, 'with_dealer_discount', null, q.planned_dealer_discount);
  perform quote_tag_latest_approval(q.id, coalesce(NEW.requested_by_employee_id, q.employee_id), v_note);
  update quotes set planned_dealer_discount = 0 where id = q.id;
  return NEW;
end;
$$;

drop trigger if exists approvals_chain_dealer_discount on approvals;
create trigger approvals_chain_dealer_discount
after update of status on approvals
for each row execute function approvals_chain_dealer_discount();

-- ---------------------------------------------------------------------------------------------------
-- Whether the caller may decide this approval (the rules of decide_approval).
create or replace function can_decide_approval(p_approval_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select a.status = 'pending'
       and a.requested_by_employee_id is distinct from current_employee_id()
       and current_employee_role_rank() is not null
       and current_employee_role_rank() <= r.rank
       and can_access_employee_data(current_employee_id(), a.requested_by_employee_id)
    from approvals a join roles r on r.id = a.required_role_id
    where a.id = p_approval_id), false);
$$;

-- 4. Counter: approve a smaller dealer discount than asked.
create or replace function counter_approval(p_approval_id uuid, p_amount numeric, p_comment text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a approvals%rowtype;
  q quotes%rowtype;
  v_version uuid;
begin
  select * into a from approvals where id = p_approval_id for update;
  if a.id is null or current_employee_id() is null then
    raise exception 'Approval not found';
  end if;
  if a.status <> 'pending' then
    raise exception 'This request was already %', a.status;
  end if;
  if not can_decide_approval(a.id) then
    raise exception 'This request needs a % or above in the requester''s line', (select name from roles where id = a.required_role_id);
  end if;
  if a.stage is distinct from 'with_dealer_discount' or a.quote_id is null then
    raise exception 'Only a dealer discount can be countered';
  end if;
  if coalesce(p_amount, 0) <= 0 or p_amount >= coalesce(a.requested_discount_amount, 0) then
    raise exception 'The counter must be more than 0 and less than the ₹% asked', round(coalesce(a.requested_discount_amount, 0));
  end if;

  select * into q from quotes where id = a.quote_id for update;
  if q.current_stage <> 'with_dealer_discount' then
    raise exception 'This quote has moved on';
  end if;
  perform set_config('rt.quote_stage_rpc', 'on', true);
  update quotes set dealer_discount = p_amount where id = q.id;
  perform set_config('rt.quote_stage_rpc', 'off', true);
  select * into q from quotes where id = a.quote_id;
  if coalesce((q.priced_snapshot->>'margin_floor_breached')::boolean, false) and current_employee_role_rank() > 1 then
    raise exception 'At ₹% the discounts are still below the margin floor; only the Business Head can approve', round(p_amount);
  end if;

  v_version := snapshot_quote_version(q.id);
  update quote_versions set approval_id = a.id where id = v_version;
  update approvals
  set status = 'approved', approver_employee_id = current_employee_id(), counter_amount = p_amount,
      quote_version_id = v_version, decided_at = now(),
      comment = coalesce(nullif(btrim(p_comment), ''), 'Approved at ₹' || to_char(round(p_amount), 'FM99,99,99,999'))
  where id = a.id;
  return jsonb_build_object('total_amount', q.total_amount, 'dealer_discount', p_amount);
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 5. Pending requests the caller may decide, with the deal.
create or replace function approval_inbox()
returns table (approval_id uuid, created_at timestamptz, stage text, required_role text, requested_amount numeric,
               request_note text, quote_id uuid, customer_name text, customer_mobile text, consultant text,
               outlet text, car text, colour text, quantity integer, total_amount numeric, ex_showroom numeric,
               dealer_margin numeric, margin_available numeric, margin_used numeric, margin_floor_breached boolean,
               coupon_cap numeric, coupon_amount numeric, scheme_amount numeric, schemes jsonb, exchange_interest boolean,
               previous_total numeric)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.created_at, a.stage, r.name, a.requested_discount_amount, a.request_note,
         q.id, q.customer_name, coalesce(q.customer_mobile, q.customer_phone), e.name, o.name,
         trim(coalesce(m.name, '') || ' ' || v.name), c.name, q.quantity,
         coalesce(qv.total_amount, q.total_amount),
         (s->>'ex_showroom_price')::numeric,
         coalesce(qv.dealer_margin, (s->>'dealer_margin')::numeric),
         (s->>'margin_available')::numeric, (s->>'margin_used')::numeric,
         coalesce((s->>'margin_floor_breached')::boolean, false),
         (s->>'coupon_cap')::numeric, (s->>'coupon_amount')::numeric,
         (s->>'scheme_discount_customer_facing')::numeric,
         coalesce((select jsonb_agg(jsonb_build_object('label', li->>'label', 'amount', (li->>'amount')::numeric, 'free', li->>'type' = 'foc_item'))
                   from jsonb_array_elements(s->'line_items') li where li->>'type' in ('scheme_discount', 'foc_item')), '[]'),
         q.exchange_interest,
         (select pv.total_amount from quote_versions pv where pv.quote_id = q.id and pv.version_no < qv.version_no
          order by pv.version_no desc limit 1)
  from approvals a
  join roles r on r.id = a.required_role_id
  join quotes q on q.id = a.quote_id
  left join quote_versions qv on qv.id = a.quote_version_id
  cross join lateral (select coalesce(qv.priced_snapshot, q.priced_snapshot) as s) snap
  join employees e on e.id = q.employee_id
  join outlets o on o.id = q.outlet_id
  join variants v on v.id = q.variant_id
  left join models m on m.id = v.model_id
  join colors c on c.id = q.color_id
  where a.status = 'pending' and can_decide_approval(a.id)
  order by a.created_at;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 6. Quotes with who they wait on.
create or replace function quote_list(p_search text default null, p_limit integer default 300)
returns table (quote_id uuid, created_at timestamptz, customer_name text, customer_mobile text, consultant text,
               employee_id uuid, outlet text, car text, colour text, stage text, stage_state text,
               total_amount numeric, quantity integer, bookings integer, billed boolean, enquiry_id uuid,
               pending_approval_id uuid, waiting_on text, waiting_since timestamptz, requested_amount numeric,
               can_decide boolean, planned_dealer_discount numeric, last_comment text, status text)
language sql
stable
security definer
set search_path = public
as $$
  select q.id, q.created_at, q.customer_name, coalesce(q.customer_mobile, q.customer_phone), e.name, q.employee_id,
         o.name, trim(coalesce(m.name, '') || ' ' || v.name), c.name, q.current_stage, quote_stage_state(q.id),
         q.total_amount, q.quantity,
         (select count(*)::int from bookings b where b.quote_id = q.id and b.status <> 'cancelled'),
         quote_is_billed(q.id), q.enquiry_id,
         a.id, r.name, a.created_at, a.requested_discount_amount, coalesce(can_decide_approval(a.id), false),
         q.planned_dealer_discount,
         (select la.comment from approvals la where la.quote_id = q.id and la.status <> 'pending' and la.comment is not null
          order by la.decided_at desc nulls last limit 1),
         q.status
  from quotes q
  join employees e on e.id = q.employee_id
  join outlets o on o.id = q.outlet_id
  join variants v on v.id = q.variant_id
  left join models m on m.id = v.model_id
  join colors c on c.id = q.color_id
  left join approvals a on a.quote_id = q.id and a.status = 'pending'
  left join roles r on r.id = a.required_role_id
  where can_access_employee_data(current_employee_id(), q.employee_id)
    and (p_search is null or p_search = ''
         or q.customer_name ilike '%' || p_search || '%'
         or coalesce(q.customer_mobile, q.customer_phone, '') like '%' || p_search || '%')
  order by coalesce(a.created_at, q.updated_at, q.created_at) desc
  limit p_limit;
$$;

-- ---------------------------------------------------------------------------------------------------
-- 7. What the customer sees through the share link: no margins, no internal notes.
create or replace function shared_quote(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'customer_name', q.customer_name,
    'model', m.name, 'variant', v.name, 'colour', c.name, 'quantity', q.quantity,
    'stage', q.current_stage,
    'outlet', o.name, 'outlet_address', o.address,
    'consultant', e.name, 'consultant_phone', e.phone,
    'priced_as_of', q.priced_as_of,
    'valid_until', least(((coalesce(q.priced_as_of, q.created_at) at time zone 'Asia/Kolkata')::date + 7),
                         coalesce((select min(s.valid_to) from scheme_line_items sli join schemes s on s.id = sli.scheme_id
                                   where sli.id = any(q.selected_scheme_line_item_ids)), 'infinity'::date)),
    'total_amount', q.total_amount,
    'ex_showroom', (q.priced_snapshot->>'ex_showroom_price')::numeric + coalesce((q.priced_snapshot->>'color_extra_cost')::numeric, 0),
    'savings', coalesce((q.priced_snapshot->>'scheme_discount_customer_facing')::numeric, 0)
               + coalesce((q.priced_snapshot->>'foc_amount')::numeric, 0)
               + coalesce((q.priced_snapshot->>'dealer_discount')::numeric, 0),
    'line_items', coalesce((select jsonb_agg(jsonb_build_object('type', li->>'type', 'label', li->>'label',
                                                                'amount', case when li->>'type' = 'foc_item' then null else (li->>'amount')::numeric end)
                                             order by ord)
                            from jsonb_array_elements(q.priced_snapshot->'line_items') with ordinality t(li, ord)
                            where li->>'type' <> 'foc'), '[]'))
  from quotes q
  join variants v on v.id = q.variant_id
  left join models m on m.id = v.model_id
  join colors c on c.id = q.color_id
  join outlets o on o.id = q.outlet_id
  join employees e on e.id = q.employee_id
  where q.share_token = p_token and q.status is distinct from 'expired';
$$;

-- ---------------------------------------------------------------------------------------------------
revoke execute on function quote_scheme_options(uuid) from public, anon;
grant execute on function quote_scheme_options(uuid) to authenticated;
revoke execute on function quote_tag_latest_approval(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function approvals_chain_dealer_discount() from public, anon, authenticated;
revoke execute on function request_quote_approval(uuid, uuid[], numeric, text) from public, anon;
grant execute on function request_quote_approval(uuid, uuid[], numeric, text) to authenticated;
revoke execute on function can_decide_approval(uuid) from public, anon;
grant execute on function can_decide_approval(uuid) to authenticated;
revoke execute on function counter_approval(uuid, numeric, text) from public, anon;
grant execute on function counter_approval(uuid, numeric, text) to authenticated;
revoke execute on function approval_inbox() from public, anon;
grant execute on function approval_inbox() to authenticated;
revoke execute on function quote_list(text, integer) from public, anon;
grant execute on function quote_list(text, integer) to authenticated;
revoke execute on function shared_quote(uuid) from public;
grant execute on function shared_quote(uuid) to anon, authenticated;
