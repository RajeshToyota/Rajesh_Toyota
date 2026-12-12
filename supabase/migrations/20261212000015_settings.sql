-- Brief 16: settings, pricing rules and access.
--
-- 1. master_change_log: every insert, update and delete on a master table, with who and when. An
--    update keeps only the columns that changed ({column: [before, after]}); a delete keeps the whole
--    row, so it can be put back. Written only by the trigger.
-- 2. settings_last_changes(): the latest change per master table (and for access and the reporting
--    line), for the Settings home. master_changes(): one table's or one row's history.
-- 3. publish_price_list(): a new TKM price list in one transaction, from one effective date: each
--    changed price closes the one in force the day before; unchanged prices are left alone; prices
--    for suffixes no longer in the list can be closed too.
-- 4. save_scheme_month(): a month's scheme letter in one transaction (save_scheme_revision for each
--    scheme, and stop the ones the letter drops).

create table if not exists master_change_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  changes jsonb not null default '{}',
  by_employee_id uuid references employees(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists master_change_log_table_at on master_change_log (table_name, at desc);
create index if not exists master_change_log_row on master_change_log (table_name, row_id, at desc);

alter table master_change_log enable row level security;
drop policy if exists master_change_log_read on master_change_log;
create policy master_change_log_read on master_change_log for select to authenticated using (current_employee_id() is not null);
revoke insert, update, delete on master_change_log from authenticated, anon;

create or replace function log_master_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  k text := coalesce(tg_argv[0], 'id');
  o jsonb;
  n jsonb;
  d jsonb;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(e.key, jsonb_build_array(o -> e.key, e.value)), '{}') into d
    from jsonb_each(n) e
    where e.key not in ('updated_at', 'created_at') and (o -> e.key) is distinct from e.value;
    if d = '{}' then return null; end if;
  elsif tg_op = 'INSERT' then
    d := n - 'created_at' - 'updated_at';
  else
    d := o;
  end if;
  insert into master_change_log (table_name, row_id, action, changes, by_employee_id)
  values (tg_table_name, coalesce(n ->> k, o ->> k), lower(tg_op), d, current_employee_id());
  return null;
end;
$$;

do $$
declare
  t record;
