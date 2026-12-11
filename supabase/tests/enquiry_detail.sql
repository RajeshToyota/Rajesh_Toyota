-- Enquiry page (brief 03): the owner gets the enquiry, its cadence (Day 1 ticked after one call) and a
-- timeline with the creation and the call; a fellow consultant is refused; their Team Leader may work
-- it; crm_followups carries the owner's id; anon may not call it. Rolled back.
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/enquiry_detail.sql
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

create temp table t_enq (id uuid);
grant all on t_enq to authenticated;

set local role authenticated;
select pg_temp.as_user('5');
insert into t_enq select create_enquiry(jsonb_build_object(
  'mobile', '98290 66666', 'name', 'Meena Joshi', 'purpose_of_visit', 'new_purchase',
  'model_id', (select id from models where is_active limit 1), 'mode', 'Walk-in', 'temperature', 'HOT'));
select log_followup((select id from t_enq), 'call', 'interested', 'Wants the top variant', now() + interval '1 day', 'HOT');

do $$
declare r jsonb := enquiry_detail((select id from t_enq));
begin
  if r->'customer'->>'name' <> 'Meena Joshi' then raise exception 'owner: customer: %', r->'customer'; end if;
  if r->'enquiry'->>'stage' <> 'open' or r->'enquiry'->>'owner' is null then raise exception 'owner: enquiry: %', r->'enquiry'; end if;
  if r->'cadence'->0->>'done_at' is null or r->'cadence'->1->>'done_at' is not null then raise exception 'owner: cadence: %', r->'cadence'; end if;
  if not (r->>'can_work')::boolean then raise exception 'owner: should be able to work it'; end if;
  if (r->>'can_reassign')::boolean then raise exception 'owner (consultant): must not reassign'; end if;
  if not exists (select 1 from jsonb_array_elements(r->'timeline') x where x->>'kind' = 'created')
     or not exists (select 1 from jsonb_array_elements(r->'timeline') x where x->>'kind' = 'followup' and x->>'detail' like 'Wants the top variant%') then
    raise exception 'owner: timeline: %', r->'timeline';
  end if;
  if (select assigned_employee_id from crm_followups('all') where enquiry_id = (select id from t_enq)) <> '00000000-0000-0000-0003-000000000005' then
    raise exception 'crm_followups: owner id missing';
  end if;
end $$;

-- A fellow consultant may not open it.
select pg_temp.as_user('6');
do $$
begin
  perform enquiry_detail((select id from t_enq));
  raise exception 'peer: should have been refused';
exception when others then
  if sqlerrm <> 'Enquiry not found' then raise; end if;
end $$;

-- Their Team Leader may work and reassign it.
select pg_temp.as_user('4');
do $$
declare r jsonb := enquiry_detail((select id from t_enq));
begin
  if not (r->>'can_work')::boolean or not (r->>'can_reassign')::boolean then raise exception 'team leader: %', r; end if;
end $$;

reset role;
set local role anon;
do $$
begin
  perform enquiry_detail((select id from t_enq));
  raise exception 'anon: should have been refused';
exception when insufficient_privilege then null;
end $$;
reset role;

select 'TEST-OK';
rollback;
