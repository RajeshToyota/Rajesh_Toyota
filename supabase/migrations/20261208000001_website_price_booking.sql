-- Website on-road price and online booking (rajeshmotors.in), as on techwheels.in.
--
-- The customer gives a name and mobile number first (no OTP, as on Techwheels); that creates (or
-- reuses) a 'price' lead and returns a price session token. With the token the site can read the
-- model's variants, colours and current offers, and get an on-road price. The price always comes
-- from calculate_price() on the server, with dealer discount, coupon and MR discount forced to
-- zero and only customer-facing offers applied, chosen by the server from what the customer says
-- they are eligible for (exchange, scrap certificate, corporate, existing Toyota owner). Margins
-- never leave the database. The last price the customer saw is kept on the lead for sales.
--
-- Online booking: the website-booking edge function (service role) prices the car again, stores a
-- website_bookings row, opens a Razorpay order for the booking amount (pricing_config
-- 'website_booking_amount') and, once Razorpay's signature checks out, marks it paid. A paid
-- booking appears on CRM → Website Leads as a new 'booking' lead with the payment and the quote.

-- 1. Leads: two more request types, and the quote the customer saw ------------------------------

alter table website_leads drop constraint website_leads_kind_check;
alter table website_leads add constraint website_leads_kind_check
  check (kind in ('enquiry', 'test_drive', 'service', 'callback', 'exchange', 'finance', 'price', 'booking'));
alter table website_leads
  add column quote jsonb check (quote is null or jsonb_typeof(quote) = 'object'),
  add column quote_at timestamptz;

