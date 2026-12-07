-- Branch display order: Tonk Road, Agra Road, Jhunjhunu, Dausa, Kotputli, Chomu, Shahpura.
-- Every outlet list (staff screens, website showrooms) sorts by sort_order, then name.
alter table outlets add column if not exists sort_order int not null default 100;

update outlets o set sort_order = v.ord
from (values
  ('Tonk Road', 1), ('Agra Road', 2), ('Jhunjhunu', 3), ('Dausa', 4),
  ('Kotputli', 5), ('Chomu', 6), ('Shahpura', 7)
) as v(branch, ord)
where o.name ilike '%' || v.branch;

create or replace function public.public_outlets()
returns table(id uuid, name text, city text, state text, address text)
language sql stable security definer
set search_path to 'public'
as $$
  select o.id, o.name, initcap(o.city), initcap(o.state), o.address
  from outlets o
  where o.is_active
  order by o.sort_order, o.name;
$$;
