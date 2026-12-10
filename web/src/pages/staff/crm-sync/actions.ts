"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const optional = (formData: FormData, key: string) => {
  const v = (formData.get(key) as string | null)?.trim();
  return v ? v : null;
};

export async function markEnquiryEntered(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_enquiry_entered_in_ctdms", {
    p_enquiry_id: formData.get("enquiry_id") as string,
    p_ctdms_enquiry_no: optional(formData, "ctdms_no"),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/crm-sync");
}

export async function markBookingEntered(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_booking_entered_in_ctdms", {
    p_booking_id: formData.get("booking_id") as string,
    p_ctdms_order_no: optional(formData, "ctdms_no"),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/crm-sync");
}

export async function createEnquiryFromCtdms(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_enquiry_from_ctdms", {
    p_row_id: formData.get("row_id") as string,
    p_assigned_employee_id: optional(formData, "employee_id"),
    p_model_id: optional(formData, "model_id"),
  });
  if (error) throw new Error(error.message);
  revalidatePath("/crm-sync");
  revalidatePath("/enquiries");
}

export type BulkCreateResult = { created: number; failed: number; errors: { row_id: string; ctdms_no: string | null; error: string }[] };

// Bulk "Create in our CRM". The fallbacks apply only to rows whose CTDMS Sales Officer / model
// isn't set up here. The caller sends at most 500 rows per call and refreshes once at the end.
export async function createEnquiriesFromCtdmsBulk(
  rowIds: string[],
  fallbackEmployeeId: string | null,
  fallbackModelId: string | null,
): Promise<BulkCreateResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_enquiries_from_ctdms_bulk", {
    p_row_ids: rowIds,
    p_fallback_employee_id: fallbackEmployeeId,
    p_fallback_model_id: fallbackModelId,
  });
  if (error) throw new Error(error.message);
  return data as BulkCreateResult;
}

export async function refreshCrmSync() {
  revalidatePath("/crm-sync");
  revalidatePath("/enquiries");
}
