-- Customer lookup before a new enquiry (lead capture): a consultant sees an open enquiry held by a
-- colleague (name, consultant, branch) but `mine` is false; its owner and their Team Leader get
-- mine = true; an unknown number returns no customer; anon may not call it. Rolled back.
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/lookup_customer.sql
begin;

grant usage on schema public to authenticated, anon;
grant select, insert, update, delete on all tables in schema public to authenticated;

insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000005'), ('a0000000-0000-0000-0000-000000000006')
on conflict do nothing;
update employees set auth_user_id = ('a0000000-0000-0000-0000-00000000000' || right(id::text, 1))::uuid
where id in ('00000000-0000-0000-0003-000000000004', '00000000-0000-0000-0003-000000000005', '00000000-0000-0000-0003-000000000006');

create or replace function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000' || n, true);
$$;

set local role authenticated;
select pg_temp.as_user('5');
select create_enquiry(jsonb_build_object(
  'mobile', '98290 77777', 'name', 'Kavita Jain', 'purpose_of_visit', 'new_purchase',
  'model_id', (select id from models where is_active limit 1), 'mode', 'Walk-in'));

do $$
declare r jsonb;
begin
  -- The owner.
  r := lookup_customer_by_mobile('+91 98290-77777');
  if r->'customer'->>'name' <> 'Kavita Jain' then raise exception 'owner: customer name missing: %', r; end if;
  if jsonb_array_length(r->'open_enquiries') <> 1 or (r->'open_enquiries'->0->>'mine')::boolean is not true then
    raise exception 'owner: expected one enquiry of mine: %', r;
  end if;
  -- An unknown number.
  r := lookup_customer_by_mobile('9000000001');
  if r->'customer' <> 'null'::jsonb or jsonb_array_length(r->'open_enquiries') <> 0 then raise exception 'unknown: %', r; end if;
  -- Not a mobile number.
  r := lookup_customer_by_mobile('123');
  if r->>'mobile' is not null then raise exception 'bad number: %', r; end if;
end $$;

-- A fellow consultant: sees it, may not open it.
select pg_temp.as_user('6');
do $$
declare r jsonb := lookup_customer_by_mobile('9829077777');
begin
  if jsonb_array_length(r->'open_enquiries') <> 1 then raise exception 'peer: enquiry not shown: %', r; end if;
  if (r->'open_enquiries'->0->>'mine')::boolean then raise exception 'peer: must not be mine: %', r; end if;
  if r->'open_enquiries'->0->>'owner' is null then raise exception 'peer: owner name missing: %', r; end if;
end $$;

-- Their Team Leader may open it.
select pg_temp.as_user('4');
do $$
begin
  if not (lookup_customer_by_mobile('9829077777')->'open_enquiries'->0->>'mine')::boolean then
    raise exception 'team leader: should be able to open the enquiry';
  end if;
end $$;

-- Anon may not call it.
reset role;
set local role anon;
do $$ begin
  begin perform lookup_customer_by_mobile('9829077777'); raise exception 'anon called lookup';
  exception when insufficient_privilege then null; end;
end $$;

rollback;
