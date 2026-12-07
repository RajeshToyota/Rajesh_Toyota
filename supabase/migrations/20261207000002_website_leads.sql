-- Public website (rajeshmotors.in): enquiries, test-drive requests, service bookings and callback
-- requests sent from the customer-facing pages land here. Visitors are not signed in, so they write
-- only through submit_website_lead() (granted to anon), which checks every field and never returns
-- data. Staff see and work the leads on CRM → Website Leads (/website-leads in the staff app).

create table website_leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('enquiry', 'test_drive', 'service', 'callback', 'exchange', 'finance')),
  name text not null check (length(name) between 2 and 100),
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  email text check (email is null or (length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  model text check (model is null or length(model) <= 100),
  outlet_id uuid references outlets(id) on delete set null,
  city text check (city is null or length(city) <= 100),
  preferred_date date,
  vehicle_reg text check (vehicle_reg is null or length(vehicle_reg) <= 20),
  message text check (message is null or length(message) <= 1000),
  page text check (page is null or length(page) <= 200),
  status text not null default 'new' check (status in ('new', 'contacted', 'converted', 'closed')),
  staff_note text,
  handled_by uuid references employees(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_website_leads_created on website_leads(created_at desc);
create index idx_website_leads_status on website_leads(status, created_at desc);
create index idx_website_leads_mobile on website_leads(mobile, kind, created_at desc);

alter table website_leads enable row level security;
-- No direct table access: staff read and update through the RPCs below.

-- Called by the public site. Returns true when stored (or when the same mobile already sent the same
-- kind of request in the last 10 minutes, so double clicks and refreshes do not make duplicates).
create or replace function submit_website_lead(
  p_kind text,
  p_name text,
  p_mobile text,
  p_email text default null,
  p_model text default null,
  p_outlet_id uuid default null,
  p_city text default null,
  p_preferred_date date default null,
  p_vehicle_reg text default null,
  p_message text default null,
  p_page text default null
)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_mobile text := right(regexp_replace(coalesce(p_mobile, ''), '\D', '', 'g'), 10);
  v_name text := nullif(btrim(p_name), '');
begin
  if p_kind not in ('enquiry', 'test_drive', 'service', 'callback', 'exchange', 'finance') then
    raise exception 'Unknown request type';
  end if;
  if v_name is null or length(v_name) < 2 then raise exception 'Please enter your name'; end if;
  if v_mobile !~ '^[6-9][0-9]{9}$' then raise exception 'Please enter a valid 10-digit mobile number'; end if;
  if p_preferred_date is not null and (p_preferred_date < current_date or p_preferred_date > current_date + 90) then
    raise exception 'Please pick a date within the next 90 days';
  end if;
  if p_outlet_id is not null and not exists (select 1 from outlets where id = p_outlet_id and is_active) then
    p_outlet_id := null;
  end if;

  if exists (select 1 from website_leads
             where mobile = v_mobile and kind = p_kind and created_at > now() - interval '10 minutes') then
    return true;
  end if;
  -- Crude flood guard for an open form: at most 200 requests in any 10 minutes in total.
  if (select count(*) from website_leads where created_at > now() - interval '10 minutes') >= 200 then
    raise exception 'We are receiving many requests right now. Please call us or try again shortly.';
  end if;

  insert into website_leads (kind, name, mobile, email, model, outlet_id, city, preferred_date, vehicle_reg, message, page)
  values (
    p_kind, left(v_name, 100), v_mobile,
    nullif(lower(btrim(p_email)), ''), left(nullif(btrim(p_model), ''), 100), p_outlet_id,
    left(nullif(btrim(p_city), ''), 100), p_preferred_date,
    left(upper(nullif(regexp_replace(coalesce(p_vehicle_reg, ''), '\s', '', 'g'), '')), 20),
    left(nullif(btrim(p_message), ''), 1000), left(nullif(btrim(p_page), ''), 200)
  );
  return true;
end;
$$;

-- Showrooms for the public site's location list and outlet pickers: only public fields.
create or replace function public_outlets()
returns table (id uuid, name text, city text, state text, address text)
language sql
stable
security definer
set search_path = public
as $$
  select o.id, o.name, initcap(o.city), initcap(o.state), o.address
  from outlets o
  where o.is_active
  order by o.name;
$$;

-- Staff list.
create or replace function website_leads_list(p_status text default null, p_kind text default null)
returns table (
  id uuid, kind text, name text, mobile text, email text, model text, outlet text, city text,
  preferred_date date, vehicle_reg text, message text, page text, status text, staff_note text,
  handled_by text, handled_at timestamptz, created_at timestamptz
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
           e.name, l.handled_at, l.created_at
    from website_leads l
    left join outlets o on o.id = l.outlet_id
    left join employees e on e.id = l.handled_by
    where (p_status is null or l.status = p_status)
      and (p_kind is null or l.kind = p_kind)
    order by l.created_at desc
    limit 500;
end;
$$;

create or replace function website_lead_update(p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if not has_right('website_leads', 'edit') then raise exception 'Not allowed'; end if;
  if p_status not in ('new', 'contacted', 'converted', 'closed') then raise exception 'Unknown status'; end if;
  update website_leads
     set status = p_status,
         staff_note = coalesce(nullif(btrim(p_note), ''), staff_note),
         handled_by = (select id from employees where auth_user_id = auth.uid() and is_active limit 1),
         handled_at = now()
   where id = p_id;
  if not found then raise exception 'Lead not found'; end if;
end;
$$;

revoke execute on function submit_website_lead(text, text, text, text, text, uuid, text, date, text, text, text) from public;
grant execute on function submit_website_lead(text, text, text, text, text, uuid, text, date, text, text, text) to anon, authenticated;
revoke execute on function public_outlets() from public;
grant execute on function public_outlets() to anon, authenticated;
revoke execute on function website_leads_list(text, text) from public, anon;
grant execute on function website_leads_list(text, text) to authenticated;
revoke execute on function website_lead_update(uuid, text, text) from public, anon;
grant execute on function website_lead_update(uuid, text, text) to authenticated;

insert into app_modules (key, group_key, label, path, sort_order, in_menu) values
  ('website_leads', 'crm', 'Website Leads', '/website-leads', 5, true)
on conflict (key) do nothing;

select seed_role_rights(r, m, x) from (values
  ('Outlet Head', 'website_leads', array['view', 'edit']),
  ('Head Customer Relations', 'website_leads', array['view', 'edit']),
  ('Team Leader', 'website_leads', array['view', 'edit'])
) v(r, m, x);
