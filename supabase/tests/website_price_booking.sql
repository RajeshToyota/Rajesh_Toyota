-- Website on-road price and online booking (rajeshmotors.in):
--   - no price without a mobile number: the catalogue and the quote need the session token
--   - the quote is calculate_price's, with no dealer discount, coupon or MR, and never shows margins
--   - offers follow what the customer qualifies for; one per exclusive group; non-customer-facing lines never apply
--   - the last quote is kept on the lead; the same mobile reuses its lead
--   - booking amount by ex-showroom slab (5,100 / 11,000 / 1,00,000)
--   - only the service role (edge function) books; a paid booking raises a 'booking' lead once, at the right amount
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/website_price_booking.sql
begin;

grant usage on schema public to anon, authenticated, service_role;

insert into auth.users (id) values ('a0000000-0000-0000-0000-000000000004') on conflict do nothing;
update employees set auth_user_id = 'a0000000-0000-0000-0000-000000000004'
where id = '00000000-0000-0000-0003-000000000004';

-- The seeded Innova Crysta scheme (Sales Discount 15000 + 10000, Exchange Bonus 20000 and Loyalty
-- Bonus 10000 in one exclusive group, TFS Subvention dealer-only), made current.
update schemes set valid_from = current_date - 1, valid_to = current_date + 30
where name = 'Innova Crysta Festive Scheme - Sept 2026';
update scheme_line_items set scheme_master_code = 'loyalty' where line_type = 'Loyalty Bonus';

create temp table t (k text primary key, v text);
grant all on t to anon, authenticated, service_role;

create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when others then
    if sqlerrm not like '%' || msg || '%' then raise exception 'expected "%" but got "%"', msg, sqlerrm; end if;
    return;
  end;
  raise exception 'expected error "%" from: %', msg, sql;
end $$;

-- ===== Anonymous visitor =====
set local role anon;

select pg_temp.expect_error($$select website_price_start('Ravi', '12345')$$, 'mobile');
select pg_temp.expect_error($$select website_price_catalogue(gen_random_uuid(), 'Innova Crysta')$$, 'session has expired');

insert into t values ('token', website_price_start('Ravi Kumar', '+91 98290 12345', 'Innova Crysta', null, null, '/cars/innova-crysta'));
insert into t select 'cat', website_price_catalogue((select v::uuid from t where k = 'token'), 'innova crysta')::text;

do $$
declare
  c jsonb := (select v::jsonb from t where k = 'cat');
  v jsonb := c->'variants'->0;
begin
  if jsonb_array_length(c->'variants') = 0 then raise exception 'no variants'; end if;
  if jsonb_array_length(v->'colours') = 0 then raise exception 'no colours'; end if;
  if (v->>'booking_amount')::numeric <> 5100 then raise exception 'booking amount %', v->>'booking_amount'; end if;
  if (select count(*) from jsonb_array_elements(v->'offers')) <> 3 then raise exception 'expected 3 customer offers, got %', v->'offers'; end if;
  if (v->'offers')::text like '%TFS%' then raise exception 'dealer-only line shown'; end if;
  if c::text ~* 'margin|purchase' then raise exception 'catalogue leaks margin'; end if;
  insert into t values ('variant', v->>'id'), ('colour', v->'colours'->0->>'id');
end $$;

-- No offers asked for: only the unconditional Sales Discount.
insert into t select 'q1', website_price_quote((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour'),
                     'dealer_discount', 50000, 'coupon_amount', 10000))::text;
-- Exchange and existing owner: Exchange Bonus wins its group over Loyalty Bonus.
insert into t select 'q2', website_price_quote((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour'),
                     'exchange', true, 'loyalty', true, 'insurance_option', 'none'))::text;

do $$
declare
  q1 jsonb := (select v::jsonb from t where k = 'q1');
  q2 jsonb := (select v::jsonb from t where k = 'q2');
begin
  if (q1->>'savings')::numeric <> 25000 then raise exception 'q1 savings %', q1->>'savings'; end if;
  if q1::text ~* 'margin|dealer_discount|coupon' then raise exception 'quote leaks: %', q1; end if;
  if (q2->>'savings')::numeric <> 45000 then raise exception 'q2 savings %', q2->>'savings'; end if;
  if (q2->'offers')::text like '%Loyalty%' then raise exception 'two offers from one exclusive group'; end if;
  if exists (select 1 from jsonb_array_elements(q2->'line_items') li where li->>'type' = 'insurance') then
    raise exception 'insurance shown when the customer chose none';
  end if;
  if (q1->>'total')::numeric <= (q1->>'ex_showroom')::numeric then raise exception 'on-road below ex-showroom'; end if;
  if (q1->>'booking_amount')::numeric <> 5100 then raise exception 'quote booking amount %', q1->>'booking_amount'; end if;
