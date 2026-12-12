import { supabase } from "@/lib/supabase/client";
import { must, useQuery } from "@/lib/query";
import { Chip, Select, type Tone } from "@/ui";

export const STAGES = [
  { id: "billing", label: "Billing", module: "stock_billing", manual: false },
  { id: "accounts", label: "Accounts", module: "ops_accounts", manual: true },
  { id: "insurance", label: "Insurance", module: "ops_insurance", manual: false },
  { id: "rto", label: "RTO", module: "ops_rto", manual: false },
  { id: "accessories", label: "Accessories", module: "ops_accessories", manual: true },
  { id: "scheme", label: "Scheme", module: "ops_scheme", manual: true },
  { id: "scrap", label: "Scrap", module: "ops_scrap", manual: true },
  { id: "pdi", label: "PDI", module: "pdi_board", manual: false },
  { id: "gate_pass", label: "Gate Pass", module: "gate_pass", manual: false },
] as const;
export type StageId = (typeof STAGES)[number]["id"];

export type StageState = { status: "done" | "na" | "pending" | "blocked"; detail: string };

export const stageTone = (s?: StageState["status"]): Tone =>
  s === "done" ? "emerald" : s === "na" ? "slate" : s === "pending" ? "amber" : "slate";

export function StageChip({ stage, state }: { stage: string; state?: StageState }) {
  const label = STAGES.find((s) => s.id === stage)?.label ?? stage;
  return (
    <span title={state?.detail}>
      <Chip tone={stageTone(state?.status)}>
        {state?.status === "done" ? "✓ " : state?.status === "na" ? "– " : ""}
        {label}
      </Chip>
    </span>
  );
}

export type Outlet = { id: string; name: string };

export function useOutlets() {
  return useQuery(async () => must(await supabase.from("outlets").select("id, name").eq("is_active", true).order("sort_order").order("name")) as Outlet[], []);
}

export function OutletPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const outlets = useOutlets();
  return <Select value={value} onChange={onChange} placeholder="All my branches" options={outlets.data ?? []} />;
}

export const carLine = (r: { model?: string | null; variant?: string | null; color?: string | null }) =>
  [r.model, r.variant, r.color].filter(Boolean).join(" · ");

// ===== Brief 09: the delivery pipeline and the desks =====

export type PipeStage = { status: StageState["status"]; detail: string; done_at: string | null; done_by: string | null };
export type PipelineRow = {
  request_id: string;
  booking_id: string;
  outlet_id: string;
  outlet: string;
  customer_name: string;
  customer_mobile: string | null;
  order_no: string | null;
  consultant: string | null;
  model: string | null;
  variant: string | null;
  color: string | null;
  vin: string | null;
  engine_no: string | null;
  booked_price: number | null;
  invoice_no: string | null;
  invoice_date: string | null;
  invoice_amount: number | null;
  sent_at: string;
  invoiced_at: string | null;
  outstanding: number;
  delivery_slot: string | null;
  stages: Record<StageId, PipeStage>;
  pending_reversals: number;
  can_invoice: boolean;
};

// The desks: the stages a person works by hand. PDI and the gate pass have pages of their own.
export const DESKS = [
  { id: "billing", label: "Billing", module: "ops_crm_billing", target: 1, does: "Raise the invoice in CTDMS and record it" },
  { id: "accounts", label: "Accounts", module: "ops_accounts", target: 2, does: "Confirm how the balance is covered" },
  { id: "insurance", label: "Insurance", module: "ops_insurance", target: 1, does: "Record the policy number" },
  { id: "rto", label: "RTO", module: "ops_rto", target: 3, does: "Record the registration number" },
  { id: "accessories", label: "Accessories", module: "ops_accessories", target: 2, does: "Fit and tick each accessory" },
  { id: "scheme", label: "Scheme", module: "ops_scheme", target: 3, does: "Upload the claim proof for each scheme" },
  { id: "scrap", label: "Scrap", module: "ops_scrap", target: 3, does: "Record the scrap COD number" },
] as const;
export type DeskId = (typeof DESKS)[number]["id"];

const DAY = 86_400_000;
const AFTER_BILLING: StageId[] = ["accounts", "insurance", "rto", "accessories", "scheme", "scrap", "pdi"];

// Whether a pending stage can be worked now: everything after billing waits for the invoice; the
// gate pass for every other stage (the database says "pending" once it is ready).
export function stageReady(r: PipelineRow, stage: StageId) {
  if (stage === "billing" || stage === "gate_pass") return r.stages?.[stage]?.status === "pending";
  return r.stages?.billing?.status === "done";
}

// Since when the stage has been waiting: billing from when the car was sent, the desks from the
// invoice, the gate pass from the last stage done.
export function waitingSince(r: PipelineRow, stage: StageId): string {
  if (stage === "billing") return r.sent_at;
  if (stage === "gate_pass") {
    const done = Object.values(r.stages ?? {}).map((s) => s.done_at).filter(Boolean) as string[];
    return done.sort().at(-1) ?? r.invoiced_at ?? r.sent_at;
  }
  if (AFTER_BILLING.includes(stage)) return r.invoiced_at ?? r.sent_at;
  return r.sent_at;
}

export const daysSince = (iso: string, now = Date.now()) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / DAY));
export const targetFor = (stage: StageId) => DESKS.find((d) => d.id === stage)?.target ?? 2;