create table website_price_sessions (
  token uuid primary key default gen_random_uuid(),
  lead_id uuid not null references website_leads(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days'
);
create index idx_website_price_sessions_lead on website_price_sessions(lead_id);
alter table website_price_sessions enable row level security;
-- No policies: reached only through the functions below.

create sequence website_booking_ref_seq;

create table website_bookings (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('RTW' || lpad(nextval('website_booking_ref_seq')::text, 6, '0')),
  price_lead_id uuid references website_leads(id) on delete set null,
  booking_lead_id uuid references website_leads(id) on delete set null,
  name text not null,
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  email text,
  outlet_id uuid references outlets(id) on delete set null,
  variant_id uuid not null references variants(id),
  color_id uuid not null references colors(id),
  selections jsonb not null,
  quote jsonb not null,
  on_road_total numeric not null,
  amount numeric not null check (amount > 0),
  status text not null default 'created' check (status in ('created', 'paid')),
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_website_bookings_price_lead on website_bookings(price_lead_id, created_at desc);
create index idx_website_bookings_booking_lead on website_bookings(booking_lead_id);
alter table website_bookings enable row level security;
-- No policies: the edge function writes with the service role; staff read through website_leads_list.

insert into pricing_config (key, value, note) values
  ('website_booking_amount', 21000, 'Booking amount paid online on rajeshmotors.in (₹)')
on conflict (key) do nothing;

-- 2. Session ----------------------------------------------------------------------------------

create or replace function website_price_lead(p_token uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select lead_id from website_price_sessions where token = p_token and expires_at > now();
$$;

-- Called by the public site before any price is shown. Returns the price session token.
create or replace function website_price_start(
  p_name text,
  p_mobile text,
  p_model text default null,
  p_outlet_id uuid default null,
  p_email text default null,
  p_page text default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_mobile text := right(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g'), 10);
  v_name text := left(nullif(btrim(p_name), ''), 100);
  v_email text := nullif(lower(btrim(p_email)), '');
  v_lead uuid;
  v_token uuid;
begin
  if v_name is null or length(v_name) < 2 then raise exception 'Please enter your name'; end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a valid 10-digit mobile number'; end if;
  if v_email is not null and (length(v_email) > 200 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Please enter a valid email address';
  end if;
  if p_outlet_id is not null and not exists (select 1 from outlets where id = p_outlet_id and is_active) then
    p_outlet_id := null;
  end if;

  -- The same mobile asking again within a day is the same lead.
  select id into v_lead from website_leads
  where mobile = v_mobile and kind = 'price' and created_at > now() - interval '1 day'
  order by created_at desc limit 1;

  if v_lead is null then
    if (select count(*) from website_leads where created_at > now() - interval '10 minutes') >= 200 then
      raise exception 'We are receiving many requests right now. Please call us or try again shortly.';
    end if;
    insert into website_leads (kind, name, mobile, email, model, outlet_id, page)
    values ('price', v_name, v_mobile, v_email, left(nullif(btrim(p_model), ''), 100), p_outlet_id, left(nullif(btrim(p_page), ''), 200))
    returning id into v_lead;
  else
    if (select count(*) from website_price_sessions where lead_id = v_lead and created_at > now() - interval '1 hour') >= 20 then
      raise exception 'Too many attempts. Please try again later or call us.';
    end if;
    update website_leads
       set name = v_name,
           email = coalesce(v_email, email),
           model = coalesce(left(nullif(btrim(p_model), ''), 100), model),
           outlet_id = coalesce(p_outlet_id, outlet_id)
     where id = v_lead;
  end if;

  insert into website_price_sessions (lead_id) values (v_lead) returning token into v_token;
  return v_token;
end;
$$;

-- 3. Catalogue: the model's variants, colours, insurance options and offers ----------------------

-- Variants a customer can price: active sales variants of an active model, with a current private
-- price-list row for Rajasthan and at least one colour.
create or replace function website_price_variants(p_model_id uuid, p_as_of date)
returns table (variant_id uuid, model_id uuid, suffix text, name text, fuel text, transmission text,
               ex_showroom numeric, insurance_options jsonb, ew_amount numeric, mv_tax_rate numeric)
language sql
stable
security definer
set search_path = public
as $$
  select v.id, v.model_id, v.suffix, v.name, f.name, t.name,
         p.ex_showroom_price, coalesce(p.insurance_options, '{}'::jsonb), p.ew_5th_year_amount, p.mv_tax_rate
  from variants v
  join models m on m.id = v.model_id and m.is_active
  left join fuel_types f on f.id = v.fuel_type_id
  left join transmissions t on t.id = v.transmission_id
  cross join lateral (
    select pl.ex_showroom_price, pl.insurance_options, pl.ew_5th_year_amount, pl.mv_tax_rate from price_list pl
    where pl.variant_id = v.id and pl.state = 'Rajasthan' and pl.list_type = 'private'
      and pl.effective_from <= p_as_of and (pl.effective_to is null or pl.effective_to >= p_as_of)
    order by pl.effective_from desc limit 1
  ) p
  where v.is_active and v.sales_variant_id is null
    and (p_model_id is null or v.model_id = p_model_id)
    and exists (select 1 from variant_colors vc where vc.variant_id = v.id);
$$;

-- Customer-facing offer lines active for a variant on a date.
create or replace function website_price_offers(p_model_id uuid, p_suffix text, p_as_of date)
returns table (id uuid, label text, category text, amount numeric, mutually_exclusive_group text,
               requires_exchange boolean, requires_scrap boolean)
language sql
stable
security definer
set search_path = public
as $$
  select * from (
  select distinct on (sli.id)
         sli.id, coalesce(nullif(btrim(sli.line_type), ''), sm.name, 'Offer') as label,
         -- A line with no scheme category counts as an exchange / scrappage offer when its condition
         -- says so, and as an upfront offer only when it has no exclusive group; otherwise it is left
         -- off the website until the Schemes tab gives it a category.
         coalesce(sm.category, case when sc.requires_exchange then 'exchange' when sc.requires_scrap then 'scrappage'
                                    when sc.mutually_exclusive_group is null then 'upfront' end) as category,
         sli.tkm_share + sli.dealer_share as amount,
         sc.mutually_exclusive_group, coalesce(sc.requires_exchange, false) as requires_exchange,
         coalesce(sc.requires_scrap, false) as requires_scrap
  from scheme_line_items sli
  join schemes s on s.id = sli.scheme_id
  left join scheme_master sm on sm.code = sli.scheme_master_code
  left join scheme_conditions sc on sc.scheme_line_item_id = sli.id
  where sli.is_customer_facing
    and sli.tkm_share + sli.dealer_share > 0
    and s.model_id = p_model_id
    and (s.suffix_scope_list is null or p_suffix = any(s.suffix_scope_list))
    and s.valid_from <= p_as_of and s.valid_to >= p_as_of
  order by sli.id, sc.mutually_exclusive_group nulls last
  ) x
  where x.category is not null;
$$;

-- Accessories offered on the website: the model's (or universal) active accessories marked Top or
-- Pack in Masters → Accessories.
create or replace function website_price_accessories(p_model_id uuid, p_variant_id uuid)
returns table (id uuid, name text, price numeric, is_pack boolean)
language sql
stable
security definer
set search_path = public
as $$
  select a.id, a.name, a.price, coalesce(a.is_pack, false)
  from accessories a
  where coalesce(a.is_active, true) and a.price > 0
    and (coalesce(a.is_top, false) or coalesce(a.is_pack, false))
    and (a.model_id = p_model_id or (coalesce(a.is_universal, false) and not (p_model_id = any(coalesce(a.excluded_model_ids, '{}')))))
    and (a.variant_id is null or a.variant_id = p_variant_id)
  order by coalesce(a.is_pack, false) desc, a.top_order nulls last, a.sort_order nulls last, a.name;
$$;

create or replace function website_price_catalogue(p_token uuid, p_model text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_model models%rowtype;
begin
  if website_price_lead(p_token) is null then
    raise exception 'Your price session has expired. Please enter your mobile number again.' using errcode = 'P0001', hint = 'session';
  end if;
  select * into v_model from models where lower(name) = lower(btrim(p_model)) and is_active;
  if v_model.id is null then raise exception 'Prices for this model are not available online. Please call us.'; end if;

  return jsonb_build_object(
    'model', jsonb_build_object('id', v_model.id, 'name', v_model.name),
    'as_of', v_today,
    'booking_amount', coalesce(pricing_setting('website_booking_amount'), 0),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.variant_id,
        'name', w.name,
        'fuel', w.fuel,
        'transmission', w.transmission,
        'ex_showroom', w.ex_showroom,
        'insurance_options', w.insurance_options,
        'extended_warranty', w.ew_amount,
        'special_registration', w.mv_tax_rate is not null,
        'colours', (
          select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'hex', c.hex, 'extra_cost', coalesce(vc.extra_cost, 0))
                                    order by coalesce(vc.extra_cost, 0), c.name), '[]')
          from variant_colors vc join colors c on c.id = vc.color_id where vc.variant_id = w.variant_id),
        'offers', (
          select coalesce(jsonb_agg(to_jsonb(o) order by o.amount desc), '[]')
          from website_price_offers(w.model_id, w.suffix, v_today) o),
        'accessories', (
          select coalesce(jsonb_agg(to_jsonb(a)), '[]') from website_price_accessories(w.model_id, w.variant_id) a)
      ) order by w.ex_showroom, w.name)
      from website_price_variants(v_model.id, v_today) w
    ), '[]')
  );
