-- Lead capture (docs/ui-briefs/02-lead-capture.md): before staff create an enquiry or log a walk-in,
-- they type the mobile number and see whether we already know the customer: their name, every open
-- enquiry (with its consultant and branch, even one the caller may not open) and how many live
-- bookings they have. That stops duplicate enquiries across consultants and branches.
--
-- Only names and counts leave the database: no other customer details. `mine` says whether the caller
-- may open the enquiry (the same hierarchy rule as RLS).

create or replace function lookup_customer_by_mobile(p_mobile text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me uuid := current_employee_id();
  v_mobile text := normalize_mobile(p_mobile);
  v_customer customers%rowtype;
begin
  if v_me is null then
    raise exception 'Not signed in as an employee';
  end if;
  if not (has_right('enquiries_new', 'view') or has_right('enquiries', 'view')
          or has_right('reception', 'view') or has_right('website_leads', 'view')) then
    raise exception 'You cannot look up customers';
  end if;
  if v_mobile is null then
    return jsonb_build_object('mobile', null, 'customer', null, 'open_enquiries', '[]'::jsonb, 'bookings', 0);
  end if;

  select * into v_customer from customers where mobile = v_mobile;

  return jsonb_build_object(
    'mobile', v_mobile,
    'customer', case when v_customer.id is null then null else jsonb_build_object('name', v_customer.name) end,
    'open_enquiries', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', e.id,
               'stage', e.stage,
               'created_at', e.created_at,
               'model', m.name,
               'owner', emp.name,
               'owner_id', e.assigned_employee_id,
               'branch', o.name,
               'mine', can_access_employee_data(v_me, e.assigned_employee_id))
             order by e.created_at desc)
      from enquiries e
      left join employees emp on emp.id = e.assigned_employee_id
      left join outlets o on o.id = e.outlet_id
      left join models m on m.id = e.model_id
      where e.customer_id = v_customer.id and e.stage in ('open', 'quoted')), '[]'::jsonb),
    'bookings', (select count(*) from bookings b where b.customer_id = v_customer.id and b.status <> 'cancelled' and v_customer.id is not null)
  );
end;
$$;

revoke execute on function lookup_customer_by_mobile(text) from public, anon;
grant execute on function lookup_customer_by_mobile(text) to authenticated;