end $$;

select pg_temp.expect_error($$select website_price_quote((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', gen_random_uuid()))$$, 'colour is not available');
select pg_temp.expect_error($$select website_price_quote((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour'),
                     'insurance_option', 'platinum'))$$, 'insurance option');

-- Existing Toyota owner only: Loyalty Bonus.
do $$ begin
  if (website_price_quote((select v::uuid from t where k = 'token'),
        jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour'),
                           'loyalty', true))->>'savings')::numeric <> 35000 then
    raise exception 'loyalty offer not applied';
  end if;
end $$;

-- The same mobile again: a new token, the same lead.
select website_price_start('Ravi K', '9829012345', 'Innova Crysta');

do $$ begin
  begin perform 1 from website_leads; raise exception 'anon read leads';
  exception when insufficient_privilege then null; end;
  begin perform 1 from website_bookings; raise exception 'anon read bookings';
  exception when insufficient_privilege then null; end;
  begin perform website_price_compute('{}'); raise exception 'anon priced without a session';
  exception when insufficient_privilege then null; end;
  begin perform website_booking_start(gen_random_uuid(), '{}'); raise exception 'anon booked';
  exception when insufficient_privilege then null; end;
  begin perform website_booking_paid('x', 'y', 1); raise exception 'anon marked paid';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- calculate_price itself agrees with the website's total for the same choices.
do $$
declare
  q1 jsonb := (select v::jsonb from t where k = 'q1');
  direct jsonb;
begin
  if (select count(*) from website_leads where kind = 'price') <> 1 then raise exception 'lead not reused'; end if;
  if (select quote->>'savings' from website_leads where kind = 'price') <> '35000' then raise exception 'last quote not kept'; end if;
  direct := calculate_price(jsonb_build_object(
    'variant_id', q1->>'variant_id', 'color_id', q1->>'color_id', 'state', 'Rajasthan', 'insurance_option', q1->>'insurance_option',
    'selected_scheme_line_item_ids', (select jsonb_agg(sli.id) from scheme_line_items sli where sli.line_type = 'Sales Discount')));
  if (direct->>'total_amount')::numeric <> (q1->>'total')::numeric then
    raise exception 'website total % <> calculate_price %', q1->>'total', direct->>'total_amount';
  end if;
end $$;

-- Booking amount slabs on ex-showroom: up to 25 lakh 5,100; up to 50 lakh 11,000; above 1,00,000.
do $$ begin
  if website_booking_amount_for(2500000) <> 5100 or website_booking_amount_for(2500001) <> 11000
     or website_booking_amount_for(5000000) <> 11000 or website_booking_amount_for(5000001) <> 100000 then
    raise exception 'booking slabs wrong';
  end if;
end $$;

-- ===== Edge function (service role) =====
insert into t select 'outlet', id::text from outlets where is_active order by name limit 1;
set local role service_role;

select pg_temp.expect_error($$select website_booking_start((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour')))$$, 'showroom');

insert into t select 'b', website_booking_start((select v::uuid from t where k = 'token'),
  jsonb_build_object('variant_id', (select v from t where k = 'variant'), 'color_id', (select v from t where k = 'colour'), 'exchange', true),
  (select v::uuid from t where k = 'outlet'), 'ravi@example.com')::text;
select website_booking_set_order(((select v::jsonb from t where k = 'b')->>'id')::uuid, 'order_TEST1');

select pg_temp.expect_error($$select website_booking_paid('order_TEST1', 'pay_TEST1', 100)$$, 'does not match');
select website_booking_paid('order_TEST1', 'pay_TEST1', 510000);
select website_booking_paid('order_TEST1', 'pay_TEST1', 510000);
reset role;

do $$
declare b jsonb := (select v::jsonb from t where k = 'b');
begin
  if (b->>'amount')::numeric <> 5100 or b->>'ref' not like 'RTW%' then raise exception 'booking start %', b; end if;
  if (select count(*) from website_leads where kind = 'booking') <> 1 then raise exception 'expected one booking lead'; end if;
  if (select status from website_bookings) <> 'paid' then raise exception 'not paid'; end if;
end $$;

-- Team Leader sees the quote and the payment on Website Leads.
set local role authenticated;
select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-000000000004', true);
do $$ begin
  if (select booking->>'payment_id' from website_leads_list(null, 'booking')) <> 'pay_TEST1' then raise exception 'payment not listed'; end if;
  if (select (quote->>'total')::numeric from website_leads_list(null, 'price')) is null then raise exception 'quote not listed'; end if;
end $$;
reset role;

rollback;
