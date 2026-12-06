-- Add / edit roles from Admin → Departments.
-- Roles that existed before this migration are referenced by name throughout the database
-- functions and the apps (e.g. r.name = 'Team Leader'), so they are marked built-in and cannot be
-- renamed. New roles can be renamed freely. Nobody can create or move a role to a rank more senior
-- than their own, and the Admin role (rank 0) stays as it is.

alter table roles add column if not exists is_system boolean not null default false;
update roles set is_system = true;

create or replace function save_role(p_id uuid, p_name text, p_rank int, p_department text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := nullif(btrim(p_name), '');
  v_my_rank int;
  v_role roles%rowtype;
  v_id uuid;
begin
  if not has_right('departments', 'edit') then
    raise exception 'You need Departments: edit';
  end if;
  if v_name is null then
    raise exception 'Role name is required';
  end if;
  if p_rank is null or p_rank < 1 or p_rank > 99 then
    raise exception 'Rank must be between 1 and 99 (0 is reserved for Admin)';
  end if;

  select r.rank into v_my_rank
  from employees e join roles r on r.id = e.role_id
  where e.id = current_employee_id();
  if v_my_rank is null or p_rank < v_my_rank then
    raise exception 'You cannot set a rank more senior than your own (%)', coalesce(v_my_rank::text, 'none');
  end if;

  if exists (select 1 from roles where lower(name) = lower(v_name) and id is distinct from p_id) then
    raise exception 'A role named "%" already exists', v_name;
  end if;

  if p_id is null then
    insert into roles (name, rank, department_code, is_system)
    values (v_name, p_rank, nullif(p_department, ''), false)
    returning id into v_id;
    return v_id;
  end if;

  select * into v_role from roles where id = p_id;
  if not found then
    raise exception 'Role not found';
  end if;
  if v_role.rank = 0 then
    raise exception 'The Admin role cannot be edited';
  end if;
  if v_role.rank < v_my_rank then
    raise exception 'You cannot edit a role more senior than your own';
  end if;
  if v_role.is_system and v_name <> v_role.name then
    raise exception '"%" is a built-in role and cannot be renamed', v_role.name;
  end if;

  update roles
  set name = v_name, rank = p_rank, department_code = nullif(p_department, '')
  where id = p_id;
  return p_id;
end;
$$;

revoke execute on function save_role(uuid, text, int, text) from public, anon;
grant execute on function save_role(uuid, text, int, text) to authenticated;
