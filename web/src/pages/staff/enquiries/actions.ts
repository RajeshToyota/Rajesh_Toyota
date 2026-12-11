"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export async function reassignEnquiry(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("reassign_enquiry", {
    p_enquiry_id: formData.get("enquiry_id") as string,
    p_employee_id: formData.get("employee_id") as string,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/enquiries");
}

export async function markEnquiryLost(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_enquiry_lost", {
    p_enquiry_id: formData.get("enquiry_id") as string,
    p_reason: formData.get("reason") as string,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/enquiries");
}
