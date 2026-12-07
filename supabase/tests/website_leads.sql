-- Website leads (public site rajeshmotors.in):
--   - an anonymous visitor can submit, but not read the table or the staff list
--   - the same mobile + request type within 10 minutes is stored once; a bad mobile or name is refused
--   - Team Leader lists and updates leads; Sales Consultant may not
-- Phase 0 seed hierarchy, rolled back:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/website_leads.sql
begin;

grant usage on schema public to anon, authenticated;

insert into auth.users (id) values
  ('a0000000-0000-0000-0000-000000000004'), ('a0000000-0000-0000-0000-000000000005')
on conflict do nothing;
update employees set auth_user_id = ('a0000000-0000-0000-0000-00000000000' || right(id::text, 1))::uuid
where id in ('00000000-0000-0000-0003-000000000004', '00000000-0000-0000-0003-000000000005');

create or replace function pg_temp.as_user(n text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'a0000000-0000-0000-0000-00000000000' || n, true);
$$;

set local role anon;
select submit_website_lead('test_drive', 'Ravi Kumar', '+91 98290 12345', null, 'Fortuner', null, 'Jaipur', current_date + 2, null, 'Weekend', '/models/fortuner');
select submit_website_lead('test_drive', 'Ravi Kumar', '09829012345');
select submit_website_lead('service', 'Ravi Kumar', '9829012345', null, 'Innova Crysta', null, null, current_date + 1, 'rj 14 ab 1234');
do $$ begin
  begin perform submit_website_lead('enquiry', 'Asha', '12345'); raise exception 'bad mobile accepted';
  exception when others then if sqlerrm not like '%mobile%' then raise; end if; end;
  begin perform submit_website_lead('enquiry', ' ', '9829012345'); raise exception 'blank name accepted';
  exception when others then if sqlerrm not like '%name%' then raise; end if; end;
  begin perform 1 from website_leads; raise exception 'anon read the table';
  exception when insufficient_privilege then null; end;
  begin perform website_leads_list(); raise exception 'anon read the list';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public_outlets()) = 0 then raise exception 'no public outlets'; end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from website_leads) <> 2 then raise exception 'expected 2 leads (dedup), got %', (select count(*) from website_leads); end if;
  if (select vehicle_reg from website_leads where kind = 'service') <> 'RJ14AB1234' then raise exception 'reg not normalised'; end if;
end $$;

set local role authenticated;
select pg_temp.as_user('5');
do $$ begin
  begin perform website_leads_list(); raise exception 'consultant listed leads';
  exception when others then if sqlerrm <> 'Not allowed' then raise; end if; end;
end $$;

select pg_temp.as_user('4');
do $$
declare v uuid;
begin
  if (select count(*) from website_leads_list()) <> 2 then raise exception 'team leader list'; end if;
  select id into v from website_leads_list('new', 'test_drive');
  perform website_lead_update(v, 'contacted', 'Called, coming Saturday');
  if (select status || '/' || handled_by from website_leads_list(null, 'test_drive')) <> 'contacted/Jaipur Team Leader' then
    raise exception 'update not recorded';
  end if;
end $$;

rollback;
