import { supabase } from "@/lib/supabase";
import type { PricingResult, QuoteSelections } from "@/lib/types";

// The only path allowed to produce a price. The mobile app never computes totals itself — it
// always calls the shared price-quote Edge Function, which wraps the same calculate_price
// Postgres function used at the "Proceed to Booking" re-pricing checkpoint, and strips
// dealer_margin from the response for roles that shouldn't see it.
// The part of the selections kept on the quote / booking row in pricing_extras (calculate_price
// reads it back from there whenever the row is re-priced).
export function pricingExtrasFor(selections: QuoteSelections): Record<string, unknown> {
  return selections.rto_type === "TRC" ? { rto_type: "TRC", trc_amount: selections.trc_amount ?? 0 } : {};
}

export async function priceQuote(selections: QuoteSelections): Promise<PricingResult> {
  const { data, error } = await supabase.functions.invoke<PricingResult>("price-quote", {
    body: { selections },
  });

  if (error) {
    // A non-2xx reply carries the real reason (e.g. "Enter the TRC amount for this vehicle") in its
    // body; supabase-js only says "Edge Function returned a non-2xx status code".
    let message: string | undefined;
    try {
      const body = await (error as { context?: Response }).context?.json();
      message = typeof body?.error === "string" ? body.error : undefined;
    } catch {
      // not JSON: fall back to the generic message
    }
    throw new Error(message ?? error.message ?? "Failed to price quote");
  }
  if (!data) {
    throw new Error("Empty pricing response");
  }

  return data;
}