begin
  for t in
    select * from (values
      ('models', 'id'), ('variants', 'id'), ('fuel_types', 'id'), ('transmissions', 'id'), ('colors', 'id'),
      ('variant_colors', 'id'), ('interior_colors', 'id'), ('variant_interior_colors', 'id'), ('price_list', 'id'),
      ('variant_content', 'variant_id'), ('accessories', 'id'), ('vas_products', 'id'), ('ew_prices', 'id'),
      ('ceramic_coating_prices', 'id'), ('tax_config', 'id'), ('pricing_config', 'id'),
      ('schemes', 'id'), ('scheme_line_items', 'id'), ('scheme_master', 'id'), ('scheme_conditions', 'id'),
      ('discount_rules_variant', 'variant_id'), ('approval_rules', 'id'),
      ('insurance_providers', 'id'), ('insurance_plans', 'id'), ('insurance_addons', 'id'), ('idv_slabs', 'id'),
      ('insurance_rates', 'id'), ('insurance_od_discounts', 'id'), ('insurance_addon_rates', 'id'),
      ('insurance_other_charges', 'id'), ('insurance_tp_types', 'id'), ('variant_tp_types', 'id'),
      ('rto_categories', 'id'), ('rto_settings', 'id'), ('rto_pricing', 'id'),
      ('booking_document_types', 'id'), ('finance_document_types', 'id'), ('hr_task_templates', 'id'),
      ('pdi_checklist_items', 'code'),
      ('outlets', 'id'), ('outlet_hours', 'outlet_id'), ('yards', 'id'), ('financiers', 'id'),
      ('financier_branches', 'id'), ('financier_rate_slabs', 'id'), ('financier_emi_terms', 'id'),
      ('roles', 'id'), ('departments', 'code')
    ) v(tbl, keycol)
  loop
    if to_regclass('public.' || t.tbl) is not null then
      execute format('drop trigger if exists trg_log_master_change on public.%I', t.tbl);
      execute format('create trigger trg_log_master_change after insert or update or delete on public.%I
                      for each row execute function log_master_change(%L)', t.tbl, t.keycol);
    end if;
  end loop;
end;
$$;

-- The latest change per master table, plus access rights and the reporting line.
create or replace function settings_last_changes()
returns table (source text, at timestamptz, by_name text, changes_30d int)
language sql
stable
security definer
set search_path = public
as $$
  with logs as (
    select table_name as source, l.at, l.by_employee_id from master_change_log l
    union all
    select 'access', a.created_at, a.actor_employee_id from access_audit_log a
    union all
    select 'reporting_hierarchy', h.effective_from, h.changed_by from reporting_hierarchy_history h
  ),
  latest as (
    select distinct on (source) source, at, by_employee_id from logs order by source, at desc
  )
  select l.source, l.at, e.name,
         (select count(*)::int from logs x where x.source = l.source and x.at > now() - interval '30 days')
  from latest l left join employees e on e.id = l.by_employee_id
  where current_employee_id() is not null;
$$;

-- One table's history, or one row's.
create or replace function master_changes(p_table text, p_row_id text default null, p_limit int default 100)
returns table (id bigint, row_id text, action text, changes jsonb, at timestamptz, by_name text)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, l.row_id, l.action, l.changes, l.at, e.name
  from master_change_log l left join employees e on e.id = l.by_employee_id
  where current_employee_id() is not null
    and l.table_name = p_table and (p_row_id is null or l.row_id = p_row_id)
  order by l.at desc, l.id desc
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

-- A new price list from one date. p_rows: [{variant_id, list_type, state, ex_showroom_price, and any of
-- dealer_purchase_price, mv_tax_rate, tcs_amount, road_tax_registration, fastag_amount, on_road_listed,
-- ew_5th_year_amount, tgloss_package_amount}]. A figure left out carries over from the price in force.
-- p_close: price_list ids to end the day before (suffixes TKM no longer lists).
create or replace function publish_price_list(p_effective_from date, p_rows jsonb, p_close uuid[] default '{}', p_source text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := p_effective_from;
  r jsonb;
  cur price_list%rowtype;
  same price_list%rowtype;
  nxt date;
  k text;
  figs text[] := array['ex_showroom_price', 'dealer_purchase_price', 'mv_tax_rate', 'tcs_amount', 'road_tax_registration',
                       'fastag_amount', 'on_road_listed', 'ew_5th_year_amount', 'tgloss_package_amount'];
  changed boolean;
  v_new jsonb;
  n_added int := 0; n_revised int := 0; n_same int := 0; n_closed int := 0;
begin
  if not (is_master_data_admin() or has_right('catalog', 'edit')) then
    raise exception 'You need Cars & Variants: edit';
  end if;
  if d is null then raise exception 'Choose the date the new prices apply from'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'No prices to publish'; end if;
  perform pg_advisory_xact_lock(hashtext('price_list_publish'));

  for r in select * from jsonb_array_elements(p_rows) loop
    if (r ->> 'variant_id') is null or (r ->> 'ex_showroom_price') is null then
      raise exception 'Every price needs a variant and an ex-showroom price';
    end if;
    select * into same from price_list
    where variant_id = (r ->> 'variant_id')::uuid and list_type = coalesce(r ->> 'list_type', 'private')
      and state = coalesce(r ->> 'state', 'Rajasthan') and effective_from = d;
    if same.id is not null then
      -- A price already starts that day: correct it in place.
      v_new := to_jsonb(same);
      foreach k in array figs loop
        if r ? k then v_new := jsonb_set(v_new, array[k], r -> k); end if;
      end loop;
      update price_list p set
        ex_showroom_price = (v_new ->> 'ex_showroom_price')::numeric,
        dealer_purchase_price = (v_new ->> 'dealer_purchase_price')::numeric,
        mv_tax_rate = (v_new ->> 'mv_tax_rate')::numeric,
        tcs_amount = (v_new ->> 'tcs_amount')::numeric,
        road_tax_registration = (v_new ->> 'road_tax_registration')::numeric,
        fastag_amount = (v_new ->> 'fastag_amount')::numeric,
        on_road_listed = (v_new ->> 'on_road_listed')::numeric,
        ew_5th_year_amount = (v_new ->> 'ew_5th_year_amount')::numeric,
        tgloss_package_amount = (v_new ->> 'tgloss_package_amount')::numeric,
        source_file = coalesce(p_source, p.source_file)
      where p.id = same.id;
      n_revised := n_revised + 1;
      same := null;
      continue;
    end if;

    select * into cur from price_list
    where variant_id = (r ->> 'variant_id')::uuid and list_type = coalesce(r ->> 'list_type', 'private')
      and state = coalesce(r ->> 'state', 'Rajasthan')
      and effective_from <= d and (effective_to is null or effective_to >= d)
    order by effective_from desc limit 1;

    if cur.id is not null then
      changed := false;
      foreach k in array figs loop
        if r ? k and (to_jsonb(cur) ->> k)::numeric is distinct from (r ->> k)::numeric then
          changed := true;
        end if;
      end loop;
      if not changed then
        n_same := n_same + 1;
        cur := null;
        continue;
      end if;
    end if;

    select min(effective_from) into nxt from price_list
    where variant_id = (r ->> 'variant_id')::uuid and list_type = coalesce(r ->> 'list_type', 'private')
      and state = coalesce(r ->> 'state', 'Rajasthan') and effective_from > d;

    v_new := coalesce(to_jsonb(cur), jsonb_build_object('insurance_options', '{}'::jsonb));
    foreach k in array figs loop
      if r ? k then v_new := jsonb_set(v_new, array[k], r -> k); end if;
    end loop;

    if cur.id is not null then
      update price_list set effective_to = d - 1 where id = cur.id;
      n_revised := n_revised + 1;
    else
      n_added := n_added + 1;
    end if;

    insert into price_list (variant_id, color_id, paint_category, list_type, state, effective_from, effective_to,
                            ex_showroom_price, dealer_purchase_price, mv_tax_rate, tcs_amount, road_tax_registration,
                            insurance_options, fastag_amount, ew_5th_year_amount, tgloss_package_amount, tga_combo_amount,
                            essential_kit_amount, smile_package_amount, on_road_listed, green_tax, extra_rto_charges, source_file)
    values ((r ->> 'variant_id')::uuid, null, 'standard', coalesce(r ->> 'list_type', 'private'), coalesce(r ->> 'state', 'Rajasthan'),
            d, coalesce(nxt - 1, cur.effective_to),
            (v_new ->> 'ex_showroom_price')::numeric, (v_new ->> 'dealer_purchase_price')::numeric, (v_new ->> 'mv_tax_rate')::numeric,
            (v_new ->> 'tcs_amount')::numeric, (v_new ->> 'road_tax_registration')::numeric,
            coalesce(v_new -> 'insurance_options', '{}'::jsonb), (v_new ->> 'fastag_amount')::numeric,
            (v_new ->> 'ew_5th_year_amount')::numeric, (v_new ->> 'tgloss_package_amount')::numeric,
            (v_new ->> 'tga_combo_amount')::numeric, (v_new ->> 'essential_kit_amount')::numeric,
            (v_new ->> 'smile_package_amount')::numeric, (v_new ->> 'on_road_listed')::numeric,
            (v_new ->> 'green_tax')::numeric, (v_new ->> 'extra_rto_charges')::numeric, coalesce(p_source, v_new ->> 'source_file'));
    cur := null;
  end loop;

  update price_list set effective_to = d - 1
  where id = any (coalesce(p_close, '{}')) and effective_from < d and (effective_to is null or effective_to >= d);
  get diagnostics n_closed = row_count;

  return jsonb_build_object('added', n_added, 'revised', n_revised, 'unchanged', n_same, 'closed', n_closed);
end;
$$;

-- A month's scheme letter: each revision in p_revisions ({model_id, name, suffix_scope_list, lines}) is
-- saved from p_from to p_to (null: until the next revision); the schemes in p_stop end the day before
-- p_from (or are removed, if they only start on p_from).
create or replace function save_scheme_month(p_from date, p_to date, p_revisions jsonb, p_stop uuid[] default '{}')
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  s schemes%rowtype;
  n int := 0;
begin
  if not (is_master_data_admin() or has_right('schemes', 'edit')) then
    raise exception 'You need Schemes: edit';
  end if;
  if p_from is null then raise exception 'Choose the date the schemes apply from'; end if;
  if p_to is not null and p_to < p_from then raise exception 'The end date is before the start date'; end if;
  for s in select * from schemes where id = any (coalesce(p_stop, '{}')) loop
    if s.valid_from >= p_from then
      perform delete_scheme_revision(s.id);
    elsif s.valid_to >= p_from then
      update schemes set valid_to = p_from - 1, updated_at = now() where id = s.id;
    end if;
  end loop;
  for r in select * from jsonb_array_elements(coalesce(p_revisions, '[]')) loop
    perform save_scheme_revision(r || jsonb_build_object('valid_from', p_from, 'valid_to', p_to));
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function log_master_change() from public, anon, authenticated;
revoke execute on function settings_last_changes() from public, anon;
revoke execute on function master_changes(text, text, int) from public, anon;
revoke execute on function publish_price_list(date, jsonb, uuid[], text) from public, anon;
revoke execute on function save_scheme_month(date, date, jsonb, uuid[]) from public, anon;
grant execute on function settings_last_changes() to authenticated;
grant execute on function master_changes(text, text, int) to authenticated;
grant execute on function publish_price_list(date, jsonb, uuid[], text) to authenticated;
grant execute on function save_scheme_month(date, date, jsonb, uuid[]) to authenticated;

-- Yards and the PDI checklist get an editor in Settings: master-data admins may change them.
drop policy if exists yards_master_write on yards;
create policy yards_master_write on yards for all to authenticated using (is_master_data_admin()) with check (is_master_data_admin());
drop policy if exists pdi_checklist_items_master_write on pdi_checklist_items;
create policy pdi_checklist_items_master_write on pdi_checklist_items for all to authenticated using (is_master_data_admin()) with check (is_master_data_admin());
