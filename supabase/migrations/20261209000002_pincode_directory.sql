-- Pincode directory (copied from Techwheels, 20261119150000 / 20261119150100): one row per Indian pin
-- code with city/town, district, state and its main post-office localities ("area"), from the India Post
-- All-India Pincode Directory (india-pincode npm dataset v2.5.9). Used by RTO Pincode Sales.
--   district / state = most common value across the pin code's offices
--   area             = cleaned names of the head / sub post offices
--   city             = district for city-division pin codes (e.g. Jaipur 302xxx) or when the offices are
--                      all named after the district town; otherwise the main post-office town.
-- Seeded by 20261209000003_pincode_directory_seed.sql.

create table if not exists pincode_directory (
  pin_code   text primary key check (pin_code ~ '^[0-9]{6}$'),
  city       text,
  district   text,
  state      text,
  area       text,
  updated_at timestamptz not null default now()
);

comment on table pincode_directory is
  'Reference: Indian pin code -> city/town, district, state and main post-office localities (India Post All-India Pincode Directory). Used by RTO reports.';

alter table pincode_directory enable row level security;
drop policy if exists pincode_directory_read on pincode_directory;
create policy pincode_directory_read on pincode_directory for select to authenticated using (true);
revoke all on pincode_directory from anon;
grant select on pincode_directory to authenticated;
