-- Website booking amount by the car's ex-showroom price (colour extra included), in place of one flat
-- amount:
--   up to ₹25 lakh       ₹5,100
--   up to ₹50 lakh       ₹11,000
--   above ₹50 lakh       ₹1,00,000
-- The limits and amounts are pricing_config rows (Masters → Pricing config). The quote carries the
-- booking amount for the car the customer chose, and website_booking_start charges exactly that.

delete from pricing_config where key = 'website_booking_amount';
insert into pricing_config (key, value, note) values
  ('website_booking_slab1_upto', 2500000, 'Website booking: ex-showroom up to this (₹) pays slab 1'),
  ('website_booking_slab1_amount', 5100, 'Website booking amount, slab 1 (₹)'),
  ('website_booking_slab2_upto', 5000000, 'Website booking: ex-showroom up to this (₹) pays slab 2'),
  ('website_booking_slab2_amount', 11000, 'Website booking amount, slab 2 (₹)'),
  ('website_booking_above_amount', 100000, 'Website booking amount above slab 2 (₹)')
on conflict (key) do update set value = excluded.value, note = excluded.note;

create or replace function website_booking_amount_for(p_ex_showroom numeric)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_ex_showroom <= pricing_setting('website_booking_slab1_upto') then pricing_setting('website_booking_slab1_amount')
    when p_ex_showroom <= pricing_setting('website_booking_slab2_upto') then pricing_setting('website_booking_slab2_amount')
    else pricing_setting('website_booking_above_amount')
  end;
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
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.variant_id,
        'name', w.name,
        'fuel', w.fuel,
        'transmission', w.transmission,
        'ex_showroom', w.ex_showroom,
        'booking_amount', website_booking_amount_for(w.ex_showroom),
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
  v := jsonb_set(v, '{quote,booking_amount}', to_jsonb(website_booking_amount_for((v->'quote'->>'ex_showroom')::numeric)));
  update website_leads
     set quote = (v->'quote') || jsonb_build_object('choices', v->'customer_choices'),
         quote_at = now(),
         model = coalesce(v->'quote'->>'model', model)
   where id = v_lead;
  return (v->'quote') || jsonb_build_object('choices', v->'customer_choices');
end;
$$;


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
  v_amount numeric;
  v_email text := nullif(lower(btrim(p_email)), '');
  b website_bookings%rowtype;
begin
  select l.* into v_lead from website_leads l where l.id = website_price_lead(p_token);
  if v_lead.id is null then
    raise exception 'Your price session has expired. Please enter your mobile number again.' using errcode = 'P0001', hint = 'session';
  end if;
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
  v_amount := website_booking_amount_for((v->'quote'->>'ex_showroom')::numeric);
  if coalesce(v_amount, 0) <= 0 then raise exception 'Online booking is not open yet. Please call us to book.'; end if;
  v := jsonb_set(v, '{quote,booking_amount}', to_jsonb(v_amount));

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


revoke execute on function website_booking_amount_for(numeric) from public, anon, authenticated;
