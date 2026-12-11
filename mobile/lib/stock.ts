import { supabase } from "@/lib/supabase";

type Named = { name: string };
type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export type FreeCar = {
  id: string;
  vin: string;
  model: string;
  variant: string;
  fuel: string | null;
  color: string;
  age: number | null;
  transit: boolean;
  location: string | null;
  branch: string | null;
  block: string | null;
};

// Days since the TKM invoice, as the web's free-stock ageing (web/src/pages/staff/stock/shared).
function ageDays(v: { days_since_invoice: number | null; tkm_invoice_date: string | null }): number | null {
  if (v.days_since_invoice != null) return v.days_since_invoice;
  if (!v.tkm_invoice_date) return null;
  return Math.floor((Date.now() - new Date(v.tkm_invoice_date).getTime()) / 86_400_000);
}

// Unallotted cars, the same query and filters as the web's Free Stock page.
export async function loadFreeStock(): Promise<FreeCar[]> {
  const { data, error } = await supabase
    .from("vehicles")
    .select(
      "id, vin, source, ctdms_suffix_code, ext_color_desc, ctdms_model, days_since_invoice, tkm_invoice_date, " +
        "ctdms_block_status, ctdms_order_status, missing_from_report, location, variants(name, models(name), fuel_types(name)), colors(name), outlets(name)",
    )
    .eq("status", "available")
    .order("tkm_invoice_date", { ascending: true, nullsFirst: false })
    .limit(2000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as any[])
    .filter((v) => !v.missing_from_report && v.ctdms_order_status !== "Invoiced")
    .map((v) => {
      const variant = one<Named & { models: One<Named>; fuel_types: One<Named> }>(v.variants);
      return {
        id: v.id,
        vin: v.vin,
        model: one(variant?.models ?? null)?.name ?? v.ctdms_model ?? "Not in master data",
        variant: variant?.name ?? v.ctdms_suffix_code ?? "?",
        fuel: one(variant?.fuel_types ?? null)?.name ?? null,
        color: one<Named>(v.colors)?.name ?? v.ext_color_desc ?? "?",
        age: ageDays(v),
        transit: v.source === "transit",
        location: v.location,
        branch: one<Named>(v.outlets)?.name ?? null,
        block: v.ctdms_block_status && v.ctdms_block_status !== "Free" ? v.ctdms_block_status : null,
      };
    })
    .sort((a, b) => a.model.localeCompare(b.model) || a.variant.localeCompare(b.variant) || (b.age ?? -1) - (a.age ?? -1));
}

export type VehicleInfo = {
  id: string;
  vin: string;
  engine_no: string | null;
  status: string;
  source: string;
  location: string | null;
  outlet_id: string | null;
  car: string;
  color: string;
  branch: string | null;
  invoiceDate: string | null;
};

export async function loadVehicle(id: string): Promise<VehicleInfo> {
  const { data, error } = await supabase
    .from("vehicles")
    .select("id, vin, engine_no, status, source, location, outlet_id, ext_color_desc, ctdms_model, tkm_invoice_date, variants(name, models(name)), colors(name), outlets(name)")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message);
  const v = data as any;
  const variant = one<Named & { models: One<Named> }>(v.variants);
  return {
    id: v.id,
    vin: v.vin,
    engine_no: v.engine_no,
    status: v.status,
    source: v.source,
    location: v.location,
    outlet_id: v.outlet_id,
    car: [one(variant?.models ?? null)?.name ?? v.ctdms_model, variant?.name].filter(Boolean).join(" "),
    color: one<Named>(v.colors)?.name ?? v.ext_color_desc ?? "",
    branch: one<Named>(v.outlets)?.name ?? null,
    invoiceDate: v.tkm_invoice_date,
  };
}

export const MOVE_KINDS = [
  { id: "yard_move", name: "Moved in yard" },
  { id: "display", name: "To display" },
  { id: "workshop", name: "To workshop" },
  { id: "pdi", name: "To PDI bay" },
  { id: "wash", name: "Wash" },
  { id: "battery_check", name: "Battery check" },
  { id: "other", name: "Other" },
];

export type Yard = { id: string; outlet_id: string; name: string };

export async function loadYards(): Promise<Yard[]> {
  const { data, error } = await supabase.from("yards").select("id, outlet_id, name").eq("is_active", true).order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as Yard[];
}

// One variant + colour of the web's Stock overview (stock_matrix, docs/ui-briefs/07).
export type StockCell = {
  model: string;
  variant_id: string;
  variant: string;
  color_id: string;
  color: string;
  free: number;
  in_transit: number;
  waiting: number;
  my_waiting: number;
  oldest_days: number | null;
};

export async function loadStockMatrix(): Promise<StockCell[]> {
  const { data, error } = await supabase.rpc("stock_matrix", { p_outlet_id: null });
  if (error) throw new Error(error.message);
  return (data ?? []) as StockCell[];
}

// The signed-in consultant's bookings still waiting for a car, with their place and why.
export type MyWaiting = {
  booking_id: string;
  customer_name: string;
  model: string;
  variant: string;
  color: string;
  booking_date: string;
  place: string;
  queue_position: number | null;
  queue_length: number;
  free_cars: number;
  why: string;
};

export async function loadMyWaiting(): Promise<MyWaiting[]> {
  const { data, error } = await supabase.rpc("my_waiting_customers");
  if (error) throw new Error(error.message);
  return (data ?? []) as MyWaiting[];
}