end;
$$;

-- 4. Pricing ------------------------------------------------------------------------------------

-- Checks the customer's choices, picks the offers, runs calculate_price and returns the customer's
-- view of the result (no margins). Not callable from outside: website_price_quote and
-- website_booking_start use it.
--   p_sel: variant_id, color_id, rto_type (NORMAL | BH | SCRAP), insurance_option (a key of the
--          price list's insurance options, or 'none'), extended_warranty, accessory_ids,
--          exchange, corporate, loyalty (booleans: what the customer says they qualify for)
create or replace function website_price_compute(p_sel jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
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
      'savings', (v_res->>'scheme_discount_customer_facing')::numeric,
      'ex_showroom', (v_res->>'ex_showroom_price')::numeric + (v_res->>'color_extra_cost')::numeric,
      'total', (v_res->>'total_amount')::numeric,
      'registration', v_rto,
      'insurance_option', v_ins
    )
  );
end;
$$;

-- The site's price call. Keeps the last price on the lead so sales see what the customer saw.
create or replace function website_price_quote(p_token uuid, p_sel jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_lead uuid := website_price_lead(p_token);
  v jsonb;
begin
  if v_lead is null then
    raise exception 'Your price session has expired. Please enter your mobile number again.' using errcode = 'P0001', hint = 'session';
  end if;
  v := website_price_compute(p_sel);
  update website_leads
     set quote = (v->'quote') || jsonb_build_object('choices', v->'customer_choices'),
         quote_at = now(),
         model = coalesce(v->'quote'->>'model', model)
   where id = v_lead;
  return (v->'quote') || jsonb_build_object('choices', v->'customer_choices');
end;
$$;

-- 5. Online booking (service role only: the website-booking edge function) -----------------------

create or replace function website_booking_start(p_token uuid, p_sel jsonb, p_outlet_id uuid default null, p_email text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_lead website_leads%rowtype;
  v jsonb;
  v_amount numeric := pricing_setting('website_booking_amount');
  v_email text := nullif(lower(btrim(p_email)), '');
  b website_bookings%rowtype;
begin
  select l.* into v_lead from website_leads l where l.id = website_price_lead(p_token);
  if v_lead.id is null then
    raise exception 'Your price session has expired. Please enter your mobile number again.' using errcode = 'P0001', hint = 'session';
  end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'Online booking is not open yet. Please call us to book.'; end if;
  if v_email is not null and (length(v_email) > 200 or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    raise exception 'Please enter a valid email address';
  end if;
  if p_outlet_id is null or not exists (select 1 from outlets where id = p_outlet_id and is_active) then
    raise exception 'Please choose the showroom you will buy from';
  end if;
  if (select count(*) from website_bookings where price_lead_id = v_lead.id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many booking attempts. Please call us to book.';
  end if;

  v := website_price_compute(p_sel);

  insert into website_bookings (price_lead_id, name, mobile, email, outlet_id, variant_id, color_id, selections, quote, on_road_total, amount)
  values (v_lead.id, v_lead.name, v_lead.mobile, coalesce(v_email, v_lead.email), p_outlet_id,
          (v->'selections'->>'variant_id')::uuid, (v->'selections'->>'color_id')::uuid,
          v->'selections', (v->'quote') || jsonb_build_object('choices', v->'customer_choices'),
          (v->'quote'->>'total')::numeric, v_amount)
  returning * into b;

  return jsonb_build_object('id', b.id, 'ref', b.ref, 'amount', b.amount, 'name', b.name, 'mobile', b.mobile,
                            'email', b.email, 'description', format('Booking: %s, %s', v->'quote'->>'variant', v->'quote'->>'colour'));
end;
$$;

create or replace function website_booking_set_order(p_id uuid, p_order_id text)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update website_bookings set razorpay_order_id = p_order_id where id = p_id and status = 'created';
$$;

-- Marks the booking paid once (repeat calls return the same reference) and raises a 'booking' lead.
create or replace function website_booking_paid(p_order_id text, p_payment_id text, p_amount_paise bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  b website_bookings%rowtype;
  v_lead uuid;
begin
  select * into b from website_bookings where razorpay_order_id = p_order_id for update;
  if b.id is null then raise exception 'Unknown order'; end if;
  if b.status = 'paid' then
    return jsonb_build_object('ref', b.ref, 'amount', b.amount, 'already', true);
  end if;
  if p_amount_paise <> round(b.amount * 100) then
    raise exception 'Paid amount % does not match the booking amount %', p_amount_paise, b.amount * 100;
  end if;

  insert into website_leads (kind, name, mobile, email, model, outlet_id, message, page, quote, quote_at)
  values ('booking', b.name, b.mobile, b.email, b.quote->>'model', b.outlet_id,
          left(format('Booked online, ref %s: ₹%s paid (Razorpay %s). %s, %s. On-road ₹%s.',
                      b.ref, to_char(b.amount, 'FM99,99,99,999'), p_payment_id, b.quote->>'variant', b.quote->>'colour',
                      to_char(b.on_road_total, 'FM99,99,99,999')), 1000),
          '/book', b.quote, b.created_at)
  returning id into v_lead;

  update website_bookings
     set status = 'paid', razorpay_payment_id = p_payment_id, paid_at = now(), booking_lead_id = v_lead
   where id = b.id;
  return jsonb_build_object('ref', b.ref, 'amount', b.amount, 'already', false);
end;
$$;

-- 6. Staff list: the quote and the online payment with each lead --------------------------------

drop function website_leads_list(text, text);
create function website_leads_list(p_status text default null, p_kind text default null)
returns table (
  id uuid, kind text, name text, mobile text, email text, model text, outlet text, city text,
  preferred_date date, vehicle_reg text, message text, page text, status text, staff_note text,
  handled_by text, handled_at timestamptz, created_at timestamptz,
  quote jsonb, quote_at timestamptz, booking jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not has_right('website_leads', 'view') then raise exception 'Not allowed'; end if;
  return query
    select l.id, l.kind, l.name, l.mobile, l.email, l.model, o.name, l.city,
           l.preferred_date, l.vehicle_reg, l.message, l.page, l.status, l.staff_note,
           e.name, l.handled_at, l.created_at,
           l.quote, l.quote_at,
           (select jsonb_build_object('ref', b.ref, 'amount', b.amount, 'status', b.status, 'paid_at', b.paid_at,
                                      'payment_id', b.razorpay_payment_id, 'order_id', b.razorpay_order_id,
                                      'on_road_total', b.on_road_total)
            from website_bookings b where b.booking_lead_id = l.id limit 1)
    from website_leads l
    left join outlets o on o.id = l.outlet_id
    left join employees e on e.id = l.handled_by
    where (p_status is null or l.status = p_status)
      and (p_kind is null or l.kind = p_kind)
    order by l.created_at desc
    limit 500;
end;
$$;

-- 7. Grants ------------------------------------------------------------------------------------

revoke all on website_price_sessions, website_bookings from anon, authenticated;
revoke all on sequence website_booking_ref_seq from anon, authenticated;

revoke execute on function website_price_lead(uuid) from public, anon, authenticated;
revoke execute on function website_price_variants(uuid, date) from public, anon, authenticated;
revoke execute on function website_price_offers(uuid, text, date) from public, anon, authenticated;
revoke execute on function website_price_accessories(uuid, uuid) from public, anon, authenticated;
revoke execute on function website_price_compute(jsonb) from public, anon, authenticated;

revoke execute on function website_price_start(text, text, text, uuid, text, text) from public;
grant execute on function website_price_start(text, text, text, uuid, text, text) to anon, authenticated;
revoke execute on function website_price_catalogue(uuid, text) from public;
grant execute on function website_price_catalogue(uuid, text) to anon, authenticated;
revoke execute on function website_price_quote(uuid, jsonb) from public;
grant execute on function website_price_quote(uuid, jsonb) to anon, authenticated;

revoke execute on function website_booking_start(uuid, jsonb, uuid, text) from public, anon, authenticated;
revoke execute on function website_booking_set_order(uuid, text) from public, anon, authenticated;
revoke execute on function website_booking_paid(text, text, bigint) from public, anon, authenticated;
grant execute on function website_booking_start(uuid, jsonb, uuid, text) to service_role;
grant execute on function website_booking_set_order(uuid, text) to service_role;
grant execute on function website_booking_paid(text, text, bigint) to service_role;

revoke execute on function website_leads_list(text, text) from public, anon;
grant execute on function website_leads_list(text, text) to authenticated;
