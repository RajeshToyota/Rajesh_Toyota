-- All RTO data: one table for every RTO registration dump, cars only.
-- --------------------------------------------------------------------------
-- lost_sales_rto (the monthly dumps uploaded on Lost to Competition) becomes all_rto_data, and every
-- report that read it (Lost to Competition, RTO Lost Sales, RTO Pincode Sales) now reads all_rto_data.
-- Trucks and other non-cars are removed and are never stored again:
--   * a car is a registration of class Motor Car, Motor Cab, Maxi Cab or Private Service Vehicle;
--   * a dump with no vehicle class column counts as cars, unless it is a goods-vehicle dump
--     (a file named like LGV / MGV / HGV / goods / truck) or the row is a tractor;
--   * goods carriers, tractors, buses, ambulances, dumpers, cranes, cash vans etc. are dropped.
-- New columns keep what the fuller dumps carry (father's name, permanent address, chassis, engine,
-- cc, seats, fuel, colour, body type, owner type, emission norms). District is read from the address.

create or replace function rto_is_car(p_class text, p_file_name text, p_is_car boolean default true)
returns boolean
language sql immutable parallel safe
set search_path = public
as $$
  select case
    when coalesce(btrim(p_class), '') = '' then
      coalesce(p_is_car, true) and coalesce(p_file_name, '') !~* '(LGV|MGV|HGV|goods|truck|tractor)'
    else lower(btrim(p_class)) in ('motor car', 'motor cab', 'maxi cab', 'private service vehicle')
  end;
$$;

-- Remove what is not a car -----------------------------------------------------------
delete from lost_sales_rto r
using lost_sales_files f
where f.id = r.file_id and not rto_is_car(r.vehicle_class, f.file_name, r.is_car);

-- Files that are left with no rows (the goods-vehicle dumps) go too.
delete from lost_sales_files f
where f.kind = 'rto' and not exists (select 1 from lost_sales_rto r where r.file_id = f.id);
update lost_sales_files f set row_count = (select count(*) from lost_sales_rto r where r.file_id = f.id) where f.kind = 'rto';

update lost_sales_rto set is_car = true where not is_car;

-- Rename and widen ----------------------------------------------------------------------
alter table lost_sales_rto rename to all_rto_data;
alter table all_rto_data add constraint all_rto_data_cars_only check (is_car);

alter index if exists lost_sales_rto_pkey rename to all_rto_data_pkey;
alter index if exists lost_sales_rto_mobile rename to all_rto_data_mobile;
alter index if exists lost_sales_rto_file rename to all_rto_data_file;
alter index if exists lost_sales_rto_reg_no rename to all_rto_data_reg_no;
alter index if exists lost_sales_rto_reg_date rename to all_rto_data_reg_date;
alter index if exists lost_sales_rto_reg_year rename to all_rto_data_reg_year;
alter index if exists lost_sales_rto_pin_code rename to all_rto_data_pin_code;
alter index if exists lost_sales_rto_brand_lower rename to all_rto_data_brand_lower;
alter policy lost_sales_rto_select on all_rto_data rename to all_rto_data_select;

alter table all_rto_data
  add column if not exists father_name text,
  add column if not exists permanent_address text,
  add column if not exists chassis_no text,
  add column if not exists engine_no text,
  add column if not exists cc numeric,
  add column if not exists seats integer,
  add column if not exists fuel text,
  add column if not exists colour text,
  add column if not exists body_type text,
  add column if not exists owner_type text,
  add column if not exists norms text;
alter table all_rto_data
  add column if not exists district text
  generated always as (nullif(btrim(substring(address from 'DISTRICT:\s*([A-Za-z .&-]+?)\s*,')), '')) stored;
create index if not exists all_rto_data_district on all_rto_data (district);
create index if not exists all_rto_data_brand_model on all_rto_data (brand, model);

comment on table all_rto_data is
  'Every RTO registration dump, cars only (Motor Car / Motor Cab / Maxi Cab / Private Service Vehicle). One row per registration number. Uploaded on Lost to Competition; read by Lost to Competition, RTO Lost Sales and RTO Pincode Sales.';

-- Point every function that read lost_sales_rto at all_rto_data ---------------------------
do $$
declare f record; v_def text;
begin
  for f in
    select p.oid from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
      and pg_get_functiondef(p.oid) ~ '\mlost_sales_rto\M'
  loop
    v_def := regexp_replace(pg_get_functiondef(f.oid), '\mlost_sales_rto\M', 'all_rto_data', 'g');
    execute v_def;
  end loop;
end;
$$;

-- Upload: cars only, with the new columns ---------------------------------------------------
create or replace function lost_sales_add_rows(p_file_id uuid, p_rows jsonb, p_skipped int default 0)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_kind text; v_file text; v_n int;
begin
  if not has_right('rpt_lost_sales', 'create') then raise exception 'You may not upload to Lost to Competition.'; end if;
  select kind, file_name into v_kind, v_file from lost_sales_files where id = p_file_id;
  if v_kind is null then raise exception 'Upload not found; start again.'; end if;
  if v_kind = 'rto' then
    insert into all_rto_data (file_id, office, reg_no, reg_date, vehicle_class, owner, father_name, mobile, address,
                              permanent_address, financer, maker, brand, model, purchase_date, amount, dealer,
                              chassis_no, engine_no, cc, seats, fuel, colour, body_type, owner_type, norms,
                              is_car, is_toyota)
    select p_file_id, r.office, coalesce(r.reg_no, ''), r.reg_date, r.vehicle_class, r.owner, r.father_name, r.mobile, r.address,
           r.permanent_address, r.financer, r.maker, r.brand, r.model, r.purchase_date, r.amount, r.dealer,
           r.chassis_no, r.engine_no, r.cc, r.seats, r.fuel, r.colour, r.body_type, r.owner_type, r.norms,
           true, coalesce(r.is_toyota, false)
    from jsonb_to_recordset(p_rows) as r(office text, reg_no text, reg_date date, vehicle_class text, owner text,
         father_name text, mobile text, address text, permanent_address text, financer text, maker text, brand text,
         model text, purchase_date date, amount numeric, dealer text, chassis_no text, engine_no text, cc numeric,
         seats integer, fuel text, colour text, body_type text, owner_type text, norms text,
         is_car boolean, is_toyota boolean)
    where rto_is_car(r.vehicle_class, v_file, r.is_car)
    on conflict (reg_no) where reg_no <> '' do nothing;
  else
    insert into lost_sales_enquiries (file_id, name, mobile, model, grade, officer, enquiry_date)
    select p_file_id, r.name, r.mobile, r.model, r.grade, r.officer, r.enquiry_date
    from jsonb_to_recordset(p_rows) as r(name text, mobile text, model text, grade text, officer text, enquiry_date date)
    where r.mobile ~ '^[6-9][0-9]{9}$';
  end if;
  get diagnostics v_n = row_count;
  update lost_sales_files set row_count = row_count + v_n, skipped_rows = skipped_rows + coalesce(p_skipped, 0) where id = p_file_id;
  return v_n;
end;
$$;

revoke execute on function lost_sales_add_rows(uuid, jsonb, int) from public, anon;
grant execute on function lost_sales_add_rows(uuid, jsonb, int) to authenticated;
