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

// Bulk "Create in our CRM": one RPC per row, in order, so one bad row doesn't stop the rest.
// Returns the rows that failed with CTDMS's enquiry number and the reason.
export async function createEnquiriesFromCtdms(rows: { id: string; ctdms_no: string }[]) {
  const supabase = await createClient();
  let created = 0;
  const failed: { ctdms_no: string; message: string }[] = [];
  for (const row of rows) {
    const { error } = await supabase.rpc("create_enquiry_from_ctdms", {
      p_row_id: row.id,
      p_assigned_employee_id: null,
      p_model_id: null,
    });
    if (error) failed.push({ ctdms_no: row.ctdms_no, message: error.message });
    else created++;
  }
  revalidatePath("/crm-sync");
  revalidatePath("/enquiries");
  return { created, failed };
}
