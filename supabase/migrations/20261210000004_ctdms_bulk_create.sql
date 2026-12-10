-- Bulk "Create in our CRM" for the CRM Sync "Missing in our CRM" queue.
-- Runs create_enquiry_from_ctdms for each row. The fallback assignee / model are used only for rows
-- whose CTDMS Sales Officer / model can't be resolved, so mapped rows keep their own officer and model.
-- A row that fails is rolled back on its own and reported; the rest still go through.
create or replace function create_enquiries_from_ctdms_bulk(
  p_row_ids uuid[],
  p_fallback_employee_id uuid default null,
  p_fallback_model_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  r crm_import_rows%rowtype;
  v_created int := 0;
  v_errors jsonb := '[]'::jsonb;
begin
  if not is_crm_back_office() then
    raise exception 'Only back-office staff can create enquiries from CTDMS';
  end if;
  if coalesce(array_length(p_row_ids, 1), 0) > 500 then
    raise exception 'At most 500 rows at a time';
  end if;

  foreach v_id in array coalesce(p_row_ids, '{}') loop
    begin
      select * into r from crm_import_rows where id = v_id;
      perform create_enquiry_from_ctdms(
        v_id,
        case when ctdms_employee(ctdms_text(r.data, 'sales_officer')) is null then p_fallback_employee_id end,
        case when ctdms_model(ctdms_text(r.data, 'suffix_code'), ctdms_text(r.data, 'model_name')) is null
             then p_fallback_model_id end
      );
      v_created := v_created + 1;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row_id', v_id, 'ctdms_no', r.ctdms_no, 'error', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('created', v_created, 'failed', jsonb_array_length(v_errors), 'errors', v_errors);
end;
$$;

revoke execute on function create_enquiries_from_ctdms_bulk(uuid[], uuid, uuid) from public, anon;
grant execute on function create_enquiries_from_ctdms_bulk(uuid[], uuid, uuid) to authenticated;
