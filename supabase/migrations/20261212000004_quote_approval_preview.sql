-- Brief 05: who will have to approve what the consultant is choosing, before it is saved, so the quote
-- builder can say "This discount needs Outlet Head approval" next to the field. The same rules as
-- submit_quote_stage: approval_rules by stage and amount, and the Business Head below the margin floor.
create or replace function quote_approval_preview(p_outlet_id uuid, p_scheme_amount numeric, p_dealer_discount numeric,
                                                  p_margin_floor_breached boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'schemes', case when coalesce(p_scheme_amount, 0) > 0
                    then (select name from roles where id = case when p_margin_floor_breached and coalesce(p_dealer_discount, 0) = 0
                                                                 then (select id from roles where name = 'Business Head')
                                                                 else approval_role_for(p_outlet_id, 'with_schemes', p_scheme_amount) end) end,
    'dealer_discount', case when coalesce(p_dealer_discount, 0) > 0
                            then (select name from roles where id = case when p_margin_floor_breached
                                                                         then (select id from roles where name = 'Business Head')
                                                                         else approval_role_for(p_outlet_id, 'with_dealer_discount', p_dealer_discount) end) end)
  where current_employee_id() is not null;
$$;

revoke execute on function quote_approval_preview(uuid, numeric, numeric, boolean) from public, anon;
grant execute on function quote_approval_preview(uuid, numeric, numeric, boolean) to authenticated;
